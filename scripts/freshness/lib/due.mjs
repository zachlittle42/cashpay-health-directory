// Which sources to check on a `--due` run. Pure; tested.

export const DAY = 86400000;
export const INTERVAL = { daily: 1 * DAY, weekly: 7 * DAY, monthly: 30 * DAY };
export const PRICE_KINDS = new Set(['clinic-price', 'guide-ledger', 'guide-number']);
const TRANSIENT = new Set(['timeout', 'server-error', 'network-error', 'dns-failure', 'not-found', 'http-error']);
const SLOW = new Set(['blocked', 'needs-browser']);
const RECENT = 14 * DAY;

/** Tier of a source.
 *  src: { lastStatus, consecutiveFailures, lastChanged (ms|null) }
 *  facts: { priceFacts (count), recentMissing (ms of the latest first-seen-missing, or null) } */
export function tierOf(src, facts, now) {
  const recentChange = (src.lastChanged && now - src.lastChanged < RECENT) || (facts.recentMissing && now - facts.recentMissing < RECENT);
  if (src.lastStatus && SLOW.has(src.lastStatus)) return 'monthly';
  if (src.lastStatus && TRANSIENT.has(src.lastStatus)) return (src.consecutiveFailures || 0) >= 5 ? 'weekly' : 'daily';
  if (recentChange) return 'daily';
  if (facts.priceFacts > 0) return 'weekly';
  return 'monthly';
}

/** Is it time to fetch? Never-fetched sources are always due. A two-hour slack keeps a
 *  daily job that drifts a few minutes from skipping a day. */
export function isDue(src, facts, now) {
  if (!src.lastFetch) return true;
  const tier = tierOf(src, facts, now);
  return now - src.lastFetch >= INTERVAL[tier] - 2 * 3600000;
}
