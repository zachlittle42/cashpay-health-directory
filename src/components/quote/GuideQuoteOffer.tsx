'use client';

import { useId, useState } from 'react';
import { usePathname } from 'next/navigation';
import { COMPARISON_QUOTE_PROMPTS, GUIDE_QUOTE_SUBJECTS } from '@/lib/guide-quote-subjects';
import InlineInquiryForm from '@/components/forms/InlineInquiryForm';
import { QuoteTopic, useQuote } from './QuoteProvider';
import RequestQuoteButton, { QuoteCallout } from './RequestQuoteButton';

/**
 * The quote offer inside a guide, prefilled with the guide's subject from
 * GUIDE_QUOTE_SUBJECTS. Renders nothing on a guide that is not listed there,
 * on any other page, or while contact delivery is not configured.
 * EmailCaptureCard renders the end-of-guide offer above itself; guides without
 * that card place <GuideQuoteOffer /> at the end of the article.
 */
export default function GuideQuoteOffer({ position = 'end' }: { position?: 'top' | 'end' }) {
  const slug = /^\/guides\/([a-z0-9-]+)\/?$/.exec(usePathname() || '')?.[1];
  const subject = slug ? GUIDE_QUOTE_SUBJECTS[slug] : undefined;
  if (!subject) return null;
  const comparison = slug ? COMPARISON_QUOTE_PROMPTS[slug] : undefined;
  const prompt = position === 'top' ? comparison : undefined;
  const scan = ['DEXA scan', 'Body composition scan', 'CT scan', 'MRI', 'Full-body MRI'].includes(subject.service);
  const placement = position === 'top' ? 'guide_top' : 'guide_end';
  return (
    <div data-comparison-quote={comparison ? position : undefined} className={`not-prose ${position === 'top' ? 'my-8' : 'mb-8 mt-10'}`}>
      {position === 'end' && <QuoteTopic {...subject} />}
      {scan ? (
        <ScanRequestChoices key={slug} {...subject} placement={placement} />
      ) : (
        <QuoteCallout
          placement={placement}
          title={prompt?.title ?? 'Rather hand it off?'}
          body={prompt?.body ?? 'Tell us what you need and where. We reply by email with options.'}
          {...subject}
        />
      )}
    </div>
  );
}

/** Keep a price request separate from an internal question about a listed price. */
function ScanRequestChoices({ service, where, placement }: { service: string; where?: string; placement: string }) {
  const { enabled } = useQuote();
  const [expanded, setExpanded] = useState(false);
  const [started, setStarted] = useState(false);
  const id = useId();
  if (!enabled) return null;
  const scan = service.replace(/^Body/, 'body').replace(/^Full/, 'full') + (where ? ' in ' + where : '');
  const question = 'Does the listed price for this ' + scan + ' include a written report?';

  return (
    <div data-scan-requests={placement} className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-left sm:p-6">
      <p className="text-lg font-semibold text-gray-900">What would you like to know?</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col justify-between gap-3">
          <p className="text-base text-gray-800">What is the cash price for this {scan}?</p>
          <RequestQuoteButton placement={placement} service={service} where={where} className="min-h-12 w-full px-3 py-3">
            Request a quote
          </RequestQuoteButton>
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-3 border-t border-blue-200 pt-4 sm:border-0 sm:pt-0">
          <p className="text-base text-gray-800">{question}</p>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={id}
            className="min-h-12 w-full rounded-lg border border-blue-600 bg-white px-3 py-3 text-center font-medium text-blue-700 hover:bg-blue-100"
            onClick={() => { setStarted(true); setExpanded(!expanded); }}
          >
            {expanded ? 'Hide question' : 'Ask what’s included'}
          </button>
        </div>
      </div>
      <p className="mt-4 text-sm text-gray-600">
        Both requests go to VitalityScout. No clinic is selected. Only the quote form offers a separate choice to share your details.
      </p>
      <div id={id} hidden={!expanded} className="mt-4">
        {started && <InlineInquiryForm source={'scan_info_' + placement} title="Ask about the listed price" initialQuestion={question} />}
      </div>
    </div>
  );
}
