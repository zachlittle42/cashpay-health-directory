// Verdict for one fact against one fetched page. Pure; tested.
import {
  wordsMatch, fragments, unstruck, norm, extractAmounts, amountsIn, extractNumbers, findAmount, sameAmount,
  itemTerms, termSet, FILLER, UNIT_WORDS, GENERIC,
} from './text.mjs';
import { READABLE, landedOnHome } from './fetcher.mjs';

export const LINK_KINDS = new Set(['dossier-source', 'guide-link']);
/** Kinds checked against several candidate pages (fact.sources), with one verdict for all. */
export const MULTI_SOURCE_KINDS = new Set(['guide-number']);
const DEAD = new Set(['not-found', 'dns-failure']);
/** A link is dead only after gone-class failures (404, 410, no such domain) on two runs at
 *  least this far apart; the first failure is failing-once. */
export const DEAD_AFTER_MS = 20 * 3600000;
const REACHABLE = new Set(['ok', 'not-modified', 'moved', 'needs-browser', 'unsupported-type']);

/** Has the address failed with a gone-class error on two runs at least DEAD_AFTER_MS apart?
 *  fetched: { class, failingSince (ms of the first failure of the current streak),
 *  checkedAt (ms of this result) }. */
export function goneConfirmed(fetched) {
  const { class: cls, failingSince, checkedAt } = fetched || {};
  return DEAD.has(cls) && failingSince != null && checkedAt != null && checkedAt - failingSince >= DEAD_AFTER_MS;
}

/**
 * Links (dossier sources, guide links):
 *   alive          the address was reachable and did not land on a site's home page
 *                  (pages that need a browser and PDFs count).
 *   moved-to-home  a deep link redirected to a site's home page ("/", "/en"): the page asked
 *                  for is gone, and the home page is no support. finalUrl: where it landed.
 *   failing-once   404, 410 or no such domain, but not yet on two runs 20 hours apart.
 *   dead           404, 410 or no such domain on two runs at least 20 hours apart.
 *   no-verdict     reason: the fetch class (timeouts, temporary DNS failures, 5xx, 429,
 *                  blocks, robots-unavailable, deferred never count toward dead).
 */
export function linkVerdict(fact, fetched) {
  const cls = fetched?.class || 'not-fetched';
  if (DEAD.has(cls)) {
    if (goneConfirmed(fetched)) return { verdict: 'dead', reason: cls, failingSince: new Date(fetched.failingSince).toISOString() };
    return { verdict: 'failing-once', reason: cls };
  }
  if (REACHABLE.has(cls)) {
    const to = fetched.finalUrl;
    if (to && landedOnHome(fetched.url || fact.url, to)) return { verdict: 'moved-to-home', reason: cls, finalUrl: to };
    return { verdict: 'alive', reason: cls };
  }
  return { verdict: 'no-verdict', reason: cls };
}

/** Verdicts that mean the fact is supported by its page as read today. */
export const SUPPORTED = new Set(['confirmed', 'value-found', 'alive']);

const round2 = (n) => Math.round(n * 100) / 100;

/** Currency amounts a ledger row's verbatim words hold: [{value, currency}]. Never plain
 *  numbers: a licence id, a status code or a phone number is not a price. */
export function fallbackAmounts(fact) {
  return extractAmounts(norm(unstruck(fact.words))).map((a) => ({ value: a.value, currency: a.currency }));
}

/**
 * The row's own price: [{value, currency}] from row.low / row.high in the row's currency
 * (row.currency, else the currency its display or quote is written in; a plain "$" is USD).
 * Other amounts in the quote (a curator's "~$4,050" conversion, a comparison price) are
 * context, not the price. A fact without a row (tests) uses the amounts of its words.
 */
