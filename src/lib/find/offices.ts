import { addressKey } from '../address-key';
import type { FinderData, Listing, ServiceKey } from './types';
import matches from '@/data/geo/finder-office-matches.json';
import { reviewedOffer } from './offers';
import { OFFICE_PRICING } from '@/data/pricing/office-pricing';
import fees from '@/data/geo/finder-fees.json';
import services from '@/data/geo/finder-services.json';

type Key = Pick<Listing, 'id' | 'place' | 'address'>;
const identity = ({ id, place, address }: Key) => JSON.stringify([id, place, addressKey(address ?? '')]);

// A building can house many practices. Only explicit, branch-level matches
// may join different names. Never use distance, a common host or an array index.
const linked = new Map<string, string>();
for (const { place, records } of matches) {
  const keys = records.map(record => identity({ ...record, place }));
  for (const key of keys) linked.set(key, keys[0]);
}

// Withhold stale branch associations and duplicate practitioner cards at
// a named practice. Keep other branches and subsequent moves eligible.
const withdrawn = new Map([
  // The old Upper West Side link redirects to a locator that no longer
  // lists Columbus Avenue. Withhold that pin pending branch confirmation.
  ['c_b23a5a58f6', '665 Columbus Ave'],
  // https://optionsmedicalweightloss.com/raleigh-nc-location-closed/
  ['c_2fcf21b20e', '8111 Creedmoor Rd, Ste 159'],
  ['c_71e55efff6', '17183 I-45 South, Suite 610, Conroe, TX 77385'],
  ['c_435aee376f', '17183 I-45 Suite 610, Shenandoah, TX 77385'],
  ['c_88d84c8a94', '18635 N Eldridge Pkwy Suite 401, Tomball, TX 77377'],
  ['c_cf48a53f58', '9312 E Raintree Dr, Scottsdale, AZ 85260'],
  ['c_52ab1e4109', '9312 E Raintree Dr, Scottsdale, AZ 85260'],
  ['c_4d7f22a279', '300 E Medical Center Blvd, Webster, TX 77598'],
]);

type ServiceEvidence = Omit<(typeof services)[number], 'service' | 'from'> & {
  from: ServiceKey; service: ServiceKey;
};

// Itemized charges are tied to one physical address and treatment. A
// chain-wide ID, one city or a price at the same pin is insufficient.
function providerHost(url?: string) {
  if (!url) return;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return; }
}

function attachFees(feeds: Record<ServiceKey, FinderData>) {
  const index = new Map(OFFICE_PRICING.map(p => [p.clinicId + ':' + p.serviceKey, p]));
  for (const scope of fees) {
    const p = index.get(scope.id + ':' + scope.serviceKey);
    if (!p || p.places?.length !== 1 || p.places[0] !== scope.place ||
        !p.serviceKey.startsWith(scope.service + '-office-')) continue;
    const item = reviewedOffer(p, {});
    if (!item || !item.source.startsWith('https://')) continue;
    const matches = feeds[scope.service as ServiceKey]?.listings.filter(row =>
      row.pin && row.id === scope.id && row.place === scope.place && row.address === scope.address);
    if (matches?.length !== 1) continue;
    const row = matches[0];
    if (providerHost(row.website) !== providerHost(item.source)) continue;
    row.more.push({ ...item, note: [item.note, scope.note].filter(Boolean).join(' · ') });
  }
}

// Work from original directory records only. A new service is never evidence
// for another service and cannot inherit its prices, estimates or quote type.
export function officeFeeds(raw: Record<ServiceKey, FinderData>): Record<ServiceKey, FinderData> {
  const index = new Map<string, Listing>();
  const offices = new Set<string>();
  for (const [service, feed] of Object.entries(raw)) {
    feed.listings = feed.listings.filter(row => !row.address || withdrawn.get(row.id) !== row.address);
    const places = new Set(feed.listings.map(row => row.place));
    feed.cities = feed.cities.filter(city => places.has(city.place));
    for (const row of feed.listings) {
      const key = identity(row);
      const office = linked.get(key);
      if (office && row.pin) row.office = office;
      index.set(service + key, row);
      offices.add(service + (row.office ?? key));
    }
  }
  for (const proof of services as ServiceEvidence[]) {
    const base = index.get(proof.from + identity(proof));
    if (!base?.pin || !base.address || base.address !== proof.address || !proof.url.startsWith('https://')) continue;
    const key = proof.service + (base.office ?? identity(base));
    if (offices.has(key)) continue;
    offices.add(key);
    const { id, name, address, place, city, state, pin, pinSource, office } = base;
    const target = raw[proof.service];
    target.listings.push({
      key: proof.service + '-also-' + base.key, id, name, address, place, city, state, pin, pinSource, office,
      website: proof.url, officeUrl: base.website === proof.url ? undefined : base.website,
      treatment: proof.treatment, tags: [], more: [], estimate: 'Ask this location for a price',
    });
    if (!target.cities.some(c => c.place === place)) {
      const center = raw[proof.from].cities.find(c => c.place === place)?.center;
      target.cities.push({ place, name: city, state, center: center ?? pin, page: false });
    }
  }
  for (const feed of Object.values(raw)) {
    feed.cities.sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
  }
  attachFees(raw);
  return raw;
}
