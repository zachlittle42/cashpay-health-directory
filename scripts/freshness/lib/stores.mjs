// The price stores (src/data/pricing/*-pricing.ts) as rows, written back in the exact
// format of scripts/ingest/pricing/merge_to_ts.py: field order, number and string
// formats, sort order, header. Plain code; tested by tests/freshness-corrections.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { clinicPriceFacts, factId } from './export.mjs';
import { extractAmounts, parseNum } from './text.mjs';

/** merge_to_ts.py FIELD_ORDER: scalar fields, in the order they are written. */
export const FIELD_ORDER = ['clinicId', 'serviceKey', 'serviceLabel', 'display', 'low', 'high', 'unit', 'currency', 'priceType',
  'medsIncluded', 'source', 'confidence', 'asOf'];
const NUMBER_FIELDS = new Set(['low', 'high', 'confidence']);

export const MAINTAINED_RE = /^\/\/ Maintained in place by scripts\/freshness\/corrections\.mjs since (\d{4}-\d{2}-\d{2})\. Regenerating from a batch would undo corrections\.$/m;
export const maintainedLine = (date) => `// Maintained in place by scripts/freshness/corrections.mjs since ${date}. Regenerating from a batch would undo corrections.`;

export class StoreFormatError extends Error {
  constructor(msg) { super(msg); this.name = 'StoreFormatError'; }
}

// ---------------------------------------------------------------------------
// Python formats
// ---------------------------------------------------------------------------

