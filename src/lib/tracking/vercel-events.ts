import { track } from '@vercel/analytics';

/** The visitor actions sent to Vercel Web Analytics. These names show in the Vercel dashboard. */
export type VercelEventName =
  | 'Quote opened' | 'Form started' | 'Form sent' | 'Form failed'
  | 'Outbound click' | 'Phone click' | 'Email click';

const MAX_LABELS = 2; // Vercel plan limit on custom event properties.
const MAX_LENGTH = 80;

/** Keeps at most two short string labels; drops empty and non-string values. */
export function vercelLabels(labels: Record<string, unknown> = {}): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(labels)) {
    if (Object.keys(output).length >= MAX_LABELS) break;
    if (typeof value !== 'string') continue;
    const clean = value.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
    if (clean) output[key] = clean;
  }
  return output;
}

/**
 * Counts one visitor action in Vercel Web Analytics. Like the page views, it
 * runs on every visit without the analytics-consent check; the page URL is
 * reduced to its path by vercelBeforeSend. Labels must never carry form
 * values, names, email addresses, phone numbers or whole URLs.
 */
export function vercelEvent(name: VercelEventName, labels?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  try { track(name, vercelLabels(labels)); } catch { /* Counting is best effort. */ }
}
