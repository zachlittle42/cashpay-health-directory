import type { Metadata } from 'next';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import { combineFeeds } from '@/components/find/combine';
import internationalOffices from '@/data/international/offices.json';
import internationalAreas from '@/data/international/areas.json';
import { mainPins, type Office, type Area } from '@/lib/find/international';
import ClinicFinder from '@/components/find/ClinicFinder';
import { NotVerified, Verified } from '@/components/Verified';
import { finderData } from '@/lib/find/listings';
import { buildFAQSchema } from '@/lib/jsonLd';
import { SERVICES } from '@/lib/find/types';

const TITLE = 'Clinic Map: Compare Cash Prices Near You';
const DESCRIPTION =
  "See DEXA scan, hormone therapy, weight loss and med spa clinics on one map, with prices read from each clinic's own site. Compare clinics city by city.";

// "Hormone therapy clinics" reads better mid-sentence in lower case; "DEXA scan clinics" stays as it is.
const midSentence = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

// The definitions behind the marks on every clinic card.
const CHECKS = [
  {
    ok: true,
    term: 'Price verified',
    means: 'We checked a specific fee on the provider’s own site. Expand the clinic to see the item, billing unit, source and month checked. A lab fee, membership or starting price covers only the item shown. We compare regular prices for the same service and unit separately.',
  },
  {
    ok: false,
    term: 'Price not verified',
    means: 'We do not have a verified fee for this service at this office. The clinic may list other fees or provide a personalized quote. Estimates are excluded from verified prices.',
  },
  {
    ok: true,
    term: 'Street matched',
    means: 'The street address matched US Census Bureau data. These pins are approximate. A “Clinic map pin” instead uses the provider’s published coordinates. Confirm the street address and suite before traveling.',
  },
  {
    ok: false,
    term: 'Location not verified',
    means: 'We have no street address for the listing, or its address did not match. The clinic is listed under its city and left off the map. Mobile units and telehealth services are often in this group.',
  },
];

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // The map keeps its view in the address (?service=…&city=…); every view is this one page.
  alternates: { canonical: '/find' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/find' },
};

