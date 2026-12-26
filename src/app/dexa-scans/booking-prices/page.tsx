import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import RequestQuoteButton from '@/components/quote/RequestQuoteButton';
import { QuoteTopic } from '@/components/quote/QuoteProvider';
import offers from './offers.json';

const { checked, locations } = offers;

export const metadata: Metadata = {
  title: { absolute: 'DEXA scan prices compared at five Atlanta and Denver locations | VitalityScout' },
  description: 'Compare public prices for one body composition scan at five locations. See the clinic and marketplace listings and questions to ask before paying.',
  alternates: { canonical: 'https://vitalityscout.com/dexa-scans/booking-prices' },
};

const metros = [
  { name: 'Atlanta', slug: 'atlanta', state: 'Georgia' },
  { name: 'Denver', slug: 'denver', state: 'Colorado' },
];
const link = 'font-semibold text-blue-700 underline underline-offset-4 hover:text-blue-900';
const date = new Date(checked).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const higher = locations.map(x => x.market - x.clinic).filter(n => n > 0);
const ceiling = Math.ceil(Math.max(...locations.flatMap(x => [x.clinic, x.market])) / 50) * 50;

function Price({ label, price, url, name, color }: {
  label: string; price: number; url: string; name: string; color: string;
}) {
  return (
    <a href={url} rel="noreferrer" aria-label={name + ' ' + label + ' listing, $' + price}
      className="group flex min-h-12 items-center gap-3 rounded-lg px-1 text-sm hover:bg-slate-50 focus-visible:outline-blue-700">
      <span className="w-24 shrink-0 font-medium text-slate-700">{label}</span>
      <span aria-hidden="true" className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span className={'block h-full rounded-full ' + color} style={{ width: (price * 100 / ceiling) + '%' }} />
      </span>
      <span className="flex w-16 shrink-0 items-center justify-end gap-1 font-semibold tabular-nums text-blue-800 underline underline-offset-4">
        ${price} <ArrowUpRight size={15} aria-hidden="true" />
      </span>
    </a>
  );
}

export default function BookingPrices() {
  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell mobileAtTop>
        <QuoteTopic service="DEXA scan" />
        <article data-comparison-quote className="mx-auto max-w-3xl px-4 py-5 text-slate-900 sm:px-8 lg:py-12">
          <Link className={link + ' text-sm'} href="/dexa-scans">← DEXA directory</Link>
          <p className="mt-6 text-sm font-semibold text-teal-800">Price check · <time dateTime={checked}>{date}</time></p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-5xl">Is a DEXA scan cheaper at the clinic?</h1>
          <p className="mt-3 text-base leading-relaxed text-slate-700 sm:text-lg">
            At {higher.length} of {locations.length} locations, the clinic listed one body composition scan for <strong className="text-slate-950">${Math.min(...higher)} to ${Math.max(...higher)} less</strong> than DEXASCAN.COM. At the fifth, the regular prices matched.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Regular prices in USD. The marketplace also showed $10 off. Check eligibility, fees and what each offer includes.
          </p>
          <nav aria-label="Comparison sections" className="mt-5 flex flex-wrap gap-2">
            {[['atlanta','Atlanta'],['denver','Denver'],['questions','Before you pay'],['method','Method']].map(([id, text]) => (
              <a key={id} href={'#' + id} className="inline-flex min-h-11 items-center rounded-full border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100">{text}</a>
            ))}
          </nav>
          {metros.map(({ name, slug, state }) => (
            <section key={slug} id={slug} aria-labelledby={slug + '-heading'} className="mt-6 scroll-mt-24">
              <h2 id={slug + '-heading'} className="text-2xl font-bold">Metro {name}</h2>
              <p className="mt-1 text-sm text-slate-600">Select a price to open its source.</p>
              {locations.filter(item => item.metro === name).map(item => (
                <div key={item.clinicUrl} className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><h3 className="text-lg font-bold">{item.name}</h3><p className="text-sm text-slate-600">{item.address}</p></div>
                    <span className="rounded-md bg-teal-50 px-2 py-1 text-sm font-semibold text-teal-900">
                      {item.clinic === item.market ? 'Same list price' : '$' + Math.abs(item.market - item.clinic) + ' difference'}
                    </span>
                  </div>
                  <div className="mt-3">
                    <Price label="Clinic" price={item.clinic} url={item.clinicUrl} name={item.name} color="bg-teal-600" />
                    <Price label="Marketplace" price={item.market} url={item.marketUrl} name={item.name} color="bg-indigo-500" />
                  </div>
                  <p className="mt-2 border-t border-slate-100 pt-3 text-sm leading-relaxed text-slate-700">{item.note}</p>
                </div>
              ))}
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                <RequestQuoteButton placement="price_comparison" service="DEXA scan" where={name + ', ' + state}
                  className="min-h-12 px-4 py-3 text-sm font-semibold">Request a quote in {name}</RequestQuoteButton>
                <Link href={'/guides/dexa-scan-cost-' + slug} className={link + ' inline-flex min-h-11 items-center text-sm'}>{name} price guide →</Link>
              </div>
            </section>
          ))}
          <section id="questions" className="mt-10 scroll-mt-24 rounded-2xl bg-slate-900 p-5 text-white sm:p-8">
            <h2 className="text-xl font-bold">Before you pay</h2>
            <p className="mt-2 text-slate-200">Ask both sellers the same three questions.</p>
            <ol className="ml-5 mt-4 list-decimal space-y-3 leading-relaxed">
              <li>What will one visit cost with every required fee, without a membership?</li>
              <li>Which measurements, written results and time with a reviewer are included?</li>
              <li>Can you confirm my appointment before I pay? What happens if I cancel or my voucher expires?</li>
            </ol>
          </section>
          <section id="method" className="mt-10 scroll-mt-24 space-y-3 leading-relaxed text-slate-700">
            <h2 className="text-xl font-bold text-slate-900">How we compared prices</h2>
            <p>On {date}, VitalityScout matched five locations across four brands by clinic name, street address and service. We compared a single body composition scan and excluded bundles, memberships, promotional prices and diagnostic bone density appointments.</p>
            <p>We did not test checkout, confirm discount eligibility or verify identical reports. This small sample covers only the addresses shown. It cannot establish city averages or what you’ll pay at checkout. Check the <a className={link} href="https://dexascan.com/pages/refund-policy" rel="noreferrer">voucher terms</a> for your offer before you purchase.</p>
            <p>Run a clinic or see an error? <Link className={link} href="/for-clinics">Submit a public price or correction</Link> for free. Include the location and a link to the current price. Leave out patient details.</p>
          </section>
        </article>
        <MedicalDisclaimer />
      </SidebarShell>
      <Footer />
    </main>
  );
}
