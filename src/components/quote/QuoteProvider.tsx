'use client';

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { GUIDE_QUOTE_SUBJECTS } from '@/lib/guide-quote-subjects';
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
  const [draft, setDraft] = useState<QuoteSubject | null>(null);
  const [incoming, setIncoming] = useState<QuoteSubject | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const edited = useRef(false);
  const version = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const choiceTitleId = useId();
  const topic = useRef<Topic>({});
  const value = useMemo(() => ({
    enabled,
    topic,
    open: (next: QuoteSubject) => {
      // A guide that has no supported service must never borrow the previous
      // guide's topic, even during a client-side route change.
      const match = /^\/guides\/([a-z0-9-]+)\/?$/.exec(window.location.pathname);
      const current = match ? GUIDE_QUOTE_SUBJECTS[match[1]] : topic.current;
      const fresh = {
        ...next,
        service: next.service ?? current?.service,
        where: next.where ?? current?.where,
      };
      if (edited.current) {
        setIncoming(fresh);
      } else {
        version.current++;
        setDraft(fresh);
      }
      setIsOpen(true);
    },
  }), [enabled]);

  // Drafts live only in memory while navigating this tab. Do not save form
  // values, the selected clinic or sharing preferences to browser storage.
  useEffect(() => {
    if (isOpen || !draft) return;
    const timer = window.setTimeout(() => {
      edited.current = false;
      setDraft(null);
    }, 10 * 60_000);
    return () => window.clearTimeout(timer);
  }, [isOpen, draft]);

  function leave() {
    // Completed or already dispatched requests are never resumed as drafts.
    // The existing uncertain-send guard still covers a closed pending form.
    if (!edited.current || !dialog.current?.querySelector('form[aria-busy="false"]')) {
      edited.current = false;
      setDraft(null);
    }
    setIncoming(null);
    setIsOpen(false);
  }

  function chooseDraft(replace: boolean) {
    if (replace && incoming) {
      edited.current = false;
      version.current++;
      setDraft(incoming);
    }
    setIncoming(null);
  }

  useEffect(() => {
    const element = dialog.current;
    if (!isOpen || !element) return;
    element.scrollTop = 0;
    if (!element.open) element.showModal();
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
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !incoming) {
      dialog.current?.querySelector<HTMLButtonElement>('[aria-label="Close"]')?.focus();
    }
  }, [isOpen, incoming]);

  return (
    <QuoteContext.Provider value={value}>
      {children}
      {enabled && (
        <dialog
          ref={dialog}
          aria-labelledby={incoming ? choiceTitleId : titleId}
          onClose={leave}
          // The dialog has no padding, so a press that lands on it is on the backdrop.
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border-0 bg-white p-0 text-left text-gray-900 shadow-2xl backdrop:bg-gray-900/50"
        >
          {incoming && (
            <div className="space-y-4 p-6">
              <h2 id={choiceTitleId} className="text-xl font-bold">You have an unfinished quote</h2>
              <p className="text-sm text-gray-700">Keep your earlier request with its original clinic and sharing choice, or discard it and start fresh. A new request starts with sharing off.</p>
              <button type="button" className="min-h-12 w-full rounded-lg bg-blue-600 px-4 py-3 font-medium text-white" onClick={() => chooseDraft(false)}>Continue earlier request</button>
              <button type="button" className="min-h-12 w-full rounded-lg border border-blue-600 px-4 py-3 font-medium text-blue-700" onClick={() => chooseDraft(true)}>Discard and start new</button>
              <button type="button" className="min-h-11 w-full text-sm text-gray-600 underline" onClick={() => dialog.current?.close()}>Cancel</button>
            </div>
          )}
          <div hidden={!!incoming}>
            {draft && <QuoteForm key={version.current} subject={draft} titleId={titleId} onEdit={() => { edited.current = true; }} onClose={() => dialog.current?.close()} />}
          </div>
        </dialog>
      )}
    </QuoteContext.Provider>
  );
}