export function ownAmounts(fact) {
  const row = fact.row;
  const quoteAmts = extractAmounts(norm(unstruck(fact.words)));
  if (row) {
    const disp = extractAmounts(norm(row.display));
    const currency = row.currency || disp[0]?.currency || quoteAmts[0]?.currency || 'USD';
    const vals = [...new Set([row.low, row.high].filter((v) => typeof v === 'number' && Number.isFinite(v)).map(round2))];
    if (vals.length) return vals.map((value) => ({ value, currency }));
    const d = disp.flatMap((a) => [a.value, ...(a.rangeEnd !== null ? [a.rangeEnd] : [])]);
    return [...new Set(d)].map((value) => ({ value, currency }));
  }
  const out = [];
  for (const a of quoteAmts) {
    out.push({ value: a.value, currency: a.currency });
    if (a.rangeEnd !== null) out.push({ value: a.rangeEnd, currency: a.currency });
  }
  if (!out.length) for (const vals of fact.amounts || []) for (const v of vals) out.push({ value: v, currency: fact.currency || 'USD' });
  return out;
}

/** Does a text carry the value (as a currency amount in the same currency, or as a plain
 *  number with clean edges)? For a quote, which a page carries word for word. */
function textCarries(text, own) {
  const t = norm(text);
  if (amountsIn(t).some((a) => sameAmount(own, a))) return true;
  return extractNumbers(t, 1).some((n) => n.value === own.value) && !amountsIn(t).some((a) => a.value === own.value);
}

/**
 * Words that tell the row's item apart, from the row's own fields: { core, all, named,
 * counts }. core: every word of the service label (its parentheses too: "(facial add-on)"
 * tells an add-on from the treatment; generic nouns too), else of the display text, else of
 * the quote, else of the service key (a category, the weakest); filler and unit words left
 * out. all / named: the distinguishing words of label, display and key / of label and
 * display. counts: item counts written in the core's field ("4 x DEXA", "3 sessions").
 */
export function itemTermsOf(fact) {
  const row = fact.row || {};
  const label = row.serviceLabel || '';
  const words = (t) => lineTerms(t);
  const full = itemTerms(label);
  const display = itemTerms(row.display || '');
  const key = itemTerms(String(row.serviceKey || '').replace(/[-_]+/g, ' '));
  const quote = itemTerms(unstruck(fact.words));
  // the words a line must hold: those of the first field that names the item, generic
  // nouns included ("HCG Therapy" is not "HCG Test")
  const src = full.size ? label : display.size ? row.display : quote.size ? unstruck(fact.words) : String(row.serviceKey || '').replace(/[-_]+/g, ' ');
  const core = words(src);
  // words in parentheses qualify the item: "(facial add-on)", "(Los Algodones)",
  // "(hyaluronidase)". A line that misses them may still confirm the exact price, never
  // propose a new one.
  let outside = words(String(src || '').replace(/\([^)]*\)/g, ' '));
  if (!outside.size) outside = core;
  return { core, outside, all: new Set([...full, ...display, ...key, ...core]), named: new Set([...full, ...display]), quote, counts: countsOf(src || '') };
}

/** Words of a text that a line naming the same item must hold: no filler or unit word. */
function lineTerms(t) {
  return new Set([...termSet(String(t || '').replace(/[$€£₩฿₺¥₡]\s?[\d.,]+/g, ' '))].filter((w) => !FILLER_S.has(w) && !UNIT_S.has(w)));
}
const FILLER_S = new Set([...FILLER].map(stemOf));
const UNIT_S = new Set([...UNIT_WORDS].map(stemOf));
function stemOf(w) { return w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w; }

const COUNTED = String.raw`scans?|sessions?|syringes?|vials?|units?|tests?|treatments?|visits?|areas?|injections?|shots?|dexa|rmr|consults?|months?|weeks?|teeth|tooth|crowns?|veneers?|implants?|arch(?:es)?`;
/** Counts of items a text states: "4 x DEXA Scans", "2 scans", "3 sessions", "2 Ultimate
 *  Blood Tests" give "4", "2", "3", "2". One is no count. */
export function countsOf(s) {
  const re = new RegExp(String.raw`(?<![\d.,$€£₩])(\d{1,2})\s?(?:x\s?)?(?:[\p{L}+-]+\s){0,3}(?:${COUNTED})\b`, 'giu');
  const out = new Set();
  for (const m of norm(s).matchAll(re)) if (m[1] !== '1') out.add(m[1]);
  return out;
}

