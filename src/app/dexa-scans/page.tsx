import DexaPriceLinks from '@/components/DexaPriceLinks';
import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import PriceAggregate from '@/components/PriceAggregate';
import PriceEstimateDisclaimer from '@/components/PriceEstimateDisclaimer';
import { getDexaStatesWithClinics, getDexaClinicBySlug } from '@/data/dexa-clinics-index';
import { getNationalDexaStats, getStandardDexaAsOf } from '@/lib/pricing';
import { buildFAQSchema } from '@/lib/jsonLd';
import { ServiceMapLink } from '@/components/find/MapLinks';

// Ported from the retired /dexa category page (301 → here, 2026-08-20) so the
// consolidated URL keeps the FAQ content Google was already surfacing there.
// Answers grounded in live provider data (src/lib/providers-telehealth.ts);
// prices are estimates to confirm with the provider. Visible FAQ mirrors this
// schema exactly.
const FAQ_ITEMS = [
  {
    question: 'How much does a DEXA scan cost without insurance?',
    answer: 'A cash-pay DEXA body-composition scan typically costs about $60-150. Budget providers like BodySpec charge $59.95 for a single scan in most cities (less per scan on a membership, from $39.95 a month), while full-service providers like DexaFit run about $119-199 per scan, sometimes bundled with VO2 max or RMR testing. Prices vary by city and location — confirm current pricing directly with the provider.',
  },
  {
    question: 'Is a DEXA scan covered by insurance?',
    answer: 'DEXA scans for bone-density (osteoporosis) screening are often covered when medically indicated, but DEXA scans ordered purely for body-composition or fitness tracking are generally not covered and are paid cash. Most body-composition scans listed here are cash-pay. Check with your insurer and the provider before booking.',
  },
  {
    question: 'What does a DEXA scan measure?',
    answer: 'A DEXA (DXA) scan measures body composition — total and regional body fat, lean muscle mass, visceral fat, and bone density. It is more precise than BMI or bathroom scales because it separates fat, muscle, and bone rather than estimating from weight and height.',
  },
  {
    question: 'How often should I get a DEXA scan?',
    answer: 'For body-composition tracking, many people scan once every 3-6 months to see meaningful changes in fat and muscle. Scanning more often than quarterly rarely shows change beyond normal measurement variation. Talk to a clinician about the right cadence for bone-density screening.',
  },
];

export const metadata: Metadata = {
  title: 'DEXA Scan Near Me: Body Fat & Bone Density',
  alternates: { canonical: '/dexa-scans' },
  description: 'Find a DEXA scan near you by state and city. Compare BodySpec stores and mobile units, DexaFit studios and university labs for body fat and bone density.',
};

// National DEXA chains (real, multi-city operators). Used for the explainer
// grid. University labs link to specific entries in the city directory.
const chains = [
  {
    name: 'BodySpec',
    priceRange: '$59.95/scan',
    model: 'Stores + mobile units',
    blurb: 'Among the most affordable DEXA options: $59.95 a scan in most cities ($109.95 in New York), with memberships from $39.95 a month. Stores in 15 metro areas, with mobile trucks that visit gyms and wellness centers in most of them.',
    website: 'https://www.bodyspec.com',
  },
  {
    name: 'DexaFit',
    priceRange: '$119-199/scan',
    model: 'Fixed studios (national franchise)',
    blurb: 'Premium body-composition studios bundling DEXA with RMR and VO2 max. Detailed consultations and a fuller metabolic picture in one visit.',
    website: 'https://www.dexafit.com',
  },
  {
    name: 'Fitnescity',
    priceRange: '$195-335/scan',
    model: 'Partner-lab network',
    blurb: 'Books DEXA, RMR, and VO2 max at fixed partner facilities, with a separate price list for each city. Bundles add RMR, VO2 max, bone density or a calcium score.',
    website: 'https://www.fitnescity.com',
  },
  {
    name: 'University labs',
    priceRange: '$75-200/scan',
    model: 'Research-grade (Hologic)',
    blurb: 'Exercise-physiology labs (UCLA, UCSF, and others) offer research-grade Hologic scans to the public at academic pricing.',
    campuses: ['ucla-exercise-physiology', 'ucsf-hpc'],
  },
];

