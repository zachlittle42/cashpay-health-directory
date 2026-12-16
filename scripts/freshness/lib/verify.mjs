// Verdict for one fact against one fetched page. Pure; tested.
import { wordsOnPage, amountOnPage, extractAmounts, extractNumbers } from './text.mjs';
import { READABLE } from './fetcher.mjs';

export const LINK_KINDS = new Set(['dossier-source', 'guide-link']);
const DEAD = new Set(['not-found', 'dns-failure']);
const REACHABLE = new Set(['ok', 'not-modified', 'moved', 'needs-browser', 'unsupported-type']);

/** Amount readings to fall back on when the words are missing: the fact's own amounts,
 *  else the currency amounts in its words, else plain numbers of 3+ digits in its words. */
export function fallbackAmounts(fact) {
  if (fact.amounts?.length) return { lists: fact.amounts, strict: true };
  const a = extractAmounts(fact.words || '').map((x) => x.values);
  if (a.length) return { lists: a, strict: true };
  return { lists: extractNumbers(fact.words || '', 3).map((x) => x.values), strict: false };
}

/**
 * fact: exported fact row. fetched: { class, detail } from the fetcher. page: prepared
 * page (text.mjs preparePage) or null.
 * Returns { verdict, match?, reason? }:
 *   links:  alive | dead | no-verdict
 *   others: confirmed | numbers-only | value-found | not-found | changed | no-verdict
 * numbers-only: the stored words are gone but every amount they held is still somewhere on
 * the page. Weaker than confirmed: a re-priced table can keep the same numbers in other rows.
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
  const allAmounts = lists.length > 0 && lists.every((vals) => amountOnPage(vals, page, strict));
  if (fact.words) {
    if (wordsOnPage(fact.words, page)) return { verdict: 'confirmed' };
    if (allAmounts) return { verdict: 'numbers-only' };
    if (fact.paraphrased) return { verdict: 'no-verdict', reason: 'paraphrased-evidence' };
    return { verdict: 'changed', reason: cls === 'moved' ? 'moved' : 'words-missing' };
  }
  if (allAmounts) return { verdict: 'value-found' };
  if (!lists.length) return { verdict: 'no-verdict', reason: 'nothing-to-check' };
  return { verdict: 'not-found' };
}