const SALE_RE = /\b(sale|special|promo|promotion|discount|off|save|was|now|limited|deal|intro|introductory|first)\b/i;
const PACKAGE_RE = /\b(package|packages|pack|bundle|member|members|membership|subscription|series|plan)\b/i;
const UNIT_GROUPS = [
  ['month', /\b(month|months|monthly|mo)\b|\/\s?mo\b/i], ['quarter', /\b(quarter|quarters|quarterly|qtr)\b/i], ['year', /\b(year|years|yearly|yr|annual|annually)\b/i],
  ['week', /\b(week|weeks|weekly|wk)\b/i], ['day', /\b(day|days|daily)\b|\/\s?day\b/i], ['unit', /\b(unit|units)\b/i], ['syringe', /\b(syringe|syringes|ml)\b/i],
  ['vial', /\b(vial|vials)\b/i], ['session', /\b(session|sessions)\b/i], ['area', /\b(area|areas)\b/i],
  ['arch', /\b(arch|per arch|one arch|single arch)\b/i], ['full-mouth', /\b(full mouth|both arches|full arch(es)?|two arches)\b/i],
];
const unitsOf = (s) => new Set(UNIT_GROUPS.filter(([, re]) => re.test(s)).map(([k]) => k));

/** What a reader must look at before using a candidate line. */
function flagsFor(fact, unit, cands, own, layer, moved) {
  const flags = [];
  const row = fact.row || {};
  const rowText = [row.serviceLabel, row.serviceKey, row.display, row.unit, row.priceType].filter(Boolean).join(' ') || fact.words || '';
  if (unit.struck.length) flags.push('struck-price-beside');
  if (SALE_RE.test(unit.live) && !SALE_RE.test(rowText)) flags.push('sale-or-intro-wording');
  const lu = unitsOf(unit.live);
  const ru = unitsOf(rowText);
  if (lu.size && ![...lu].some((u) => ru.has(u))) flags.push('different-unit');
  else if (!lu.size && ru.size) flags.push('line-states-no-unit');
  if (PACKAGE_RE.test(unit.live) && !PACKAGE_RE.test(rowText)) flags.push('package-or-member-price');
  if (new Set(cands.map((a) => a.value)).size > 1) flags.push('several-prices');
  if (layer === 'structured-data') flags.push('structured-data');
  if (moved) flags.push('page-moved');
  return flags;
}

/** A line with letters other than unit and filler words names something; one without is
 *  only a price ("$500", "/mo membership" aside). */
const namesSomething = (line) => contentWords(line.terms).length > 0;
const contentWords = (set) => [...set].filter((w) => !FILLER_S.has(w) && !UNIT_S.has(w));

/** A line of running prose (a description, a policy sentence), not a price line. */
function isProse(t) {
  const n = (t.match(/[\p{L}\p{N}]+/gu) || []).length;
  return n >= 14 || (n >= 7 && /[.!?](\s|$)/.test(t));
}

/**
 * The lines of a layer that name the row's item: every core word outside parentheses,
 * whole words (full: the words in parentheses too); the same item counts; a price line, not prose; few other words (at most half as many as the core,
 * and at least 2), 220 characters at most. A name line with no price of its own is joined
 * with the next line when that line is only a price (card layouts). Each: { unit, extras }.
 */
export function itemLines(fact, lines) {
  const { core, outside, all, counts } = itemTermsOf(fact);
  if (!core.size) return [];
  const sameCounts = (t) => { const c = countsOf(t); return c.size === counts.size && [...c].every((x) => counts.has(x)); };
  const maxExtras = Math.max(2, Math.ceil(core.size / 2));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (![...outside].every((w) => L.terms.has(w))) continue;
    if (isProse(L.live)) continue;
    let unit = L;
    if (!L.amounts.length && lines[i + 1] && (lines[i + 1].amounts.length || lines[i + 1].struck.length) && !namesSomething(lines[i + 1])) {
      const n = lines[i + 1];
      unit = { i, raw: `${L.raw} | ${n.raw}`, live: `${L.live} | ${n.live}`, terms: new Set([...L.terms, ...n.terms]), amounts: n.amounts, struck: [...L.struck, ...n.struck] };
    }
    if (unit.live.length > 220) continue;
    if (!sameCounts(unit.live)) continue; // "4 x DEXA" is not one DEXA scan
    const extras = contentWords(unit.terms).filter((w) => !all.has(w) && !core.has(w)).length;
    if (extras > maxExtras) continue;
    out.push({ unit, extras, full: [...core].every((w) => unit.terms.has(w)) });
  }
  return out.sort((a, b) => b.full - a.full || a.extras - b.extras || a.unit.i - b.unit.i);
}

