// Which sources to check on a `--due` run. Pure; tested.
import { MULTI_SOURCE_KINDS } from './verify.mjs';

export const DAY = 86400000;
export const INTERVAL = { daily: 1 * DAY, weekly: 7 * DAY, monthly: 30 * DAY };
export const PRICE_KINDS = new Set(['clinic-price', 'guide-ledger', 'guide-number', 'provider-number']);
const TRANSIENT = new Set(['timeout', 'server-error', 'network-error', 'dns-failure', 'not-found', 'http-error', 'robots-unavailable', 'deferred']);
const SLOW = new Set(['blocked', 'needs-browser', 'refused-address']);
const RECENT = 14 * DAY;

/** Tier of a source.
 *  src: { lastStatus, consecutiveFailures, lastChanged (ms|null: when the page's text last
 *  changed), notBefore (ms|null: the host's Retry-After) }
 *  facts: { priceFacts (count), recentMissing (ms of the latest first-seen-missing, or null) } */
export function tierOf(src, facts, now) {
  const recentChange = (src.lastChanged && now - src.lastChanged < RECENT) || (facts.recentMissing && now - facts.recentMissing < RECENT);
  if (src.lastStatus && SLOW.has(src.lastStatus)) return 'monthly';
  if (src.lastStatus && TRANSIENT.has(src.lastStatus)) return (src.consecutiveFailures || 0) >= 5 ? 'weekly' : 'daily';
  if (recentChange) return 'daily';
  if (facts.priceFacts > 0) return 'weekly';
  return 'monthly';
}

/** Is it time to fetch? Never-fetched sources are always due, unless their host asked us to
 *  wait (Retry-After). A two-hour slack keeps a daily job that drifts a few minutes from
 *  skipping a day. */
export function isDue(src, facts, now) {
  if (src.notBefore && now < src.notBefore) return false;
  if (!src.lastFetch) return true;
  // A fact the state has never held (a new row or listing, a row whose id changed) gets its
  // first check at the next run, whatever the tier of its page. Not on a page that refuses
  // us or needs a browser: that one keeps its monthly pace.
  if (facts.neverChecked && !(src.lastStatus && SLOW.has(src.lastStatus))) return true;
  const tier = tierOf(src, facts, now);
  return now - src.lastFetch >= INTERVAL[tier] - 2 * 3600000;
}

/** Addresses a fact makes the run fetch: its candidate pages of role primary or alternative,
 *  or its one address. A guide-role page is never fetched for a guide number: it is a
 *  guide-link of the same guide, fetched (and tiered) as that link. */
export const fetchUrls = (f) => (MULTI_SOURCE_KINDS.has(f.kind) ? f.sources.filter((s) => s.role !== 'guide').map((s) => s.url) : [f.url]);

/** address -> facts that make the run fetch it (a guide number under each of its own pages). */
export function groupForFetch(facts) {
  const m = new Map();
  for (const f of facts) for (const u of new Set(fetchUrls(f))) { if (!m.has(u)) m.set(u, []); m.get(u).push(f); }
  return m;
}

/** Addresses with a fact the state holds no live row for: a new row or listing, a row whose
 *  id changed, or a retired fact the export yields again. byUrl: groupForFetch(facts);
 *  knownIds: the ids of the state's live facts. */
export function neverCheckedUrls(byUrl, knownIds) {
  const out = new Set();
  for (const [url, facts] of byUrl) if (facts.some((f) => !knownIds.has(f.id))) out.add(url);
  return out;
}

/** address -> latest first-seen-missing (ms) of the state's facts stored under it. Facts in
 *  skipIds (guide numbers checked only on guide-role pages) are left out: a number of the
 *  guide gone from one of its links does not make that link a daily address. */
export function recentMissingByUrl(stateRows, skipIds = new Set()) {
  const m = new Map();
  for (const r of stateRows) {
    if (!r.first_seen_missing || skipIds.has(r.id)) continue;
    m.set(r.url, Math.max(m.get(r.url) || 0, r.first_seen_missing));
  }
  return m;
}
