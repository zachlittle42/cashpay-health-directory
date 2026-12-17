// The display text of a re-described row (a restate reading): written by code from the
// row's fields, in the form the stores already use for that kind and unit. Pure; no I/O.
// See scripts/freshness/CORRECTIONS.md, "Restate".
import { extractAmounts, norm } from './text.mjs';
import { likeOld, rewriteDisplay } from './stores.mjs';
import { FROM_BEFORE, MEMBER_RE, INTRO_RE, KIND_WORD_RE, REGULAR_KINDS, unitOfWord } from './kinds.mjs';

/** The store a fact is published in, from its publishedIn ("src/data/pricing/medspa-pricing.ts" -> "medspa"). */
export const storeOf = (publishedIn) => /([a-z0-9-]+)-pricing\.ts$/.exec(String(publishedIn || ''))?.[1] ?? null;

const PREFIX_RE = /^(from|starting at|starts at|starting|as low as)\s+/i;
const CODE_RE = /^\s?(?:USD|EUR|GBP|COP|MXN|CAD|AUD|THB|KRW|TRY|CRC|TL)(?![\p{L}])/u;
const SEP_RE = /^\s?(?:-|–|—|to)\s?$/;
const TAIL_RE = /^\s?(?:-|–|—|to)\s?\d[\d.,]*\d?/;

/**
 * A display as its parts, or null when it is not of the form
 *   [prefix " "] amount ["+"] suffix [" (" paren ")"]
 * with prefix a floor word (from, starting at, starting, starts at, as low as), amount
 * exactly the row's price (low, or low to high as one range), and a suffix with no other
 * amount and no parenthesis. { prefix, amount, plus, suffix, paren }.
 */
export function parseDisplay(display, low, high) {
  let d = String(display ?? '');
  let paren = null;
  const pm = /\s*\(([^()]*)\)$/.exec(d);
  if (pm) { paren = pm[1]; d = d.slice(0, pm.index); }
  if (/[()]/.test(d) || extractAmounts(paren ?? '').length) return null;
  let prefix = null;
  const km = PREFIX_RE.exec(d);
  if (km) { prefix = km[1]; d = d.slice(km[0].length); }
  const as = extractAmounts(d);
  if (typeof low !== 'number' || !as.length || as[0].index !== 0) return null;
  const hi = high ?? low;
  let end = as[0].raw.length;
  if (hi !== low) {
    const tail = as[0].rangeEnd !== null && !/(?:-|–|—|to)\s?\d/.test(as[0].raw) ? TAIL_RE.exec(d.slice(end)) : null;
    if (as[0].rangeEnd !== null) end += tail ? tail[0].length : 0;
    else if (as.length >= 2 && SEP_RE.test(d.slice(end, as[1].index))) end = as[1].index + as[1].raw.length;
    else return null;
  }
  const code = CODE_RE.exec(d.slice(end));
  if (code) end += code[0].length;
  const amount = d.slice(0, end);
  let rest = d.slice(end);
  const plus = rest.startsWith('+');
  if (plus) rest = rest.slice(1);
  if (extractAmounts(rest).length) return null;
  if (rewriteDisplay(amount, low, hi, low, hi) === null) return null;
  return { prefix, amount, plus, suffix: rest, paren };
}

/** The suffix each store writes for a unit, its majority form on 2026-12-17. */
export const SUFFIX = {
  destination: { arch: '/arch', crown: '/crown', graft: '/graft', implant: '/implant', package: ' package', procedure: '', tooth: '/tooth', unit: '/unit' },
  dexa: { month: '/month', package: '', quarter: '/quarter', scan: '/scan', test: '/test' },
  hormone: { day: '/day', month: '/mo', package: '', panel: '', 'pellet-insertion': '/insertion', refill: '/refill', visit: '', week: '/week', year: '/yr' },
  labs: { month: '/mo', panel: '/panel', test: '/test', visit: '/visit', year: '/year' },
  medspa: { area: '/area', month: '/month', package: '', session: '', syringe: '/syringe', treatment: '', unit: '/unit', vial: '/vial', year: '/year' },
  weightloss: { dose: '', month: '/mo', package: '', visit: '', week: '/week' },
};
const NO_SUFFIX = new Set(['package', 'treatment', 'visit', 'procedure']);
export const suffixFor = (store, unit) => SUFFIX[store]?.[unit] ?? (NO_SUFFIX.has(unit) ? '' : `/${unit}`);