export default function FindPage() {
  const abroad = mainPins(internationalOffices as Office[], internationalAreas as Area[]);
  const services = SERVICES.map((service) => ({ ...service, ...finderData(service.key) }));
  // One clinic can be listed under two services: count each clinic at each address once.
  const combined = combineFeeds(Object.fromEntries(services.map(feed => [feed.key, feed])));
  const pinned = combined?.listings.filter(listing => listing.pin).length ?? 0;
  const cities = new Set(services.flatMap((service) => service.cities.filter((city) => city.center).map((city) => city.place))).size;
  const onMap = (service: (typeof services)[number]) => service.listings.filter((listing) => listing.pin).length;
  const perService = services.map((service) => `${onMap(service).toLocaleString('en-US')} ${midSentence(service.many)}`);

  // Shown on the page and sent to search engines as the same text.
  const faq = [
    {
      question: 'How do I find a cash-pay clinic near me?',
      answer: 'The map opens with all four clinic types. Narrow it to one service, choose a city or tap \u201cNear me\u201d to sort clinics by distance. Your location stays in your browser.',
    },
    {
      question: 'How many clinics are on the map?',
      answer: `The map plots ${pinned.toLocaleString('en-US')} clinics in ${cities} US cities: ${perService.slice(0, -1).join(', ')} and ${perService[perService.length - 1]}. A clinic offering several services appears in each relevant category and counts once in the total.`,
    },
    {
      question: 'Where do the prices on the map come from?',
      answer: 'Each verified item links to the clinic’s website and shows when we checked it. The verified prices filter includes offices with at least one checked fee in the selected category. A single fee may cover only part of your care.',
    },
    {
      question: 'What does a pin on the map show?',
      answer: 'Each pin represents one clinic location. In All types, a pin shows the service or the number of service categories. Select the clinic and switch categories to see its fees. A service pin shows a regular price, a count of individual fees or Quote. Clinics without a matched address appear in city lists only.',
    },
    {
      question: 'Which services does the map cover?',
      answer: 'Four: DEXA scans, hormone therapy, weight loss programs and med spa treatments. Prices are compared only like for like, such as one DEXA scan, Botox per unit, or a month of treatment with the medication included.',
    },
    {
      question: 'Does \u201cverified\u201d mean VitalityScout recommends the clinic?',
      answer: 'No. Verified means we checked the listing against a source: the clinic\u2019s own website for a price, US Census Bureau address data for a location. Other pins marked “Clinic map pin” are from the provider. It does not mean we visited the clinic or vouch for its care.',
    },
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: TITLE,
        description: DESCRIPTION,
        url: 'https://vitalityscout.com/find',
        isPartOf: { '@type': 'WebSite', name: 'VitalityScout', url: 'https://vitalityscout.com' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vitalityscout.com' },
          { '@type': 'ListItem', position: 2, name: 'Clinic map', item: 'https://vitalityscout.com/find' },
        ],
      },
    ],
  };

  return (
    <main className="bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(buildFAQSchema(faq)) }} />

      {/* The map and its list fill the screen under the header, like an app. h-screen is for browsers without dvh. */}
      <div className="flex h-screen flex-col supports-[height:100dvh]:h-dvh">
        <Navigation />
        <ClinicFinder abroad={abroad} />
      </div>

      {/* The same clinics as plain links, for anyone (or anything) not using the map. */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-4 flex gap-2 text-sm text-gray-500">
          <Link href="/" className="hover:text-blue-600">Home</Link>
          <span>/</span>
          <span className="text-gray-900">Clinic map</span>
        </nav>
        <h2 className="text-2xl font-bold text-gray-900">Explore the map</h2>
        <p className="mt-3 text-gray-700">
          <Link className="font-semibold text-blue-700 hover:underline" href="/find/international" prefetch={false}>Browse international clinics</Link>
          {' '}for {abroad.length} locations with sourced pins, address-only listings and separate public registers. Select All types to see international pins on this map.
        </p>
        <p className="mt-2 max-w-3xl text-gray-600">
          The map plots {pinned.toLocaleString('en-US')} clinics in {cities} US cities. Open a clinic to switch services, see individual fees and check the source for each price.
          Clinics without a confirmed location appear in the city list only. Choose a city to open its guide or view its clinics on the map.
        </p>
        {services.map((service) => (
          <details key={service.key} className="mt-5 rounded-xl border border-gray-200 px-4 py-3">
            <summary className="cursor-pointer text-base font-semibold text-gray-900">
              {service.many}{' '}
              <span className="text-sm font-normal text-gray-500">
                ({service.listings.length.toLocaleString('en-US')} listed, {onMap(service).toLocaleString('en-US')} on the map)
              </span>
            </summary>
            <ul className="mt-3 flex flex-wrap gap-2">
              {service.cities.map((city) => (
                <li key={city.place}>
                  <a
                    href={city.page ? `${service.directory}/${city.place}` : `/find?service=${service.key}&city=${city.place}`}
                    className="inline-block rounded-full border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:border-blue-300 hover:text-blue-700"
                  >
                    {city.name}, {city.state}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        ))}
        <h2 id="verified" className="mt-12 scroll-mt-6 text-2xl font-bold text-gray-900">What &ldquo;verified&rdquo; means</h2>
        <p className="mt-2 max-w-3xl text-gray-600">
          Location applies to the office. Price verification applies to each service or fee shown.
        </p>
        <dl className="mt-5 grid max-w-5xl gap-3 sm:grid-cols-2">
          {CHECKS.map((check) => (
            <div key={check.term} className="rounded-xl border border-gray-200 p-5">
              <dt className="text-sm">{check.ok ? <Verified>{check.term}</Verified> : <NotVerified>{check.term}</NotVerified>}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-gray-600">{check.means}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 max-w-3xl text-sm text-gray-600">
          Verified means we checked the listing against a source. It does not mean we visited the clinic or vouch for its
          care. Run a clinic?{' '}
          <Link href="/for-clinics" className="font-medium text-blue-700 hover:underline">See how the price-verified badge works</Link>.
        </p>

        <h2 id="questions" className="mt-12 scroll-mt-6 text-2xl font-bold text-gray-900">Questions about the map</h2>
        <dl className="mt-5 max-w-3xl space-y-5">
          {faq.map((item) => (
            <div key={item.question}>
              <dt className="font-semibold text-gray-900">{item.question}</dt>
              <dd className="mt-1 leading-relaxed text-gray-600">{item.answer}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-8 max-w-3xl text-sm text-gray-500">
          Prices come from clinic websites and can change, so confirm with the clinic before you book. This page is
          information, not medical advice; talk to your physician about what is right for you.
        </p>
      </section>

      <Footer />
    </main>
  );
}
