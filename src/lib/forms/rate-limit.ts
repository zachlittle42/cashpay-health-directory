// A best-effort limit on how many form requests one address can send.
//
// The counts live in this server instance's memory. That stops a burst that
// lands on one warm instance, which is what a simple script produces. It does
// not stop a flood spread across instances or addresses: a hard limit needs a
// platform rule (for example a Vercel Firewall rate limit) or a shared store.
// Addresses are held in memory only, for the length of the window, and are
// never logged or sent anywhere.

/** How far back a request still counts. */
export const RATE_WINDOW_MS = 10 * 60 * 1000;
/** Requests one address may send inside the window. Someone asking several clinics for a quote stays well under it. */
export const RATE_LIMIT = 10;
// A ceiling on remembered addresses, so the memory used stays bounded.
const MAX_ADDRESSES = 5000;

const sent = new Map<string, number[]>();

/** Counts one request for `address` and says whether it is within the limit. A refused request is not counted. */
export function withinRateLimit(address: string, now = Date.now()): boolean {
  const recent = (sent.get(address) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  const allowed = recent.length < RATE_LIMIT;
  if (allowed) recent.push(now);
  // Re-insert, so the map stays ordered by last use and the oldest entry is the one to drop.
  sent.delete(address);
  sent.set(address, recent);
  if (sent.size > MAX_ADDRESSES) sent.delete(sent.keys().next().value as string);
  return allowed;
}
