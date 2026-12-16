// Verdict for one fact against one fetched page. Pure; tested.
import { wordsMatch, amountOnPage, extractAmounts, extractNumbers, sameItemLine } from './text.mjs';
import { READABLE } from './fetcher.mjs';

export const LINK_KINDS = new Set(['dossier-source', 'guide-link']);
/** Kinds checked against several candidate pages (fact.sources), with one verdict for all. */
export const MULTI_SOURCE_KINDS = new Set(['guide-number']);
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
 * Guide numbers: see combineCandidates (this checks the one page given as primary).
 * no-verdict, with a reason: the fetch class, evidence-not-verbatim (a ledger row whose
 *   evidence is not marked as a verbatim quote), nothing-to-check, or prices-not-in-html
 *   (set by settlePage).
 */
export function verdictFor(fact, fetched, page) {
  const cls = fetched?.class || 'not-fetched';
  if (LINK_KINDS.has(fact.kind)) {
    if (REACHABLE.has(cls)) return { verdict: 'alive', reason: cls };
    if (DEAD.has(cls)) return { verdict: 'dead', reason: cls };
    return { verdict: 'no-verdict', reason: cls };
  }
  if (MULTI_SOURCE_KINDS.has(fact.kind)) {
    return combineCandidates(fact, [candidateCheck(fact, { url: fact.url, role: 'primary' }, fetched, page)]);
  }
  // ledger notes are not matched, and no number is guessed out of them
  if (fact.kind === 'guide-ledger' && !fact.verbatim) return { verdict: 'no-verdict', reason: 'evidence-not-verbatim' };
  if (!READABLE.has(cls) || !page) return { verdict: 'no-verdict', reason: cls };
  const { lists, strict } = fallbackAmounts(fact);
  const present = lists.map((vals) => amountOnPage(vals, page, strict));
  const allAmounts = lists.length > 0 && present.every(Boolean);
  if (fact.words) {
    const match = wordsMatch(fact.words, page);
    if (match) return { verdict: 'confirmed', match };
    if (allAmounts) return { verdict: 'number-present' };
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

/** One candidate page's answer for a multi-source fact (a guide number).
 *  source: { url, role }. Returns { url, role, read, found, reason? }. */
export function candidateCheck(fact, source, fetched, page) {
  const cls = fetched?.class || 'not-fetched';
  if (!READABLE.has(cls) || !page) return { url: source.url, role: source.role, read: false, found: false, reason: cls };
  const lists = fact.amounts || [];
  const found = lists.length > 0 && lists.every((vals) => amountOnPage(vals, page, true));
  return { url: source.url, role: source.role, read: true, found };
}

/**
 * Verdict of a guide number from the checks of its candidate pages (fact.sources: its own
 * sentence's links, role primary, then the rest of its paragraph, role alternative).
 *   value-found  a page that was read carries the amount. match: primary | alternative
 *                (a primary page is preferred); via: that page's address.
 *   not-found    every candidate page was read and none carries it. Often a derived or
 *                converted figure: a number to check, not an error.
 *   no-verdict   no page that was read carries it and some could not be read (reason: their
 *                fetch class when they share one, else candidate-unread; not fetched in this
 *                run counts as unread).
 */
export function combineCandidates(fact, checks) {
  const hit = checks.find((c) => c.found && c.role === 'primary') || checks.find((c) => c.found);
  if (hit) return { verdict: 'value-found', match: hit.role, via: hit.url };
  if (!fact.amounts?.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  const unread = checks.filter((c) => !c.read);
  if (!checks.length) return { verdict: 'no-verdict', reason: 'not-fetched' };
  if (unread.length) {
    const classes = [...new Set(unread.map((c) => c.reason))];
    return { verdict: 'no-verdict', reason: classes.length === 1 ? classes[0] : 'candidate-unread', unread: unread.map((c) => c.url) };
  }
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
