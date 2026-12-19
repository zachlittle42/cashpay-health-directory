// Verdict for one fact against one fetched page. Pure; tested.
import {
  wordsMatch, fragments, unstruck, norm, squash, bare, extractAmounts, amountsIn, extractNumbers, findAmount, sameAmount,
  itemTerms, termSet, termList, FILLER, UNIT_WORDS, GENERIC,
} from './text.mjs';
import { READABLE, landedOnHome } from './fetcher.mjs';

export const LINK_KINDS = new Set(['dossier-source', 'guide-link', 'provider-link']);
/** Kinds checked against several candidate pages (fact.sources), with one verdict for all. */
export const MULTI_SOURCE_KINDS = new Set(['guide-number', 'provider-number']);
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
 *   moved-off-site the address redirected to another registrable domain (a domain sold or
 *                  parked, a clinic bought): no support until someone reads where it lands.
 *                  Redirects from resolvers (doi.org, link shorteners) are expected.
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
    if (to && movedOffSite(fetched.url || fact.url, to)) return { verdict: 'moved-off-site', reason: cls, finalUrl: to };
    return { verdict: 'alive', reason: cls };
  }
  return { verdict: 'no-verdict', reason: cls };
}

// two-part public suffixes, enough for the sites the directory cites
const SUFFIX2 = /\.(?:co|com|org|net|gov|ac|edu|or|ne|go|gob)\.[a-z]{2}$/;
/** The registrable domain of a host: "www.nhs.uk" is "nhs.uk", "a.b.co.kr" is "b.co.kr". */
export function siteOf(host) {
  const h = String(host).toLowerCase().replace(/\.$/, '');
  const parts = h.split('.');
  return parts.slice(SUFFIX2.test(h) ? -3 : -2).join('.');
}
/** Hosts whose whole purpose is to hand a reader on to the publisher's page. */
const RESOLVERS = new Set(['doi.org', 'dx.doi.org', 'hdl.handle.net', 'purl.org', 'bit.ly', 'ow.ly', 't.co', 'tinyurl.com', 'goo.gl', 'linkedin.com', 'lnkd.in']);
/** Did the address redirect to another site (a domain sold, a clinic bought, a page now
 *  served by a parked-domain or link-shortener host)? Resolvers (doi.org and the like) move
 *  off their own site by design. */
export function movedOffSite(from, to) {
  try {
    const a = new URL(from).hostname, b = new URL(to).hostname;
    if (RESOLVERS.has(siteOf(a))) return false;
    return siteOf(a) !== siteOf(b);
  } catch { return false; }
}

/** Did the address redirect to a site's home page (see landedOnHome)? */
export function movedHome(fact, fetched) {
  return fetched?.class === 'moved' && !!fetched.finalUrl && landedOnHome(fetched.url || fact.url, fetched.finalUrl);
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
 * Words that tell the row's item apart, from the row's own fields: { core, outside, all,
 * named, units, counts }. core: every word of the service label (its parentheses too:
 * "(facial add-on)" tells an add-on from the treatment; generic nouns too), else of the
 * display text, else of the quote, else of the service key (a category, the weakest);
 * filler and unit words left out. outside: the core words outside parentheses. all /
 * named: the distinguishing words of label, display and key / of label and display.
 * units: what the row is priced per ("per crown", "/arch", its unit field). counts: item
 * counts written in the core's field ("4 x DEXA", "3 sessions", "1 syringe").
 */
export function itemTermsOf(fact) {
  const row = fact.row || {};
  const label = row.serviceLabel || '';
  const full = itemTerms(label);
  const display = itemTerms(row.display || '');
  const key = itemTerms(String(row.serviceKey || '').replace(/[-_]+/g, ' '));
  const quote = itemTerms(unstruck(fact.words));
  // the words a line must hold: those of the first field that names the item, generic
  // nouns included ("HCG Therapy" is not "HCG Test")
  const src = full.size ? label : display.size ? row.display : quote.size ? unstruck(fact.words) : String(row.serviceKey || '').replace(/[-_]+/g, ' ');
  // a display names what its price counts ("$255/scan"), not the item: those words go
  const per = !full.size && display.size ? perWords(row.display) : new Set();
  const terms = (t) => new Set([...lineTerms(t)].filter((w) => !per.has(w)));
  const core = terms(src);
  // words in parentheses qualify the item: "(facial add-on)", "(Los Algodones)",
  // "(hyaluronidase)". A line that misses them may still confirm the exact price, never
  // propose a new one.
  // words that name no item ("member", "first", "intro") are not needed either: "Gold" over
  // "$249/mo" is the "Gold Membership" card
  let outside = terms(String(src || '').replace(/\([^)]*\)/g, ' '));
  const named = [...outside].filter((w) => !NOT_ITEM.has(w));
  if (named.length) outside = new Set(named);
  if (!outside.size) outside = core;
  return { core, outside, all: new Set([...full, ...display, ...key, ...core]), named: new Set([...full, ...display]), quote, units: rowUnits(fact), counts: countsOf(src || '') };
}

/** Words of a text that a line naming the same item must hold: no filler or unit word. */
function lineTerms(t) {
  return new Set([...termSet(String(t || '').replace(/[$€£₩฿₺¥₡]\s?[\d.,]+/g, ' '))].filter((w) => !FILLER_S.has(w) && !UNIT_S.has(w)));
}
const FILLER_S = new Set([...FILLER].map(stemOf));
const UNIT_S = new Set([...UNIT_WORDS].map(stemOf));
function stemOf(w) { return w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w; }

/** Words a row is priced per: the word after "per", "/", "each" or "every" in its label,
 *  display or quote ("$450 USD per Crown", "$12,800/arch", "Per Thread", "/SIDE"), and its
 *  unit field. In a quote they say what the price counts, not which item it is. */
const PER_RE = /(?:\b(?:per|each|every)\s+|\d\s*(?:[a-z]{3}\s*)?\/\s*)([\p{L}][\p{L}-]*)/giu;
function perWords(t) {
  const out = new Set();
  for (const m of String(t || '').matchAll(PER_RE)) for (const w of termList(m[1])) out.add(w);
  return out;
}
export function rowUnits(fact) {
  const row = fact.row || {};
  return new Set([...termList(row.unit || ''), ...perWords(row.serviceLabel), ...perWords(row.display), ...perWords(unstruck(fact.words))]);
}

/** Words that never name an item by themselves, however a row's fields use them: the
 *  order of a purchase ("first", "one time", "to continue"), membership talk, the kind of
 *  price ("Introductory Price", "Holiday Price", "add-on"): a page uses them for many items. */
const NOT_ITEM = new Set(['first', 'one', 'two', 'three', 'time', 'times', 'continue', 'continuing', 'member', 'membership',
  'single', 'initial', 'additional', 'then', 'thereafter', 'after', 'onward', 'ongoing', 'next', 'second', 'following',
  'intro', 'introductory', 'holiday', 'minimum', 'standalone', 'add'].map(stemOf));

const COUNTED = String.raw`scans?|sessions?|syringes?|vials?|units?|tests?|treatments?|visits?|areas?|injections?|shots?|dexa|rmr|consults?|months?|weeks?|teeth|tooth|crowns?|veneers?|implants?|arch(?:es)?|packs?`;
/** Counts of items a text states: "4 x DEXA Scans", "2 scans", "3 sessions", "1Syringe",
 *  "(4 pack)", "3-month bundle" give "4", "2", "3", "1", "4", "3". */
