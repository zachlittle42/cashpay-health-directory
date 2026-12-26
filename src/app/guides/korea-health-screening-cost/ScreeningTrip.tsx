'use client';

import { useState } from 'react';

const rows = [
  ['Screening package', '980', 'SNUH Standard starting price'],
  ['Round-trip flight', '1100', 'One traveler'],
  ['Hotel', '450', 'Three nights at $150'],
  ['Meals and local travel', '150', 'Whole stay'],
  ['Language support', '150', 'Interpreter or translated report'],
  ['Follow-up at home', '200', 'Local visit to review results'],
  ['Second trip', '1700', 'Another $1,100 flight, $450 hotel and $150 for meals and transport'],
] as const;

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export default function ScreeningTrip() {
  const [values, setValues] = useState<string[]>(() => rows.map(([, value]) => value));
  const [second, setSecond] = useState(false);
  const visible = rows.slice(0, second ? rows.length : -1);
  const missing = visible.filter((_, i) => !values[i]).length;
  const total = visible.reduce((sum, _, i) => sum + Number(values[i]), 0);
  return (
    <section id="trip-cost" aria-labelledby="trip-title" className="mb-10 rounded-2xl border border-purple-200 p-4 sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-wider text-purple-800">Illustrative budget · USD</p>
      <h2 id="trip-title" className="mt-2 text-2xl font-bold tracking-tight text-gray-900">What could the whole trip cost?</h2>
      <p className="mt-3 text-gray-700">
        The <a className="font-semibold text-purple-800 underline" href="https://healthcare.snuh.org/pr/hsp_en.pdf" rel="noopener noreferrer">SNUH price list (PDF)</a> shows Standard from $980 for men aged 34 and under, valid March 1, 2026 through February 28, 2027. Confirm the price for your package.
      </p>
      <p id="trip-instructions" className="my-3 text-sm leading-6 text-gray-700">
        All other starting amounts are invented examples. Edit in whole US dollars. Use 0 if included or unnecessary. Leave unknown costs blank. These numbers stay in your browser.
      </p>
      <div className="divide-y divide-gray-200">
        {visible.map(([label, example, hint], i) => (
          <div key={label} className="flex items-center justify-between gap-3 py-3">
            <div>
              <label htmlFor={'trip-' + i} className="font-medium text-gray-900">{label}</label>
              <p className="text-sm text-gray-600">{values[i] === example ? hint : i === 0 ? 'Your package amount' : 'Your estimate'}</p>
            </div>
            <input id={'trip-' + i} aria-describedby="trip-instructions" inputMode="numeric" autoComplete="off" value={values[i]}
              onChange={(event) => {
                const next = event.target.value;
                if (/^\d{0,7}$/.test(next)) setValues(values.map((value, index) => index === i ? next : value));
              }}
              placeholder="—" className="min-h-11 w-24 shrink-0 rounded-lg border border-gray-400 px-2 text-right text-base tabular-nums text-gray-900 focus-visible:outline-purple-700" />
          </div>
        ))}
      </div>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 font-semibold text-purple-900">
        <input type="checkbox" checked={second} onChange={event => setSecond(event.target.checked)} className="h-5 w-5 shrink-0 accent-purple-700" />
        Include travel for a second trip
      </label>
      <div className="mt-3 rounded-xl bg-purple-50 p-4">
        <p role="status" aria-live="polite" aria-atomic="true" className="text-purple-950">
          <span className="block text-sm font-semibold">{missing ? 'Subtotal' : 'Estimated total'} · {second ? 'Two trips' : 'One trip'}</span>
          <strong className="block text-3xl tabular-nums">{missing === visible.length ? '—' : currency.format(total)}</strong>
          {missing > 0 && <span className="text-sm">{missing} {missing === 1 ? 'amount is' : 'amounts are'} still unknown.</span>}
        </p>
        <p className="mt-2 text-sm leading-6 text-gray-700">Includes the screening once. Additional testing, visits abroad, time off and companion costs are excluded.</p>
      </div>
      <p className="mt-4 text-gray-800"><strong>Ask for a written total.</strong> “Does the package include an English report, interpretation and a remote review? If I need another visit, where can it happen and what would I pay?”</p>
      <a className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-purple-800 px-4 py-2 font-semibold text-white hover:bg-purple-900" href="/medical-trip-cost.html">Compare with care at home →</a>
      <p className="mt-2 text-sm text-gray-600">The full calculator opens separately. Enter your totals again there.</p>
    </section>
  );
}
