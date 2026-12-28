// Builds the clinic map's data from the four US directories, their verified
// prices and the geocoded coordinates. Server-only: the browser gets the result
// as JSON from /find/data/<service>.

import type { ClinicPrice, PriceType } from '@/lib/pricing-types';
import { HORMONE_PRICING, appliesIn, formatAsOfMonth, formatPrice, getGlp1ProgramPrice, getHormoneProgramPrice, getMedspaClinicBadgeRows, getStandardDexaPrice } from '@/lib/pricing';
import { FINDER_PRICING, FINDER_PRICE_NOTES } from '@/data/geo/finder-rates';
import { DEXA_PRICING } from '@/data/pricing/dexa-pricing';
import { getHormoneTerms } from '@/lib/hormone-terms';
import { WEIGHTLOSS_PRICING } from '@/data/pricing/weightloss-pricing';
import { MEDSPA_PRICING } from '@/data/pricing/medspa-pricing';
import { dexaScanClinics, getDexaCitiesWithClinics } from '@/data/dexa-clinics-index';
import { allHormoneClinics, getCitiesWithClinics as getHormoneCitiesWithClinics } from '@/data/hormone-clinics-index';
import { allWeightLossClinics, getWeightLossCitiesWithClinics } from '@/data/weightloss-clinics-index';
import { allMedspaClinics, getMedspaCitiesWithClinics } from '@/data/medspa-clinics-index';
import { isHeldScan, locateOffice, reviewedOffice } from './reviewed-locations';
import { pinFor } from './pins';
import additions from '@/data/geo/finder-locations.json';
import type { City, FinderData, Listing, ListingPrice, ServiceKey } from './types';

/** The fields every directory's clinic has. */
interface Clinic {
  id: string;
  name: string;
  address?: string;
  city: string;
  state: string;
  stateSlug: string;
  citySlug: string;
  priceRange: string;
  website: string;
  rating?: number;
  reviewCount?: number;
  reviewSource?: string;
}

interface Directory<C extends Clinic> {
  clinics: C[];
  prices: ClinicPrice[];
  citiesWithPages: (stateSlug: string) => { citySlug: string }[];
  // The priced services worth listing on a card. The "other" catch-alls are left out.
  names: Record<string, string>;
  headline: (clinic: C) => { row: ClinicPrice; what?: string } | undefined;
  tags: (clinic: C) => (string | false | undefined)[];
}

const found = (row: ClinicPrice | undefined) => (row ? { row } : undefined);
const directory = <C extends Clinic>(value: Directory<C>) => value as unknown as Directory<Clinic>;

const DIRECTORIES: Record<ServiceKey, Directory<Clinic>> = {
  dexa: directory({
    clinics: dexaScanClinics.filter(c => !isHeldScan(c)).map(locateOffice),
    prices: DEXA_PRICING,
    citiesWithPages: getDexaCitiesWithClinics,
    names: { 'dexa-scan': 'DEXA scan', membership: 'Membership', 'body-comp-package': 'Package', 'rmr-test': 'RMR test', 'vo2max-test': 'VO2 max test' },
    // What one scan costs, bought on its own. A membership is listed on the card under it.
    headline: (c) => found(getStandardDexaPrice(c.id, placeOf(c))),
    tags: (c) => [c.mobile && (c.address ? 'Also runs a mobile unit' : 'Mobile unit')],
  }),
  hormone: directory({
    clinics: allHormoneClinics,
    prices: HORMONE_PRICING,
    citiesWithPages: getHormoneCitiesWithClinics,
    names: { 'trt-program': 'TRT program', 'hrt-program': 'HRT program', 'pellet-therapy': 'Pellet therapy', 'consult-fee': 'Consultation', 'labs-panel': 'Lab panel' },
    headline: (c) => found(getHormoneProgramPrice(c.id)),
    tags: (c) => [c.menOnly && 'Men', c.womenOnly && 'Women', c.telehealth && 'Telehealth'],
  }),
  'weight-loss': directory({
    clinics: allWeightLossClinics.map(locateOffice),
    prices: WEIGHTLOSS_PRICING,
    citiesWithPages: getWeightLossCitiesWithClinics,
    names: { 'semaglutide-program': 'Semaglutide program', 'tirzepatide-program': 'Tirzepatide program', 'glp1-program': 'GLP-1 program', 'weight-loss-program': 'Weight loss program', 'consult-fee': 'Consultation' },
    headline: (c) => found(getGlp1ProgramPrice(c.id)),
    tags: (c) => [c.telehealth && 'Telehealth'],
  }),
  'med-spa': directory({
    clinics: allMedspaClinics,
    prices: MEDSPA_PRICING,
    citiesWithPages: getMedspaCitiesWithClinics,
    names: { 'botox-per-unit': 'Botox', 'dysport-per-unit': 'Dysport', 'filler-per-syringe': 'Filler', 'laser-hair-removal': 'Laser hair removal', microneedling: 'Microneedling', hydrafacial: 'HydraFacial', 'chemical-peel': 'Chemical peel', membership: 'Membership' },
    headline: (c) => {
      const [first] = getMedspaClinicBadgeRows(c.id);
      return first && { row: first.price, what: first.label };
    },
    tags: (c) => [c.chain && 'National chain'],
  }),
};

