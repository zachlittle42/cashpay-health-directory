/**
 * Cookie consent state management.
 */

export type ConsentState = 'granted' | 'denied' | null;

/**
 * Detailed analytics run unless the visitor opts out: a 'denied' choice, Do Not
 * Track or Global Privacy Control. No choice yet means allowed.
 */
export function analyticsAllowed(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const browser = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
  return getConsentState() !== 'denied'
    && browser.doNotTrack !== '1' && browser.msDoNotTrack !== '1'
    && !browser.globalPrivacyControl;
}

const COOKIE_NAME = 'vs_consent';
const COOKIE_EXPIRY_DAYS = 365;

/**
 * Reads the current consent state from the `vs_consent` cookie.
 * Returns 'granted', 'denied', or null if not yet set.
 */
export function getConsentState(): ConsentState {
  if (typeof document === 'undefined') return null;

  const match = document.cookie.match(
    new RegExp('(?:^|; )' + COOKIE_NAME + '=([^;]*)')
  );

  if (!match) return null;

  let value: string;
  try { value = decodeURIComponent(match[1]); } catch { return null; }
  if (value === 'granted' || value === 'denied') return value;
  return null;
}

/**
 * Sets the consent state cookie with a 1-year expiry and dispatches
 * a custom event so other components can react.
 */
export function setConsentState(state: 'granted' | 'denied'): void {
  if (typeof document === 'undefined') return;

  const expires = new Date(Date.now() + COOKIE_EXPIRY_DAYS * 864e5).toUTCString();
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE_NAME}=${state}; expires=${expires}; path=/; SameSite=Lax${secure}`;

  // Dispatch custom event for listeners (e.g., TrackingScripts)
  window.dispatchEvent(new Event('vs_consent_change'));
}

const NOTICE_SEEN = 'vs_notice_seen';

/**
 * Whether the first-visit analytics notice has been shown and moved out of the
 * way. This is not a consent choice: analytics follow analyticsAllowed() alone.
 */
export function noticeSeen(): boolean {
  try { return localStorage.getItem(NOTICE_SEEN) === '1'; } catch { return false; }
}

/** Remembers that the notice was shown, and tells the quote bar it may appear. */
export function markNoticeSeen(): void {
  try { localStorage.setItem(NOTICE_SEEN, '1'); } catch { /* Storage is blocked: the notice shows again next page. */ }
  window.dispatchEvent(new Event('vs_notice_closed'));
}
