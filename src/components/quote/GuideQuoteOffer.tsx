'use client';

import { usePathname } from 'next/navigation';
import { COMPARISON_QUOTE_PROMPTS, GUIDE_QUOTE_SUBJECTS } from '@/lib/guide-quote-subjects';
import { QuoteTopic } from './QuoteProvider';
import { QuoteCallout } from './RequestQuoteButton';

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
  return (
    <div data-comparison-quote={comparison ? position : undefined} className={`not-prose ${position === 'top' ? 'my-8' : 'mb-8 mt-10'}`}>
      {position === 'end' && <QuoteTopic {...subject} />}
      <QuoteCallout
        placement={position === 'top' ? 'guide_top' : 'guide_end'}
        title={prompt?.title ?? 'Rather hand it off?'}
        body={prompt?.body ?? 'Tell us what you need and where. We reply by email with options.'}
        {...subject}
      />
    </div>
  );
}
