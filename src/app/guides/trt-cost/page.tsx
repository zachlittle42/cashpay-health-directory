import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import { getHormoneTerms } from '@/lib/hormone-terms';
import { buildFAQSchema } from '@/lib/jsonLd';
import {
  getTrtProgramRows,
  getTrtProgramStats,
  getHormoneProgramAsOf,
  formatPrice,
  formatAsOfMonth,
} from '@/lib/pricing';
import { allHormoneClinics } from '@/data/hormone-clinics-index';
import GuideQuoteOffer from '@/components/quote/GuideQuoteOffer';

const URL = 'https://vitalityscout.com/guides/trt-cost';

const stats = getTrtProgramStats();
const asOf = getHormoneProgramAsOf();
const asOfLabel = asOf ? formatAsOfMonth(asOf, true) : '2026';
const priceSummary = stats && stats.n >= 3
  ? `The median monthly program fee was ${formatPrice(stats.median)} across ${stats.n} comparable clinics in our sample (${formatPrice(stats.low)} to ${formatPrice(stats.high)}, checked ${asOfLabel}).`
  : 'We have fewer than three comparable monthly TRT prices, so we cannot report a median.';

export const metadata: Metadata = {
  title: {
    absolute: 'TRT Cost (2026): Monthly Fees, Setup and Medication',
  },
  alternates: { canonical: URL },
  description:
    'Learn how to read a testosterone therapy quote. Check the monthly fee, one-time setup cost, medication, lab work and follow-up visits before you enroll.',
};

// id -> directory clinic (name, city, and its city directory URL)
const CLINIC_BY_ID = new Map(allHormoneClinics.map((c) => [c.id, c]));

const FAQ_ITEMS = [
  {
    question: 'How much does TRT cost per month?',
    answer: `${priceSummary} Ask for two figures before you enroll. What will you pay to start, and what will you pay in a typical month including medication, lab work and follow-up visits?`,
  },
  {
    question: 'How can I compare two TRT quotes?',
    answer:
      'Ask each clinic for an itemized six-month estimate. Include setup, required visits, blood tests, medication and supplies. Check whether the monthly rate requires prepayment or changes after an introductory period.',
  },
  {
    question: 'What is included in a TRT monthly price?',
    answer:
      'Some fees cover provider access alone. Others also cover testosterone and follow-up care. Check whether the price includes your first blood tests, repeat tests, injection supplies and shipping.',
  },
  {
    question: 'Is cheaper TRT worse?',
    answer:
      'Not necessarily, but price alone is a poor proxy for quality. A low membership fee that excludes medication and labs can cost more all-in than a mid-priced all-inclusive program. ' +
      'What matters is monitoring: baseline and follow-up bloodwork, a licensed provider adjusting your dose, and management of side effects like elevated hematocrit or estradiol. Judge a program on what the price includes and how it monitors you, not the headline number. This is information, not medical advice.',
  },
];

