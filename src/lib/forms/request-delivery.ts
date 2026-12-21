import { createHmac, randomBytes } from 'node:crypto';
import { deliverContact, type ContactRequest, type DeliveryOutcome } from './delivery';
import { withinRateLimit } from './rate-limit';

type Result = DeliveryOutcome | 'limited';
type Attempt = {
  fingerprint: string;
  state: Promise<DeliveryOutcome> | DeliveryOutcome;
  expires: number;
};

// One warm process only. Keep keyed digests and outcomes, never contact fields.
// Never reuse an outcome based on email alone.
const attempts = new Map<string, Attempt>();
const secret = randomBytes(32);
const digest = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
const RETRY_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5000;

export async function deliverRequest(contact: ContactRequest, address: string): Promise<Result> {
  if (contact.type === 'email_capture') {
    return withinRateLimit(address) ? deliverContact(contact) : 'limited';
  }

  const now = Date.now();
  // The ten-minute window starts at settlement. Idle entries are cleared
  // on the next quote or inquiry check after expiry.
  attempts.forEach((attempt, key) => {
    if (attempt.expires <= now) attempts.delete(key);
  });

  const key = digest(contact.leadId.toLowerCase());
  // Attribution may disappear on withdrawal. Operational fields including the
  // choice to share with a clinic must still match before reusing any outcome.
  const fingerprint = digest(JSON.stringify({ ...contact, leadId: undefined, attribution: undefined }));
  const prior = attempts.get(key);
  if (prior) {
    if (prior.fingerprint !== fingerprint) return 'not_sent';
    return prior.state;
  }

  if (attempts.size >= MAX_ATTEMPTS) return 'not_sent';
  if (!withinRateLimit(address)) return 'limited';

  // Register before yielding. A concurrent copy waits for the actual outcome,
  // even if acceptance arrives late. Never evict an in-flight notification.
  const pending = deliverContact(contact).catch((): DeliveryOutcome => 'unconfirmed');
  const attempt: Attempt = { fingerprint, state: pending, expires: Infinity };
  attempts.set(key, attempt);
  const result = await pending;
  if (result === 'not_sent') {
    attempts.delete(key);
  } else {
    // Release the promise and its request context. A timeout after DATA can mean
    // the message was accepted, so never automatically resend an uncertain send.
    attempt.state = result;
    attempt.expires = Date.now() + RETRY_MS;
  }
  return result;
}
