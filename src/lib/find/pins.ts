import geo from '@/data/geo/clinic-coordinates.json';
import { addressKey } from '@/lib/address-key';

const PINS = geo.coordinates as Record<string, number[] | undefined>;

/** Where an address sits on the map, as [latitude, longitude], when the geocoder matched it. */
export function pinFor(address: string | undefined): [number, number] | undefined {
  const pin = address ? PINS[addressKey(address)] : undefined;
  return pin && [pin[0], pin[1]];
}
