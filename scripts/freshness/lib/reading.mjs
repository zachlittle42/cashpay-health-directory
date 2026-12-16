// The part around the reader (a model): what it is shown, and the checks on what it
// returns. See scripts/freshness/CORRECTIONS.md. No network, no model: a run's saved
// snapshots are read from the state directory, never written. Page text is data.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { SnapshotCache, textFromRaw } from './fetcher.mjs';
import {
  preparePage, wordsMatch, norm, extractAmounts, amountsIn, sameAmount, termList, termSet, itemTerms, UNIT_WORDS, STRUCK_OPEN, STRUCK_CLOSE,
} from './text.mjs';
import { ownAmounts, itemTermsOf } from './verify.mjs';

/** Verdicts of a fact that was read but not confirmed: these go to a reader. */
export const READ_VERDICTS = new Set(['number-present', 'number-gone', 'changed-candidate', 'needs-reading', 'page-moved']);
/** Verdicts the run confirmed in code (apply moves their date). */
export const CODE_CONFIRMED = new Set(['confirmed:exact', 'confirmed:punctuation', 'confirmed:item-line']);
export const OUTCOMES = ['current', 'changed', 'gone', 'unclear'];
export const ACTION_OF = { current: 'confirm', changed: 'change', gone: 'remove', unclear: 'none' };

/** A page whose reader view is at most this long goes in whole. */
export const WHOLE_PAGE_MAX = 14000;
/** Lines kept on each side of a line of interest when a page is cut to windows. */
export const WINDOW = 8;
/** Page lines (and data lines) of one pack, in characters, about. */
export const PACK_MAX = 45000;
/** Longest quote a reading may give. */
export const QUOTE_MAX = 300;

export const verdictKey = (v) => v.verdict + (v.match ? `:${v.match}` : '');

export function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** A run folder: { runId, verdicts (id -> verdict row), facts (id -> fact), queue (id -> change-queue row) }. */
export function loadRun(runDir) {
  const reportFile = path.join(runDir, 'report.json');
  const runId = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')).runId : path.basename(runDir);
  const verdicts = new Map(readJsonl(path.join(runDir, 'verdicts.jsonl')).map((v) => [v.id, v]));
  const facts = new Map(readJsonl(path.join(runDir, 'facts.jsonl')).map((f) => [f.id, f]));
  const queue = new Map(readJsonl(path.join(runDir, 'change-queue.jsonl')).map((q) => [q.factId, q]));
  if (!verdicts.size) throw new Error(`${runDir} has no verdicts.jsonl rows`);
  return { runId, verdicts, facts, queue };
}

/** Saved pages of a state directory (freshness.sqlite and snapshots/), opened read-only:
 *  the database as immutable (no lock, no journal), the snapshots only read. */
export function openSnapshots(stateDir) {
  const dbFile = path.join(stateDir, 'freshness.sqlite');
  const sources = new Map();
  if (fs.existsSync(dbFile)) {
    const db = new DatabaseSync(`${pathToFileURL(dbFile).href}?immutable=1`, { readOnly: true });
    for (const r of db.prepare('SELECT url, last_fetch, final_url, content_hash, content_type FROM sources').all()) sources.set(r.url, { ...r });
    db.close();
  }
  const snapDir = path.join(stateDir, 'snapshots');
  const cache = fs.existsSync(snapDir) ? new SnapshotCache(snapDir) : null;
  const texts = new Map();
  return {
    sources,
    /** The text the verifier read for a snapshot: the stored text, else rebuilt from the stored bytes. */
    text(hash, contentType = null) {
      if (!hash || !cache) return null;
      if (!texts.has(hash)) {
        let t = cache.text(hash);
        if (t == null) { const raw = cache.raw(hash); t = raw ? textFromRaw(raw, contentType) : null; }
        texts.set(hash, t);
      }
      return texts.get(hash);
    },
  };
}

/** The page a fact of a run was checked against: { url, finalUrl, fetchedAt, snapshot, text }. */
export function pageOf(run, snaps, factId) {
  const v = run.verdicts.get(factId);
  const q = run.queue.get(factId);
  const url = v?.url || q?.url;
  const src = snaps.sources.get(url) || {};
  const snapshot = q?.snapshot || src.content_hash || null;
  const finalUrl = q?.finalUrl || v?.finalUrl || src.final_url || url;
  const text = snapshot ? snaps.text(snapshot, src.content_type ?? null) : null;
  return { url, finalUrl, fetchedAt: src.last_fetch ? new Date(src.last_fetch).toISOString() : null, snapshot, text };
}

