// The part around the reader (a model): what it is shown, and the checks on what it
// returns. See scripts/freshness/CORRECTIONS.md. No network, no model: a run's saved
// snapshots are read from the state directory, never written. Page text is data.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { SnapshotCache, textFromRaw, landedOnHome } from './fetcher.mjs';
import {
  preparePage, wordsMatch, norm, bare, extractAmounts, extractNumbers, amountsIn, sameAmount, termList, termSet, FILLER, UNIT_WORDS, STRUCK_OPEN, STRUCK_CLOSE,
} from './text.mjs';
import { ownAmounts, itemTermsOf, rowUnits } from './verify.mjs';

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

/** Most adjacent lines (lines with live text) one quote may span. */
export const QUOTE_LINES = 3;

/** Whole words of a text under the verifier's normalisation (apostrophes dropped). */
const tokensOf = (s) => norm(s).replace(/'/g, '').match(/[\p{L}\p{N}]+/gu) || [];
const lineTokens = new WeakMap();
function tokensOfLine(L) {
  if (!lineTokens.has(L)) lineTokens.set(L, tokensOf(L.live));
  return lineTokens.get(L);
}
/** Does hay hold needle as a contiguous run? */
function holdsRun(hay, needle) {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let k = 0; k < needle.length; k++) if (hay[i + k] !== needle[k]) continue outer;
    return true;
  }
  return false;
}
const miniPage = (text) => { const n = norm(text); return { norm: n, squash: n.replace(/ /g, ''), bare: bare(text) }; };

/**
 * The places of a quote among the page's live lines: { windows: [{from, to}], within }.
 * A window is one to QUOTE_LINES adjacent lines whose live text holds the quote under the
 * verifier's match AND holds the quote's words whole and in order (so a quote begins and
 * ends on word edges: "tox $12" is not in "Detox $12"). Only the smallest windows are kept.
 * within: the verifier's match found the quote inside QUOTE_LINES lines at all.
 */
export function quoteWindows(quote, page) {
  const qt = tokensOf(quote);
  const found = [];
  let within = false;
  if (!qt.length) return { windows: found, within };
  const lines = page.lines;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].norm) continue;
    const startsWord = tokensOfLine(lines[i]).includes(qt[0]);
    if (!startsWord && !lines[i].norm.replace(/'/g, '').includes(qt[0])) continue;
    let n = 0;
    let text = '';
    for (let j = i; j < lines.length; j++) {
      text += (j > i ? '\n' : '') + lines[j].live;
      if (!lines[j].norm) continue;
      if (++n > QUOTE_LINES) break;
      if (!wordsMatch(quote, miniPage(text), [quote])) continue;
      within = true;
      if (startsWord && holdsRun(tokensOf(text), qt)) found.push({ from: i, to: j });
      break;
    }
  }
  return { windows: found.filter((w) => !found.some((o) => o !== w && o.from >= w.from && o.to <= w.to)), within };
}

/**
 * Check C2 of a quote, without the amount: { why } when it fails, else { touched }: every
 * page line the quote stands on (all its places).
 */
export function locateQuote(quote, page, text) {
  if (typeof quote !== 'string' || !quote.trim()) return { why: 'a quote is required' };
  if (quote.length > QUOTE_MAX) return { why: `the quote is longer than ${QUOTE_MAX} characters` };
  const where = quotePlace(quote, page, text);
  if (where) return { why: where };
  if (plainWords(quote).length < 2) return { why: 'the quote holds fewer than two words that are not amounts or units' };
  const { windows, within } = quoteWindows(quote, page);
  if (!windows.length) {
    return { why: within ? 'the quote does not begin and end on whole words of the page' : `the quote spans more than ${QUOTE_LINES} adjacent lines` };
  }
  const idx = new Set();
  for (const w of windows) for (let k = w.from; k <= w.to; k++) idx.add(k);
  return { touched: [...idx].sort((a, b) => a - b).map((k) => page.lines[k]) };
}

/** Common checks of a quote (C2 without the amount): null or why it fails. */
export function quoteProblem(quote, page, text) {
  return locateQuote(quote, page, text).why || null;
}

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && /^\d+(?:\.\d+)?$/.test(x.trim()) ? Number(x) : null);

// What the lines a quote stands on say about the kind of price. A reading on such a line is
// a person's call unless the row is that kind of price.
const FROM_BEFORE = /(?:^|[^\p{L}])(?:from|starting|starts?|as low as|desde|a partir de)(?:[^\p{L}\p{N}]+(?:at|just|only|of|price|prices))*[^\p{L}\p{N}]*$/u;
const MEMBER_RE = /\b(?:members?|membership|vip|subscribers?|subscription)\b/i;
const INTRO_RE = /\b(?:first[- ]?(?:time|visit|session|treatment|appointment|month)|1st (?:visit|time|session|month)|new (?:patients?|clients?|customers?)|intro(?:ductory)?|trial)\b/i;
const SALE_RE = /\b(?:sale|specials?|promo(?:tion|tional)?|limited[- ]time|holiday|discount(?:ed)?|black friday|clearance)\b|\d\s?% off\b/i;