export function countsOf(s) {
  const re = new RegExp(String.raw`(?<![\p{L}\d.,$€£₩])(\d{1,2})[\s-]?(?:x\s?)?(?:[\p{L}+-]+\s){0,3}(?:${COUNTED})\b`, 'giu');
  const out = new Set();
  for (const m of norm(s).matchAll(re)) out.add(String(Number(m[1])));
  return out;
}
/** Counts of a line against the row's: 'same' (both state the same counts, or neither
 *  states one), 'unstated' (one side states only a count of 1 and the other none: a
 *  title line over a one-syringe price, say), 'conflict' (anything else: "4 x DEXA" is not
 *  one DEXA scan). */
function countState(row, line) {
  if (row.size === line.size && [...row].every((x) => line.has(x))) return 'same';
  const one = (s) => s.size === 1 && s.has('1');
  if ((one(row) && !line.size) || (!row.size && one(line))) return 'unstated';
  return 'conflict';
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
  if (lu.size && ru.size && ![...lu].some((u) => ru.has(u))) flags.push('different-unit');
  else if (!lu.size && ru.size) flags.push('line-states-no-unit');
  if (PACKAGE_RE.test(unit.live) && !PACKAGE_RE.test(rowText)) flags.push('package-or-member-price');
  // more prices on the line than the row has: which one is the item's?
  if (new Set(cands.map((a) => a.value)).size > new Set(own.map((o) => o.value)).size) flags.push('several-prices');
  if (layer === 'structured-data') flags.push('structured-data');
  if (moved) flags.push('page-moved');
  return flags;
}
/** Flags that mean the line's price cannot be compared with the stored one as it stands:
 *  such a line is reported for reading (needs-reading), never as a changed price. */
const NOT_COMPARABLE = ['different-unit', 'several-prices'];

const contentWords = (set) => [...set].filter((w) => !FILLER_S.has(w) && !UNIT_S.has(w));
/** Words of a line that could name something: not filler, not a unit, and not what a price
 *  on it is counted per ("$13/Unidad", "$450 per Crown"). */
const nameWords = (L) => { const per = perWords(L.live); return contentWords(L.terms).filter((w) => !per.has(w)); };

/** A line of running prose (a description, a policy sentence), not a price line. A table
 *  row is prose only when one of its cells is. Only words with letters count, and a
 *  sentence ends after a lower-case word ("Std. Titanium Implant" is a name). */
