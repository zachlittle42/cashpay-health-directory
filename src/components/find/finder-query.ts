import { SERVICES, type City, type FinderFilter } from '@/lib/find/types';

// A shared view is a directory search, never the visitor's position, map bounds or chosen clinic.
export function readFinderQuery(search: string) {
  const params = new URLSearchParams(search);
  const one = (key: string) => params.getAll(key).length === 1 ? params.get(key) : null;
  const service: FinderFilter = SERVICES.find((s) => s.key === one('service'))?.key ?? 'all';
  const city = one('city') ?? '';
  return {
    service,
    place: /^[a-z-]+\/[a-z0-9-]+$/.test(city) ? city : '',
    verifiedOnly: one('verified') === '1',
  };
}

export function finderPath(service: FinderFilter, city: Pick<City, 'place'> | undefined, verifiedOnly: boolean) {
  const query = [
    service !== 'all' ? `service=${service}` : '',
    city ? `city=${city.place}` : '',
    verifiedOnly ? 'verified=1' : '',
  ].filter(Boolean).join('&');
  return '/find' + (query ? '?' + query : '');
}