const UNIT_ALIAS = {
  mo: 'month', mos: 'month', mth: 'month', monthly: 'month', wk: 'week', weekly: 'week', yr: 'year', yearly: 'year', annually: 'year',
  annual: 'year', hr: 'hour', qtr: 'quarter', quarterly: 'quarter', daily: 'day', min: 'minute', mins: 'minute', tx: 'treatment',
};
const unitKey = (w) => {
  let s = String(w).toLowerCase();
  if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  return UNIT_ALIAS[s] || s;
};
const STATED_UNIT = /(?:\b(?:per|each|every)\s+|\d\s*(?:[a-z]{3}\s*)?\/\s*)([\p{L}][\p{L}-]*)/giu;
const UNIT_AFTER = /^\s*(?:[a-z]{3}\s+)?(?:a\s+|an\s+)?(monthly|weekly|yearly|annually|daily|quarterly|months?|weeks?|years?|days?|units?|syringes?|vials?|sessions?|doses?|areas?)\b/i;

/** Units a text states for its prices: the word after "per", "each", "every" or "$12/",
 *  and a unit word right after an amount ("$199 monthly"). Unit keys. */
export function statedUnits(text) {
  const t = norm(text);
  const out = new Set();
  for (const m of t.matchAll(STATED_UNIT)) {
    const w = m[1].split('-')[0];
    if (!FILLER.has(w)) out.add(unitKey(w));
  }
  for (const a of extractAmounts(t)) {
    const m = UNIT_AFTER.exec(t.slice(a.index + a.raw.length, a.index + a.raw.length + 24));
    if (m) out.add(unitKey(m[1]));
  }
  return out;
}

/** Units the row may be priced per: its unit field, the words after "per" or "/" in its
 *  label, display and stored quote (the verifier's rowUnits), and its item words. */
function rowUnitKeys(fact) {
  const out = new Set([...rowUnits(fact)].map(unitKey));
  for (const w of termList(fact.row?.unit || '')) out.add(unitKey(w));
  for (const w of itemTermsOf(fact).all) out.add(unitKey(w));
  return out;
}

/** Do the two ends of a range stand together in a text, as one range ("$450 to $800",
 *  "$11,000-13,000"), not as prices of two items? */
function rangeTogether(text, lo, hi, currency) {
  const t = norm(text);
  const as = extractAmounts(t);
  const is = (a, v) => sameAmount({ value: v, currency }, a);
  if (as.some((a) => is(a, lo) && a.rangeEnd === hi)) return true;
  for (let k = 0; k + 1 < as.length; k++) {
    const between = t.slice(as[k].index + as[k].raw.length, as[k + 1].index);
    if (is(as[k], lo) && is(as[k + 1], hi) && /^\s*(?:[a-z]{3}\s*)?(?:-|to|up to|a|hasta|and)\s*$/i.test(between)) return true;
  }
  return false;
}

/** Does a line hold one of the amounts, live or struck? */
function holdsAmount(lines, own) {
  return lines.some((L) => own.some((o) => L.amounts.some((a) => sameAmount(o, a)) || (L.struck || []).some((a) => sameAmount(o, a))));
}

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

/**
 * Check one reading against the page it was read from. fact: the run's fact (row inside);
 * page: prepared page; text: its stored text; ctx: { v (the run's verdict), url, finalUrl }.
 * Returns { ok: true, item } or { ok: false, why }. Anything code cannot settle is kept and
 * flagged needs-human: apply leaves such a row as it is and lists it for a person.
 */