/**
 * The best item line of a layer, decided against the row's own amounts:
 *   { kind: 'own', unit }                       the best line carries the stored price
 *   { kind: 'candidate', unit, amounts, flags } it carries a different live price, same currency
 *   { kind: 'ambiguous', units }                equally good lines carry different prices
 *   { kind: 'struck', unit }                    the stored price is on the line, struck
 *   null                                        no line names the item with a price
 */
export function bestItemLine(fact, lines, own, layer, moved) {
  if (!own.length) return null;
  const cur = own[0];
  const all = itemLines(fact, lines)
    .map((c) => ({ ...c, cands: c.unit.amounts.filter((a) => sameAmount({ value: a.value, currency: cur.currency }, a)) }))
    .filter((c) => c.cands.length || c.unit.struck.length);
  const hasOwn = (c) => own.every((o) => c.unit.amounts.some((a) => sameAmount(o, a)));
  const full = all.filter((c) => c.full);
  // only a line with every word of the label may speak for a change
  if (!full.length) {
    const partial = all.find(hasOwn);
    return partial ? { kind: 'own', unit: partial.unit } : null;
  }
  const top = full.filter((c) => c.extras === full[0].extras);
  const withOwn = top.find(hasOwn);
  if (withOwn) return { kind: 'own', unit: withOwn.unit };
  // the stored price is still on the item's line, struck (a regular price beside a
  // promotion): not support, and not a change either
  const struck = top.find((c) => own.some((o) => c.unit.struck.some((a) => sameAmount(o, a))));
  if (struck) return { kind: 'struck', unit: struck.unit };
  const priced = top.filter((c) => c.cands.length);
  if (!priced.length) return null;
  const sets = new Set(priced.map((c) => [...new Set(c.cands.map((a) => a.value))].sort((x, y) => x - y).join(',')));
  if (sets.size > 1) return { kind: 'ambiguous', units: priced.map((c) => c.unit) };
  const best = priced[0];
  // a line that also carries part of the stored price is not a clean new price
  if (own.some((o) => best.unit.amounts.some((a) => sameAmount(o, a)))) return { kind: 'ambiguous', units: [best.unit] };
  return { kind: 'candidate', unit: best.unit, amounts: [...new Set(best.cands.map((a) => a.value))], flags: flagsFor(fact, best.unit, best.cands, own, layer, moved) };
}

/** Does the stored quote identify the item? It must name it: share a distinguishing word
 *  with the row's label or display text (a row that names its item in neither: hold any
 *  item word at all). A quote that is only an amount, with or without unit words, does not. */
export function quoteIdentifies(fact, text = unstruck(fact.words)) {
  const q = itemTerms(text);
  if (!q.size) return false;
  const { all, named } = itemTermsOf(fact);
  // a row with no label and a display of only an amount and units names its item nowhere
  // but in the quote (its service key is a category)
  if (!named.size) return true;
  return [...q].some((w) => all.has(w));
}