const SHORT_UNIT: Record<string, string> = { month: '/mo', quarter: '/qtr', unit: '/unit', syringe: '/syringe' };
// An intro, "from" or members-only price is only ever shown with its qualifier.
const QUALIFIER: Partial<Record<PriceType, string>> = { intro: ' (intro offer)', floor: ' (starting price)', member: ' (member price)' };
const ORDER: PriceType[] = ['standard', 'per-unit', 'range', 'package', 'member', 'floor', 'intro'];
// Most member rates already say so in their own label.
const qualifier = (row: ClinicPrice, label: string) => (row.priceType === 'member' && /member/i.test(label) ? '' : QUALIFIER[row.priceType] ?? '');

// A published fee is useful only for the branch, product and unit it names.
// Do not turn a membership, trial, consultation or package into a single rate.
const branchRates = new Map(FINDER_PRICING.map(row => [row.clinicId, row]));
function branchPrice(service: ServiceKey, id: string, place: string): ListingPrice | undefined {
  const row = branchRates.get(id);
  if (!row || row.places?.length !== 1 || row.places[0] !== place || row.source !== 'clinic-site'
      || !row.citation.quote || !row.citation.url.startsWith('https://') || row.currency !== 'USD'
      || !row.low || row.low <= 0 || row.high !== row.low) return;
  const scan = service === 'dexa' && row.serviceKey === 'dexa-scan' && row.unit === 'scan' && row.priceType === 'standard';
  const botox = service === 'med-spa' && row.serviceKey === 'botox-per-unit' && row.unit === 'unit' && row.priceType === 'per-unit';
  if (!scan && !botox) return;
  const price = toPrice(service, DIRECTORIES[service].names, { row });
  return { ...price, note: FINDER_PRICE_NOTES[id] };
}

function toPrice(service: ServiceKey, names: Record<string, string>, { row, what }: { row: ClinicPrice; what?: string }): ListingPrice {
  const amount = row.low as number;
  const item = what ?? row.serviceLabel ?? names[row.serviceKey] ?? 'Price';
  const monthly = service === 'hormone' || service === 'weight-loss';
  const note = !monthly || row.medsIncluded === undefined ? undefined
    : row.medsIncluded ? 'medication included' : 'medication billed separately';
  // A membership fee compares with nothing: every plan covers something different.
  const group = row.serviceKey === 'membership' ? undefined
    : service === 'dexa' ? 'one DEXA scan'
    : monthly ? note && `a month, ${note}`
    : `${item}${row.unit ? `, per ${row.unit}` : ''}`;
  return {
    label: row.display,
    short: formatPrice(amount) + (SHORT_UNIT[row.unit ?? ''] ?? '') + (row.high && row.high > amount ? '+' : ''),
    amount,
    what: item,
    asOf: formatAsOfMonth(row.asOf),
    source: row.citation.url,
    note,
    group,
  };
}

/** The middle value of each coordinate: a centre that one far-out clinic cannot drag away. */
function middle(points: number[][]): [number, number] {
  const mid = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return [mid(points.map((p) => p[0])), mid(points.map((p) => p[1]))];
}

const pinOf = (clinic: Clinic) => reviewedOffice(clinic)?.pin ?? pinFor(clinic.address);
const placeOf = (clinic: Clinic) => `${clinic.stateSlug}/${clinic.citySlug}`;

// Additional provider locations are map-only. A location check does not establish
// a price, a provider relationship or enough editorial material for a city guide.
function locationPin(row: (typeof additions.locations)[number]): [number, number] {
  return [row.pin[0], row.pin[1]];
}

let centers: Map<string, [number, number]> | undefined;
function cityCenters() {
  if (centers) return centers;
  const points = new Map<string, number[][]>();
  for (const { clinics } of Object.values(DIRECTORIES)) {
    for (const clinic of clinics) {
      const pin = pinOf(clinic);
      if (pin) points.set(placeOf(clinic), [...(points.get(placeOf(clinic)) ?? []), pin]);
    }
  }
  for (const row of additions.locations) {
    points.set(row.place, [...(points.get(row.place) ?? []), locationPin(row)]);
  }
  centers = new Map(Array.from(points, ([place, list]) => [place, middle(list)]));
  return centers;
}

export interface MapCoverage {
  pinned: number;                                           // listings of this service that carry a pin
  cities: { place: string; name: string; state: string }[]; // cities with at least one of them, by name
}

const coverage = new Map<ServiceKey, MapCoverage>();

