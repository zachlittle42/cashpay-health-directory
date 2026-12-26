'use client';

import Link from 'next/link';
import { useId } from 'react';
import RequestRetry from '@/components/forms/RequestRetry';
import { submitInquiryForm } from '@/lib/forms/actions';
import { useContactForm } from './useContactForm';

const CATEGORY_OPTIONS = [
  { value: '', label: 'Select a category...' },
  { value: 'stem_cells', label: 'Stem Cell Therapy' },
  { value: 'glp1', label: 'GLP-1 / Weight Loss' },
  { value: 'trt', label: 'TRT / Hormone Therapy' },
  { value: 'longevity', label: 'Longevity / Anti-Aging' },
  { value: 'dental', label: 'Dental' },
  { value: 'hair_transplant', label: 'Hair Transplant' },
  { value: 'cosmetic', label: 'Cosmetic Procedures' },
  { value: 'labs', label: 'Lab Testing' },
  { value: 'other', label: 'Other' },
];

interface InlineInquiryFormProps {
  defaultCategory?: string;
  initialQuestion?: string;
  title?: string;
  source: string;
}

export default function InlineInquiryForm({
  defaultCategory,
  initialQuestion,
  title = 'Get Personalized Recommendations',
  source,
}: InlineInquiryFormProps) {
  const { state, isSubmitting, available, handleStart, handleSubmit, confirmSeparate } = useContactForm(source, 'inquiry', submitInquiryForm);
  const id = useId();

  if (available === null) {
    return <p role="status" className="rounded-xl bg-white p-6 text-gray-700 shadow-lg">Checking whether we can receive your inquiry…</p>;
  }

  if (!available) {
    return (
      <div className="rounded-xl bg-white p-6 shadow-lg">
        <h3 className="font-semibold text-gray-900">Compare your options</h3>
        <p className="mt-2 text-sm text-gray-600">Personal inquiry support is not available right now. Our provider comparisons are open to everyone.</p>
        <Link href="/telehealth" className="mt-3 inline-block text-blue-700 hover:underline">Browse providers →</Link>
      </div>
    );
  }

  if (state.success) {
    return (
      <div role="status" className="rounded-xl bg-white p-8 shadow-lg">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
            <svg className="h-6 w-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h3 className="text-lg font-bold text-gray-900">Question sent</h3>
          <p className="mt-1 text-sm text-gray-600">Your question was sent to VitalityScout. Watch your email for our reply. No provider received your details and no appointment was booked.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-6 shadow-lg md:p-8">
      <h3 className="text-xl font-bold text-gray-900 mb-6">{title}</h3>

      <p className="mb-4 text-sm text-gray-600">Your inquiry goes to our team. Please leave out medical records and other sensitive details.</p>
      <form onSubmit={(event) => { handleStart(); void handleSubmit(event); }} aria-busy={isSubmitting} className="space-y-4">
        <fieldset disabled={isSubmitting} className="min-w-0 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-name`} className="mb-1 block text-sm font-medium text-gray-700">
                Name *
              </label>
              <input
                id={`${id}-name`}
                type="text"
                name="name"
                required
                placeholder="Your name"
                onChange={handleStart}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
              />
            </div>

            <div>
              <label htmlFor={`${id}-email`} className="mb-1 block text-sm font-medium text-gray-700">
                Email *
              </label>
              <input
                id={`${id}-email`}
                type="email"
                name="email"
                required
                placeholder="you@example.com"
                onChange={handleStart}
                className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
              />
            </div>
          </div>

          {initialQuestion ? (
            <input type="hidden" name="category" value="other" />
          ) : (
            <>
              <div>
                <label htmlFor={`${id}-category`} className="mb-1 block text-sm font-medium text-gray-700">
                  Category *
                </label>
                <select
                  id={`${id}-category`}
                  name="category"
                  required
                  defaultValue={defaultCategory || ''}
                  onChange={handleStart}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} disabled={opt.value === ''}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={`${id}-condition`} className="mb-1 block text-sm font-medium text-gray-700">
                  What condition are you researching? <span className="text-gray-400">(optional)</span>
                </label>
                <input
                  id={`${id}-condition`}
                  type="text"
                  name="condition"
                  placeholder="e.g. knee osteoarthritis, weight loss"
                  onChange={handleStart}
                  className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor={`${id}-message`} className="mb-1 block text-sm font-medium text-gray-700">
              {initialQuestion ? 'Your question *' : <>Message <span className="text-gray-400">(optional)</span></>}
            </label>
            <textarea
              id={`${id}-message`}
              name="message"
              defaultValue={initialQuestion}
              required={!!initialQuestion}
              maxLength={initialQuestion ? 2000 : undefined}
              rows={initialQuestion ? 5 : 3}
              placeholder="Tell us more about what you're looking for..."
              onChange={handleStart}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>
        </fieldset>
        {state.unconfirmed ? (
          <RequestRetry pending={isSubmitting} onConfirm={confirmSeparate} />
        ) : (
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-blue-600 px-6 py-3 font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isSubmitting ? (
              <span className="inline-flex items-center justify-center">
                <svg className="mr-2 h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Sending...
              </span>
            ) : (
              initialQuestion ? 'Send question' : 'Send Inquiry'
            )}
          </button>
        )}
      </form>

      {state.error && (
        <p role="alert" className="mt-3 text-sm text-red-600">{state.error}</p>
      )}
    </div>
  );
}
