// The price stores (src/data/pricing/*-pricing.ts) as rows: a parser for the format
// scripts/ingest/pricing/merge_to_ts.py writes, and the checks around writing a store with
// that script (the only writer: its normalize() step files memberships and member rates).
// Plain code; tested by tests/freshness-corrections.test.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clinicPriceFacts, factId } from './export.mjs';
import { extractAmounts, parseNum } from './text.mjs';

/** merge_to_ts.py FIELD_ORDER: scalar fields, in the order they are written. */
export const FIELD_ORDER = ['clinicId', 'serviceKey', 'serviceLabel', 'display', 'low', 'high', 'unit', 'currency', 'priceType',
  'medsIncluded', 'source', 'confidence', 'asOf'];
const NUMBER_FIELDS = new Set(['low', 'high', 'confidence']);

/** The repository's store writer. */
export const MERGE_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../ingest/pricing/merge_to_ts.py');

export class StoreFormatError extends Error {
  constructor(msg) { super(msg); this.name = 'StoreFormatError'; }
}

// ---------------------------------------------------------------------------
// Number format (a check: can merge_to_ts.py write a new price exactly?)
// ---------------------------------------------------------------------------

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
// Parse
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

/** A store file: { prefix (header through the "export const … = [" line), exportName,
 *  batchId (the header's "// Batch:"), rows }. */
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
  const batchId = /^\/\/ Batch: (.+)$/m.exec(prefix)?.[1] ?? null;
  return { prefix, exportName, batchId, rows };
}

/** Fields of a row merge_to_ts.py would not write back (they would be lost). */
export function unknownFields(row) {
  return Object.keys(row).filter((k) => !FIELD_ORDER.includes(k) && k !== 'places' && k !== 'citation');
}

// ---------------------------------------------------------------------------
// Writing a store: merge_to_ts.py, and the checks around it
// ---------------------------------------------------------------------------

/**
 * Write rows as a store with merge_to_ts.py: python3 <script> <rows.json> --out <out>
 * --export-name <exportName> --batch-id <batchId>. Its normalize() step runs on every row.
 * Returns the text written to out. A failure of the script is a StoreFormatError.
 */
