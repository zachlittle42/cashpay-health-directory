import type { Metadata } from 'next';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import { combineFeeds } from '@/components/find/combine';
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
    means: 'We read the price on the clinic\u2019s own website. The card links to that page and shows the month we read it. The headline is what one visit costs anyone; membership plans and members-only rates are listed under it, with their label. Where a clinic publishes only a membership, that fee leads and is marked as a membership.',
  },
  {
    ok: false,
    term: 'Price not verified',
    means: 'We have not found a published price for this clinic. Any figure shown is the directory\u2019s estimate, so ask the clinic.',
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
      answer: `The map plots ${pinned.toLocaleString('en-US')} clinics in ${cities} US cities: ${perService.slice(0, -1).join(', ')} and ${perService[perService.length - 1]}. A clinic listed under two services is counted under each, and once in the total.`,
    },
    {
      question: 'Where do the prices on the map come from?',
      answer: 'A price marked \u201cPrice verified\u201d was read on the clinic\u2019s own website. The card links to that page and shows the month we read it. \u201cPrice not verified\u201d means we have not found a published price, and any figure shown is the directory\u2019s estimate.',
    },
    {
      question: 'What does a pin on the map show?',
      answer: 'In All types, a pin shows the service. When you select a service, a pin shows the price we read on the clinic\u2019s own site, or \u201cQuote\u201d where we have not verified one. A clinic whose location we could not verify is listed under its city, without a pin.',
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
        <ClinicFinder />
      </div>

      {/* The same clinics as plain links, for anyone (or anything) not using the map. */}
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <nav aria-label="Breadcrumb" className="mb-4 flex gap-2 text-sm text-gray-500">
          <Link href="/" className="hover:text-blue-600">Home</Link>
          <span>/</span>
          <span className="text-gray-900">Clinic map</span>
        </nav>
        <h2 className="text-2xl font-bold text-gray-900">Every city on the map</h2>
        <p className="mt-2 max-w-3xl text-gray-600">
          The map plots {pinned.toLocaleString('en-US')} clinics in {cities} US cities. Choose a service to see a price we read from the
          clinic&rsquo;s own site, or &ldquo;Quote&rdquo; where we have not verified one. A clinic whose location we could not
          verify is listed under its city, without a pin. Choose a city to open its guide or view its clinics on the map.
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
          Every clinic carries two checks, on the map and on its city page: its price and its location.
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
