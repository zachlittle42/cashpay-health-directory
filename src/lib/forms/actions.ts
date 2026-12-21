'use server';

import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { emailCaptureSchema, inquiryFormSchema, quoteRequestSchema } from './validation';
import { contactDeliveryConfigured, type ContactRequest } from './delivery';
import { analyticsProperties, opaqueId, safeToken } from '../tracking/privacy';
import { deliverRequest } from './request-delivery';
import { reportedChoice } from './sharing';

export type FormState = { success: boolean; error?: string; leadId?: string; unconfirmed?: boolean };
const NOT_SENT = 'We could not send your request. Please try again later. Your request has not been confirmed.';
const TOO_MANY = 'You have sent several requests in the last few minutes. Please wait a few minutes and try again. This request was not sent.';

export async function getContactAvailability(): Promise<boolean> {
  return contactDeliveryConfigured();
}

function metadata(formData: FormData) {
  let attribution: Record<string, string | number | boolean> = {};
  // The opt-out is independently checked server-side; never trust a submitted flag.
  const consented = cookies().get('vs_consent')?.value !== 'denied'
    && headers().get('dnt') !== '1' && headers().get('sec-gpc') !== '1';
  const raw = formData.get('attribution_data');
  if (consented && typeof raw === 'string' && raw.length <= 4096) {
    try { attribution = analyticsProperties(JSON.parse(raw)); } catch { /* Ignore malformed attribution. */ }
  }
  return {
    leadId: opaqueId(formData.get('submission_id')) || randomUUID(),
    source: safeToken(formData.get('source')) || 'unknown',
    attribution,
  };
}

/** The address the host reports for this request. Vercel sets these headers itself, so a visitor cannot choose the value. */
function requestAddress(): string {
  return headers().get('x-real-ip') || headers().get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
}

async function receive(contact: ContactRequest): Promise<FormState> {
  // Checked after validation, so correcting a typo does not use up the allowance.
  const result = await deliverRequest(contact, requestAddress());
  if (result === 'limited') return { success: false, error: TOO_MANY };
  if (result === 'unconfirmed' && contact.type !== 'email_capture') return { success: false, unconfirmed: true };
  if (result !== 'accepted') return { success: false, error: NOT_SENT };
  return { success: true, leadId: contact.leadId };
}

export async function submitEmailCapture(_prevState: FormState, formData: FormData): Promise<FormState> {
  const parsed = emailCaptureSchema.safeParse({ email: formData.get('email') });
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message };
  return receive({ type: 'email_capture', ...parsed.data, ...metadata(formData) });
}

export async function submitInquiryForm(_prevState: FormState, formData: FormData): Promise<FormState> {
  const parsed = inquiryFormSchema.safeParse({
    name: formData.get('name'), email: formData.get('email'), category: formData.get('category'),
    condition: formData.get('condition') || undefined, message: formData.get('message') || undefined,
  });
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message };
  return receive({ type: 'inquiry', ...parsed.data, ...metadata(formData) });
}

export async function submitQuoteRequest(_prevState: FormState, formData: FormData): Promise<FormState> {
  // "website" is a hidden field that no person fills in. Refuse it; never fake a success.
  if (formData.get('website')) return { success: false, error: NOT_SENT };
  // An optional field left blank, or holding only spaces, was not filled in.
  const optional = (key: string) => { const value = formData.get(key); return typeof value === 'string' && value.trim() ? value : undefined; };
  const parsed = quoteRequestSchema.safeParse({
    name: formData.get('name'), email: formData.get('email'), service: formData.get('service'),
    phone: optional('phone'), location: optional('location'), timeframe: optional('timeframe'), message: optional('message'),
    clinicId: optional('clinic_id'), clinicName: optional('clinic_name'),
    shareWithClinics: formData.get('share_with_clinics') === 'yes',
  });
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message };
  const meta = metadata(formData);
  // Include the distinction in the existing retry fingerprint, never in analytics.
  const choice = reportedChoice(formData, parsed.data, meta.source);
  return receive({ type: 'quote_request', ...parsed.data, ...meta, choice });
}
