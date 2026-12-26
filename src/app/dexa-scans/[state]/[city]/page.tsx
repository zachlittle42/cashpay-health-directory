import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import PriceBadge from '@/components/PriceBadge';
import PriceAggregate from '@/components/PriceAggregate';
import PriceEstimateDisclaimer from '@/components/PriceEstimateDisclaimer';
import LocationCheck from '@/components/LocationCheck';
import { PriceNotVerified } from '@/components/Verified';
import { getDexaClinicsByCity, getDexaCitiesWithClinics, getOtherTestsByCity } from '@/data/dexa-clinics-index';
import { getCityPricingStats, getStandardDexaPrice, getStandardDexaAsOf } from '@/lib/pricing';
import { DEXA_STATES } from '@/lib/dexa-clinic-types';
import { gridRobots } from '@/lib/indexability';
import MapLink from '@/components/find/MapLink';
import { QuoteTopic } from '@/components/quote/QuoteProvider';
import RequestQuoteButton from '@/components/quote/RequestQuoteButton';
import { AFTER_QUOTE_BUTTON } from '@/components/quote/styles';

interface Props {
  params: Promise<{ state: string; city: string }>;
}

// City-specific DEXA cost guides, keyed by `${stateSlug}/${citySlug}`.
// When a city has a dedicated cost guide, the directory page links to it
// (reciprocal internal link — the guide already links back to this page).
const CITY_COST_GUIDES: Record<string, string> = {
  'new-york/new-york-city': 'dexa-scan-cost-new-york',
  'california/los-angeles': 'dexa-scan-cost-los-angeles',
  'california/san-francisco': 'dexa-scan-cost-san-francisco',
  'california/san-diego': 'dexa-scan-cost-san-diego',
  'california/orange-county': 'dexa-scan-cost-orange-county',
  'texas/houston': 'dexa-scan-cost-houston',
  'texas/austin': 'dexa-scan-cost-austin',
  'texas/dallas': 'dexa-scan-cost-dallas',
  'illinois/chicago': 'dexa-scan-cost-chicago',
  'arizona/phoenix': 'dexa-scan-cost-phoenix',
  'washington/seattle': 'dexa-scan-cost-seattle',
  'nevada/las-vegas': 'dexa-scan-cost-las-vegas',
  'florida/miami': 'dexa-scan-cost-miami',
  'colorado/denver': 'dexa-scan-cost-denver',
  'washington-dc/washington': 'dexa-scan-cost-washington-dc',
  'tennessee/nashville': 'dexa-scan-cost-nashville',
  'north-carolina/raleigh': 'dexa-scan-cost-raleigh',
  'massachusetts/boston': 'dexa-scan-cost-boston',
  'georgia/atlanta': 'dexa-scan-cost-atlanta',
};

export async function generateStaticParams() {
  const params: { state: string; city: string }[] = [];

  for (const state of DEXA_STATES) {
    const cities = getDexaCitiesWithClinics(state.slug);
    for (const city of cities) {
      params.push({
        state: state.slug,
        city: city.citySlug,
      });
    }
  }

  return params;
}

