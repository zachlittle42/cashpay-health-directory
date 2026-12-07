import type { Metadata } from 'next';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import ClinicFinder from '@/components/find/ClinicFinder';
import { finderData } from '@/lib/find/listings';
import { SERVICES } from '@/lib/find/types';

const TITLE = 'Clinic Map: Compare Cash Prices Near You';
const DESCRIPTION =
  "See DEXA scan, hormone therapy, weight loss and med spa clinics on one map, with prices read from each clinic's own site. Compare clinics city by city.";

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
  const pinned = new Set(services.flatMap((service) =>
    service.listings.filter((listing) => listing.pin).map((listing) => `${listing.id} ${listing.address}`))).size;
  const cities = new Set(services.flatMap((service) => service.cities.filter((city) => city.center).map((city) => city.place))).size;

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
          The map plots {pinned.toLocaleString('en-US')} clinics in {cities} US cities. A pin shows a price we read from the
          clinic&rsquo;s own site, or &ldquo;Quote&rdquo; where we have not verified one. Each city below also has a full guide.
        </p>
        {services.map((service) => (
          <div key={service.key} className="mt-8">
            <h3 className="text-lg font-semibold text-gray-900">{service.many}</h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {service.cities.filter((city) => city.page).map((city) => (
                <li key={city.place}>
                  <Link
                    href={`${service.directory}/${city.place}`}
                    className="inline-block rounded-full border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:border-blue-300 hover:text-blue-700"
                  >
                    {city.name}, {city.state}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-8 max-w-3xl text-sm text-gray-500">
          Prices come from clinic websites and can change, so confirm with the clinic before you book. This page is
          information, not medical advice; talk to your physician about what is right for you.
        </p>
      </section>

      <Footer />
    </main>
  );
}