function isProse(t) {
  return String(t).split(' | ').some((cell) => {
    const n = (cell.match(/[\p{L}][\p{L}\p{N}'’-]*/gu) || []).length;
    return n >= 14 || (n >= 7 && /\p{Ll}{2,}[.!?](?:\s|$)/u.test(cell));
  });
}

/**
 * The lines of a layer that name the row's item, each { unit, extras, full, cls }: a price
 * line, not prose; 220 characters at most; few other words (at most half as many as the
 * core, and at least 2); item counts that do not conflict. A name line with no price of
 * its own is joined with up to three following lines that name nothing else (card layouts:
 * "Semaglutide / $40.00 / Per Week", "Weight Loss / Starting at / $65+").
 *   cls 'exact'    every word of the label, parentheses included, whole words; no other
 *                  word; the same item counts. Only such a line may propose a new price.
 *   cls 'close'    every word outside the label's parentheses.
 *   cls 'partial'  at least two of them and at least half (a label with a place or a
 *                  provider the line leaves out: "Gastric Bypass in Tijuana").
 */
export function itemLines(fact, lines) {
  const { core, outside, all, counts } = itemTermsOf(fact);
  if (!core.size) return [];
  const maxExtras = Math.max(2, Math.ceil(core.size / 2));
  const own = new Set([...all, ...core]);
  const namesOther = (L) => nameWords(L).some((w) => !own.has(w));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    const hits = [...outside].filter((w) => L.terms.has(w)).length;
    if (hits < outside.size && (hits < 2 || hits * 2 < outside.size)) continue;
    if (isProse(L.live)) {
      // a sentence that names the item, and right under it a line that is only its price
      // ("This is our Advanced Baseline Biomarkers panel, which…" / "$384.95"): close at best
      const n = lines[i + 1];
      if (L.amounts.length || L.struck.length || !n || !(n.amounts.length || n.struck.length) || nameWords(n).length || n.live.length > 40) continue;
      const unit = { i, raw: `${L.raw} | ${n.raw}`, live: `${L.live} | ${n.live}`, terms: new Set([...L.terms, ...n.terms]), amounts: n.amounts, struck: n.struck };
      if (countState(counts, countsOf(unit.live)) === 'conflict') continue;
      const full = [...core].every((w) => unit.terms.has(w));
      out.push({ unit, extras: 0, full, cls: hits < outside.size ? 'partial' : 'close', hits, of: outside.size, prose: true });
      continue;
    }
    let unit = L;
    if (!L.amounts.length && !L.struck.length) {
      // a card: the name, then its price line (with "Starting at" or a unit line around it),
      // perhaps after one sentence describing the item. The join ends at the first price.
      let skipped = false;
      for (let j = i + 1; j <= i + 4 && lines[j]; j++) {
        const n = lines[j];
        if (!skipped && !n.amounts.length && !n.struck.length && isProse(n.live)) { skipped = true; continue; }
        if (namesOther(n) || n.live.length > 80) break;
        unit = { i, raw: `${unit.raw} | ${n.raw}`, live: `${unit.live} | ${n.live}`, terms: new Set([...unit.terms, ...n.terms]), amounts: [...unit.amounts, ...n.amounts], struck: [...unit.struck, ...n.struck] };
        if (n.amounts.length) {
          // (a struck regular price before it does not end the join)
          // a unit line right after the price ("Per Week") belongs to it
          const u = lines[j + 1];
          if (u && !u.amounts.length && !u.struck.length && u.live.length <= 30 && /^(?:per|each|every|\/|a |an )\s*\p{L}+/iu.test(u.live.trim())) {
            unit = { ...unit, raw: `${unit.raw} | ${u.raw}`, live: `${unit.live} | ${u.live}` };
          }
          break;
        }
      }
    }
    if (unit.live.length > 220) continue;
    const cs = countState(counts, countsOf(unit.live));
    if (cs === 'conflict') continue; // "4 x DEXA" is not one DEXA scan
    const extras = nameWords(unit).filter((w) => !own.has(w)).length;
    if (extras > maxExtras) continue;
    const full = [...core].every((w) => unit.terms.has(w));
    const cls = hits < outside.size ? 'partial' : full && !extras && cs === 'same' ? 'exact' : 'close';
    out.push({ unit, extras, full, cls, hits, of: outside.size });
  }
  const rank = { exact: 0, close: 1, partial: 2 };
  return out.sort((a, b) => rank[a.cls] - rank[b.cls] || a.extras - b.extras || a.unit.i - b.unit.i);
}

/** The item lines of a layer that carry a price ({ all, exact, exactPriced }): every line of
 *  itemLines with a live amount in the row's currency (cands) or a struck amount, the exact
 *  ones, and whether an exact line carries a live amount in any currency. */
function pricedItemLines(fact, lines, own) {
  const cur = own[0];
  const found = itemLines(fact, lines);
  const all = found
    .map((c) => ({ ...c, cands: c.unit.amounts.filter((a) => sameAmount({ value: a.value, currency: cur.currency }, a)) }))
    .filter((c) => c.cands.length || c.unit.struck.length);
  const exactPriced = found.some((c) => c.cls === 'exact' && c.unit.amounts.length);
  return { all, exact: all.filter((c) => c.cls === 'exact'), exactPriced };
}

/**
 * The best item line of a layer, decided against the row's own amounts. When an exact line
 * carries a price (live or struck, in any currency), only exact lines are looked at; close
 * lines count only when none does.
 *   { kind: 'own', unit }                       an exact (else a close) line carries the stored
 *                                               price, alone and in the row's unit, and no other
 *                                               line of the same rank carries another price
 *   { kind: 'candidate', unit, amounts, flags } the exact line carries a different live
 *                                               price, same currency, comparable as it stands
 *   { kind: 'ambiguous', units, reason }        item lines of the same rank disagree, or the
 *                                               exact line also carries part of the stored price,
 *                                               or its price is not comparable (reason: the
 *                                               flag: several-prices, different-unit)
 *   { kind: 'struck', unit }                    the stored price is on the line, struck
 *   { kind: 'differs', units, strength }        no exact line, but a close or partial line
 *                                               names the item at another price: to read
 *   null                                        no line names the item with a price
 */
export function bestItemLine(fact, lines, own, layer, moved) {
  if (!own.length) return null;
  const { all, exact: exactAll, exactPriced } = pricedItemLines(fact, lines, own);
  const hasOwn = (c) => own.every((o) => c.unit.amounts.some((a) => sameAmount(o, a)));
  const otherPrice = (c) => c.cands.some((a) => !own.some((o) => sameAmount(o, a)));
  // exact lines first (decision K): when a line that names the item fully carries a price
  // (even only in another currency), the verdict comes from the exact lines alone, and a
  // close line (another tier, another provider) may not confirm
  const strong = exactAll.length ? exactAll : exactPriced ? [] : all.filter((c) => c.cls !== 'partial');
  const withOwn = strong.filter(hasOwn);
  // (in embedded data and hidden text a line at the stored price only ever gives a
  // number-present, so there the first such line is enough)
  if (withOwn.length && layer !== 'text') return { kind: 'own', unit: withOwn[0].unit };
  if (withOwn.length) {
    // every line of that rank must agree: another one at another price (a member line, the
    // other tier or provider when the page names them only in headings, another dose) means
    // the page does not say which is the item's
    const differ = strong.filter((c) => !withOwn.includes(c) && otherPrice(c));
    if (differ.length) return { kind: 'ambiguous', reason: 'item-lines-disagree', units: [withOwn[0].unit, ...differ.map((c) => c.unit)] };
    // the line must carry the stored price alone (not "$199 | $249" member and non-member
    // columns) and in the row's unit (not "$12 per area" for a per-unit row)
    // (a pack's price per item beside its total is no other price: "2 x DEXA Scans $370
    // $185/scan")
    const perItem = (c) => {
      const counts = [...countsOf(c.unit.live)].map(Number).filter((k) => k > 1);
      return c.cands.every((a) => own.some((o) => sameAmount(o, a) || counts.some((k) => Math.abs(o.value / k - a.value) < 0.01)));
    };
    let first = null;
    for (const c of withOwn) {
      const flags = flagsFor(fact, c.unit, c.cands, own, layer, moved).filter((f) => f !== 'several-prices' || !perItem(c));
      const nc = NOT_COMPARABLE.find((f) => flags.includes(f));
      if (!nc) return { kind: 'own', unit: c.unit };
      first ||= { kind: 'ambiguous', reason: nc, units: [c.unit], flags };
    }
    return first;
  }
  // the stored price is still on the item's line, struck (a regular price beside a
  // promotion): not support, and not a change either
  const struck = strong.find((c) => own.some((o) => c.unit.struck.some((a) => sameAmount(o, a))));
  if (struck) return { kind: 'struck', unit: struck.unit };
  const exact = exactAll.filter((c) => c.cands.length);
  if (exact.length) {
    const sets = new Set(exact.map((c) => [...new Set(c.cands.map((a) => a.value))].sort((x, y) => x - y).join(',')));
    if (sets.size > 1) return { kind: 'ambiguous', reason: 'item-lines-disagree', units: exact.map((c) => c.unit) };
    const best = exact[0];
    // a line that also carries part of the stored price is not a clean new price
    if (own.some((o) => best.unit.amounts.some((a) => sameAmount(o, a)))) return { kind: 'ambiguous', reason: 'item-lines-disagree', units: [best.unit] };
    const flags = flagsFor(fact, best.unit, best.cands, own, layer, moved);
    const nc = NOT_COMPARABLE.find((f) => flags.includes(f));
    if (nc) return { kind: 'ambiguous', reason: nc, units: [best.unit], flags };
    return { kind: 'candidate', unit: best.unit, amounts: [...new Set(best.cands.map((a) => a.value))], flags };
  }
  // lines that name the item less well, at another price (none of the stored amounts on
  // them): strong when every word outside the label's parentheses is there and the line
  // either holds the parenthetical words too or names nothing else; weak when a line with
  // two thirds of them names nothing else, or a close line names something more
  const other = all.filter((c) => c.cands.length && !own.some((o) => c.unit.amounts.some((a) => sameAmount(o, a))));
  const strongD = other.filter((c) => c.cls === 'close' && (c.full || !c.extras));
  if (strongD.length) return { kind: 'differs', strength: 'close', units: strongD.map((c) => c.unit) };
  const weakD = other.filter((c) => c.cls === 'close' || (!c.extras && c.hits * 3 >= c.of * 2));
  if (weakD.length) return { kind: 'differs', strength: 'partial', units: weakD.map((c) => c.unit) };
  return null;
}

/** Does the stored quote identify the item? It must name it: hold a word of the row's
 *  label (a row with no label: of its display or service key, or any item word when the
 *  display names nothing), other
 *  than what the row is priced per ("per Crown", "/arch") and words that name no item
 *  ("first", "one time", "to continue", "member"). A quote that is only an amount, with or
 *  without unit words, does not. */
export function quoteIdentifies(fact, text = unstruck(fact.words)) {
  return identifyingWords(fact, text).length > 0;
}

/** The words of a quote that name the row's item (see quoteIdentifies): [] when none does. */
export function identifyingWords(fact, text = unstruck(fact.words)) {
  const units = rowUnits(fact);
  const words = (t) => [...itemTerms(t)].filter((w) => !units.has(w) && !NOT_ITEM.has(w));
  const q = words(text);
  if (!q.length) return [];
  const row = fact.row || {};
  if (row.serviceLabel) { const l = words(row.serviceLabel); return q.filter((w) => l.includes(w)); }
  // a row with no label names its item in its display, else nowhere but in the quote (its
  // service key, a category, is the item on a page of one service: "Single DEXA $255")
  const disp = words(row.display);
  if (!disp.length) return q;
  const key = words(String(row.serviceKey || '').replace(/[-_]+/g, ' '));
  return q.filter((w) => disp.includes(w) || key.includes(w));
}

/**
 * Decision L: do the quote's identifying words tell the item apart from its siblings? []
 * when they do; else why not, one or both of:
 *   'siblings'  (a) every one is in the label of another stored row on the same address
 *               (a row with the same label and price is the same item and does not count);
 *   'page'      (b) every one is on a priced line or card of the page that carries another
 *               amount in the row's currency (the line where the quote itself stands left out).
 * Either makes the quote amount-only: it then needs the item's own line to confirm. Asked
 * only for a quote found on the page: one that is not cannot confirm anyway.
 */
function sharedQuoteWords(fact, words, siblings, lines, own, frags) {
  const out = [];
  const row = fact.row || {};
  const labelOf = (r) => (r?.serviceLabel || r?.display || '');
  const same = (r) => labelOf(r) === labelOf(row) && r.low === row.low && r.high === row.high && (r.currency || 'USD') === (row.currency || 'USD');
  const others = (siblings || []).filter((s) => s !== fact && s.kind === 'clinic-price' && s.row && !same(s.row));
  if (others.length && words.every((w) => others.some((s) => termSet(labelOf(s.row)).has(w)))) out.push('siblings');
  const cur = own[0]?.currency;
  const other = (a) => sameAmount({ value: a.value, currency: cur }, a) && !own.some((o) => o.value === a.value);
  for (let i = 0; cur && i < lines.length; i++) {
    // the line, or a card: a name line with no price joined to the lines under it, up to its first price
    let terms = new Set(lines[i].terms);
    let amounts = lines[i].amounts;
    let text = lines[i].live;
    for (let j = i + 1; !amounts.length && !lines[i].struck.length && j <= i + 3 && lines[j]; j++) {
      terms = new Set([...terms, ...lines[j].terms]);
      amounts = lines[j].amounts;
      text += ` | ${lines[j].live}`;
      if (lines[j].struck.length) break;
    }
    // where the stored quote itself stands is not another item's line
    if (frags.some((f) => squash(text).includes(squash(f)))) continue;
    if (amounts.some(other) && words.every((w) => terms.has(w))) { out.push('page'); break; }
  }
  return out;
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
 *                    stored price, struck through (a regular price beside a promotion);
 *                    reasons several-prices, different-unit: the item's line carries the
 *                    stored price beside another one, or in another unit; reasons sale-page,
 *                    sale-price-beside: a regular price found where the page shows it as a
 *                    sale price (saleContext), confirmedBy: the match it would have had.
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
 *   no item: only an amount, with or without unit words; or its item words are shared by a
 *   sibling, quoteShared: see sharedQuoteWords), or 'price-not-in-quote'.
 *   ctx.siblings: the facts stored for the same address (decision L).
 * Ledger rows (verbatim quotes): confirmed (exact | punctuation), number-present (every
 * currency amount of the quote is on the page; never plain numbers), page-moved,
 * words-gone, number-gone.
 * Guide numbers: see combineCandidates (this checks the one page given as primary).
 * no-verdict, with a reason: the fetch class, evidence-not-verbatim, nothing-to-check, or
 *   prices-not-in-html (set by settlePage).
 */
export function verdictFor(fact, fetched, page, ctx = {}) {
  const cls = fetched?.class || 'not-fetched';
  if (LINK_KINDS.has(fact.kind)) return linkVerdict(fact, fetched);
  if (MULTI_SOURCE_KINDS.has(fact.kind)) {
    return combineCandidates(fact, [candidateCheck(fact, { url: fact.url, role: 'primary' }, fetched, page)]);
  }
  // ledger notes are not matched, and no number is guessed out of them
  if (fact.kind === 'guide-ledger' && !fact.verbatim) return { verdict: 'no-verdict', reason: 'evidence-not-verbatim' };
  // a deep link that lands on the site's home page (a closed location, a retired page):
  // the home page is no support for the fact (decision F)
  if (movedHome(fact, fetched)) return { verdict: 'page-moved', reason: 'moved-to-home', finalUrl: fetched.finalUrl };
  if (!READABLE.has(cls) || !page) return { verdict: 'no-verdict', reason: cls };
  if (!fact.words) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  if (fact.kind === 'guide-ledger') return ledgerVerdict(fact, cls, page);
  return priceVerdict(fact, cls, page, ctx.siblings);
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

function priceVerdict(fact, cls, page, siblings) {
  const own = ownAmounts(fact);
  const frags = fragments(unstruck(fact.words));
  // the quote confirms when it names the item and carries the row's price; for a quote
  // split at an omission, the span that carries the price must name the item itself
  const priced = frags.filter((f) => own.some((o) => textCarries(f, o)));
  const carriesOwn = own.length > 0 && own.every((o) => frags.some((f) => textCarries(f, o)));
  const idWords = frags.length > 1
    ? (priced.length > 0 && priced.every((f) => quoteIdentifies(fact, f)) ? [...new Set(priced.flatMap((f) => identifyingWords(fact, f)))] : [])
    : identifyingWords(fact);
  // decision L: words that the item's siblings share do not tell it apart. Checked when
  // the quote stands on the page, the only case in which it could confirm by itself
  const shared = idWords.length && carriesOwn && wordsMatch(fact.words, page, frags) ? sharedQuoteWords(fact, idWords, siblings, page.lines, own, frags) : [];
  const identifies = idWords.length > 0 && !shared.length;
  // 'item': the quote names the item and carries its price; otherwise it cannot tie the
  // price to the item by itself ('amount-only', or 'price-not-in-quote')
  const quote = !identifies ? 'amount-only' : carriesOwn ? 'item' : 'price-not-in-quote';
  let v = judgePrice(fact, cls, page, own, frags, quote, carriesOwn);
  // a regular-price row confirmed on a sale page, or beside a struck or "% off" regular
  // price, is a sale price stored as the regular one: a reader decides
  if (v.verdict === 'confirmed') {
    const sale = saleContext(fact, page.lines, own);
    if (sale) v = { verdict: 'needs-reading', reason: sale.reason, quote, confirmedBy: v.match, lines: sale.lines, nowReads: sale.lines[0] };
  }
  return shared.length ? { ...v, quoteShared: shared } : v;
}

function judgePrice(fact, cls, page, own, frags, quote, carriesOwn) {
  const moved = cls === 'moved';
  if (quote === 'item') {
    const match = wordsMatch(fact.words, page, frags);
    // a quote read across two blocks must read as one card: "Semaglutide" at the end of a
    // menu followed by "$299/month Membership" is not the item's price (NF-6)
    if (match && quoteSpanOk(fact, frags, page.lines, own)) return { verdict: 'confirmed', match, quote };
  }
  // the stored words (which do not name the item) are still on the page with the price.
  // Decision O: for a quote that does not name the item, only when the stored amount is on
  // a line of this item (its exact lines, when one carries a price); the amount on another
  // item's line says nothing about this one
  let onItem = false;
  if (quote !== 'item' && own.length) {
    const { all, exact } = pricedItemLines(fact, page.lines, own);
    onItem = (exact.length ? exact : all).some((c) => own.some((o) => c.unit.amounts.some((a) => sameAmount(o, a))));
  }
  const quoteOnPage = carriesOwn && (quote === 'item' || onItem) && !!wordsMatch(fact.words, page, frags);
  const best = bestItemLine(fact, page.lines, own, 'text', moved);
  if (best?.kind === 'own') {
    if (quote !== 'item') return { verdict: 'confirmed', match: 'item-line', quote, itemLine: best.unit.raw.slice(0, 300) };
    return { verdict: 'number-present', match: 'item-line', quote, nowReads: best.unit.raw.slice(0, 300) };
  }
  if (best?.kind === 'candidate') return candidateVerdict(best, quote, quoteOnPage);
  if (best?.kind === 'ambiguous') return needsReading(best.reason, quote, best.units, best.flags);
  if (best?.kind === 'struck') return needsReading('stored-price-struck', quote, [best.unit]);
  // a line with every word of the label outside its parentheses, at another price
  // (unless the stored quote is still on the page word for word: then the page says both)
  // the words of a quote that names the item, still on the page, beside another price
  const anchor = quote === 'item' ? anchorLine(fact, page.lines, own, moved) : null;
  if (anchor?.kind === 'candidate') return candidateVerdict(anchor, quote, false);
  if (anchor?.kind === 'ambiguous') return needsReading(anchor.reason, quote, anchor.units, anchor.flags);
  const differs = best?.kind === 'differs' && !quoteOnPage ? best : null;
  if (differs?.strength === 'close') return needsReading('item-line-differs', quote, differs.units);
  const where = own.length ? own.map((o) => findAmount(page, o)) : [];
  const data = bestItemLine(fact, page.data.lines, own, 'structured-data', moved);
  if (where.length && where.every((w) => w === 'text')) {
    // the price is on the page, but is it anywhere near the item? On a line far from any
    // word of the item it is most likely another item's price, and the item's own entry
    // in the page's data, at another price, outranks it
    if (nearItem(fact, page.lines, own)) return quoteOnPage ? { verdict: 'number-present', match: 'quote', quote } : { verdict: 'number-present', quote };
    if (data?.kind === 'candidate') return candidateVerdict(data, quote, quoteOnPage);
    if (differs) return needsReading('item-line-differs', quote, differs.units);
    return { verdict: 'number-present', match: 'elsewhere', quote };
  }
  // a hidden panel (a tab, an accordion) that still lists the stored price never supports
  // it, but it is not a change either. Decision P: only after every visible route (the
  // stored quote, the item's line, the price anywhere in the visible text)
  const H = page.hidden;
  const inHidden = (carriesOwn && !!wordsMatch(fact.words, H, frags)) || bestItemLine(fact, H.lines, own, 'hidden', moved)?.kind === 'own';
  if (inHidden) return { verdict: 'number-present', match: 'hidden', quote };
  if (data?.kind === 'own') return { verdict: 'number-present', match: 'structured-data', quote, nowReads: data.unit.raw.slice(0, 300) };
  if (data?.kind === 'candidate') return candidateVerdict(data, quote, quoteOnPage);
  if (data?.kind === 'ambiguous') return needsReading(data.reason, quote, data.units, data.flags);
  if (differs) return needsReading('item-line-differs', quote, differs.units);
  if (where.length && where.every(Boolean)) return { verdict: 'number-present', match: 'structured-data', quote };
  if (moved) return { verdict: 'page-moved', quote };
  if (!own.length) return { verdict: 'words-gone', quote };
  return { verdict: 'number-gone', quote };
}

/** Is every stored amount on a line that names the item, or right under or over a name
 *  line of the item that has no price of its own? A price next to another item's priced
 *  line ("Follow Up Visit $250" beside "Annual Visit $325") is that item's. */
export function nearItem(fact, lines, own) {
  const { named, core } = itemTermsOf(fact);
  const words = [...(named.size ? named : core)];
  if (!words.length) return false;
  const names = (L) => !!L && words.some((w) => L.terms.has(w));
  const nameOnly = (L) => names(L) && !L.amounts.length;
  return own.every((o) => lines.some((L, i) => L.amounts.some((a) => sameAmount(o, a))
    && (names(L) || nameOnly(lines[i - 1]) || nameOnly(lines[i + 1]))));
}

/** Does each fragment of a stored quote stand on one line, or across lines that read as one
 *  card: every line after the first that it reaches names nothing but the row's own words
 *  and the quote's (NF-6: "Semaglutide" closing a menu, then "$299/month Membership", is
 *  not the item's price)? The last line counts only when it carries the stored price (a
 *  description under the price is reached only at its start). A fragment that cannot be
 *  placed line by line keeps the page-wide answer. */
export function quoteSpanOk(fact, frags, lines, own = ownAmounts(fact)) {
  const known = new Set([...itemTermsOf(fact).all, ...termSet(unstruck(fact.words))]);
  const bl = lines.map((L) => bare(L.live));
  return frags.every((f) => {
    const b = bare(f);
    if (b.length < 2 || bl.some((x) => x.includes(b))) return true;
    let placed = false;
    for (let i = 0; i < lines.length; i++) {
      let acc = bl[i];
      for (let j = i + 1; j < lines.length && j <= i + 5; j++) {
        acc += bl[j];
        if (!acc.includes(b)) continue;
        placed = true;
        const priced = lines[j].amounts.some((a) => own.some((o) => sameAmount(o, a)));
        if (lines.slice(i + 1, priced ? j + 1 : j).every((L) => nameWords(L).every((w) => known.has(w)))) return true;
        break;
      }
    }
    return !placed;
  });
}

/** Words of a row that say its price is itself a sale or an offer. */
const SALE_ROW_RE = /\b(?:sale|specials?|promo|promotion(?:al)?|discount(?:ed)?|intro|introductory|limited|deal|offer)\b/i;
/** An address whose page is a list of offers: "/specials", "/special-offers", "/promotions". */
const SALE_PAGE_RE = /(?:^|[/-])(?:specials?|sales?|promos?|promotions?|deals?|offers?|discounts?)(?:[-/.]|$)/i;
/** Words beside a price that make it a sale price: "32% off", "was $1,400", "Usually $195". */
const SALE_MARK_RE = /\b\d{1,3}\s?%\s?off\b|\b(?:was|reg\.?|regular(?:ly)?|usually|normally|originally|retail|compare at|valued at)\s*:?\s*(?:price\s*:?\s*)?[$€£]\s?\d|\bsale\b|\bspecial price\b|\blimited[- ]time\b/i;

/**
 * Is a regular price (any price type but intro and member, with no sale word in its label or
 * display) confirmed where the page shows it as a sale price? { reason, lines } or null.
 *   sale-page          the address is a page of offers ("/specials").
 *   sale-price-beside  where the stored price stands with the item's name (its line, or a
 *                      card: the name line, the price, and the line under it when that names
 *                      nothing), a struck price or sale words ("32% off", "Usually $195").
 */
export function saleContext(fact, lines, own) {
  const row = fact.row || {};
  if (row.priceType === 'intro' || row.priceType === 'member') return null;
  if (SALE_ROW_RE.test(`${row.serviceLabel || ''} ${row.display || ''}`)) return null;
  const { named, core } = itemTermsOf(fact);
  const words = [...(named.size ? named : core)];
  const names = (L) => !!L && words.some((w) => L.terms.has(w));
  const spots = [];
  let sale = false;
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (!L.amounts.some((a) => own.some((o) => sameAmount(o, a)))) continue;
    let start = i;
    if (!names(L)) {
      if (names(lines[i - 1]) && !lines[i - 1].amounts.length) start = i - 1;
      else if (names(lines[i - 2]) && !lines[i - 2].amounts.length && !lines[i - 1].amounts.length) start = i - 2;
      else continue;
    }
    const n = lines[i + 1];
    const block = lines.slice(start, n && !nameWords(n).length ? i + 2 : i + 1);
    const raw = block.map((x) => x.raw).join(' | ').slice(0, 300);
    spots.push(raw);
    if (block.some((x) => x.struck.length || SALE_MARK_RE.test(x.live))) { sale = true; spots.unshift(spots.pop()); }
  }
  let path = '';
  try { path = new URL(fact.url).pathname; } catch { /* no address */ }
  if (SALE_PAGE_RE.test(path)) return { reason: 'sale-page', lines: spots.length ? spots : [fact.url] };
  return sale ? { reason: 'sale-price-beside', lines: spots } : null;
}

/** The page an address stands for, for finding a row's siblings (NF-8): host without
 *  "www.", path without a trailing slash; query and fragment left out ("?utm_source=…",
 *  "/?page_id=32" and "/" are one page). */
export function pageKey(url) {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`;
  } catch { return String(url); }
}

/** The line where the words of a stored quote that names the item still stand, without
 *  their amount ("Start feeling your best with a comprehensive health blood test." over
 *  "$189"), with the price line under it when the line has none: a candidate when it
 *  carries one live price in the row's currency and none of the stored ones, needs reading
 *  when it carries several. Null when the words are not on a line, or are too short to
 *  place the item (fewer than 12 letters or two item words; in prose, 30 letters and four
 *  item words). */
export function anchorLine(fact, lines, own, moved) {
  if (!own.length) return null;
  const words = unstruck(fact.words).replace(/(?:[$€£₩฿₺¥₡]|\b(?:usd|mxn|eur|cad|krw|thb|try|cop|gbp)\b)?\s?\d[\d.,]*\s?(?:\b(?:usd|mxn|eur|cad|krw|thb|try|cop|gbp)\b)?[+*]?/gi, ' ');
  const key = squash(words).replace(/[|:;,.\-–—/]+$/g, '').replace(/^[|:;,.\-–—/]+/g, '');
  if (key.length < 12 || itemTerms(words).size < 2) return null;
  const i = lines.findIndex((L) => squash(L.live).includes(key));
  if (i < 0) return null;
  // in a sentence of prose, only a long run of the quote's words places the item
  if (isProse(lines[i].live) && (key.length < 30 || itemTerms(words).size < 4)) return null;
  let unit = lines[i];
  const n = lines[i + 1];
  if (!unit.amounts.length && n && (n.amounts.length || n.struck.length) && !nameWords(n).length) {
    unit = { i, raw: `${unit.raw} | ${n.raw}`, live: `${unit.live} | ${n.live}`, terms: new Set([...unit.terms, ...n.terms]), amounts: n.amounts, struck: [...unit.struck, ...n.struck] };
  }
  const cur = own[0].currency;
  const cands = unit.amounts.filter((a) => sameAmount({ value: a.value, currency: cur }, a));
  if (!cands.length || own.some((o) => unit.amounts.some((a) => sameAmount(o, a)))) return null;
  const flags = flagsFor(fact, unit, cands, own, 'text', moved);
  flags.push('quote-words-on-line');
  const nc = NOT_COMPARABLE.find((f) => flags.includes(f));
  if (nc) return { kind: 'ambiguous', reason: nc, units: [unit], flags };
  return { kind: 'candidate', unit, amounts: [...new Set(cands.map((a) => a.value))], flags };
}

function needsReading(reason, quote, units, flags) {
  const lines = units.map((u) => u.raw.slice(0, 300));
  return { verdict: 'needs-reading', reason, quote, lines, nowReads: lines[0], ...(flags?.length ? { flags } : {}) };
}

/** A clean new price on the item's line; when the stored quote is still on the page word
 *  for word, the page says both, and a reader decides (needs-reading). */
function candidateVerdict(best, quote, quoteOnPage) {
  const line = best.unit.raw.slice(0, 300);
  const candidate = { line, amounts: best.amounts, flags: best.flags };
  if (quoteOnPage) return { verdict: 'needs-reading', reason: 'stored-quote-still-on-page', quote, lines: [line], nowReads: line, candidate };
  return { verdict: 'changed-candidate', quote, nowReads: line, candidate };
}

/** The amount a guide number states: {value, currency} (a plain "$" means USD). The
 *  exported value was read in its sentence, so a multiplier after a range is applied. */
export function numberAmount(fact) {
  const v = fact.amounts?.[0]?.[0];
  if (typeof v === 'number') return { value: v, currency: fact.currency || extractAmounts(norm(fact.value))[0]?.currency || 'USD' };
  const a = fact.value ? extractAmounts(norm(fact.value))[0] : null;
  return a ? { value: a.value, currency: a.currency } : null;
}

/** Item words of a guide number's own sentence (or table row): what a line near the amount
 *  on a page must share for the amount to be that number. */
const CONTEXT_STOP = new Set(('the and for with our your from only all are you this that just its any other than into over under ' +
  'after before most more less very here there their they them these those some such own same both what when which who how not ' +
  'but has have also can may will get via per each now new see view call info details learn up to as at by in on of or is be ' +
  'price prices pricing cost costs total about around approx approximately typically average starting start starts from').split(' '));
const UNIT_ALIAS = { mo: 'month', mos: 'month', monthly: 'month', yr: 'year', yrs: 'year', yearly: 'year', annually: 'year', annual: 'year', wk: 'week', weekly: 'week' };
const ctxWord = (w) => { const u = UNIT_ALIAS[w] || w; return u.length > 3 && u.endsWith('s') && !u.endsWith('ss') ? u.slice(0, -1) : u; };
/** Words of a guide number's own clause (fact.near, else its sentence): what a line near
 *  the amount on a page must share, units and service nouns included ("$10.99/mo" and
 *  "$10.99 per month", "$129 cash visit" and "$129/visit"). */
const plainWords = (t) => (String(t).toLowerCase().match(/\p{L}[\p{L}\d]*/gu) || []).map(ctxWord).filter((w) => w.length > 1 && !CONTEXT_STOP.has(w));
function contextTerms(fact) {
  return [...new Set(plainWords(fact.near || fact.context || ''))];
}
/** Same word, or one the start of the other with at least four letters ("dexa" and
 *  "dexafit", "member" and "membership"). */
const akin = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
const lineCtx = (L) => plainWords(L.live);

/** Words that never tie an amount on a guide-role page to the guide's clause: stop words
 *  (CONTEXT_STOP), filler and price words (FILLER: price, cost, from, per, fee, total…), units
 *  (UNIT_WORDS: month, year, session, dose…), service nouns found on every price page (GENERIC:
 *  scan, test, visit, treatment, consultation…), and these money, comparison, page and calendar
 *  words. A guide-role page was not cited for the number, so only a word that names what the
 *  number is about (an item, a drug, a place, a publisher) counts. */
export const GUIDE_STOP = new Set(('cost price per month year week day usd dollar fee cash pay plan plus one two three first ' +
  'cheap cheaper cheapest expensive afford affordable budget saving savings spend spent charge charged bill billed billing ' +
  'insurance insured uninsured coverage covered estimate estimated list listed lists published quote quoted usual usually ' +
  'often typical common commonly without patient people option free full extra additional add minimum maximum high higher ' +
  'highest lower national nationwide online member membership page site website click read intro introductory ' +
  'january february march april june july august september october november december').split(' '));
const guideWord = (w) => w.length >= 3 && ![CONTEXT_STOP, FILLER, UNIT_WORDS, GENERIC, GUIDE_STOP].some((set) => set.has(w));
/** Meaningful words of a text, for guide-role pages: plainWords without GUIDE_STOP and the
 *  word lists above (checked before and after the plural "s" is dropped). */
export function guideWords(t) {
  return (String(t).toLowerCase().match(/\p{L}[\p{L}\d]*/gu) || []).filter((w) => guideWord(w)).map(ctxWord).filter((w) => guideWord(w));
}
/** How far either side of the amount, in characters of its sentence (fact.near, fact.at),
 *  the guide-role rule reads the number's clause. The whole ±120 of near reaches the other
 *  countries and items of a long comparison sentence ("$2,000-$5,500 in Thailand" tied by
 *  "Turkey" at its start). */
export const GUIDE_CLAUSE_CHARS = 80;
/** Meaningful words of a guide-role number's own clause. */
export function guideClauseWords(fact) {
  const n = String(fact.near || fact.context || '');
  const at = Number.isInteger(fact.at) && fact.near ? fact.at : null;
  const span = at == null ? n : n.slice(Math.max(0, at - GUIDE_CLAUSE_CHARS), at + String(fact.value || '').length + GUIDE_CLAUSE_CHARS);
  return [...new Set(guideWords(span))];
}
const guideLineWords = new WeakMap();
const guideLineCtx = (L) => { if (!guideLineWords.has(L)) guideLineWords.set(L, guideWords(L.live)); return guideLineWords.get(L); };
/** page -> Map(value -> indices of the visible lines carrying an amount of that value). */
const amountIndex = new WeakMap();
function linesWithAmount(page, amt) {
  if (!amountIndex.has(page)) {
    const m = new Map();
    page.lines.forEach((L, i) => { for (const a of L.amounts) { if (!m.has(a.value)) m.set(a.value, new Set()); m.get(a.value).add(i); } });
    amountIndex.set(page, m);
  }
  return [...(amountIndex.get(page).get(round2(amt.value)) || [])].filter((i) => page.lines[i].amounts.some((a) => sameAmount(amt, a)));
}

/** One candidate page's answer for a multi-source fact (a guide number).
 *  source: { url, role }. Returns { url, role, read, found, layer?, reason?, weak?, hidden? }.
 *  found: the page carries the exact amount in the same currency, in its visible text on or
 *  next to a line that shares a word with the number's sentence (layer 'text'), or only in
 *  its embedded data (layer 'structured-data'). weak: the amount is in the visible text, but
 *  nowhere near a word of the sentence (a film-copy fee of $50 is not a $50 add-on).
 *  Not read: the fetch class, moved-to-home (the deep link landed on the home page), or
 *  prices-not-in-html (the page carries no currency amount at all, in its text or its data:
 *  its prices are drawn by scripts, so it was not read for prices). */
export function candidateCheck(fact, source, fetched, page) {
  const cls = fetched?.class || 'not-fetched';
  const base = { url: source.url, role: source.role };
  if (movedHome({ url: source.url }, fetched)) return { ...base, read: false, found: false, reason: 'moved-to-home' };
  if (!READABLE.has(cls) || !page) return { ...base, read: false, found: false, reason: cls };
  const amt = numberAmount(fact);
  if (amt && source.role === 'guide') {
    // a page the number's own unit does not cite: the amount must stand beside a meaningful
    // word of its clause, in the same window as above; the amount alone is weak
    const hits = linesWithAmount(page, amt);
    if (hits.length) {
      const ctx = guideClauseWords(fact);
      for (const i of hits) {
        for (const L of page.lines.slice(Math.max(0, i - 4), i + 3)) {
          const word = guideLineCtx(L).find((x) => ctx.some((w) => akin(w, x)));
          if (word) return { ...base, read: true, found: true, layer: 'text', word, line: page.lines[i].live.slice(0, 200) };
        }
      }
      return { ...base, read: true, found: false, weak: true };
    }
  } else if (amt) {
    const hits = page.lines.map((L, i) => (L.amounts.some((a) => sameAmount(amt, a)) ? i : -1)).filter((i) => i >= 0);
    if (hits.length) {
      const ctx = contextTerms(fact);
      // a card: name, description, a line or two of details, then the price
      const near = !ctx.length || hits.some((i) => page.lines.slice(Math.max(0, i - 4), i + 3).some((L) => lineCtx(L).some((x) => ctx.some((w) => akin(w, x)))));
      return near ? { ...base, read: true, found: true, layer: 'text' } : { ...base, read: true, found: false, weak: true };
    }
  }
  if (amt) {
    if (page.data.amounts.some((a) => sameAmount(amt, a))) return { ...base, read: true, found: true, layer: 'structured-data' };
    if (page.hidden.amounts.some((a) => sameAmount(amt, a))) return { ...base, read: true, found: false, hidden: true };
  }
  if (!page.amounts.length && !page.data.amounts.length) return { ...base, read: false, found: false, reason: 'prices-not-in-html' };
  return { ...base, read: true, found: false };
}

/**
 * Verdict of a guide number from the checks of its candidate pages (fact.sources: its own
 * sentence's links, role primary, then the rest of its paragraph, role alternative).
 *   value-found     a page that was read carries the amount in its visible text, beside a
 *                   word of the number's sentence. match: primary, or alternative (only for
 *                   a number whose sentence has no link of its own); via: that page.
 *   number-present  match structured-data: a page carries the amount only in its embedded
 *                   data (decision D: never support). role and via: that page.
 *   not-found       every candidate page was read and none carries it. Often a derived or
 *                   converted figure: a number to check, not an error.
 *   no-verdict      reason only-on-alternative: the number's own links lack it (or could
 *                   not be read) and another link of its paragraph carries it (via), which
 *                   may be another figure; amount-out-of-context: a page carries the amount
 *                   only far from any word of the sentence (via); only-in-hidden-text;
 *                   source-not-linked: the sentence credits a source the guide does not link
 *                   there; else some candidate could not be read (reason: their class when
 *                   they share one, else candidate-unread; not fetched in this run counts).
 */
export function combineCandidates(fact, checks, memory = {}) {
  if (fact.kind === 'provider-number') return combineProviderCandidates(fact, checks, memory);
  if (fact.sources?.every((s) => s.role === 'guide')) return combineGuideRole(fact, checks, memory);
  const hasPrimary = checks.some((c) => c.role === 'primary');
  const text = checks.filter((c) => c.found && c.layer === 'text');
  const hit = text.find((c) => c.role === 'primary') || (!hasPrimary ? text[0] : null);
  if (hit) return { verdict: 'value-found', match: hit.role, via: hit.url };
  if (text.length) return { verdict: 'no-verdict', reason: 'only-on-alternative', via: text[0].url };
  const data = checks.filter((c) => c.found);
  const dhit = data.find((c) => c.role === 'primary') || data[0];
  if (dhit) return { verdict: 'number-present', match: 'structured-data', role: dhit.role, via: dhit.url };
  if (!fact.amounts?.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  // only in a hidden element: not support, and not "on none of its pages" either
  const hid = checks.find((c) => c.hidden);
  if (hid) return { verdict: 'no-verdict', reason: 'only-in-hidden-text', via: hid.url };
  const weak = checks.find((c) => c.weak);
  if (weak) return { verdict: 'no-verdict', reason: 'amount-out-of-context', via: weak.url };
  const unread = checks.filter((c) => !c.read);
  if (!checks.length) return { verdict: 'no-verdict', reason: 'not-fetched' };
  if (unread.length) {
    const classes = [...new Set(unread.map((c) => c.reason))];
    return { verdict: 'no-verdict', reason: classes.length === 1 ? classes[0] : 'candidate-unread', unread: unread.map((c) => c.url) };
  }
  if (fact.unpaired) return { verdict: 'no-verdict', reason: 'source-not-linked' };
  return { verdict: 'not-found' };
}

/**
 * Verdict of a guide number whose unit holds no outside link: its candidates are the guide's
 * other outside links (role guide). Stricter than its own links, since a number alone on a
 * page the guide cites for something else can be a coincidence.
 *   value-found     match guide: a page that was read carries the amount in its visible text
 *                   with a meaningful word of the number's clause (guideWords) in the window
 *                   around it; via: that page, word: the word.
 *   number-present  match guide: the amount is in a page's visible text, with no such word
 *                   (via); match structured-data, role guide: only in a page's embedded data.
 *   not-found       at least one page was read, and none carries the amount. pagesRead and
 *                   pagesUnread say how many of its pages were read.
 *   no-verdict      reason guide-links-no-page: the guide links no outside page;
 *                   no-linked-page-readable: none of its linked pages could be read (blocked,
 *                   failing, never fetched, moved home, or no amount in their HTML);
 *                   found-page-unread: the page it was last found on (memory.foundOn) is still
 *                   a candidate and could not be read in this run (a timeout, a block, a
 *                   server error), so its absence elsewhere says nothing (via: that page);
 *                   only-in-hidden-text.
 * memory: { foundOn, confirmed } of the fact's state row (factMemory). A number confirmed on
 * an earlier run whose page is unknown counts as found on any page not read now.
 */
export function combineGuideRole(fact, checks, memory = {}) {
  if (!fact.sources.length) return { verdict: 'no-verdict', reason: 'guide-links-no-page' };
  const hit = checks.find((c) => c.found && c.layer === 'text');
  if (hit) return { verdict: 'value-found', match: 'guide', via: hit.url, word: hit.word };
  const weak = checks.find((c) => c.weak);
  if (weak) return { verdict: 'number-present', match: 'guide', via: weak.url };
  const data = checks.find((c) => c.found);
  if (data) return { verdict: 'number-present', match: 'structured-data', role: 'guide', via: data.url };
  if (!fact.amounts?.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  const hid = checks.find((c) => c.hidden);
  if (hid) return { verdict: 'no-verdict', reason: 'only-in-hidden-text', via: hid.url };
  const read = checks.filter((c) => c.read).length;
  if (!read) return { verdict: 'no-verdict', reason: 'no-linked-page-readable' };
  const lost = memory.foundOn ? checks.find((c) => !c.read && c.url === memory.foundOn)
    : memory.confirmed ? checks.find((c) => !c.read) : null;
  if (lost) return { verdict: 'no-verdict', reason: 'found-page-unread', via: lost.url };
  return { verdict: 'not-found', pagesRead: read, pagesUnread: checks.length - read };
}

/**
 * Verdict of an amount typed in a provider listing (provider-number) from the checks of its
 * candidate pages: the listing's url (role listing), pricing pages of its site from the
 * watchlist (role pricing), pages cited by price rows of the same clinic id (role store).
 * Every role is the provider's own: a hit on any of them counts, on the terms of a guide
 * number's own link (candidateCheck). It says the amount appears on the provider's site, not
 * that the site ties it to the listing's item.
 *   value-found     match: the role of the first page (in source order) whose visible text
 *                   carries the amount beside a word of its field (via: that page).
 *   number-present  match amount-only: the amount is in a page's visible text, with no word of
 *                   its field near it; match structured-data: only in a page's embedded data
 *                   (decision D: never support). role and via: that page.
 *   not-found       at least one page was read and none carries the amount (pagesRead,
 *                   pagesUnread): on none of the pages that could be read.
 *   no-verdict      only-in-hidden-text; found-page-unread (the page it was found on before,
 *                   memory.foundOn, could not be read in this run, via); no page could be read
 *                   (reason: their fetch class when they share one, else no-page-readable;
 *                   not-fetched when no page was in the run); nothing-to-check.
 */
export function combineProviderCandidates(fact, checks, memory = {}) {
  const hit = checks.find((c) => c.found && c.layer === 'text');
  if (hit) return { verdict: 'value-found', match: hit.role, via: hit.url };
  const weak = checks.find((c) => c.weak);
  if (weak) return { verdict: 'number-present', match: 'amount-only', role: weak.role, via: weak.url };
  const data = checks.find((c) => c.found);
  if (data) return { verdict: 'number-present', match: 'structured-data', role: data.role, via: data.url };
  if (!fact.amounts?.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  const hid = checks.find((c) => c.hidden);
  if (hid) return { verdict: 'no-verdict', reason: 'only-in-hidden-text', role: hid.role, via: hid.url };
  if (!checks.length) return { verdict: 'no-verdict', reason: 'not-fetched' };
  const read = checks.filter((c) => c.read).length;
  if (!read) {
    const classes = [...new Set(checks.map((c) => c.reason))];
    return { verdict: 'no-verdict', reason: classes.length === 1 ? classes[0] : 'no-page-readable' };
  }
  const lost = memory.foundOn ? checks.find((c) => !c.read && c.url === memory.foundOn)
    : memory.confirmed ? checks.find((c) => !c.read) : null;
  if (lost) return { verdict: 'no-verdict', reason: 'found-page-unread', via: lost.url };
  return { verdict: 'not-found', pagesRead: read, pagesUnread: checks.length - read };
}

/**
 * Second pass over all facts of one page. A page whose HTML carries no currency amount at
 * all, in its visible text or its embedded data, most likely draws its prices with scripts
 * (BodySpec, booking widgets): that is not evidence of a change. Those number-gone verdicts
 * become no-verdict/prices-not-in-html; a browser read decides. A page that shows any price
 * keeps its number-gone: a visible new price is a change to read, not a missing price. So
 * does a page that says in plain words it lists no price ("has no list price", "call for
 * pricing"): number-gone, reason page-states-no-price, nowReads that line.
 * items: [{ fact, v }] for one address; page: prepared page or null. Mutates and returns items.
 */
export function settlePage(items, page) {
  if (!page) return items;
  if (page.amounts.length || page.data.amounts.length) return items;
  // a page that says in plain words that it lists no price has stopped listing it
  const says = statesNoPrice(page);
  for (const it of items) {
    if (LINK_KINDS.has(it.fact.kind) || it.v.verdict !== 'number-gone') continue;
    it.v = says ? { ...it.v, reason: 'page-states-no-price', nowReads: says } : { ...it.v, verdict: 'no-verdict', reason: 'prices-not-in-html' };
  }
  return items;
}

const NO_PRICE_RE = /\b(?:no (?:fixed |set |published )?list price|no (?:fixed|set|published|listed) price|(?:priced|quoted) at (?:the |your )?consultation|price[sd]? (?:is |are )?(?:available )?(?:up)?on request|pricing (?:is )?(?:available )?(?:up)?on request|call (?:us )?for (?:a |our )?(?:price|pricing|quote)|contact us for (?:a |our )?(?:price|pricing|quote)|we do not (?:publish|list|post) (?:our )?prices?)\b/i;
/** The line of a page's visible text that says it lists no price, or null. */
export function statesNoPrice(page) {
  return page.lines.find((L) => NO_PRICE_RE.test(L.live))?.live.slice(0, 300) || null;
}