export default function TrtCostPage() {
  const rows = getTrtProgramRows();

  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'TRT Cost: Monthly Fees, Setup and Medication',
    description:
      'How to compare published monthly TRT fees, startup costs and what each program covers.',
    author: { '@type': 'Organization', name: 'VitalityScout' },
    publisher: { '@type': 'Organization', name: 'VitalityScout' },
    datePublished: '2026-07-21',
    dateModified: '2026-12-27',
    mainEntityOfPage: URL,
  };
  const faqSchema = { ...buildFAQSchema(FAQ_ITEMS), '@id': `${URL}#faq`, url: URL };
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Guides', item: 'https://vitalityscout.com/guides' },
      { '@type': 'ListItem', position: 2, name: 'TRT Cost', item: URL },
    ],
  };

  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />

        <nav className="border-b border-gray-200 px-4 py-3 text-sm" aria-label="Breadcrumb">
          <div className="mx-auto max-w-4xl text-gray-500">
            <Link href="/guides" className="text-blue-600 hover:underline">Guides</Link>
            <span className="mx-2">/</span>
            <span className="text-gray-700">TRT Cost</span>
          </div>
        </nav>

        <section className="bg-gradient-to-b from-purple-50 to-white px-4 py-10">
          <div className="mx-auto max-w-4xl">
            <div className="mb-3 flex items-center gap-3">
              <span className="text-3xl">💪</span>
              <span className="rounded-full bg-purple-100 px-3 py-1 text-sm font-medium text-purple-700">
                Cost Guide
              </span>
            </div>
            <h1 className="mb-4 text-4xl font-bold text-gray-900">
              What does testosterone therapy cost?
            </h1>
            <p className="text-lg text-gray-700">
              To compare <Link href="/trt" className="text-purple-700 hover:underline">TRT</Link> programs,
              separate your first bill from your ongoing costs. A clinic may charge a setup fee for the
              initial exam and labs, then bill a monthly fee for treatment.
            </p>
          </div>
        </section>

        <article className="mx-auto max-w-4xl px-4 py-10">
          <h2 className="mb-2 text-2xl font-bold text-gray-900">Published TRT program fees</h2>
          <p className="mb-4 text-gray-600">{priceSummary}</p>
          <div className="space-y-4">
            {rows.map((p) => {
              const clinic = CLINIC_BY_ID.get(p.clinicId);
              const terms = getHormoneTerms(p.clinicId);
              return (
                <section key={p.clinicId} className="rounded-lg border border-purple-200 bg-purple-50 p-5">
                  <h3 className="text-lg font-bold text-gray-900">{clinic?.name ?? 'TRT program'}</h3>
                  {clinic && (
                    <Link
                      href={`/hormone-therapy/${clinic.stateSlug}/${clinic.citySlug}`}
                      className="text-sm text-purple-700 hover:underline"
                    >
                      {clinic.city}, {clinic.state}
                    </Link>
                  )}
                  <p className="mt-3 text-gray-800">
                    <strong className="text-xl">{p.display}</strong>{' '}
                    {p.medsIncluded === true ? 'with medication' : p.medsIncluded === false
                      ? 'plus medication' : '(medication coverage unspecified)'}
                  </p>
                  {terms?.note && <p className="mt-1 text-gray-800">{terms.note}</p>}
                  <a
                    href={terms?.url ?? p.citation.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-3 inline-block text-sm text-purple-700 hover:underline"
                  >
                    Clinic pricing &middot; checked {formatAsOfMonth(p.asOf, true)}
                  </a>
                </section>
              );
            })}
            {rows.length === 0 && (
              <p className="text-gray-700">No monthly program currently meets our criteria.</p>
            )}
          </div>

          {/* Methodology */}
          <h2 className="mb-2 mt-12 text-2xl font-bold text-gray-900">Methodology</h2>
          <div className="rounded-lg border border-gray-200 bg-white p-5 text-sm text-gray-700 space-y-2">
            <p>
              We check each clinic&apos;s public pricing page and link to it with the date we checked.
              A clinic may change its fees after that date.
            </p>
            <p>
              We use one regular monthly TRT program fee per clinic. We exclude introductory offers,
              starting prices and prepaid packages. Setup charges are separate from the monthly fee.
              We publish a median only when at least three clinics offer comparable prices.
            </p>
            <p>
              These examples cover the clinics we could verify. They cannot tell you what other
              clinics charge or what your own treatment will cost.
            </p>
            <p className="text-gray-500">
              Prices change and this is not medical advice. TRT requires bloodwork, a licensed
              provider, and ongoing monitoring; reconfirm pricing and what it includes directly with
              any clinic, and decide with a licensed clinician.
            </p>
          </div>

          {/* FAQ */}
          <h2 className="mb-4 mt-12 text-2xl font-bold text-gray-900">Frequently asked questions</h2>
          <div className="space-y-5">
            {FAQ_ITEMS.map((f) => (
              <div key={f.question}>
                <h3 className="mb-1 font-bold text-gray-900">{f.question}</h3>
                <p className="text-sm text-gray-700">{f.answer}</p>
              </div>
            ))}
          </div>

          {/* Internal links */}
          <div className="mt-12 rounded-lg border border-gray-200 bg-gray-50 p-6">
            <h3 className="mb-3 font-bold text-gray-900">Find and compare hormone clinics</h3>
            <ul className="space-y-1 text-sm text-blue-700">
              <li><Link href="/trt" className="hover:underline">TRT overview: online clinics, candidacy &amp; how it works</Link></li>
              <li><Link href="/hormone-therapy" className="hover:underline">Hormone therapy clinics by state</Link></li>
              <li><Link href="/guides/trt-testosterone-therapy" className="hover:underline">Complete TRT guide: symptoms, options, what to expect</Link></li>
              <li><Link href="/guides/best-online-trt-clinics" className="hover:underline">Best online TRT clinics compared</Link></li>
              <li><Link href="/labs" className="hover:underline">At-home hormone lab testing</Link></li>
            </ul>
          </div>

          {/* Disclaimer */}
          <div className="mt-8 rounded-lg border border-gray-300 bg-gray-100 p-6">
            <h3 className="mb-2 font-bold text-gray-900">Disclaimer</h3>
            <p className="text-sm text-gray-700">
              This page is general information, not medical or financial advice. Prices are gathered
              from clinic websites, are estimates, and change without notice. Testosterone therapy is a
              medical treatment that requires lab testing, a licensed prescriber, and ongoing
              monitoring. Verify all pricing and inclusions directly with the clinic, and consult a
              licensed clinician before starting or changing therapy.
            </p>
          </div>
          <GuideQuoteOffer />
        </article>
      </SidebarShell>
      <Footer />
    </main>
  );
}
