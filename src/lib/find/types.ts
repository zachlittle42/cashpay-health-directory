// What the clinic map (/find) passes between the server and the browser.

export const SERVICES = [
  { key: 'dexa', label: 'DEXA scans', one: 'DEXA scan', many: 'DEXA scan clinics', directory: '/dexa-scans' },
  { key: 'hormone', label: 'Hormone therapy', one: 'Hormone therapy', many: 'Hormone therapy clinics', directory: '/hormone-therapy' },
  { key: 'weight-loss', label: 'Weight loss', one: 'Weight loss program', many: 'Weight loss clinics', directory: '/weight-loss' },
  { key: 'med-spa', label: 'Med spa', one: 'Med spa treatment', many: 'Med spas', directory: '/med-spa' },
] as const;

export type ServiceKey = (typeof SERVICES)[number]['key'];

/** A price read from the clinic's own site, with the month it was checked. */
export interface ListingPrice {
  label: string;   // as the directory prints it: "$59.95/scan"
  short: string;   // for the map pin: "$59.95", "$199/mo"
  amount: number;
  what: string;    // what it buys: "DEXA scan", "Botox"
  asOf: string;    // "Jul 2026"
  source: string;  // the page the price was read from
  note?: string;   // "medication included"
  // Prices compare only within a group: "one DEXA scan", "a month, medication included", "Botox, per unit".
  group?: string;
}

export interface Listing {
  key: string;             // unique on the map
  id: string;              // the clinic's id; a chain shares one across its cities
  name: string;
  address?: string;
  city: string;
  state: string;
  place: string;           // "texas/austin"
  pin?: [number, number];  // [latitude, longitude]; absent when the address has no confident match
  pinSource?: 'clinic' | 'census';
  treatment?: string;      // optional, narrower than the directory category
  price?: ListingPrice;
  terms?: import('../hormone-terms').HormoneTerms;
  more: { label: string; price: string; source?: string; asOf?: string; note?: string }[];
  treatments?: string[];   // directory services, independent of price evidence
  office?: string;         // reviewed physical match across different records
  estimate: string;        // the directory's own unverified figure
  rating?: number;
  reviews?: number;
  reviewSource?: string;
  tags: string[];
  website: string;
  officeUrl?: string;
}

export interface City {
  place: string;
  name: string;
  state: string;
  page: boolean;              // the directory has a page for this city
  center?: [number, number];  // the middle of its pinned clinics, in any service
}

export interface FinderData {
  listings: Listing[];
  cities: City[];
}

// "All" is a view over the four existing feeds, never a treatment or a data route.
export type FinderFilter = ServiceKey | 'all';
export const ALL_TYPES = { key: 'all', label: 'All types', many: 'Clinics', one: undefined, directory: undefined } as const;
export const FILTERS = [ALL_TYPES, ...SERVICES] as const;
export type ServiceListing = Listing & { service: ServiceKey };
export type FinderListing = ServiceListing & { alternatives?: ServiceListing[] };

// A component makes the clinic discoverable. It never becomes a comparable
// program total. Estimates, unlinked terms and legacy rows without proof fail closed.
export function checkedItems(l: Listing) {
  return (l.more ?? []).filter(item => item.asOf && item.price && item.label && item.source && /^https?:\/\//.test(item.source));
}

export function priceCount(l: Listing) {
  return Number(Boolean(l.price)) + checkedItems(l).length;
}

export function hasPrice(l: Listing) {
  return Boolean(l.price) || checkedItems(l).length > 0;
}
