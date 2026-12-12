import Link from 'next/link';
import type { ReactNode } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { mapCoverage } from '@/lib/find/listings';
import { SERVICES, type ServiceKey } from '@/lib/find/types';

// Links from directory pages and guides to the clinic map (/find). Each renders
// nothing when the map has no pin to show for that service or place, so no page
// sends a reader to an empty map. Server components only: they read the
// directories at build time.

// "Hormone therapy clinics" reads better mid-sentence in lower case; "DEXA scan clinics" stays as it is.
const midSentence = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

/** From a service's hub page to that service's map. */
export function ServiceMapLink({ service }: { service: ServiceKey }) {
  const { pinned, cities } = mapCoverage(service);
  if (!pinned) return null;
  const { many } = SERVICES.find((s) => s.key === service)!;
  return (
    <div className="mt-6">
      <Link
        href={`/find?service=${service}`}
        className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white px-5 py-2.5 text-sm font-semibold text-blue-700 shadow-sm hover:border-blue-400 hover:bg-blue-50"
      >
        <MapIcon className="h-4 w-4" aria-hidden="true" />
        <span>
          <span className="hidden sm:inline">See </span>
          {pinned.toLocaleString('en-US')} {midSentence(many)} on the map
          <span className="hidden sm:inline">, in {cities.length} cities</span>
        </span>
      </Link>
    </div>
  );
}

/** From a state page to the map of each of its cities that has a pin. */
export function StateMapLinks({ service, state }: { service: ServiceKey; state: string }) {
  const cities = mapCoverage(service).cities.filter((city) => city.place.startsWith(`${state}/`));
  if (!cities.length) return null;
  return (
    <p className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-1.5 font-semibold text-gray-900">
        <MapIcon className="h-4 w-4 text-blue-700" aria-hidden="true" />
        On the map:
      </span>
      {cities.map((city) => (
        <Link key={city.place} href={`/find?service=${service}&city=${city.place}`} className="font-medium text-blue-700 hover:underline">
          {city.name}
        </Link>
      ))}
    </p>
  );
}

/** From a guide about one city to that city's map. */
export function PlaceMapLink({ service, place, className, children }: { service: ServiceKey; place: string; className?: string; children: ReactNode }) {
  if (!mapCoverage(service).cities.some((city) => city.place === place)) return null;
  return (
    <Link href={`/find?service=${service}&city=${place}`} className={className}>
      {children}
    </Link>
  );
}