/** What a service has on the map. Pages use it to link to the map only where there is something to see. */
export function mapCoverage(service: ServiceKey): MapCoverage {
  let found = coverage.get(service);
  if (!found) {
    const cities = new Map<string, MapCoverage['cities'][number]>();
    let pinned = 0;
    for (const clinic of DIRECTORIES[service].clinics) {
      if (!pinOf(clinic)) continue;
      pinned += 1;
      const place = placeOf(clinic);
      if (!cities.has(place)) cities.set(place, { place, name: clinic.city, state: clinic.state });
    }
    for (const row of additions.locations) {
      if (row.service !== service) continue;
      pinned += 1;
      if (!cities.has(row.place)) cities.set(row.place, { place: row.place, name: row.city, state: row.state });
    }
    found = { pinned, cities: Array.from(cities.values()).sort((a, b) => a.name.localeCompare(b.name)) };
    coverage.set(service, found);
  }
  return found;
}

export function finderData(service: ServiceKey): FinderData {
  const { clinics, prices, citiesWithPages, names, headline, tags } = DIRECTORIES[service];
  const byClinic = new Map<string, ClinicPrice[]>();
  for (const row of prices) byClinic.set(row.clinicId, [...(byClinic.get(row.clinicId) ?? []), row]);
  const pages = new Set<string>();
  for (const stateSlug of Array.from(new Set(clinics.map((c) => c.stateSlug)))) {
    for (const city of citiesWithPages(stateSlug)) pages.add(`${stateSlug}/${city.citySlug}`);
  }

  const cities = new Map<string, City>();
  const locations = additions.locations.filter((row) => row.service === service);
  const branches = new Set(locations.map((r) => r.place));
  // Replace city-only LaserAway placeholders where a street location is now available.
  const listings = clinics.filter((c) => !(
    service === 'med-spa' && !c.address && c.id === 'c_80952d7c8c' &&
    branches.has(placeOf(c)) && locations.some((r) => r.place === placeOf(c) && r.name.startsWith('LaserAway '))
  )).map((clinic, index): Listing => {
    const place = placeOf(clinic);
    if (!cities.has(place)) cities.set(place, { place, name: clinic.city, state: clinic.state, page: pages.has(place), center: cityCenters().get(place) });

    // A chain's rows for other cities do not belong on this listing.
    const all = byClinic.get(clinic.id) ?? [];
    const rows = all.filter((p) => appliesIn(p, place));
    const top = headline(clinic);
    const pin = pinOf(clinic);
    const office = reviewedOffice(clinic);
    const price = top && toPrice(service, names, top);
    // Each reviewed BodySpec office publishes this single-scan offer in its
    // own page data. Keep the normal price gate and any future rate changes.
    if (office && service === 'dexa' && price?.amount === 59.95 &&
        top?.row.asOf === '2026-12-07' && office.website.startsWith('https://www.bodyspec.com/scan-me/')) {
      price.source = office.website;
      price.asOf = formatAsOfMonth('2026-12-27');
    }
    return {
      key: `${service}-${index}`,
      id: clinic.id,
      name: clinic.name,
      address: clinic.address || undefined,
      city: clinic.city,
      state: clinic.state,
      place,
      pin,
      pinSource: office ? 'clinic' : undefined,
      price,
      terms: service === 'hormone' ? getHormoneTerms(clinic.id) : undefined,
      more: rows
        .filter((p) => p !== top?.row && names[p.serviceKey])
        .sort((a, b) => ORDER.indexOf(a.priceType) - ORDER.indexOf(b.priceType))
        .slice(0, 5)
        .map((p) => {
          const label = p.serviceLabel || names[p.serviceKey];
          return { label: label + qualifier(p, label), price: p.display };
        }),
      // Do not relabel the same rejected out-of-market price as an estimate.
      estimate: service === 'dexa' && !top && all.some((p) =>
        p.serviceKey === 'dexa-scan' && p.display === clinic.priceRange && !appliesIn(p, place))
        ? 'Ask for the single-scan price at this location' : clinic.priceRange,
      rating: clinic.rating,
      reviews: clinic.reviewCount,
      reviewSource: clinic.reviewSource,
      tags: tags(clinic).filter((tag): tag is string => Boolean(tag)),
      website: clinic.website,
    };
  });

  for (const loc of locations) {
    const { id, name, address, city, state, place, website } = loc;
    if (!cities.has(place)) cities.set(place, { place, name: city, state, page: false, center: cityCenters().get(place) });
    const price = branchPrice(service, id, place);
    listings.push({
      key: service + '-' + id, id, name, address, city, state, place, website,
      officeUrl: loc.officeUrl,
      pin: locationPin(loc), pinSource: loc.pinSource === 'Census' ? 'census' : 'clinic',
      price, treatment: price?.what ?? loc.treatment, more: [], tags: [], estimate: 'Ask this location for a price',
    });
  }

  return {
    listings,
    cities: Array.from(cities.values()).sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name)),
  };
}
