import { createHmac, randomBytes } from 'node:crypto';

// Best-effort per warm process. This limit does not span processes or addresses.
// The limiter stores keyed digests and timestamps only. Keep its secret local
// and separate from the key used to recognize duplicate quote and inquiry IDs.
const secret = randomBytes(32);
const sent = new Map<string, number[]>();
const MAX_ADDRESSES = 5000;
export const RATE_WINDOW_MS = 10 * 60 * 1000;
export const RATE_LIMIT = 10;

/** Count attempts allowed through to delivery, even if delivery later fails. */
export function withinRateLimit(address: string, now = Date.now()): boolean {
  const key = createHmac('sha256', secret).update(address).digest('hex');

  // Sweep on every check, including a refusal or a check for another address.
  // Expired times stop counting at the boundary but can remain in idle memory.
  const cutoff = now - RATE_WINDOW_MS;
  sent.forEach((times, token) => {
    for (let i = times.length - 1; i >= 0; i--) {
      if (times[i] <= cutoff) times.splice(i, 1);
    }
    if (!times.length) sent.delete(token);
  });

  const recent = sent.get(key) ?? [];
  const allowed = recent.length < RATE_LIMIT;
  if (allowed) recent.push(now);
  // Refusals refresh the last-use order without consuming another slot.
  sent.delete(key);
  sent.set(key, recent);
  if (sent.size > MAX_ADDRESSES) sent.delete(sent.keys().next().value as string);
  return allowed;
}