/** json.dumps(s, ensure_ascii=False) for a string (the same escapes as JSON.stringify). */
export function pyStr(s) { return JSON.stringify(String(s)); }
/** json.dumps(s) with Python's default ensure_ascii=True. */
function pyStrAscii(s) {
  return JSON.stringify(String(s)).replace(/[\u0080-￿]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** merge_to_ts.py fmt_num: 75.0 -> '75', 39.95 -> '39.95'; otherwise Python's "%g"
 *  (six significant digits). */
export function fmtNum(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) throw new StoreFormatError(`not a finite number: ${x}`);
  if (Number.isInteger(n)) return BigInt(n).toString();
  const [mant, expStr] = n.toExponential(5).split('e');
  const exp = Number(expStr);
  const strip = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  if (exp < -4 || exp >= 6) return `${strip(mant)}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  return strip(n.toFixed(5 - exp));
}
/** Can a value be written by fmt_num without losing anything? */
export const writable = (n) => typeof n === 'number' && Number.isFinite(n) && Number(fmtNum(n)) === n;

// ---------------------------------------------------------------------------
// Parse and render
// ---------------------------------------------------------------------------

/** Read a JSON string literal starting at s[i] (a double quote). Returns [value, end]. */
function readJsonString(s, i) {
  if (s[i] !== '"') throw new StoreFormatError(`expected a string at ${i}: ${s.slice(i, i + 30)}`);
  let j = i + 1;
  while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
  if (j >= s.length) throw new StoreFormatError(`unterminated string: ${s.slice(i, i + 30)}`);
  return [JSON.parse(s.slice(i, j + 1)), j + 1];
}

function parseValue(key, text) {
  if (key === 'citation') {
    if (!text.startsWith('{ url: ')) throw new StoreFormatError(`citation: ${text.slice(0, 60)}`);
    const [url, e1] = readJsonString(text, 7);
    if (text.slice(e1, e1 + 9) !== ', quote: ') throw new StoreFormatError(`citation: ${text.slice(0, 60)}`);
    const [quote, e2] = readJsonString(text, e1 + 9);
    if (text.slice(e2) !== ' }') throw new StoreFormatError(`citation: ${text.slice(0, 60)}`);
    return { url, quote };
  }
  if (key === 'places') return JSON.parse(text);
  if (NUMBER_FIELDS.has(key)) {
    if (!/^-?\d+(?:\.\d+)?(?:e[+-]\d+)?$/.test(text)) throw new StoreFormatError(`${key}: not a number: ${text}`);
    return Number(text);
  }
  if (key === 'medsIncluded') {
    if (text !== 'true' && text !== 'false') throw new StoreFormatError(`medsIncluded: ${text}`);
    return text === 'true';
  }
  const [v, end] = readJsonString(text, 0);
  if (end !== text.length) throw new StoreFormatError(`${key}: trailing text: ${text}`);
  return v;
}

/** A store file: { prefix (header through the "export const … = [" line), exportName, rows }. */
export function parseStore(src) {
  const lines = src.split('\n');
  const at = lines.findIndex((l) => /^export const [A-Za-z_$][\w$]*: ClinicPrice\[\] = \[$/.test(l));
  if (at < 0) throw new StoreFormatError('no "export const NAME: ClinicPrice[] = [" line');
  const exportName = /^export const ([A-Za-z_$][\w$]*)/.exec(lines[at])[1];
  const prefix = lines.slice(0, at + 1).join('\n') + '\n';
  const rows = [];
  let i = at + 1;
  let row = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (row === null) {
      if (l === '  {') { row = {}; continue; }
      if (l === '];' || l === '') break;
      throw new StoreFormatError(`line ${i + 1}: expected "  {" or "];": ${l.slice(0, 80)}`);
    }
    if (l === '  },') { rows.push(row); row = null; continue; }
    const m = /^ {4}([A-Za-z]+): (.*),$/.exec(l);
    if (!m) throw new StoreFormatError(`line ${i + 1}: not a field line: ${l.slice(0, 80)}`);
    if (m[1] in row) throw new StoreFormatError(`line ${i + 1}: ${m[1]} given twice`);
    row[m[1]] = parseValue(m[1], m[2]);
  }
  if (row !== null) throw new StoreFormatError('the last row is not closed');
  return { prefix, exportName, rows };
}

/** merge_to_ts.py render_row. */
export function renderRow(row) {
  const out = ['  {'];
  for (const key of FIELD_ORDER) {
    if (!(key in row) || row[key] == null) continue;
    const v = row[key];
    if (NUMBER_FIELDS.has(key)) out.push(`    ${key}: ${fmtNum(v)},`);
    else if (key === 'medsIncluded') out.push(`    ${key}: ${v ? 'true' : 'false'},`);
    else out.push(`    ${key}: ${pyStr(v)},`);
  }
  if (Array.isArray(row.places) && row.places.length) out.push(`    places: [${row.places.map(pyStrAscii).join(', ')}],`);
  if (row.citation && Object.keys(row.citation).length) out.push(`    citation: { url: ${pyStr(row.citation.url ?? '')}, quote: ${pyStr(row.citation.quote ?? '')} },`);
  out.push('  },');
  return out.join('\n');
}

/** merge_to_ts.py sort_key: (clinicId, serviceKey, low), a row without a numeric low last. Stable. */
export function sortRows(rows) {
  const lowNum = (r) => (typeof r.low === 'number' ? r.low : Infinity);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...rows].sort((a, b) => cmp(a.clinicId ?? '', b.clinicId ?? '') || cmp(a.serviceKey ?? '', b.serviceKey ?? '') || (lowNum(a) - lowNum(b) || 0));
}

/** The file's text for a store: its prefix, its rows sorted and rendered. */
export function renderStore(store) {
  return store.prefix + sortRows(store.rows).map(renderRow).join('\n') + '\n];\n';
}

/** Fields of a row merge_to_ts.py would not write back (they would be lost). */
export function unknownFields(row) {
  return Object.keys(row).filter((k) => !FIELD_ORDER.includes(k) && k !== 'places' && k !== 'citation');
}

/** The prefix with "// Rows: N" set and, once, the maintained-in-place line after it. */
export function updateHeader(prefix, rowCount, date) {
  if (!/^\/\/ Rows: \d+$/m.test(prefix)) throw new StoreFormatError('the header has no "// Rows: N" line');
  let p = prefix.replace(/^\/\/ Rows: \d+$/m, `// Rows: ${rowCount}`);
  if (!MAINTAINED_RE.test(p)) p = p.replace(/^(\/\/ Rows: \d+)$/m, `$1\n${maintainedLine(date)}`);
  return p;
}

// ---------------------------------------------------------------------------
// Stores of a repository, and the row of each fact
// ---------------------------------------------------------------------------

export const storeFiles = (root) => {
  const dir = path.join(root, 'src/data/pricing');
  return fs.readdirSync(dir).filter((f) => f.endsWith('-pricing.ts')).sort().map((f) => path.join(dir, f));
};

/** Every store of a repository, parsed: [{ file, rel, src, store, roundTrip }]. roundTrip:
 *  writing the parsed store back gives the same bytes. */
export function loadStores(root) {
  return storeFiles(root).map((file) => {
    const src = fs.readFileSync(file, 'utf8');
    let store = null;
    let problem = null;
    try {
      store = parseStore(src);
      const extra = store.rows.flatMap(unknownFields);
      if (extra.length) problem = `fields merge_to_ts.py does not write: ${[...new Set(extra)].join(', ')}`;
      else if (renderStore(store) !== src) problem = 'writing the parsed rows back does not give the same bytes';
    } catch (e) {
      if (!(e instanceof StoreFormatError) && !(e instanceof SyntaxError)) throw e;
      problem = e.message;
    }
    return { file, rel: path.relative(root, file), src, store, roundTrip: !problem, problem };
  });
}

/**
 * fact id -> { rel (store path), index (row in the parsed store) }, from the exporter's own
 * functions on the stores as they are now (clinicPriceFacts, and the ordinal exportAll gives
 * a second identical fact: clinic prices come first in its list, so their ids are the same).
 */
export function rowsByFactId(root, stores) {
  const facts = clinicPriceFacts(root);
  const used = new Set();
  for (const f of facts) {
    if (used.has(f.id)) {
      let n = 1;
      while (used.has(factId(f.id, 'copy', String(n)))) n++;
      f.id = factId(f.id, 'copy', String(n));
    }
    used.add(f.id);
  }
  const map = new Map();
  for (const s of stores) {
    const mine = facts.filter((f) => f.publishedIn === s.rel.split(path.sep).join('/'));
    if (mine.length !== s.store.rows.length) throw new StoreFormatError(`${s.rel}: the exporter reads ${mine.length} rows, the parser ${s.store.rows.length}`);
    mine.forEach((f, i) => {
      const r = s.store.rows[i];
      if (f.row.clinicId !== r.clinicId || f.row.display !== r.display || f.row.citation?.quote !== r.citation?.quote) {
        throw new StoreFormatError(`${s.rel} row ${i}: the exporter and the parser disagree`);
      }
      map.set(f.id, { rel: s.rel, index: i, fact: f });
    });
  }
  return map;
}

// ---------------------------------------------------------------------------
// Display text
// ---------------------------------------------------------------------------

const NUM_TOKEN = /\d[\d.,]*\d|\d/g;
const TAIL = /^\s?(?:-|–|—|to)\s?\d[\d.,]*\d?/;

/** A number written the way an old one was: its grouping (",") and its decimals. Null when
 *  the old one is written in a style this does not rewrite ("1.500" grouped with dots). */
function likeOld(n, oldTok) {
  if (/\d\.\d{3}(?!\d)/.test(oldTok) && !/,/.test(oldTok)) return null; // dot grouping
  if (/\d,\d{1,2}$/.test(oldTok)) return null; // decimal comma
  const dec = /\.(\d{1,2})$/.exec(oldTok);
  const places = dec ? dec[1].length : Number.isInteger(n) ? 0 : 2;
  if (!dec && !Number.isInteger(n) && Math.round(n * 100) / 100 !== n) return null;
  let [int, frac] = n.toFixed(places).split('.');
  const oldGrouped = /\d,\d{3}/.test(oldTok);
  const oldBig = parseNum(oldTok) >= 1000;
  if (oldGrouped || (!oldBig && n >= 1000)) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${int}.${frac}` : int;
}

/**
 * The display with its old number(s) replaced by the new one(s), or null when the display
 * does not hold exactly the old low (and high), and nothing else priced: then a person
 * rewrites it. A single price stays single, a range stays a range.
 */
export function rewriteDisplay(display, oldLow, oldHigh, newLow, newHigh) {
  const d = String(display || '');
  const oh = oldHigh ?? oldLow;
  const nh = newHigh ?? newLow;
  const oldRange = oh !== oldLow;
  if (oldRange !== (nh !== newLow)) return null;
  const amounts = extractAmounts(d);
  // the number tokens of the display that carry its amounts: [{ start, end, tok }]
  const toks = [];
  for (const a of amounts) {
    let seg = d.slice(a.index, a.index + a.raw.length);
    const tail = a.rangeEnd !== null && !/(?:-|–|—|to)\s?\d/.test(seg) ? TAIL.exec(d.slice(a.index + a.raw.length)) : null;
    if (tail) seg += tail[0];
    for (const m of seg.matchAll(NUM_TOKEN)) toks.push({ start: a.index + m.index, end: a.index + m.index + m[0].length, tok: m[0] });
  }
  const want = oldRange ? [oldLow, oh] : [oldLow];
  if (toks.length !== want.length || toks.some((t, i) => parseNum(t.tok) !== want[i])) return null;
  const vals = oldRange ? [newLow, nh] : [newLow];
  let out = d;
  for (let i = toks.length - 1; i >= 0; i--) {
    const s = likeOld(vals[i], toks[i].tok);
    if (s === null) return null;
    out = out.slice(0, toks[i].start) + s + out.slice(toks[i].end);
  }
  // the rewritten display must read as the new price, and nothing else
  const back = extractAmounts(out).flatMap((a) => [a.value, ...(a.rangeEnd !== null ? [a.rangeEnd] : [])]);
  if (back.length !== vals.length || back.some((v, i) => v !== vals[i])) return null;
  return out;
}