export function mergeToTs(rows, { out, exportName, batchId, script = MERGE_SCRIPT }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-to-ts-'));
  try {
    const json = path.join(dir, 'rows.json');
    fs.writeFileSync(json, JSON.stringify(rows));
    try {
      execFileSync('python3', [script, json, '--out', out, '--export-name', exportName, '--batch-id', batchId], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      throw new StoreFormatError(`merge_to_ts.py failed for ${out}: ${String(e.stderr || e.message).trim().split('\n').pop()}`);
    }
    return fs.readFileSync(out, 'utf8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const AS_OF_LINE = /^\/\/ As of: (.*)$/m;

/**
 * Does merge_to_ts.py, given a parsed store's rows unchanged, write the file it came from?
 * { same, note }. The only difference allowed is the header's "// As of:" line when the
 * script stamped today's date there (it does only when no row has an asOf).
 */
export function reproduces(s, { script = MERGE_SCRIPT, today = new Date().toISOString().slice(0, 10) } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-to-ts-out-'));
  try {
    const text = mergeToTs(s.store.rows, { out: path.join(dir, path.basename(s.file)), exportName: s.store.exportName, batchId: s.store.batchId, script });
    if (text === s.src) return { same: true, note: 'byte for byte' };
    const stamped = AS_OF_LINE.exec(text)?.[1];
    if (stamped === today && text.replace(AS_OF_LINE, '') === s.src.replace(AS_OF_LINE, '')) return { same: true, note: `the same but for the "As of" line, which merge_to_ts.py stamped with today's date (${today})` };
    const a = s.src.split('\n');
    const b = text.split('\n');
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return { same: false, note: `merge_to_ts.py writes another file from its unchanged rows (first difference at line ${i + 1}: ${JSON.stringify((a[i] ?? '').slice(0, 80))} against ${JSON.stringify((b[i] ?? '').slice(0, 80))})` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A row as one comparable string: the fields merge_to_ts.py writes, in its order. */
export function rowKey(row, skip = []) {
  const o = {};
  for (const k of FIELD_ORDER) if (row[k] != null && !skip.includes(k)) o[k] = row[k];
  if (Array.isArray(row.places) && row.places.length) o.places = row.places;
  if (row.citation && Object.keys(row.citation).length) o.citation = { url: row.citation.url ?? '', quote: row.citation.quote ?? '' };
  return JSON.stringify(o);
}

const RECURRING_UNITS = new Set(['month', 'quarter', 'year']);
const REFILED = ['serviceKey', 'unit', 'priceType'];

/** Is `after` what merge_to_ts.py normalize() makes of `before`: a dexa-scan standard
 *  row filed as a membership (serviceKey and a recurring unit), or a rate filed as a member
 *  price (priceType)? Nothing else may differ. */
export function refiledByNormalize(before, after) {
  if (rowKey(before, REFILED) !== rowKey(after, REFILED)) return false;
  const membership = before.serviceKey === 'dexa-scan' && before.priceType === 'standard'
    && after.serviceKey === 'membership' && RECURRING_UNITS.has(after.unit) && after.priceType === before.priceType;
  const member = ['standard', 'per-unit'].includes(before.priceType) && after.priceType === 'member'
    && after.serviceKey === before.serviceKey && after.unit === before.unit;
  return membership || member;
}

/**
 * Compare a store as written with the rows it was asked to hold: { unexpected: [why],
 * refiled: [{ before, after }] }. A written row equal to a planned row is expected; one that
 * normalize() re-filed from a planned row is listed in refiled; anything else, and any row
 * count or header change other than "// Rows:" and "// As of:", is unexpected.
 */
export function compareToPlan(planRows, written, originalPrefix) {
  const unexpected = [];
  const refiled = [];
  const strip = (p) => p.replace(/^\/\/ (?:Rows|As of): .*$/gm, '');
  if (strip(written.prefix) !== strip(originalPrefix)) unexpected.push('the header changed beyond its "Rows" and "As of" lines');
  const rowsLine = /^\/\/ Rows: (\d+)$/m.exec(written.prefix);
  if (!rowsLine || Number(rowsLine[1]) !== planRows.length) unexpected.push(`the header's row count is ${rowsLine?.[1] ?? 'missing'}, not ${planRows.length}`);
  if (written.rows.length !== planRows.length) unexpected.push(`${written.rows.length} rows written, ${planRows.length} planned`);
  const open = new Map();
  for (const r of planRows) {
    const k = rowKey(r);
    if (!open.has(k)) open.set(k, []);
    open.get(k).push(r);
  }
  const left = [];
  for (const w of written.rows) {
    const k = rowKey(w);
    if (open.get(k)?.length) open.get(k).pop(); else left.push(w);
  }
  const pending = [...open.values()].flat();
  for (const w of left) {
    const i = pending.findIndex((p) => refiledByNormalize(p, w));
    if (i >= 0) refiled.push({ before: pending.splice(i, 1)[0], after: w });
    else unexpected.push(`a row the plan did not ask for: ${w.clinicId} ${w.serviceKey} ${w.display}`);
  }
  for (const p of pending) unexpected.push(`a planned row is missing: ${p.clinicId} ${p.serviceKey} ${p.display}`);
  return { unexpected: [...new Set(unexpected)], refiled };
}

// ---------------------------------------------------------------------------
// Stores of a repository, and the row of each fact
// ---------------------------------------------------------------------------

export const storeFiles = (root) => {
  const dir = path.join(root, 'src/data/pricing');
  return fs.readdirSync(dir).filter((f) => f.endsWith('-pricing.ts')).sort().map((f) => path.join(dir, f));
};

/** Every store of a repository, parsed: [{ file, rel, src, store, parsed, problem }].
 *  parsed: the file reads as rows, every field one merge_to_ts.py writes, with a batch id.
 *  Whether merge_to_ts.py reproduces it is reproduces()'s question. */
export function loadStores(root) {
  return storeFiles(root).map((file) => {
    const src = fs.readFileSync(file, 'utf8');
    let store = null;
    let problem = null;
    try {
      store = parseStore(src);
      const extra = store.rows.flatMap(unknownFields);
      if (extra.length) problem = `fields merge_to_ts.py does not write: ${[...new Set(extra)].join(', ')}`;
      else if (!store.batchId) problem = 'the header has no "// Batch:" line';
    } catch (e) {
      if (!(e instanceof StoreFormatError) && !(e instanceof SyntaxError)) throw e;
      problem = e.message;
    }
    return { file, rel: path.relative(root, file), src, store, parsed: !problem, problem };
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
export function likeOld(n, oldTok) {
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