/**
 * fact: exported fact row. fetched: { class } from the fetcher. page: prepared page
 * (text.mjs preparePage) or null. Returns { verdict, match?, reason?, ... }.
 *
 * Links: see linkVerdict.
 * Clinic prices (their own price: row.low/high in the row's currency):
 *   confirmed        match exact | punctuation: the live text holds the stored quote, the
 *                    quote names the item, and it carries the row's price. match item-line:
 *                    the quote is only an amount (or a fragment of one), and one line of
 *                    the page carries the exact price together with the item's distinguishing
 *                    words from the row; that line is kept (itemLine) for a quote upgrade.
 *                    The only verdict that confirms.
 *   changed-candidate a line names the same item (whole words, high bar) and carries a live
 *                    price in the same currency that differs from the stored one. candidate:
 *                    { line, amounts, flags }. A candidate, never a fact: read it before use.
 *   needs-reading    reason item-lines-disagree: equally good item lines carry different
 *                    prices; reason stored-price-struck: the item's line still shows the
 *                    stored price, struck through (a regular price beside a promotion).
 *   number-present   the stored price is on the page, but not tied to the item by a quote or
 *                    an item line (no match: on or next to a line with a word of the item;
 *                    match elsewhere: only far from any word of the item, most likely
 *                    another item's price; match quote: the stored quote, which does not name the
 *                    item, is still there word for word; match item-line: the quote is gone
 *                    but the item's line still carries the price; match hidden: the quote
 *                    or the item's line is only in a hidden element; match structured-data:
 *                    only in embedded data).
 *   page-moved       the address lands on a different page that shows neither.
 *   number-gone      the stored price is not on the page and no line names the item.
 *   words-gone       the words are gone and hold no amount to look for.
 *   quote: 'item' (the quote names the item and carries its price), 'amount-only' (it names
 *   no item: only an amount, with or without unit words), or 'price-not-in-quote'.
 * Ledger rows (verbatim quotes): confirmed (exact | punctuation), number-present (every
 * currency amount of the quote is on the page; never plain numbers), page-moved,
 * words-gone, number-gone.
 * Guide numbers: see combineCandidates (this checks the one page given as primary).
 * no-verdict, with a reason: the fetch class, evidence-not-verbatim, nothing-to-check, or
 *   prices-not-in-html (set by settlePage).
 */
export function verdictFor(fact, fetched, page) {
  const cls = fetched?.class || 'not-fetched';
  if (LINK_KINDS.has(fact.kind)) return linkVerdict(fact, fetched);
  if (MULTI_SOURCE_KINDS.has(fact.kind)) {
    return combineCandidates(fact, [candidateCheck(fact, { url: fact.url, role: 'primary' }, fetched, page)]);
  }
  // ledger notes are not matched, and no number is guessed out of them
  if (fact.kind === 'guide-ledger' && !fact.verbatim) return { verdict: 'no-verdict', reason: 'evidence-not-verbatim' };
  if (!READABLE.has(cls) || !page) return { verdict: 'no-verdict', reason: cls };
  if (!fact.words) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  if (fact.kind === 'guide-ledger') return ledgerVerdict(fact, cls, page);
  return priceVerdict(fact, cls, page);
}

function ledgerVerdict(fact, cls, page) {
  const frags = (fact.quotes?.length ? fact.quotes : fragments(fact.words)).map(unstruck);
  const match = wordsMatch(fact.words, page, frags.filter((f) => norm(f).length >= 2));
  // a span that is only an amount confirms nothing by itself
  if (match && frags.some((f) => itemTerms(f).size)) return { verdict: 'confirmed', match };
  const amts = fallbackAmounts(fact);
  if (amts.length) {
    const where = amts.map((a) => findAmount(page, a));
    if (where.every((w) => w === 'text')) return { verdict: 'number-present' };
    if (where.every(Boolean)) return { verdict: 'number-present', match: 'structured-data' };
  }
  if (cls === 'moved') return { verdict: 'page-moved' };
  if (!amts.length) return { verdict: 'words-gone' };
  return { verdict: 'number-gone' };
}

