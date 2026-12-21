import { useId, type MouseEventHandler } from 'react';

export default function RequestRetry({ pending, onConfirm }: {
  pending: boolean;
  onConfirm: MouseEventHandler<HTMLButtonElement>;
}) {
  const id = useId();
  return (
    <div className="space-y-3">
      <p id={id} role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        We couldn’t confirm a recent request in this tab. It may already be on its way.
        If it was the same request, wait for a reply to avoid sending it twice.
      </p>
      <button type="button" onClick={onConfirm} disabled={pending} aria-describedby={id}
        className="w-full rounded-lg bg-blue-600 px-6 py-3 font-medium text-white hover:bg-blue-700 disabled:opacity-60">
        {pending ? 'Sending...' : 'Send a separate request'}
      </button>
    </div>
  );
}
