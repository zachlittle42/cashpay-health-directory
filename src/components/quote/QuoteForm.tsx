'use client';

import { useId } from 'react';
import RequestRetry from '@/components/forms/RequestRetry';
import { X } from 'lucide-react';
import { submitQuoteRequest } from '@/lib/forms/actions';
import { useContactForm } from '@/components/forms/useContactForm';
import type { QuoteSubject } from './QuoteProvider';

const FIELD = 'w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200';
const LABEL = 'mb-1 block text-sm font-medium text-gray-700';
const OPTIONAL = <span className="font-normal text-gray-400">(optional)</span>;

export default function QuoteForm({ subject, titleId, onClose }: { subject: QuoteSubject; titleId: string; onClose: () => void }) {
  const { state, isSubmitting, available, handleFocus, handleSubmit, confirmSeparate } = useContactForm(subject.source, 'quote_request', submitQuoteRequest);
  const id = useId();

  return (
    <div className="p-6 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <h2 id={titleId} className="text-xl font-bold text-gray-900">
          {state.success ? 'Request sent' : 'Request a quote'}
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 rounded-md p-2 text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {state.success ? (
        <div>
          <p className="mt-3 text-gray-700">Your request was sent to the VitalityScout team for follow-up by email.</p>
          <p className="mt-2 text-sm text-gray-600">Nothing has been booked. We only pass your details to a clinic if you ticked the box.</p>
          <button type="button" onClick={onClose} className="mt-6 w-full rounded-lg bg-blue-600 px-6 py-3 font-medium text-white transition-colors hover:bg-blue-700">
            Done
          </button>
        </div>
      ) : available === null ? (
        <p role="status" className="mt-3 text-gray-700">Checking whether we can receive your request…</p>
      ) : available === false ? (
        <p className="mt-3 text-gray-700">Quote requests are not available right now. Published prices and clinic details stay open to everyone.</p>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-600">
            Tell us what you need and where. Your request goes to the VitalityScout team, not straight to a clinic, and we follow up by email.
          </p>
          {subject.clinicName && (
            <p className="mt-3 inline-block rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800">About {subject.clinicName}</p>
          )}
          <form onSubmit={handleSubmit} aria-busy={isSubmitting} className="mt-5 space-y-4">
            <fieldset disabled={isSubmitting} className="min-w-0 space-y-4">
              <div>
                <label htmlFor={`${id}-service`} className={LABEL}>What do you need a quote for? *</label>
                <input id={`${id}-service`} type="text" name="service" required maxLength={120} defaultValue={subject.service?.slice(0, 120)} placeholder="e.g. DEXA scan, hair transplant, dental implants" onFocus={handleFocus} className={FIELD} />
              </div>
              <div>
                <label htmlFor={`${id}-location`} className={LABEL}>Where? {OPTIONAL}</label>
                <input id={`${id}-location`} type="text" name="location" maxLength={120} defaultValue={subject.where?.slice(0, 120)} placeholder="City and state, or a country" onFocus={handleFocus} className={FIELD} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${id}-name`} className={LABEL}>Name *</label>
                  <input id={`${id}-name`} type="text" name="name" required maxLength={100} autoComplete="name" placeholder="Your name" onFocus={handleFocus} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`${id}-email`} className={LABEL}>Email *</label>
                  <input id={`${id}-email`} type="email" name="email" required maxLength={254} autoComplete="email" placeholder="you@example.com" onFocus={handleFocus} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`${id}-phone`} className={LABEL}>Phone {OPTIONAL}</label>
                  <input id={`${id}-phone`} type="tel" name="phone" maxLength={30} autoComplete="tel" onFocus={handleFocus} className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`${id}-timeframe`} className={LABEL}>When? {OPTIONAL}</label>
                  <select id={`${id}-timeframe`} name="timeframe" defaultValue="" onFocus={handleFocus} className={FIELD}>
                    <option value="">Not sure yet</option>
                    <option value="asap">As soon as possible</option>
                    <option value="within_3_months">Within 3 months</option>
                    <option value="later">Later than that</option>
                    <option value="researching">Just researching</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor={`${id}-message`} className={LABEL}>Anything that affects the price? {OPTIONAL}</label>
                <textarea id={`${id}-message`} name="message" rows={2} maxLength={2000} placeholder="e.g. how many sessions, add-ons, dates" onFocus={handleFocus} className={FIELD} />
                <p className="mt-1 text-xs text-gray-500">Please leave out medical records and other sensitive details.</p>
              </div>
              <label className="flex items-start gap-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                <input type="checkbox" name="share_with_clinics" value="yes" className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600" />
                <span>
                  It is OK to share this request and my contact details with {subject.clinicName || 'clinics that can quote it'}.{' '}
                  <span className="text-gray-500">Leave this unticked and only our team sees them.</span>
                </span>
              </label>
              {/* Not for people: a filled-in value marks an automated submission. */}
              <div hidden>
                <label>Website <input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
              </div>
              <input type="hidden" name="clinic_id" value={subject.clinicId || ''} />
              <input type="hidden" name="clinic_name" value={subject.clinicName || ''} />
            </fieldset>
            {state.unconfirmed ? (
              <RequestRetry pending={isSubmitting} onConfirm={confirmSeparate} />
            ) : (
              <button type="submit" disabled={isSubmitting || !available} className="w-full rounded-lg bg-blue-600 px-6 py-3 font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">
                {isSubmitting ? 'Sending...' : 'Send request'}
              </button>
            )}
            {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
            <p className="text-xs text-gray-500">
              Sending a request does not book an appointment.{' '}
              {/* A new tab, so what has been typed into the form stays. */}
              <a href="/privacy" target="_blank" rel="noopener" className="underline hover:text-gray-700">How we handle your details</a>
            </p>
          </form>
        </>
      )}
    </div>
  );
}