function priceVerdict(fact, cls, page) {
  const own = ownAmounts(fact);
  const moved = cls === 'moved';
  const frags = fragments(unstruck(fact.words));
  // the quote confirms when it names the item and carries the row's price; for a quote
  // split at an omission, the span that carries the price must name the item itself
  const priced = frags.filter((f) => own.some((o) => textCarries(f, o)));
  const carriesOwn = own.length > 0 && own.every((o) => frags.some((f) => textCarries(f, o)));
  const identifies = frags.length > 1 ? priced.length > 0 && priced.every((f) => quoteIdentifies(fact, f)) : quoteIdentifies(fact);
  // 'item': the quote names the item and carries its price; otherwise it cannot tie the
  // price to the item by itself ('amount-only', or 'price-not-in-quote')
  const quote = !identifies ? 'amount-only' : carriesOwn ? 'item' : 'price-not-in-quote';
  if (quote === 'item') {
    const match = wordsMatch(fact.words, page, frags);
    if (match) return { verdict: 'confirmed', match, quote };
  }
  // the stored words (which do not name the item) are still on the page with the price
  const quoteOnPage = carriesOwn && !!wordsMatch(fact.words, page, frags);
  const best = bestItemLine(fact, page.lines, own, 'text', moved);
  if (best?.kind === 'own') {
    if (quote !== 'item') return { verdict: 'confirmed', match: 'item-line', quote, itemLine: best.unit.raw.slice(0, 300) };
    return { verdict: 'number-present', match: 'item-line', quote, nowReads: best.unit.raw.slice(0, 300) };
  }
  // a hidden panel (a tab, an accordion) that still lists the stored price never supports
  // it, but it is not a change either
  const H = page.hidden;
  const inHidden = (carriesOwn && !!wordsMatch(fact.words, H, frags)) || bestItemLine(fact, H.lines, own, 'hidden', moved)?.kind === 'own';
  if (inHidden) return { verdict: 'number-present', match: 'hidden', quote };
  if (best?.kind === 'candidate') return candidateVerdict(best, quote);
  if (best?.kind === 'ambiguous') return { verdict: 'needs-reading', reason: 'item-lines-disagree', quote, lines: best.units.map((u) => u.raw.slice(0, 300)), nowReads: best.units[0].raw.slice(0, 300) };
  if (best?.kind === 'struck') return { verdict: 'needs-reading', reason: 'stored-price-struck', quote, nowReads: best.unit.raw.slice(0, 300) };
  const where = own.length ? own.map((o) => findAmount(page, o)) : [];
  const data = bestItemLine(fact, page.data.lines, own, 'structured-data', moved);
  if (where.length && where.every((w) => w === 'text')) {
    // the price is on the page, but is it anywhere near the item? On a line far from any
    // word of the item it is most likely another item's price, and the item's own entry
    // in the page's data, at another price, outranks it
    if (nearItem(fact, page.lines, own)) return quoteOnPage ? { verdict: 'number-present', match: 'quote', quote } : { verdict: 'number-present', quote };
    if (data?.kind === 'candidate') return candidateVerdict(data, quote);
    return { verdict: 'number-present', match: 'elsewhere', quote };
  }
  if (data?.kind === 'own') return { verdict: 'number-present', match: 'structured-data', quote, nowReads: data.unit.raw.slice(0, 300) };
  if (data?.kind === 'candidate') return candidateVerdict(data, quote);
  if (where.length && where.every(Boolean)) return { verdict: 'number-present', match: 'structured-data', quote };
  if (moved) return { verdict: 'page-moved', quote };
  if (!own.length) return { verdict: 'words-gone', quote };
  return { verdict: 'number-gone', quote };
}

/** Is every stored amount on a line that holds, or sits next to a line that holds, a
 *  distinguishing word of the item? */
export function nearItem(fact, lines, own) {
  const { named, core } = itemTermsOf(fact);
  const words = [...(named.size ? named : core)];
  if (!words.length) return false;
  const names = (L) => !!L && words.some((w) => L.terms.has(w));
  return own.every((o) => lines.some((L, i) => L.amounts.some((a) => sameAmount(o, a)) && (names(L) || names(lines[i - 1]) || names(lines[i + 1]))));
}

function candidateVerdict(best, quote) {
  const line = best.unit.raw.slice(0, 300);
  return { verdict: 'changed-candidate', quote, nowReads: line, candidate: { line, amounts: best.amounts, flags: best.flags } };
}

/** The amount a guide number states: {value, currency} (a plain "$" means USD). The
 *  exported value was read in its sentence, so a multiplier after a range is applied. */
