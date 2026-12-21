'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { getConsentState, noticeSeen } from '@/lib/tracking/consent';
import { useQuote } from './QuoteProvider';
import RequestQuoteButton from './RequestQuoteButton';

// Pages written for clinics or for another product, and the map, which carries the offer in its own list.
const WITHOUT_BAR = ['/for-clinics', '/centurioncoach', '/find'];
const CLOSED = 'vs_quote_bar_closed';

function closedThisVisit() {
  try { return sessionStorage.getItem(CLOSED) === '1'; } catch { return false; }
}

/**
 * The hand-off offer, floating at the bottom of every page. It waits while the
 * analytics notice holds the bottom of the screen (until a choice, or until the
 * visitor scrolls into the page), steps aside where a comparison or the footer makes the same
 * offer, and stays closed for the rest of the visit once dismissed.
 */
export default function QuoteBar() {
  const { enabled } = useQuote();
  const pathname = usePathname() || '/';
  const bar = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  const [atOffer, setAtOffer] = useState(false);
  const shown = enabled && ready && !atOffer
    && !WITHOUT_BAR.some((path) => pathname === path || pathname.startsWith(path + '/'));

  useEffect(() => {
    const show = () => setReady(!closedThisVisit());
    const hide = () => setReady(false);
    if (getConsentState() !== null || noticeSeen()) show();
    window.addEventListener('vs_consent_change', show);
    window.addEventListener('vs_notice_closed', show);
    window.addEventListener('vs_open_consent', hide);
    return () => {
      window.removeEventListener('vs_consent_change', show);
      window.removeEventListener('vs_notice_closed', show);
      window.removeEventListener('vs_open_consent', hide);
    };
  }, []);

  useEffect(() => {
    // A nearby inline comparison and the footer may both be visible. Wait
    // for the last one to leave before showing the floating action again.
    const offers = document.querySelectorAll('#site-footer, [data-comparison-quote]');
    if (!offers.length) { setAtOffer(false); return; }
    const visible = new Set<Element>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      setAtOffer(visible.size > 0);
    }, { rootMargin: '0px 0px -96px 0px' });
    offers.forEach(offer => observer.observe(offer));
    return () => observer.disconnect();
  }, [pathname]);

  useEffect(() => {
    const element = bar.current;
    if (!shown || !element) return;
    // Tells the rest of the page how much of the bottom of the screen the bar takes.
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--quote-bar', element.offsetHeight + parseFloat(getComputedStyle(element).bottom) + 'px');
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--quote-bar');
    };
  }, [shown]);

  if (!enabled) return null;

  return (
    <aside
      ref={bar}
      aria-label="Request a quote"
      className={`fixed inset-x-2 bottom-2 z-30 mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-gray-800 bg-gray-900/95 p-3 shadow-2xl backdrop-blur transition-[transform,opacity,visibility] duration-300 motion-reduce:transition-none print:hidden sm:bottom-4 sm:gap-4 sm:py-3.5 sm:pl-5 ${shown ? '' : 'invisible translate-y-4 opacity-0'}`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-white sm:text-base">Rather hand it off?</p>
        <p className="text-xs text-gray-300 sm:text-sm">
          <span className="sm:hidden">We email you options.</span>
          <span className="max-sm:hidden">Tell us what you need and where. We reply by email with options.</span>
        </p>
      </div>
      <RequestQuoteButton placement="floating_bar" className="shrink-0 px-3.5 py-2 text-sm font-semibold sm:px-5 sm:py-2.5" />
      <button
        type="button"
        aria-label="Hide this offer"
        onClick={() => {
          try { sessionStorage.setItem(CLOSED, '1'); } catch { /* Storage is blocked: it comes back on the next page. */ }
          setReady(false);
        }}
        className="-ml-1 shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
