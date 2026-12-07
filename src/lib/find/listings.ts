// Builds the clinic map's data from the four US directories, their verified
// prices and the geocoded coordinates. Server-only: the browser gets the result
// as JSON from /find/data/<service>.

import geo from '@/data/geo/clinic-coordinates.json';
import { addressKey } from '@/lib/address-key';
import type { ClinicPrice, PriceType } from '@/lib/pricing-types';
import { formatAsOfMonth, formatPrice, getGlp1ProgramPrice, getHormoneProgramPrice, getMedspaClinicBadgeRows } from '@/lib/pricing';
import { DEXA_PRICING } from '@/data/pricing/dexa-pricing';
import { HORMONE_PRICING } from '@/data/pricing/hormone-pricing';
import { WEIGHTLOSS_PRICING } from '@/data/pricing/weightloss-pricing';
import { MEDSPA_PRICING } from '@/data/pricing/medspa-pricing';
import { allDexaClinics, getDexaCitiesWithClinics } from '@/data/dexa-clinics-index';
import { allHormoneClinics, getCitiesWithClinics as getHormoneCitiesWithClinics } from '@/data/hormone-clinics-index';
import { allWeightLossClinics, getWeightLossCitiesWithClinics } from '@/data/weightloss-clinics-index';
import { allMedspaClinics, getMedspaCitiesWithClinics } from '@/data/medspa-clinics-index';
import type { City, FinderData, Listing, ListingPrice, ServiceKey } from './types';

const PINS = geo.coordinates as Record<string, number[] | undefined>;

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
  headline: (clinic: C, rows: ClinicPrice[]) => { row: ClinicPrice; what?: string } | undefined;
  tags: (clinic: C) => (string | false | undefined)[];
}

const cheapest = (rows: ClinicPrice[]) => rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
const found = (row: ClinicPrice | undefined) => (row ? { row } : undefined);
const directory = <C extends Clinic>(value: Directory<C>) => value as unknown as Directory<Clinic>;

const DIRECTORIES: Record<ServiceKey, Directory<Clinic>> = {
  dexa: directory({
    clinics: allDexaClinics,
    prices: DEXA_PRICING,
    citiesWithPages: getDexaCitiesWithClinics,
    names: { 'dexa-scan': 'DEXA scan', 'body-comp-package': 'Package', 'rmr-test': 'RMR test', 'vo2max-test': 'VO2 max test' },
    // What one scan costs. Memberships are stored as scan prices too, per month
    // or per quarter; those are listed on the card but are not the headline.
    headline: (_, rows) => {
      const scans = rows.filter((p) => p.serviceKey === 'dexa-scan' && p.priceType === 'standard' && p.unit === 'scan' && typeof p.low === 'number');
      return scans.length ? { row: cheapest(scans) } : undefined;
    },
    tags: (c) => [c.mobile && 'Mobile unit'],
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
    clinics: allWeightLossClinics,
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
// An intro or "from" price is only ever shown with its qualifier.
const QUALIFIER: Partial<Record<PriceType, string>> = { intro: ' (intro offer)', floor: ' (starting price)' };
const ORDER: PriceType[] = ['standard', 'per-unit', 'range', 'package', 'floor', 'intro'];

function toPrice(service: ServiceKey, names: Record<string, string>, { row, what }: { row: ClinicPrice; what?: string }): ListingPrice {
  const amount = row.low as number;
  const item = what ?? row.serviceLabel ?? names[row.serviceKey] ?? 'Price';
  const monthly = service === 'hormone' || service === 'weight-loss';
  const note = !monthly || row.medsIncluded === undefined ? undefined
    : row.medsIncluded ? 'medication included' : 'medication billed separately';
  const groupLabel = service === 'dexa' ? 'one DEXA scan'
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
    group: groupLabel,
    groupLabel,
  };
}

/** The middle value of each coordinate: a centre that one far-out clinic cannot drag away. */
function middle(points: number[][]): [number, number] {
  const mid = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return [mid(points.map((p) => p[0])), mid(points.map((p) => p[1]))];
}

const pinOf = (clinic: Clinic) => (clinic.address ? PINS[addressKey(clinic.address)] : undefined);
const placeOf = (clinic: Clinic) => `${clinic.stateSlug}/${clinic.citySlug}`;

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
  centers = new Map(Array.from(points, ([place, list]) => [place, middle(list)]));
  return centers;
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
  const listings = clinics.map((clinic, index): Listing => {
    const place = placeOf(clinic);
    const city = cities.get(place) ?? { place, name: clinic.city, state: clinic.state, count: 0, center: cityCenters().get(place) };
    cities.set(place, { ...city, count: city.count + 1 });

    const rows = byClinic.get(clinic.id) ?? [];
    const top = headline(clinic, rows);
    const pin = pinOf(clinic);
    return {
      key: `${service}-${index}`,
      id: clinic.id,
      name: clinic.name,
      address: clinic.address || undefined,
      city: clinic.city,
      state: clinic.state,
      place,
      page: pages.has(place),
      pin: pin && [pin[0], pin[1]],
      price: top && toPrice(service, names, top),
      more: rows
        .filter((p) => p !== top?.row && names[p.serviceKey])
        .sort((a, b) => ORDER.indexOf(a.priceType) - ORDER.indexOf(b.priceType))
        .slice(0, 5)
        .map((p) => ({ label: (p.serviceLabel || names[p.serviceKey]) + (QUALIFIER[p.priceType] ?? ''), price: p.display })),
      estimate: clinic.priceRange,
      rating: clinic.rating,
      reviews: clinic.reviewCount,
      reviewSource: clinic.reviewSource,
      tags: tags(clinic).filter((tag): tag is string => Boolean(tag)),
      website: clinic.website,
    };
  });

  return {
    listings,
    cities: Array.from(cities.values()).sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name)),
  };
}