/** Clinic names the repository gives: `id: "c_…", name: "…"` in the clinic directories,
 *  `"c_…": { name: "…" }` in destination-clinics.ts. id -> name. */
export function clinicNames(root) {
  const names = new Map();
  const files = [];
  for (const d of ['src/data', 'src/data/pricing', 'src/lib']) {
    const dir = path.join(root, d);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (/\.tsx?$/.test(f)) files.push(path.join(dir, f));
  }
  const res = [/\bid:\s*["'](c_[0-9a-f]{10})["'],\s*name:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, /["'](c_[0-9a-f]{10})["']:\s*\{\s*name:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const re of res) for (const m of src.matchAll(re)) {
      if (names.has(m[1])) continue;
      const lit = m[2];
      names.set(m[1], lit[0] === '"' ? JSON.parse(lit) : lit.slice(1, -1).replace(/\\(.)/g, '$1'));
    }
  }
  return names;
}

/**
 * The reading list of a run: every clinic-price fact it read but did not confirm, grouped
 * by the page that was fetched. { runId, pages: [{ url, finalUrl, fetchedAt, snapshot,
 * page (prepared), facts: [{ fact, v }] }], missing: [{ factId, why }] }.
 */
export function buildReadingList(runDir, stateDir) {
  const run = loadRun(runDir);
  const snaps = openSnapshots(stateDir);
  const byUrl = new Map();
  const missing = [];
  for (const v of run.verdicts.values()) {
    if (v.kind !== 'clinic-price' || !READ_VERDICTS.has(v.verdict)) continue;
    const fact = run.facts.get(v.id);
    if (!fact?.row) { missing.push({ factId: v.id, why: 'not in the run\'s facts.jsonl' }); continue; }
    const p = pageOf(run, snaps, v.id);
    if (p.text == null) { missing.push({ factId: v.id, why: `no saved snapshot for ${p.url}` }); continue; }
    if (!byUrl.has(p.url)) byUrl.set(p.url, { ...p, page: preparePage(p.text), facts: [] });
    byUrl.get(p.url).facts.push({ fact, v });
  }
  const pages = [...byUrl.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  return { runId: run.runId, run, snaps, pages, missing };
}

// ---------------------------------------------------------------------------
// Reader view
// ---------------------------------------------------------------------------

/** Lines the verifier pointed at for a fact: its candidate, nowReads, lines, itemLine. */
function pointedLines(v) {
  return [v.candidate?.line, v.nowReads, v.itemLine, ...(v.lines || [])].filter((s) => typeof s === 'string' && s.trim());
}

/** Item words of a fact: the words of its label (else display) that tell items apart. */
export function itemWordsOf(fact) {
  const { named, core } = itemTermsOf(fact);
  return [...(named.size ? named : core)];
}

/** Does the line name the item: every item word of the fact on it? */
export function namesItem(L, words) {
  return words.length > 0 && words.every((w) => L.terms.has(w));
}

/** Indexes of the page lines a fact is about: lines holding item words of the fact beside a
 *  price, the stored amount (live or struck), or a line the verifier pointed at. Item words
 *  count on a line that holds two of them (the only one, for a one-word item) with a
 *  currency amount on it or within three lines (a card: name, a line of description,
 *  price): menus, headings and footers repeat an item's name with no price, and on a long
 *  page they would keep almost every line. When no line of the page names the item beside
 *  a price, every line that holds all its item words counts (a plan selector with no price,
 *  the item in prose), so the reader sees that the page still names it. */
export function linesOfInterest(page, fact, v) {
  const out = new Set();
  const words = itemWordsOf(fact);
  const need = Math.min(2, words.length);
  const priced = (i) => page.lines.slice(Math.max(0, i - 3), i + 4).some((L) => L.amounts.length || L.struck.length);
  const own = ownAmounts(fact);
  const pointed = pointedLines(v);
  let named = false;
  for (const L of page.lines) {
    if (need && words.filter((w) => L.terms.has(w)).length >= need && priced(L.i)) { out.add(L.i); named = true; }
    else if (own.some((o) => L.amounts.some((a) => sameAmount(o, a)) || L.struck.some((a) => sameAmount(o, a)))) out.add(L.i);
    else if (L.raw.length >= 6 && pointed.some((p) => p.includes(L.raw))) out.add(L.i);
  }
  if (!named) for (const L of page.lines) if (namesItem(L, words)) out.add(L.i);
  return out;
}

/** Lines of the page's embedded data whose amounts are not in its visible text. */
function dataOnlyLines(page) {
  return page.data.lines.filter((L) => L.amounts.some((a) => !page.amounts.some((b) => b.value === a.value && b.currency === a.currency)));
}

export const lineLabel = (L) => `L${L.i + 1}: ${L.raw}`;
export const dataLabel = (L) => `D${L.i + 1} (embedded data, not visible on the page): ${L.raw}`;

/**
 * The reader view of a page for its facts: { truncated, lines, dataLines, chars }. The
 * live visible text as numbered lines (struck text as ~~text~~, hidden text left out),
 * and amounts found only in embedded data apart. A view over WHOLE_PAGE_MAX characters is
 * cut to windows of WINDOW lines around each line of interest; omitted ranges are marked.
 */
export function readerView(page, items) {
  const all = page.lines.map(lineLabel);
  const data = dataOnlyLines(page);
  const dataAll = data.map(dataLabel);
  const size = (xs) => xs.reduce((n, s) => n + s.length + 1, 0);
  if (size(all) + size(dataAll) <= WHOLE_PAGE_MAX) return { truncated: false, lines: all, dataLines: dataAll, chars: size(all) + size(dataAll) };
  const hits = new Set();
  for (const { fact, v } of items) for (const i of linesOfInterest(page, fact, v)) hits.add(i);
  const keep = new Array(page.lines.length).fill(false);
  for (const i of hits) for (let j = Math.max(0, i - WINDOW); j <= Math.min(page.lines.length - 1, i + WINDOW); j++) keep[j] = true;
  const lines = [];
  let gapFrom = null;
  const closeGap = (to) => { if (gapFrom !== null) { lines.push(`… lines L${gapFrom + 1}–L${to + 1} omitted …`); gapFrom = null; } };
  for (let i = 0; i < page.lines.length; i++) {
    if (keep[i]) { closeGap(i - 1); lines.push(all[i]); } else if (gapFrom === null) gapFrom = i;
  }
  closeGap(page.lines.length - 1);
  // embedded data: only the lines with the stored amount or an item word
  const dataLines = data.filter((L) => items.some(({ fact }) => {
    const words = itemWordsOf(fact);
    return words.some((w) => L.terms.has(w)) || ownAmounts(fact).some((o) => L.amounts.some((a) => sameAmount(o, a)));
  })).map(dataLabel);
  return { truncated: true, lines, dataLines, chars: size(lines) + size(dataLines) };
}

/** What the verifier saw, in a sentence, for the reader's attention. */
export function hintFor(v, page) {
  const at = (s) => {
    const L = page?.lines.find((x) => x.raw.length >= 6 && s.includes(x.raw));
    return L ? ` (L${L.i + 1})` : '';
  };
  const key = verdictKey(v);
  const said = {
    'number-present': 'The stored price is on the page near a word of the item, but no line ties it to the item.',
    'number-present:elsewhere': 'The stored price is on the page only far from any word of the item: it may be another item\'s price.',
    'number-present:quote': 'The stored quote is still on the page, but it does not name the item.',
    'number-present:item-line': 'The stored quote is gone, but a line of the item still carries the stored price.',
    'number-present:hidden': 'The stored price or quote is only in hidden text, which these lines leave out.',
    'number-present:structured-data': 'The stored price is only in the page\'s embedded data (dataLines), not in its visible text.',
    'number-gone': 'The stored price is not on the page and no line names the item.',
    'changed-candidate': 'A line names the item at another price.',
    'needs-reading': 'A line close to the item carries another price, or several.',
    'page-moved': 'The address now lands on another page, which shows neither the stored price nor the item.',
  }[key] || `Verdict ${key}.`;
  const reason = {
    'page-states-no-price': 'The page says in words that it lists no price.',
    'moved-to-home': 'The address now lands on the site\'s home page.',
    'item-line-differs': 'A line with a longer or shorter name than the item carries another price.',
    'different-unit': 'The item\'s line states another unit than the row.',
    'several-prices': 'The item\'s line carries more prices than the row.',
    'stored-quote-still-on-page': 'The stored quote is still on the page, and the item\'s line shows another price.',
    'item-lines-disagree': 'Lines of the item carry different prices.',
    'stored-price-struck': 'The item\'s line shows the stored price struck through.',
  }[v.reason] || '';
  const line = v.candidate?.line || v.nowReads || v.lines?.[0] || v.itemLine;
  const flags = v.candidate?.flags?.length ? ` Flags: ${v.candidate.flags.join(', ')}.` : v.flags?.length ? ` Flags: ${v.flags.join(', ')}.` : '';
  return [said, reason, line ? `Verifier's line${at(line)}: "${line.length > 200 ? line.slice(0, 200) + '…' : line}".` : '', flags.trim()].filter(Boolean).join(' ');
}

/** One fact as the reader sees it. */
export function factEntry(fact, v, names, page) {
  const r = fact.row;
  return {
    factId: fact.id,
    clinicId: r.clinicId,
    ...(names.has(r.clinicId) ? { clinicName: names.get(r.clinicId) } : {}),
    serviceKey: r.serviceKey,
    serviceLabel: r.serviceLabel ?? null,
    display: r.display,
    low: r.low ?? null,
    high: r.high ?? null,
    unit: r.unit ?? null,
    currency: r.currency || ownAmounts(fact)[0]?.currency || 'USD',
    priceType: r.priceType,
    asOf: r.asOf ?? null,
    storedQuote: r.citation?.quote ?? null,
    verdict: verdictKey(v),
    reason: v.reason ?? null,
    hint: hintFor(v, page),
  };
}

/** Pages into packs of at most about PACK_MAX characters of lines; a page is never split
 *  (a page bigger than that is a pack of its own). views: [{ chars, ... }]. */
export function packPages(views, max = PACK_MAX) {
  const packs = [];
  let cur = [];
  let n = 0;
  for (const v of views) {
    if (cur.length && n + v.chars > max) { packs.push(cur); cur = []; n = 0; }
    cur.push(v);
    n += v.chars;
  }
  if (cur.length) packs.push(cur);
  return packs;
}

// ---------------------------------------------------------------------------
// Checks on a reading
// ---------------------------------------------------------------------------

const UNIT_S = new Set([...UNIT_WORDS].map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)));
const CURRENCY_WORDS = new Set(['usd', 'eur', 'gbp', 'mxn', 'cad', 'aud', 'cop', 'krw', 'thb', 'try', 'crc', 'won', 'baht', 'peso', 'euro', 'dollar']);

