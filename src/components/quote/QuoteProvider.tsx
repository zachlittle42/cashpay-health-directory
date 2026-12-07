'use client';

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import QuoteForm from './QuoteForm';

/** What a quote button knows about where it was pressed. `source` is a plain token. */
export interface QuoteSubject {
  source: string;
  service?: string;
  where?: string;
  clinicId?: string;
  clinicName?: string;
}

/** What the page a visitor is on is about. */
type Topic = Pick<QuoteSubject, 'service' | 'where'>;

const QuoteContext = createContext<{ enabled: boolean; open: (subject: QuoteSubject) => void; topic: MutableRefObject<Topic> }>({
  enabled: false,
  open: () => {},
  topic: { current: {} },
});
export const useQuote = () => useContext(QuoteContext);

/**
 * Put on a results page to say what it lists. A quote button that is not about
 * one clinic (header, footer, floating bar) then starts the form with it.
 */
export function QuoteTopic({ service, where }: Topic) {
  const { topic } = useQuote();
  useEffect(() => {
    topic.current = { service, where };
    return () => { topic.current = {}; };
  }, [topic, service, where]);
  return null;
}

/**
 * One quote dialog for the whole site. `enabled` comes from the server: while
 * contact delivery is not configured, no quote button renders anywhere.
 */
export default function QuoteProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [subject, setSubject] = useState<QuoteSubject | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const topic = useRef<Topic>({});
  const value = useMemo(() => ({
    enabled,
    topic,
    open: (next: QuoteSubject) => setSubject({
      ...next,
      service: next.service ?? topic.current.service,
      where: next.where ?? topic.current.where,
    }),
  }), [enabled]);

  useEffect(() => {
    const element = dialog.current;
    if (!subject || !element || element.open) return;
    element.showModal();
    // Hold the page still behind the dialog, without a sideways jump where
    // the scrollbar takes up room.
    const root = document.documentElement;
    const scrollbar = window.innerWidth - root.clientWidth;
    root.style.overflow = 'hidden';
    if (scrollbar > 0) root.style.paddingRight = scrollbar + 'px';
    return () => {
      root.style.overflow = '';
      root.style.paddingRight = '';
    };
  }, [subject]);

  return (
    <QuoteContext.Provider value={value}>
      {children}
      {enabled && (
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          onClose={() => setSubject(null)}
          // The dialog has no padding, so a press that lands on it is on the backdrop.
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border-0 bg-white p-0 text-left text-gray-900 shadow-2xl backdrop:bg-gray-900/50"
        >
          {subject && <QuoteForm subject={subject} titleId={titleId} onClose={() => dialog.current?.close()} />}
        </dialog>
      )}
    </QuoteContext.Provider>
  );
}