export function numberAmount(fact) {
  const v = fact.amounts?.[0]?.[0];
  if (typeof v === 'number') return { value: v, currency: fact.currency || extractAmounts(norm(fact.value))[0]?.currency || 'USD' };
  const a = fact.value ? extractAmounts(norm(fact.value))[0] : null;
  return a ? { value: a.value, currency: a.currency } : null;
}

/** One candidate page's answer for a multi-source fact (a guide number).
 *  source: { url, role }. Returns { url, role, read, found, layer?, reason? }. found: the
 *  page carries the exact amount in the same currency; layer 'text' (its visible text) or
 *  'structured-data' (only its embedded data). */
export function candidateCheck(fact, source, fetched, page) {
  const cls = fetched?.class || 'not-fetched';
  if (!READABLE.has(cls) || !page) return { url: source.url, role: source.role, read: false, found: false, reason: cls };
  const amt = numberAmount(fact);
  const layer = amt ? findAmount(page, amt) : null;
  if (layer) return { url: source.url, role: source.role, read: true, found: true, layer };
  const hidden = !!amt && page.hidden.amounts.some((a) => sameAmount(amt, a));
  return { url: source.url, role: source.role, read: true, found: false, ...(hidden ? { hidden: true } : {}) };
}

/**
 * Verdict of a guide number from the checks of its candidate pages (fact.sources: its own
 * sentence's links, role primary, then the rest of its paragraph, role alternative).
 *   value-found  a page that was read carries the amount. match: primary | alternative
 *                (visible text; a primary page is preferred), or structured-data (only in a
 *                page's embedded data); via: that page's address, role: its role.
 *   not-found    every candidate page was read and none carries it. Often a derived or
 *                converted figure: a number to check, not an error.
 *   no-verdict   no page that was read carries it and some could not be read (reason: their
 *                fetch class when they share one, else candidate-unread; not fetched in this
 *                run counts as unread), or a page carries it only in a hidden element
 *                (reason: only-in-hidden-text).
 */
export function combineCandidates(fact, checks) {
  const text = checks.filter((c) => c.found && c.layer !== 'structured-data');
  const hit = text.find((c) => c.role === 'primary') || text[0];
  if (hit) return { verdict: 'value-found', match: hit.role, via: hit.url };
  const data = checks.filter((c) => c.found);
  const dhit = data.find((c) => c.role === 'primary') || data[0];
  if (dhit) return { verdict: 'value-found', match: 'structured-data', role: dhit.role, via: dhit.url };
  if (!fact.amounts?.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  // only in a hidden element: not support, and not "on none of its pages" either
  const hid = checks.find((c) => c.hidden);
  if (hid) return { verdict: 'no-verdict', reason: 'only-in-hidden-text', via: hid.url };
  const unread = checks.filter((c) => !c.read);
  if (!checks.length) return { verdict: 'no-verdict', reason: 'not-fetched' };
  if (unread.length) {
    const classes = [...new Set(unread.map((c) => c.reason))];
    return { verdict: 'no-verdict', reason: classes.length === 1 ? classes[0] : 'candidate-unread', unread: unread.map((c) => c.url) };
  }
  return { verdict: 'not-found' };
}

/**
 * Second pass over all facts of one page. A page whose HTML carries no currency amount at
 * all, in its visible text or its embedded data, most likely draws its prices with scripts
 * (BodySpec, booking widgets): that is not evidence of a change. Those number-gone verdicts
 * become no-verdict/prices-not-in-html; a browser read decides. A page that shows any price
 * keeps its number-gone: a visible new price is a change to read, not a missing price.
 * items: [{ fact, v }] for one address; page: prepared page or null. Mutates and returns items.
 */
export function settlePage(items, page) {
  if (!page) return items;
  if (page.amounts.length || page.data.amounts.length) return items;
  for (const it of items) if (!LINK_KINDS.has(it.fact.kind) && it.v.verdict === 'number-gone') it.v = { ...it.v, verdict: 'no-verdict', reason: 'prices-not-in-html' };
  return items;
}
