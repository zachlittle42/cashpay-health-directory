'use client';

import type { ReactNode } from 'react';
import { pushEvent } from '@/lib/tracking/events';
import { useQuote, type QuoteSubject } from './QuoteProvider';

const VARIANTS = {
  primary: 'rounded-lg bg-blue-600 text-center font-medium text-white transition-colors hover:bg-blue-700',
  outline: 'rounded-lg border-2 border-blue-600 bg-white text-center font-medium text-blue-700 transition-colors hover:bg-blue-50',
  link: 'font-medium text-blue-700 hover:underline',
};

type ButtonProps = Omit<QuoteSubject, 'source'> & {
  /** Where the button sits, as a plain token such as "nav" or "dexa_city_card". */
  placement: string;
  variant?: keyof typeof VARIANTS;
  /** Size and spacing. Replaces the default padding. */
  className?: string;
  onOpen?: () => void;
  children?: ReactNode;
};

/**
 * Opens the site-wide quote dialog. Renders a bare <button class="peer">, or
 * nothing while contact delivery is not configured, so a link that follows it
 * can step back to a secondary look (see AFTER_QUOTE_BUTTON).
 */
export default function RequestQuoteButton({
  placement, variant = 'primary', className = variant === 'link' ? '' : 'px-4 py-2', onOpen, children = 'Request a quote', ...subject
}: ButtonProps) {
  const { enabled, open } = useQuote();
  if (!enabled) return null;
  return (
    <button
      type="button"
      className={`peer ${VARIANTS[variant]} ${className}`}
      onClick={() => {
        pushEvent('cta_click', { ctaName: 'request_quote', ctaLocation: placement, ...(subject.clinicId ? { provider_id: subject.clinicId } : {}), ...(subject.clinicName ? { clinic_name: subject.clinicName } : {}) });
        onOpen?.();
        open({ source: 'quote_' + placement, ...subject });
      }}
    >
      {children}
    </button>
  );
}

/** A short invitation with the button, for the footer and section breaks. */
export function QuoteCallout({ title, body, className = '', ...button }: Omit<ButtonProps, 'className' | 'variant' | 'children'> & { title: string; body: string; className?: string }) {
  const { enabled } = useQuote();
  if (!enabled) return null;
  return (
    <div className={`flex flex-col gap-4 rounded-2xl border border-blue-100 bg-blue-50 p-6 sm:flex-row sm:items-center sm:justify-between ${className}`}>
      <div>
        <p className="text-lg font-semibold text-gray-900">{title}</p>
        <p className="mt-1 text-sm text-gray-600">{body}</p>
      </div>
      <RequestQuoteButton {...button} className="shrink-0 px-6 py-3 font-semibold" />
    </div>
  );
}
