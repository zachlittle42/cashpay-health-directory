'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { getContactAvailability, type FormState } from '@/lib/forms/actions';
import { pushEvent } from '@/lib/tracking/events';
import { getAttributionData } from '@/lib/tracking/utm';
import { vercelEvent } from '@/lib/tracking/vercel-events';

// A time only, scoped to one tab and kind of form. No ID, URL, contact
// details, form contents or attribution survive a reload in this guard.
const WINDOW_MS = 10 * 60_000;
function recentlyPending(key: string) {
  try {
    const expires = Number(sessionStorage.getItem(key));
    const now = Date.now();
    if (expires > now && expires <= now + WINDOW_MS) return true;
    sessionStorage.removeItem(key);
  } catch { /* The mounted form still warns when storage is unavailable. */ }
  return false;
}

export function useContactForm(source: string, type: 'email_capture' | 'inquiry' | 'quote_request', submit: (state: FormState, data: FormData) => Promise<FormState>) {
  const [state, setState] = useState<FormState>({ success: false });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const warningKey = type === 'email_capture' ? null : 'vs_pending_' + type;
  const separate = useRef(false);
  const started = useRef(false);
  const pending = useRef(false);
  const submission = useRef<{ signature: string; id: string; attribution: string }>();
  const completed = useRef<string>();
  useEffect(() => {
    let active = true;
    getContactAvailability().then(value => { if (active) setAvailable(value); }).catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);
  const handleFocus = useCallback(() => {
    if (started.current) return;
    started.current = true;
    pushEvent('form_start', { form_type: type, form_source: source });
  }, [source, type]);
  // A separate click is required after an ambiguous result. Enter in a field
  // alone never resends it. requestSubmit preserves native field validation.
  const confirmSeparate = (event: MouseEvent<HTMLButtonElement>) => {
    separate.current = true;
    try { event.currentTarget.form?.requestSubmit(); } finally { separate.current = false; }
  };
  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending.current || !available) return;
    if (warningKey && !separate.current && (state.unconfirmed || recentlyPending(warningKey))) {
      setState({ success: false, unconfirmed: true });
      return;
    }
    if (separate.current) submission.current = undefined;
    pending.current = true;
    setIsSubmitting(true);
    let dispatched = false;
    let settled = false;
    try {
      const data = new FormData(event.currentTarget);
      const signature = JSON.stringify(Array.from(data.entries()));
      if (!submission.current || signature !== submission.current.signature) {
        submission.current = { signature, id: crypto.randomUUID(), attribution: JSON.stringify({ ...getAttributionData(), page_path: window.location.pathname }) };
      }
      const attempt = submission.current;
      data.set('source', source);
      data.set('submission_id', submission.current.id);
      data.set('attribution_data', submission.current.attribution);
      const expires = String(Date.now() + WINDOW_MS);
      if (warningKey) {
        try { sessionStorage.setItem(warningKey, expires); } catch { /* Restricted storage. */ }
      }
      dispatched = true;
      const result = await submit({ success: false }, data);
      settled = true;
      if (result.unconfirmed) {
        setState(result);
        return;
      }
      if (warningKey) {
        try {
          // A late response must not clear a newer attempt's warning.
          if (sessionStorage.getItem(warningKey) === expires) sessionStorage.removeItem(warningKey);
        } catch { /* Restricted storage. */ }
      }
      setState(result);
      if (!result.success) vercelEvent('Form failed', { form: type, source });
      if (result.success && result.leadId && completed.current !== result.leadId) {
        completed.current = result.leadId;
        // Counted on every visit, before the consent-bound journey check below.
        vercelEvent('Form sent', { form: type, source });
        const original = JSON.parse(attempt.attribution) as Record<string, unknown>;
        // Never reconnect an old contact to a new journey after withdrawal and
        // regrant. Preserve operational retry IDs, but do not backfill consent.
        if (!original.journey_id || original.journey_id !== getAttributionData().journey_id) return;
        const props = { ...original, form_type: type, form_source: source, lead_id: result.leadId };
        pushEvent('contact_received', props);
        pushEvent('form_complete', props);
        // Compatibility for historical lead sensors. Count only contact_received
        // (distinct lead_id) in the canonical scorecard, never sum aliases.
        // Quote requests are new, so they have no historical alias.
        if (type !== 'quote_request') pushEvent(type === 'email_capture' ? 'lead_email_capture' : 'lead_inquiry', {
          ...original, form_source: source, lead_id: result.leadId, legacy_alias: true,
        });
        if (type === 'email_capture') pushEvent('email_capture', { ...original, form_source: source, lead_id: result.leadId });
      }
    } catch {
      if (settled) return; // Analytics errors never change a known delivery result.
      if (dispatched && warningKey) {
        setState({ success: false, unconfirmed: true });
        return;
      }
      vercelEvent('Form failed', { form: type, source });
      setState({ success: false, error: 'We could not confirm your request. Please try again.' });
    } finally {
      pending.current = false;
      setIsSubmitting(false);
    }
  };
  return { state, isSubmitting, available, handleFocus, handleSubmit, confirmSeparate };
}
