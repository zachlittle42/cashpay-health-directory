import Link from 'next/link';
import { Map as MapIcon } from 'lucide-react';
import { pinFor } from '@/lib/find/pins';
import type { ServiceKey } from '@/lib/find/types';

/** From a city page to the same clinics on the map, when at least one of them has a pin. */
export default function MapLink({ service, place, clinics }: { service: ServiceKey; place: string; clinics: { address?: string }[] }) {
  if (!clinics.some((clinic) => pinFor(clinic.address))) return null;
  return (
    <Link href={`/find?service=${service}&city=${place}`} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:underline">
      <MapIcon className="h-4 w-4" aria-hidden="true" />
      See these clinics on the map
    </Link>
  );
}
