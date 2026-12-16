'use client';

import { useEffect, useState } from 'react';
import { getConsentState, markNoticeSeen, noticeSeen, setConsentState } from '@/lib/tracking/consent';

/**
 * The analytics notice. On a first visit it shows until the visitor chooses or
 * scrolls into the page; then it moves out of the way, without recording a
 * choice, so the quote bar can take the bottom of the screen. "Privacy
 * settings" in the footer reopens it, and a reopened notice stays until a choice.
 */
export default function CookieConsent() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const first = getConsentState() === null && !noticeSeen();
    setVisible(first);
    let reopened = false;
    let startY: number | undefined;
    const open = () => { reopened = true; setVisible(true); };
    // Measured from where the reader is once the notice has been on screen a
    // moment, so a restored scroll position or an #anchor does not hide it unseen.
    const onScroll = () => {
      if (reopened || startY === undefined || Math.abs(window.scrollY - startY) < window.innerHeight * 0.5) return;
      window.removeEventListener('scroll', onScroll);
      setVisible(false);
      markNoticeSeen();
    };
    const timer = first ? window.setTimeout(() => { startY = window.scrollY; }, 1000) : undefined;
    if (first) window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('vs_open_consent', open);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('vs_open_consent', open);
    };
  }, []);
  function choose(state: 'granted' | 'denied') {
    setConsentState(state);
    setVisible(false);
  }
  if (!visible) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-[9999] border-t border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="text-sm text-gray-600">
          We use analytics to improve our comparisons. Your contact details and form messages are never included.{' '}
          <a href="/privacy" className="underline hover:text-gray-800">Privacy notice</a>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button onClick={() => choose('denied')} className="rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100">
            Opt out
          </button>
          <button onClick={() => choose('granted')} className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