function formatCityName(citySlug: string): string {
  return citySlug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function listingSummary(city: string, count: number, alternatives: number) {
  const main = `Explore ${count} DEXA ${count === 1 ? 'listing' : 'listings'} in the ${city} area.`;
  return alternatives
    ? `${main} See ${alternatives} other body composition ${alternatives === 1 ? 'option' : 'options'} separately.`
    : `${main} Check prices, locations and available tests before booking.`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { state: stateSlug, city: citySlug } = await params;
  const stateInfo = DEXA_STATES.find((s) => s.slug === stateSlug);

  if (!stateInfo) {
    return { title: 'Not Found' };
  }

  const clinics = getDexaClinicsByCity(stateSlug, citySlug);
  const cityName = clinics.length > 0 ? clinics[0].city : formatCityName(citySlug);

  return {
    title: `DEXA Scans near ${cityName}, ${stateInfo.name}`,
    description: listingSummary(cityName, clinics.length, getOtherTestsByCity(stateSlug, citySlug).length),
    alternates: { canonical: `/dexa-scans/${stateSlug}/${citySlug}` },
    // Thin-content guard: noindex,follow below MIN_CLINICS_FOR_INDEX (see @/lib/indexability).
    ...gridRobots(clinics.length),
  };
}

export default async function CityDexa({ params }: Props) {
  const { state: stateSlug, city: citySlug } = await params;
  const stateInfo = DEXA_STATES.find((s) => s.slug === stateSlug);

  if (!stateInfo) {
    notFound();
  }

  const clinics = getDexaClinicsByCity(stateSlug, citySlug);
  const allCities = getDexaCitiesWithClinics(stateSlug);

  if (clinics.length === 0) {
    notFound();
  }

  const cityName = clinics[0].city;
  const alternatives = getOtherTestsByCity(stateSlug, citySlug);
  const summary = listingSummary(cityName, clinics.length, alternatives.length);
  const cityCostGuide = CITY_COST_GUIDES[`${stateSlug}/${citySlug}`];

  // Verified-pricing layer (standard dexa-scan prices only). Aggregate line
  // renders at >= 3 priced clinics; the standing disclaimer renders once
  // whenever the page carries any verified price.
  const clinicIds = clinics.map((c) => c.id);
  // A chain's price can differ by city, so every lookup is for this city.
  const place = `${stateSlug}/${citySlug}`;
  const cityStats = getCityPricingStats(clinicIds, place);
  const priceAsOf = getStandardDexaAsOf(clinicIds, place);
  const hasVerifiedPricing = clinics.some((c) => getStandardDexaPrice(c.id, place));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    name: `DEXA Scans near ${cityName}, ${stateInfo.name}`,
    description: summary,
    author: { '@type': 'Organization', name: 'VitalityScout' },
    dateModified: '2026-06-10',
  };

  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <QuoteTopic service="DEXA scan" where={`${cityName}, ${stateInfo.name}`} />
      <SidebarShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Hero */}
      <section className="bg-gradient-to-b from-blue-50 to-white px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <div className="flex flex-wrap gap-2 text-sm text-gray-500 mb-4">
            <Link href="/dexa-scans" className="hover:text-blue-600">DEXA Scans</Link>
            <span>/</span>
            <Link href="/dexa-scans" className="hover:text-blue-600">Find Near You</Link>
            <span>/</span>
            <Link href={`/dexa-scans/${stateSlug}`} className="hover:text-blue-600">{stateInfo.name}</Link>
            <span>/</span>
            <span className="text-gray-900">{cityName}</span>
          </div>

          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            DEXA Scans near {cityName}
          </h1>
          <p className="text-xl text-gray-600 mb-6">{summary}</p>
          <div className="flex flex-wrap gap-4 text-sm">
            <a href="#dexa-listings" className="rounded-full bg-blue-100 px-3 py-1.5 font-medium text-blue-800 hover:underline">
              {clinics.length} DEXA {clinics.length === 1 ? 'listing' : 'listings'}
            </a>
            {alternatives.length > 0 && (
              <a href="#other-tests" className="rounded-full bg-gray-100 px-3 py-1.5 font-medium text-gray-800 hover:underline">
                {alternatives.length} other {alternatives.length === 1 ? 'option' : 'options'}
              </a>
            )}
          </div>
        </div>
      </section>

      <section id="dexa-listings" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-4">DEXA scans near {cityName}</h2>
        <MapLink service="dexa" place={`${stateSlug}/${citySlug}`} clinics={clinics} />

        {(cityStats && cityStats.n >= 3) || hasVerifiedPricing ? (
          <div className="mb-8 space-y-2">
            {cityStats && cityStats.n >= 3 && (
              <PriceAggregate stats={cityStats} asOf={priceAsOf} placeLabel={cityName} />
            )}
            {hasVerifiedPricing && <PriceEstimateDisclaimer />}
          </div>
        ) : null}

        <div className="space-y-6">
          {clinics.map((clinic) => (
            <div key={clinic.slug} id={clinic.slug} className="scroll-mt-20 bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
              <div className="flex flex-col md:flex-row md:justify-between md:items-start gap-4">
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3 mb-2">
                    <h3 className="text-xl font-bold text-gray-900">{clinic.name}</h3>
                    {clinic.mobile && (
                      <span className="text-xs px-2 py-0.5 rounded bg-blue-50 text-blue-700">Mobile Unit</span>
                    )}
                    {clinic.equipment && (
                      <span className="text-xs px-2 py-0.5 rounded bg-purple-50 text-purple-700">{clinic.equipment} equipment</span>
                    )}
                  </div>

                  <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-gray-500">
                    {clinic.address && <span>{clinic.address}</span>}
                    <LocationCheck address={clinic.address} className="text-xs" />
                  </p>
                  <p className="text-gray-600 mb-4">{clinic.description}</p>

                  <div className="flex flex-wrap gap-2 mb-4">
                    {clinic.scanTypes.map((scan) => (
                      <span key={scan} className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded font-medium">
                        {scan}
                      </span>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-3 text-sm text-gray-600">
                    {clinic.highlights.map((h) => (
                      <span key={h} className="flex items-center gap-1">
                        <span className="text-blue-500">✓</span> {h}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="md:text-right md:min-w-[200px]">
                  {getStandardDexaPrice(clinic.id, place) ? (
                    <PriceBadge clinicId={clinic.id} place={place} />
                  ) : (
                    <>
                      <div className="text-2xl font-bold text-blue-600 mb-1">{clinic.priceRange}</div>
                      <PriceNotVerified estimate={clinic.priceRange} className="mb-2" />
                    </>
                  )}
                  {clinic.membership && (
                    <div className="text-sm text-gray-600 mb-2">{clinic.membership}</div>
                  )}
                  {clinic.rating && (
                    <div className="text-sm text-gray-600 mb-3">
                      <span className="text-yellow-500">★</span> {clinic.rating} ({clinic.reviewCount} {clinic.reviewSource} reviews)
                    </div>
                  )}
                  <div className="text-sm text-gray-500 mb-4">
                    Best for: {clinic.bestFor}
                  </div>
                  <div className="flex flex-col gap-2">
                    <RequestQuoteButton placement="dexa_city_card" clinicId={clinic.id} clinicName={clinic.name} service="DEXA scan" where={`${clinic.city}, ${clinic.state}`} />
                    <a
                      href={clinic.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`block text-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium ${AFTER_QUOTE_BUTTON}`}
                    >
                      Visit Website
                    </a>
                    {clinic.phone && (
                      <a
                        href={`tel:${clinic.phone}`}
                        className="block text-center px-4 py-2 border border-gray-200 rounded-lg hover:border-blue-400 font-medium"
                      >
                        {clinic.phone}
                      </a>
                    )}
                    <Link href="/for-clinics" className="inline-flex min-h-11 items-center justify-center text-center text-sm font-medium text-blue-700 underline underline-offset-4">
                      Update this listing or report an error
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {alternatives.length > 0 && (
        <section id="other-tests" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-12">
          <h2 className="text-2xl font-bold text-gray-900">Other body composition tests near {cityName}</h2>
          <p className="mt-2 mb-6 text-gray-600">
            These listings have no DEXA service on record. Their estimates cover different tests.
            Confirm the test and price directly with the clinic.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {alternatives.map(clinic => (
              <article key={clinic.slug} className="rounded-lg border border-gray-200 bg-gray-50 p-6">
                <p className="text-sm font-semibold text-gray-700">{clinic.scanTypes.join(' · ')}</p>
                <h3 className="mt-1 text-lg font-semibold text-gray-900">{clinic.name}</h3>
                <p className="mt-2 text-sm text-gray-600">{clinic.address}</p>
                <p className="mt-3 text-gray-700">{clinic.description}</p>
                <p className="mt-4 font-semibold text-gray-900">{clinic.priceRange}</p>
                <PriceNotVerified estimate={clinic.priceRange} />
                {clinic.membership && <p className="mt-1 text-sm text-gray-600">{clinic.membership}</p>}
                <div className="mt-4 flex flex-wrap gap-4 font-medium text-blue-700">
                  <a href={clinic.website} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    Visit clinic website
                  </a>
                  {clinic.phone && <a href={`tel:${clinic.phone}`} className="hover:underline">{clinic.phone}</a>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Other Cities */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">
            Other {stateInfo.name} Cities
          </h2>
          <div className="flex flex-wrap gap-3">
            {allCities
              .filter((c) => c.citySlug !== citySlug)
              .map((city) => (
                <Link
                  key={city.citySlug}
                  href={`/dexa-scans/${stateSlug}/${city.citySlug}`}
                  className="px-4 py-2 bg-white rounded-lg border border-gray-200 hover:border-blue-400 text-sm font-medium"
                >
                  {city.city} ({city.count})
                </Link>
              ))}
            <Link
              href={`/dexa-scans/${stateSlug}`}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-medium"
            >
              All {stateInfo.name} Clinics
            </Link>
          </div>
        </div>
      </section>

      {/* Compare BodySpec vs DexaFit cross-sell */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <div className="bg-blue-50 rounded-lg p-6 border border-blue-200">
          <h2 className="text-xl font-bold text-blue-900 mb-3">BodySpec vs DexaFit: Which Should You Pick?</h2>
          <p className="text-blue-800 mb-4">
            Compare these national chains and check the local listings above for availability near {cityName}.
          </p>
          <div className="flex flex-wrap gap-3">
            {cityCostGuide && (
              <Link
                href={`/guides/${cityCostGuide}`}
                className="inline-block px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium"
              >
                {cityName} DEXA Cost Guide →
              </Link>
            )}
            <Link
              href="/guides/bodyspec-vs-dexafit"
              className={`inline-block px-4 py-2 rounded-lg font-medium ${cityCostGuide ? 'border border-blue-300 text-blue-700 hover:bg-blue-100' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
            >
              BodySpec vs DexaFit →
            </Link>
            <Link
              href="/dexa-scans"
              className="inline-block px-4 py-2 border border-blue-300 text-blue-700 rounded-lg hover:bg-blue-100 font-medium"
            >
              Compare DEXA Nationally →
            </Link>
            <Link
              href="/guides/dexa-scan-guide"
              className="inline-block px-4 py-2 border border-blue-300 text-blue-700 rounded-lg hover:bg-blue-100 font-medium"
            >
              Read the DEXA Scan Guide →
            </Link>
          </div>
        </div>
      </section>

      <MedicalDisclaimer />
      </SidebarShell>
      <Footer />
    </main>
  );
}
