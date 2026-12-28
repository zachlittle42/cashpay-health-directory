import { addressKey } from '@/lib/address-key';
import { SERVICES, type City, type FinderData, type FinderListing, type ServiceKey } from '@/lib/find/types';

export type Feeds = Partial<Record<ServiceKey, FinderData>>;
export type ViewData = { cities: City[]; listings: FinderListing[] };

// Merge in service order, independent of response order. Keep different branches
// and providers sharing a building separate. Each offer retains its own quote.
export function combineFeeds(data: Feeds): ViewData | undefined {
  const cities = new Map<string, City>();
  const locations = new Map<string, FinderListing>();
  for (const { key: service } of SERVICES) {
    const feed = data[service];
    if (!feed) continue;
    for (const city of feed.cities) {
      const existing = cities.get(city.place);
      if (!existing?.center) cities.set(city.place, { ...city, page: false });
    }
    for (const item of feed.listings) {
      const id = JSON.stringify([item.id, item.place, addressKey(item.address || '')]);
      const entry = { ...item, service };
      const previous = locations.get(id);
      if (!previous) locations.set(id, entry);
      else {
        // Prefer a verified price in the combined view. Never borrow it for a different service.
        const { alternatives = [], ...first } = previous;
        locations.set(id, entry.price && !first.price
          ? { ...entry, alternatives: [first, ...alternatives] }
          : { ...first, alternatives: [...alternatives, entry] });
      }
    }
  }
  if (!SERVICES.some(({ key }) => data[key])) return undefined;
  return {
    listings: Array.from(locations.values()),
    cities: Array.from(cities.values()).sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name)),
  };
}