export default function DexaScansHub() {
  const states = getDexaStatesWithClinics();
  const totalClinics = states.reduce((sum, state) => sum + state.count, 0);
  const nationalStats = getNationalDexaStats();
  const nationalAsOf = getStandardDexaAsOf();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    name: 'DEXA Scan Clinics Directory',
    description: 'Find DEXA scan and body-composition clinics near you across the United States.',
    author: { '@type': 'Organization', name: 'VitalityScout' },
    dateModified: '2026-08-20',
  };
  const faqSchema = {
    ...buildFAQSchema(FAQ_ITEMS),
    '@id': 'https://vitalityscout.com/dexa-scans#faq',
    url: 'https://vitalityscout.com/dexa-scans',
  };

  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />

      {/* Hero */}
      <section className="bg-gradient-to-b from-blue-50 to-white px-4 py-16">
        <div className="mx-auto max-w-4xl text-center">
          <span className="text-5xl mb-4 block">🦴</span>
          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            DEXA Scan Near You
          </h1>
          <p className="text-xl text-gray-600 mb-6">
            Find DEXA scan and body-composition studios in your city. Compare BodySpec stores and mobile units,
            DexaFit studios, and research-grade labs for body fat %, visceral fat, and bone density.
          </p>
          <div className="flex flex-wrap justify-center gap-4 text-sm">
            <span className="bg-blue-100 text-blue-800 px-4 py-2 rounded-full font-medium">
              {totalClinics} DEXA listings
            </span>
            <span className="bg-green-100 text-green-800 px-4 py-2 rounded-full font-medium">
              {states.length} {states.length === 1 ? 'State' : 'States'} Covered
            </span>
            <span className="bg-purple-100 text-purple-800 px-4 py-2 rounded-full font-medium">
              Mobile & Studio Options
            </span>
          </div>
          <ServiceMapLink service="dexa" />
        <DexaPriceLinks />
          <div className="mt-8">
            <Link
              href="/guides/cheapest-dexa-scan"
              className="inline-block text-sm font-medium text-blue-600 hover:text-blue-700"
            >
              Not sure where to start? Read the cheapest-DEXA-scan guide →
            </Link>
          </div>
        </div>
      </section>

      {/* National verified-price line */}
      {nationalStats && nationalStats.n >= 3 && (
        <section className="mx-auto max-w-4xl px-4 pt-8">
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-5 space-y-2">
            <PriceAggregate stats={nationalStats} asOf={nationalAsOf} placeLabel="the US" />
            <PriceEstimateDisclaimer />
          </div>
        </section>
      )}

      {/* Local Clinics by State */}
      <section id="local-clinics" className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">DEXA Clinics by State</h2>
        <p className="text-gray-600 mb-8">
          Find in-person DEXA scan clinics near you. Click a state to view all clinics and cities.
        </p>

        {states.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-3">
            {states.map((state) => (
              <Link
                key={state.stateSlug}
                href={`/dexa-scans/${state.stateSlug}`}
                className="block rounded-lg border-2 border-gray-200 p-6 hover:border-blue-400 hover:shadow-lg transition-all"
              >
                <div className="flex justify-between items-start mb-3">
                  <h3 className="text-xl font-bold text-gray-900">{state.state}</h3>
                  <span className="text-sm font-semibold bg-blue-100 text-blue-800 px-2 py-1 rounded">
                    {state.count} DEXA {state.count === 1 ? 'listing' : 'listings'}
                  </span>
                </div>
                <p className="text-sm text-gray-600 mb-4">
                  {state.cities.slice(0, 3).join(', ')}{state.cities.length > 3 ? `, +${state.cities.length - 3} more` : ''}
                </p>
                <span className="text-sm font-medium text-blue-600">
                  View clinics →
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-gray-600">City directories are being built. Check the national comparison on{' '}
            <Link href="/dexa-scans" className="text-blue-600 hover:underline">/dexa</Link> in the meantime.
          </p>
        )}

        <p className="mt-8 text-sm text-gray-600">
          Counts include listings that name DEXA as a service. City guides show other body composition tests separately.{' '}
          The <Link href="/guides/dexa-scan-cost-raleigh" className="font-medium text-blue-700 underline underline-offset-2">Raleigh price guide</Link>{' '}
          lists InBody tests in Raleigh and a DEXA scan in nearby Cary.
        </p>
      </section>

      {/* DEXA Chains Explainer */}
      <section id="chains" className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">The Main DEXA Providers</h2>
          <p className="text-gray-600 mb-8">
            Most cities are served by a handful of national chains plus local studios and university labs.
            Prices below are estimates — confirm current pricing directly with each provider.
          </p>

          <div className="grid gap-6 md:grid-cols-2">
            {chains.map((chain) => (
              <div key={chain.name} className="bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
                <div className="flex justify-between items-start mb-3">
                  <h3 className="text-xl font-bold text-gray-900">{chain.name}</h3>
                  <span className="text-sm font-semibold text-blue-600">{chain.priceRange}</span>
                </div>
                <p className="text-xs text-gray-500 mb-3">{chain.model}</p>
                <p className="text-sm text-gray-600 mb-4">{chain.blurb}</p>
                {chain.campuses ? (
                  <div className="flex flex-wrap gap-4">
                    {chain.campuses.map(slug => {
                      const clinic = getDexaClinicBySlug(slug);
                      return clinic && (
                        <Link key={slug} href={`/dexa-scans/${clinic.stateSlug}/${clinic.citySlug}#${clinic.slug}`}
                          className="text-sm font-medium text-blue-600 hover:underline">
                          {clinic.name} →
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <a href={chain.website} target="_blank" rel="noopener noreferrer"
                    className="text-sm font-medium text-blue-600 hover:text-blue-700">
                    Find locations →
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Learn More */}
      <section className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Learn More About DEXA Scans</h2>
        <p className="text-gray-600 mb-8">
          Understand what a DEXA scan measures and how the providers compare before you book.
        </p>

        <div className="grid gap-6 md:grid-cols-3">
          <Link href="/dexa-scans/booking-prices" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
            <span className="text-3xl mb-3 block">📊</span>
            <h3 className="font-bold text-gray-900 mb-2">DEXA Provider Comparison</h3>
            <p className="text-sm text-gray-600 mb-3">
              Compare clinic and marketplace prices for a single scan in Atlanta and Denver.
            </p>
            <span className="text-sm font-medium text-blue-600">Compare →</span>
          </Link>

          <Link href="/guides/dexa-scan-guide" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
            <span className="text-3xl mb-3 block">📖</span>
            <h3 className="font-bold text-gray-900 mb-2">DEXA Scan Guide</h3>
            <p className="text-sm text-gray-600 mb-3">
              What a DEXA scan measures, how to prep, and how to read your body-composition results.
            </p>
            <span className="text-sm font-medium text-blue-600">Read guide →</span>
          </Link>

          <Link href="/guides/bodyspec-vs-dexafit" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
            <span className="text-3xl mb-3 block">⚖️</span>
            <h3 className="font-bold text-gray-900 mb-2">BodySpec vs DexaFit</h3>
            <p className="text-sm text-gray-600 mb-3">
              Head-to-head on price, accuracy, add-on tests, and which fits your goals.
            </p>
            <span className="text-sm font-medium text-blue-600">Read comparison →</span>
          </Link>
        </div>
      </section>

      {/* Related Guides */}
      <section id="related-guides" className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">DEXA &amp; Body Composition Guides</h2>
          <p className="text-gray-600 mb-8">
            Deeper reads on cost, accuracy, eligibility, and how to use your results.
          </p>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[
              { slug: 'dexa-scan-guide', label: 'DEXA Scan Guide' },
              { slug: 'dexa-vs-inbody-vs-bodpod', label: 'DEXA vs InBody vs Bod Pod' },
              { slug: 'cheapest-dexa-scan', label: 'Cheapest DEXA Scan' },
              { slug: 'are-dexa-scans-worth-it', label: 'Are DEXA Scans Worth It?' },
              { slug: 'is-dexa-scan-hsa-fsa-eligible', label: 'Is a DEXA Scan HSA/FSA Eligible?' },
              { slug: 'how-to-read-dexa-results', label: 'How to Read Your DEXA Results' },
              { slug: 'how-often-should-you-get-a-dexa-scan', label: 'How Often Should You Get a DEXA Scan?' },
              { slug: 'vo2-max-test-cost', label: 'VO2 Max Test Cost' },
              { slug: 'rmr-test-cost', label: 'RMR Test Cost' },
              { slug: 'bodyspec-dexa-scan-cost', label: 'BodySpec DEXA Scan Cost' },
              { slug: 'dexafit-cost', label: 'DexaFit Cost' },
            ].map((guide) => (
              <Link
                key={guide.slug}
                href={`/guides/${guide.slug}`}
                className="block bg-white rounded-lg border border-gray-200 p-4 hover:border-blue-400 hover:shadow-lg transition-all"
              >
                <span className="text-sm font-medium text-blue-600">{guide.label} →</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ — mirrors the FAQPage schema exactly */}
      <section className="px-4 py-12 bg-gray-50">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">DEXA Scan FAQ</h2>
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="group border-b border-gray-200 py-5">
              <summary className="flex cursor-pointer items-start justify-between text-lg font-semibold text-gray-900 hover:text-blue-600">
                <span className="pr-4">{item.question}</span>
                <span className="text-blue-600 group-open:rotate-180 transition-transform">▼</span>
              </summary>
              <p className="mt-3 text-gray-700">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <MedicalDisclaimer />
      </SidebarShell>
      <Footer />
    </main>
  );
}