export function checkReading(reading, fact, page, text, ctx = {}) {
  const outcome = reading.outcome;
  if (!OUTCOMES.includes(outcome)) return { ok: false, why: `outcome must be one of ${OUTCOMES.join(', ')}` };
  const row = fact.row;
  const own = ownAmounts(fact);
  const currency = own[0]?.currency || row.currency || 'USD';
  const words = itemWordsOf(fact);
  const flags = [];
  const flag = (...fs) => { for (const f of [...fs, 'needs-human']) if (!flags.includes(f)) flags.push(f); };
  const note = typeof reading.note === 'string' ? reading.note.slice(0, 500) : '';
  const item = (extra) => ({
    ok: true,
    item: { factId: fact.id, action: ACTION_OF[outcome], quote: null, low: null, high: null, flags: [...flags.filter((f) => f !== 'needs-human'), ...(flags.includes('needs-human') ? ['needs-human'] : [])], note, ...extra },
  });
  const v = ctx.v || {};
  const moved = v.verdict === 'page-moved';

  if (outcome === 'unclear') return item({});

  if (outcome === 'gone') {
    if (wordsMatch(fact.words, page)) return { ok: false, why: 'the stored quote is still on the page word for word' };
    // a page that still names the item (a plan selector whose prices scripts draw, a
    // renamed card) may still sell it: removing the row is a person's call
    if (page.lines.some((L) => namesItem(L, words))) flag('item-still-named');
    // the stored price still on the page: in its visible lines (struck or not, anywhere: a
    // card can name its item in a picture, or far above its price), in hidden text beside a
    // word of the item (a closed tab, a menu) or in the page's embedded data
    if (own.length && holdsAmount(page.lines, own)) flag('stored-price-on-page');
    if (verdictKey(v) === 'number-present:hidden' || wordsMatch(fact.words, page.hidden) || (own.length && holdsAmount(page.hidden.lines, own) && (!words.length || page.hidden.lines.some((L) => words.some((w) => L.terms.has(w)))))) flag('stored-price-hidden');
    if (own.length && page.data.lines.some((L) => L.amounts.some((a) => own.some((o) => sameAmount(o, a))) && (!words.length || words.some((w) => L.terms.has(w))))) flag('stored-price-in-data');
    // the address landed elsewhere: the item has likely only moved to another page
    if (moved) flag('page-moved');
    return item({});
  }

  const quote = reading.quote;
  const at = locateQuote(quote, page, text);
  if (at.why) return { ok: false, why: at.why };
  const touched = at.touched;
  const lineText = touched.map((L) => L.live).join('\n');

  // the quote must name the item: two of its item words (its only one, for a one-word item)
  const qTerms = termSet(quote);
  const need = Math.min(2, words.length);
  if (!need || words.filter((w) => qTerms.has(w)).length < need) flag('item-words-missing');

  // a struck price on a line the quote stands on: a sale beside a struck regular price
  if (touched.some((L) => L.struck.length)) flag('struck-price');
  const first = touched[0].i;
  const last = touched[touched.length - 1].i;
  if (page.lines.slice(Math.max(0, first - 1), last + 2).some((L) => L.struck.some((a) => own.some((o) => sameAmount(o, a))))) flag('stored-price-struck');

  // the kind of price the lines speak of, against the row's kind
  const rowText = [row.serviceLabel, row.display, row.serviceKey].filter(Boolean).join(' ');
  const t = norm(lineText);
  if (row.priceType !== 'floor' && !FROM_BEFORE.test(norm(row.display || '')) && extractAmounts(t).some((a) => FROM_BEFORE.test(t.slice(Math.max(0, a.index - 40), a.index)))) flag('from-price');
  if (MEMBER_RE.test(lineText) && row.priceType !== 'member' && !MEMBER_RE.test(rowText)) flag('member-price');
  if (INTRO_RE.test(lineText) && row.priceType !== 'intro' && !INTRO_RE.test(rowText)) flag('intro-price');
  if (SALE_RE.test(lineText) && row.priceType !== 'intro' && !SALE_RE.test(rowText)) flag('sale-price');
  const units = rowUnitKeys(fact);
  const other = [...statedUnits(lineText)].filter((u) => !units.has(u));
  if (other.length) flag('different-unit');

  // a page that moved to another host or to the home page: the new address is a person's call
  if (moved) {
    const from = ctx.url || row.citation?.url;
    const to = ctx.finalUrl;
    if (to && hostOf(from) !== hostOf(to)) flag('moved-off-site');
    else if (to && (v.reason === 'moved-to-home' || landedOnHome(from, to))) flag('moved-to-home');
  }

  const amountsOfQuote = amountsIn(quote);
  if (outcome === 'current') {
    if (!own.length) return { ok: false, why: 'the row has no stored amount to confirm' };
    const lack = own.filter((o) => !carries(quote, o));
    if (lack.length) return { ok: false, why: `the quote does not hold the stored amount ${lack.map((o) => `${o.currency} ${o.value}`).join(' and ')}` };
    if (amountsOfQuote.some((a) => !own.some((o) => sameAmount(o, a)))) flag('several-prices');
    if (own.length === 2 && !rangeTogether(quote, own[0].value, own[1].value, currency)) flag('range-ends-apart');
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
  const oldOnly = own.filter((o) => !fresh.some((a) => a.value === o.value));
  if (oldOnly.some((o) => carries(quote, o))) return { ok: false, why: 'the quote also holds the stored amount, not struck' };
  // the stored amount written as a plain number ("$500 (was 450)")
  const plain = extractNumbers(norm(quote), 1);
  if (oldOnly.some((o) => plain.some((p) => p.value === o.value))) return { ok: false, why: 'the quote also holds the stored amount as a plain number' };
  if (amountsOfQuote.some((a) => !fresh.some((f) => sameAmount(f, a)))) flag('several-prices');
  if (fresh.length === 2 && !rangeTogether(quote, low, high, currency)) flag('range-ends-apart');
  const oldLow = row.low ?? own[0]?.value;
  const oldHigh = row.high ?? oldLow;
  const far = (n, o) => typeof o === 'number' && o > 0 && (n < o / 4 || n > o * 4);
  if (far(low, oldLow) || far(high, oldHigh)) flag();
  return item({ quote, low, high });
}