/** Words of a text that are not amounts or units (or currency names). */
export function plainWords(text) {
  let t = norm(text);
  for (const a of extractAmounts(t).sort((x, y) => y.index - x.index)) t = t.slice(0, a.index) + ' ' + t.slice(a.index + a.raw.length);
  t = t.replace(/(?<![\p{L}\d])\d[\d.,]*/gu, ' ');
  return termList(t).filter((w) => !UNIT_S.has(w) && !CURRENCY_WORDS.has(w));
}

/** Does a text carry the amount {value, currency} as a currency amount? */
export function carries(text, amt) {
  return amountsIn(text).some((a) => sameAmount(amt, a));
}

/** Text of a page with struck regions read as ordinary text (for telling a reader its quote is struck). */
function withStruck(text) {
  return String(text).replace(new RegExp(`[${STRUCK_OPEN}${STRUCK_CLOSE}]`, 'g'), '');
}

/**
 * Where a quote stands on a page: null when it is in the live visible text (contiguous, in
 * order, under the verifier's normalisation; it may span adjacent lines), else why not.
 * text: the page's stored text (for struck regions); page: preparePage(text).
 */
export function quotePlace(quote, page, text) {
  const q = String(quote || '');
  if (/~~/.test(q)) return 'the quote holds struck-through text (~~)';
  if (/(?:^|\s)[LD]\d+:/.test(q)) return 'the quote holds a line number prefix';
  if (wordsMatch(q, page, [q])) return null;
  if (text != null && wordsMatch(q, preparePage(withStruck(text)), [q])) return 'the quote is in struck-through text';
  if (wordsMatch(q, page.hidden, [q])) return 'the quote is only in hidden text';
  if (page.data.lines.some((L) => wordsMatch(q, { norm: L.norm, squash: L.norm.replace(/ /g, ''), bare: '' }, [q]))) return 'the quote is only in embedded data';
  return 'the quote is not on the page';
}

