'use client';

import { useId, useRef, useState } from 'react';
import RequestRetry from '@/components/forms/RequestRetry';
import { X } from 'lucide-react';
import { submitQuoteRequest } from '@/lib/forms/actions';
import { useContactForm } from '@/components/forms/useContactForm';
import type { QuoteSubject } from './QuoteProvider';

const FIELD = 'w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200';
const LABEL = 'mb-1 block text-sm font-medium text-gray-700';
const OPTIONAL = <span className="font-normal text-gray-400">(optional)</span>;

export default function QuoteForm({ subject, titleId, onClose, onEdit }: { subject: QuoteSubject; titleId: string; onClose: () => void; onEdit?: () => void }) {
  const { state, isSubmitting, available, handleStart, handleSubmit, confirmSeparate } = useContactForm(subject.source, 'quote_request', submitQuoteRequest);
  const id = useId();
  const [confirmed, setConfirmed] = useState(false);
  const [editedService, setEditedService] = useState(false);
  const [sharingReset, setSharingReset] = useState(false);
  const sharing = useRef<HTMLInputElement>(null);
  function resetSharing() {
    if (sharing.current?.checked) {
      sharing.current.checked = false;
      setSharingReset(true);
    }
  }
  function editDetail() {
    resetSharing();
    handleStart();
  }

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
        <div role="status">
          <p className="mt-3 text-gray-700">Your request was sent to VitalityScout. Watch your email for our reply about pricing and next steps.</p>
          <p className="mt-2 text-sm text-gray-600">No appointment was booked. Clinics do not receive this form directly. Our team needs your permission to share it.</p>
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
            Tell us what you need and where. VitalityScout receives your request. Naming a clinic does not give permission to share your details.
          </p>
          {subject.clinicName && (
            <p className="mt-3 inline-block rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800">About {subject.clinicName}</p>
          )}
          <form onSubmit={(event) => { handleStart(); void handleSubmit(event); }} onChange={onEdit} aria-busy={isSubmitting} className="mt-5 space-y-4">
            <fieldset disabled={isSubmitting} className="min-w-0 space-y-4">
              <div>
                <label htmlFor={`${id}-service`} className={LABEL}>What do you need a quote for? *</label>
                <input id={`${id}-service`} type="text" name="service" onChange={() => { setEditedService(true); editDetail(); }} required maxLength={120} defaultValue={subject.service?.slice(0, 120)} placeholder="e.g. DEXA scan, hair transplant, dental implants" className={FIELD} />
                {subject.service && !editedService && (
                  <button type="button" disabled={confirmed} className="min-h-11 text-sm font-medium text-blue-700 underline disabled:text-gray-600 disabled:no-underline"
                    onClick={() => { setConfirmed(true); onEdit?.(); handleStart(); }}>
                    {confirmed ? 'Service selected' : 'Use this service'}
                  </button>
                )}
              </div>
              <div>
                <label htmlFor={`${id}-location`} className={LABEL}>Where? {OPTIONAL}</label>
                <input id={`${id}-location`} type="text" name="location" onChange={editDetail} maxLength={120} defaultValue={subject.where?.slice(0, 120)} placeholder="City and state, or a country" className={FIELD} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${id}-name`} className={LABEL}>Name *</label>
                  <input id={`${id}-name`} type="text" name="name" onChange={resetSharing} required maxLength={100} autoComplete="name" placeholder="Your name" className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`${id}-email`} className={LABEL}>Email *</label>
                  <input id={`${id}-email`} type="email" name="email" onChange={resetSharing} required maxLength={254} autoComplete="email" placeholder="you@example.com" className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`${id}-phone`} className={LABEL}>Phone {OPTIONAL}</label>
                  <input id={`${id}-phone`} type="tel" name="phone" onChange={resetSharing} maxLength={30} autoComplete="tel" className={FIELD} />
                </div>
                <div>
                  <label htmlFor={`${id}-timeframe`} className={LABEL}>When? {OPTIONAL}</label>
                  <select id={`${id}-timeframe`} name="timeframe" onChange={editDetail} defaultValue="" className={FIELD}>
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
                <textarea id={`${id}-message`} name="message" onChange={editDetail} rows={2} maxLength={2000} placeholder="e.g. how many sessions, add-ons, dates" className={FIELD} />
                <p className="mt-1 text-xs text-gray-500">Please leave out medical records and other sensitive details.</p>
              </div>
              <label className="flex items-start gap-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
                <input type="checkbox" name="share_with_clinics" ref={sharing} onChange={() => setSharingReset(false)} autoComplete="off" value="yes" className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600" />
                <span>
                  {subject.clinicName
                    ? <>It is OK to share this request and my contact details with {subject.clinicName} only.</>
                    : <>Help me compare clinics. Ask me to confirm which clinics and what details before sharing anything.</>}{' '}
                  <span className="text-gray-500">Leave this unticked and only our team sees them.</span>
                </span>
              </label>
              {sharingReset && <p role="status" className="text-sm text-gray-700">Your request changed, so we turned sharing off. Check the box again if you still want to share.</p>}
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
              Closing keeps an unfinished quote in this tab for 10 minutes. Refresh to discard it. Sending a request does not book an appointment.{' '}
              {/* A new tab, so what has been typed into the form stays. */}
              <a href="/privacy" target="_blank" rel="noopener" className="underline hover:text-gray-700">How we handle your details</a>
            </p>
          </form>
        </>
      )}
    </div>
  );
}
