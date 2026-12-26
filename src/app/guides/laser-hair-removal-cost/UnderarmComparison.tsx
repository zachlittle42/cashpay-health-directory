'use client';

import { useState } from 'react';

const menus = [
  { name: 'Écou’s Laser', single: 120, pack: 576, href: 'https://ecouslaser.com/services/underarm-laser-hair-removal' },
  { name: 'Light Touch Laser Spa', single: 209, pack: 1045, href: 'https://www.lighttouchnyc.com/pricing-packages/' },
  { name: 'The Dermatology and Laser Group', single: 300, pack: 1440, href: 'https://dermatologyandlasergroup.com/body-procedures/laser-hair-removal-nyc/' },
];

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export default function UnderarmComparison() {
  const [visits, setVisits] = useState(6);
  return (
    <section aria-labelledby="underarm-prices" className="mb-6">
      <h2 id="underarm-prices" className="text-2xl font-bold tracking-tight text-gray-900">What if you buy six visits and use fewer?</h2>
      <p className="mt-2 text-sm text-gray-600">New York City · Underarms · US cash prices checked <time dateTime="2026-12-23">Dec 23, 2026</time></p>
      <p className="mt-4 text-gray-700">Pick a number of visits to compare paying each time with buying a six-visit package. The package price stays fixed even when you use fewer visits. This example assumes no refund for unused visits.</p>
      <div role="group" aria-label="Number of visits used" className="my-4 grid grid-cols-3 gap-1 rounded-xl bg-purple-50 p-1">
        {[4, 5, 6].map((n) => (
          <button key={n} type="button" aria-pressed={visits === n} onClick={() => setVisits(n)}
            className={`min-h-12 rounded-lg text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700 ${visits === n ? 'bg-purple-700 text-white shadow-sm' : 'text-purple-900 hover:bg-purple-100'}`}>
            {n} visits
          </button>
        ))}
      </div>
      <div className="divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white" aria-live="polite" aria-atomic="true">
        {menus.map(({ name, single, pack, href }) => {
          const individual = visits * single;
          const gap = individual - pack;
          return (
            <div key={name} className="p-4 sm:p-5">
              <a className="font-semibold text-purple-800 underline underline-offset-4" href={href} rel="noopener noreferrer">{name}</a>
              <dl className="mt-3 grid grid-cols-3 gap-2 tabular-nums">
                {([['One visit', single], [visits + ' singles', individual], ['Six-pack', pack]] as const).map(([label, amount]) => (
                  <div key={label}>
                    <dt className="text-sm text-gray-600">{label}</dt>
                    <dd className="text-lg font-semibold text-gray-900 sm:text-xl">{usd.format(amount)}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-sm font-medium text-purple-900">
                {gap === 0 ? 'Both options cost the same.' : `${gap > 0 ? 'The package costs' : 'Single visits cost'} ${usd.format(Math.abs(gap))} less.`}
              </p>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-sm leading-6 text-gray-600">
        We multiplied the posted single price by the visits used. Rates can change, and fees or promotions may change the comparison. The visit counts illustrate pricing only. Discuss treatment needs with a qualified provider.
      </p>
    </section>
  );
}
