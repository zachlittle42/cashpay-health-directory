// Verdict for one fact against one fetched page. Pure; tested.
import { wordsMatch, amountOnPage, extractAmounts, extractNumbers, sameItemLine } from './text.mjs';
import { READABLE } from './fetcher.mjs';

export const LINK_KINDS = new Set(['dossier-source', 'guide-link']);
const DEAD = new Set(['not-found', 'dns-failure']);
const REACHABLE = new Set(['ok', 'not-modified', 'moved', 'needs-browser', 'unsupported-type']);

/** Verdicts that mean the fact is supported by its page as read today. */
export const SUPPORTED = new Set(['confirmed', 'value-found', 'alive']);

/** Amount readings to fall back on when the words are missing: the fact's own amounts,
 *  else the currency amounts in its words, else plain numbers of 3+ digits in its words. */
export function fallbackAmounts(fact) {
  if (fact.amounts?.length) return { lists: fact.amounts, strict: true };
  const a = extractAmounts(fact.words || '').map((x) => x.values);
  if (a.length) return { lists: a, strict: true };
  return { lists: extractNumbers(fact.words || '', 3).map((x) => x.values), strict: false };
}

/**
 * fact: exported fact row. fetched: { class } from the fetcher. page: prepared page
 * (text.mjs preparePage) or null. Returns { verdict, match?, reason? }.
 *
 * Links: alive | dead | no-verdict.
 * Facts with stored words (clinic prices, ledger entries):
 *   confirmed       the words are on the page (match: exact | punctuation). The only
 *                   verdict that counts as confirmation.
 *   number-present  the words are gone but every amount they held is on the page as a
 *                   currency amount. A re-priced table can keep the same numbers in other
 *                   rows, so this is not a confirmation.
 *   price-changed   the words and at least one amount are gone, and a line of the page
 *                   still names the same item with a price (kept in nowReads). The
 *                   likely real change.
 *   number-gone     the words and at least one amount are gone and no line names the
 *                   item: the section was removed, or is drawn by scripts. A browser
 *                   read decides.
 *   words-gone      the words are gone and they hold no amount to look for.
 *   page-moved      the address now lands on a different page, which lacks the words.
 * Facts without words (guide numbers): value-found | not-found.
 * no-verdict, with a reason: the fetch class, paraphrased-evidence, nothing-to-check,
 *   or prices-not-in-html (set by settlePage).
 */
export function verdictFor(fact, fetched, page) {
  const cls = fetched?.class || 'not-fetched';
  if (LINK_KINDS.has(fact.kind)) {
    if (REACHABLE.has(cls)) return { verdict: 'alive', reason: cls };
    if (DEAD.has(cls)) return { verdict: 'dead', reason: cls };
    return { verdict: 'no-verdict', reason: cls };
  }
  if (!READABLE.has(cls) || !page) return { verdict: 'no-verdict', reason: cls };
  const { lists, strict } = fallbackAmounts(fact);
  const present = lists.map((vals) => amountOnPage(vals, page, strict));
  const allAmounts = lists.length > 0 && present.every(Boolean);
  if (fact.words) {
    const match = wordsMatch(fact.words, page);
    if (match) return { verdict: 'confirmed', match };
    if (allAmounts) return { verdict: 'number-present' };
    if (fact.paraphrased) return { verdict: 'no-verdict', reason: 'paraphrased-evidence' };
    if (cls === 'moved') return { verdict: 'page-moved' };
    if (!lists.length) return { verdict: 'words-gone' };
    const line = sameItemLine(fact.words, page);
    if (line) return { verdict: 'price-changed', nowReads: line };
    return { verdict: 'number-gone' };
  }
  if (allAmounts) return { verdict: 'value-found' };
  if (!lists.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  return { verdict: 'not-found' };
}

/**
 * Second pass over all facts of one page. A page that served at most a quarter of the
 * prices stored for it, and shows fewer distinct currency amounts than there are such
 * facts (often none at all),
 * most likely draws its prices with scripts (BodySpec, booking widgets): that is not
 * evidence of a change. Those number-gone verdicts become no-verdict/prices-not-in-html;
 * a browser read decides them.
 * items: [{ fact, v }] for one address; page: prepared page or null. Mutates and returns items.
 */
export function settlePage(items, page) {
  if (!page) return items;
  const priced = items.filter(({ fact }) => !LINK_KINDS.has(fact.kind) && fallbackAmounts(fact).strict && fallbackAmounts(fact).lists.length);
  if (!priced.length) return items;
  const present = priced.filter(({ fact }) => fallbackAmounts(fact).lists.some((vals) => amountOnPage(vals, page, true))).length;
  const pageAmounts = page.numbers.currency.size;
  if (present / priced.length <= 0.25 && pageAmounts < priced.length) {
    for (const it of priced) if (it.v.verdict === 'number-gone') it.v = { verdict: 'no-verdict', reason: 'prices-not-in-html' };
  }
  return items;
}