/** Common checks of a quote (C2 without the amount): null or why it fails. */
export function quoteProblem(quote, page, text) {
  if (typeof quote !== 'string' || !quote.trim()) return 'a quote is required';
  if (quote.length > QUOTE_MAX) return `the quote is longer than ${QUOTE_MAX} characters`;
  const where = quotePlace(quote, page, text);
  if (where) return where;
  if (plainWords(quote).length < 2) return 'the quote holds fewer than two words that are not amounts or units';
  return null;
}

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && /^\d+(?:\.\d+)?$/.test(x.trim()) ? Number(x) : null);

/**
 * Check one reading against the page it was read from. fact: the run's fact (row inside);
 * page: prepared page; text: its stored text. Returns { ok: true, item } or { ok: false, why }.
 */
export function checkReading(reading, fact, page, text) {
  const outcome = reading.outcome;
  if (!OUTCOMES.includes(outcome)) return { ok: false, why: `outcome must be one of ${OUTCOMES.join(', ')}` };
  const row = fact.row;
  const own = ownAmounts(fact);
  const currency = own[0]?.currency || row.currency || 'USD';
  const flags = [];
  const note = typeof reading.note === 'string' ? reading.note.slice(0, 500) : '';
  const item = (extra) => ({ ok: true, item: { factId: fact.id, action: ACTION_OF[outcome], quote: null, low: null, high: null, flags, note, ...extra } });
  const itemWordsMissing = (q) => {
    const label = itemTerms(row.serviceLabel || row.display || '');
    const qs = termSet(q);
    return label.size > 0 && ![...label].some((w) => qs.has(w));
  };

  if (outcome === 'unclear') return item({});

  if (outcome === 'gone') {
    if (wordsMatch(fact.words, page)) return { ok: false, why: 'the stored quote is still on the page word for word' };
    // a page that still names the item (a plan selector whose prices scripts draw, a
    // renamed card) may still sell it: removing the row is a person's call
    if (page.lines.some((L) => namesItem(L, itemWordsOf(fact)))) flags.push('item-still-named', 'needs-human');
    return item({});
  }

  const quote = reading.quote;
  const prob = quoteProblem(quote, page, text);
  if (prob) return { ok: false, why: prob };
  if (itemWordsMissing(quote)) flags.push('item-words-missing');

  if (outcome === 'current') {
    if (!own.length) return { ok: false, why: 'the row has no stored amount to confirm' };
    const lack = own.filter((o) => !carries(quote, o));
    if (lack.length) return { ok: false, why: `the quote does not hold the stored amount ${lack.map((o) => `${o.currency} ${o.value}`).join(' and ')}` };
    return item({ quote, low: row.low ?? null, high: row.high ?? null });
  }

  // changed
  const low = num(reading.low);
  const high = reading.high == null || reading.high === '' ? low : num(reading.high);
  if (low === null || high === null || low <= 0 || high < low) return { ok: false, why: 'a changed reading needs low (and high, at least low) as positive numbers' };
  const fresh = [...new Set([low, high])].map((value) => ({ value, currency }));
  const lack = fresh.filter((a) => !carries(quote, a));
  if (lack.length) return { ok: false, why: `the quote does not hold the new amount ${lack.map((a) => `${a.currency} ${a.value}`).join(' and ')}` };
  if (low === row.low && high === (row.high ?? row.low)) return { ok: false, why: 'the new price is the stored price' };
  // (a stored end that is also a new end, "$100–$150" becoming "$100–$180", does not count)
  if (own.filter((o) => !fresh.some((a) => a.value === o.value)).some((o) => carries(quote, o))) return { ok: false, why: 'the quote also holds the stored amount, not struck' };
  const oldLow = row.low ?? own[0]?.value;
  const oldHigh = row.high ?? oldLow;
  const far = (n, o) => typeof o === 'number' && o > 0 && (n < o / 4 || n > o * 4);
  if (far(low, oldLow) || far(high, oldHigh)) flags.push('needs-human');
  return item({ quote, low, high });
}