const kindWords = (s) => String(s || '').match(new RegExp(KIND_WORD_RE.source, 'gi')) || [];
const withoutKindWords = (s) => String(s || '').replace(new RegExp(KIND_WORD_RE.source, 'gi'), ' ');
const CONNECT = new Set(['per', 'a', 'an', 'each', 'every']);
/** A suffix made only of unit words, kind words and connectors ("/mo", " package", " first month"). */
function plainSuffix(s) {
  return withoutKindWords(s).replace(/[/·,]/g, ' ').split(/\s+/).filter(Boolean).every((w) => CONNECT.has(w.toLowerCase()) || unitOfWord(w));
}
/** A parenthetical made only of kind words ("from", "starting at", "member", "first visit"). */
export function kindOnly(paren) {
  return !withoutKindWords(paren).replace(/\b(?:price|prices|pricing|offer|rate|at|only|cash)\b/gi, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** A page's floor word as the marker a display writes: '+', 'from', 'starting at', 'as low as'. */
export function floorMarker(word) {
  const w = String(word || '').trim().toLowerCase();
  if (w === '+') return '+';
  if (/^(?:from|desde|a partir de)$/.test(w)) return 'from';
  if (/^(?:starting|starts?)(?: at)?$/.test(w)) return 'starting at';
  if (w === 'as low as') return 'as low as';
  return null;
}

/**
 * The display of a row re-described as { priceType, unit, low, high, qualifier }, or { why }
 * when code cannot write it (the row then goes to a person, flagged display-by-hand).
 * row: the stored row (its display, low, high, priceType, unit); store: storeOf(); qualifier:
 * a string replaces the parenthetical, "" drops it, null keeps it; floorWord: the page's
 * floor word beside the new low (for a floor). The amount keeps the old number style; the
 * kind marker is written again (a floor's word as a prefix or "+"; none in the dexa store,
 * whose badge writes "Starting at", and none for other kinds, whose label the site writes);
 * the suffix stays when the unit stays, else the store's form for the new unit.
 */
export function generateDisplay({ store, row, priceType, unit, low, high, qualifier = null, floorWord = null }) {
  const hi = high ?? low;
  const oldLow = row.low;
  const oldHi = row.high ?? row.low;
  const p = parseDisplay(row.display, oldLow, oldHi);
  if (!p) return { why: 'display-unparsed' };
  const oldRange = oldHi !== oldLow;
  const newRange = hi !== low;
  let amount;
  if (oldRange === newRange) amount = rewriteDisplay(p.amount, oldLow, oldHi, low, hi);
  else {
    const m = /^(\D*)(\d[\d.,]*\d|\d)/.exec(p.amount);
    const lastDigit = p.amount.search(/\d(?!.*\d)/s);
    const sym = m?.[1] ?? '';
    const code = p.amount.slice(lastDigit + 1);
    const a = m ? likeOld(low, m[2]) : null;
    const b = m ? likeOld(hi, m[2]) : null;
    amount = a === null || b === null ? null : newRange ? `${sym}${a}–${sym}${b}${code}` : `${sym}${a}${code}`;
  }
  if (amount === null) return { why: 'number-style' };

  // the kind marker
  let prefix = '';
  let plus = '';
  // a row that keeps its kind keeps its marker as it is (a prefix, "+" or a parenthetical
  // such as "(starting at)"), unless a floor's page word is given to write again
  const kindChanged = priceType !== row.priceType;
  const newWord = priceType === 'floor' && store !== 'dexa' ? floorMarker(floorWord) : null;
  const keepMarker = !kindChanged && !newWord;
  if (keepMarker) { prefix = p.prefix || ''; plus = p.plus ? '+' : ''; }
  else if (priceType === 'floor' && store !== 'dexa') {
    const w = newWord;
    if (!w) return { why: 'floor-word' };
    if (w === '+') { if (newRange) return { why: 'display-check' }; plus = '+'; } else prefix = w;
    if (prefix && p.prefix && /^[A-Z]/.test(p.prefix)) prefix = prefix[0].toUpperCase() + prefix.slice(1);
  }

  // the suffix
  const unitChanged = unit !== row.unit;
  let suffix;
  if (!unitChanged && !(kindChanged && kindWords(p.suffix).length)) suffix = p.suffix;
  else if (plainSuffix(p.suffix)) suffix = suffixFor(store, unit);
  else return { why: 'suffix-words' };

  // the parenthetical
  let paren = '';
  if (typeof qualifier === 'string' && qualifier.trim()) paren = ` (${qualifier.trim()})`;
  else if (qualifier === null && p.paren != null && !(kindOnly(p.paren) && !keepMarker)) {
    if (kindChanged && kindWords(p.paren).length) return { why: 'paren-kind-words' };
    paren = ` (${p.paren})`;
  }

  const display = `${prefix ? `${prefix} ` : ''}${amount}${plus}${suffix}${paren}`;
  // the check: the display reads as the new price and nothing else, carries a floor's marker
  // and no other kind's words
  const as = extractAmounts(display);
  const got = as.flatMap((a) => [a.value, ...(a.rangeEnd !== null ? [a.rangeEnd] : [])]);
  const want = newRange ? [low, hi] : [low];
  if (got.length !== want.length || got.some((v, i) => v !== want[i])) return { why: 'display-check' };
  if (!keepMarker) {
    const marked = FROM_BEFORE.test(norm(display.slice(0, as[0].index))) || plus === '+';
    if (priceType === 'floor' && store !== 'dexa' ? !marked : marked) return { why: 'display-check' };
  }
  if (kindChanged && REGULAR_KINDS.has(priceType) && (MEMBER_RE.test(display) || INTRO_RE.test(display))) return { why: 'display-check' };
  if (display.length > 80) return { why: 'display-check' };
  return { display };
}
