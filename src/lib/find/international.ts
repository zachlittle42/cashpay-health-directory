// A city is a navigation target, never a substitute for an office coordinate.
export type Point = [number, number];
export interface Area {
  key: string;
  city: string;
  nation: string;
  country: string;
  center: Point;
  geo: number;
  region?: string;
  district?: string;
  registry?: { mapped: number; count: number; date: string; source: string; name: string; region: string };
}

export const treatments = {
  dental: 'Dental care', screening: 'Health screening', hair: 'Hair restoration',
  dermatology: 'Dermatology', cosmetic: 'Cosmetic care', fertility: 'Fertility',
  eye: 'Eye care', bariatric: 'Bariatric surgery', orthopedic: 'Orthopedics',
  cardiac: 'Cardiac care', other: 'Other care',
};

export interface Office {
  id: string;
  area: string;
  name: string;
  address: string;
  website: string;
  checked: string;
  pin?: Point;
  pinSource?: string;
  entrance?: boolean;
  catalanCode?: string;
  seoulCode?: string;
  campus?: boolean;
  locatorName?: string;
  practice?: { role: 'owner-operator' | 'clinician-led'; source: string };
  registryId?: string;
  services: {
    key: keyof typeof treatments;
    label: string;
    url: string;
    price?: string;
    priceUrl?: string;
    note?: string;
  }[];
}

export interface PublicRecord {
  id: string;
  name: string;
  district: string;
  type: string;
  address?: string;
  pin?: Point;
}

export function normalize(text: string) {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function matching(offices: Office[], country: string, city: string, service: string, priced: boolean, areas: Area[]) {
  const cities = new Set(areas.filter(a => (!country || a.country === country) && (!city || a.key === city)).map(a => a.key));
  return offices.filter(o => cities.has(o.area) && o.services.some(s =>
    (!service || s.key === service) && (!priced || Boolean(s.price && s.priceUrl))
  ));
}

// The main map only receives offices with individual point evidence.
// Keep currencies and price units out of the US median and sort order.
export interface MappedOffice {
  key: string;
  area: string;
  city: string;
  nation: string;
  name: string;
  address: string;
  pin: Point;
  services: string;
  priced: boolean;
  registered: boolean;
}

export function mainPins(offices: Office[], areas: Area[]): MappedOffice[] {
  return offices.flatMap(o => {
    const a = areas.find(item => item.key === o.area);
    if (!o.pin || !o.pinSource || !a || !o.website || !o.checked || !o.services.length) return [];
    return [{
      key: 'intl-' + o.id, area: o.area, city: a.city, nation: a.nation, name: o.name, address: o.address, pin: o.pin,
      services: Array.from(new Set(o.services.map(s => treatments[s.key]))).join(' · ') + (o.entrance ? ' · Building entrance' : ''),
      priced: o.services.some(s => Boolean(s.price && s.priceUrl)), registered: Boolean(o.registryId || o.catalanCode || o.seoulCode),
    }];
  });
}

// Local-only search. Never include a clinic search term in URLs or telemetry.
export function searchOffices(rows: Office[], areas: Area[], text: string) {
  const parts = normalize(text).split(/\s+/).filter(Boolean);
  if (!parts.length) return rows;
  const lookup = new Map(areas.map(a => [a.key, a.city + ' ' + a.nation]));
  return rows.filter(o => {
    const practice = o.practice?.role === 'owner-operator' ? 'owner-operator practicing owner clinician-led'
      : o.practice?.role === 'clinician-led' ? 'clinician-led' : '';
    const haystack = normalize([o.name, o.address, o.registryId, o.catalanCode, o.seoulCode, lookup.get(o.area), practice,
      ...o.services.map(s => s.label + ' ' + treatments[s.key])].join(' '));
    return parts.every(part => haystack.includes(part));
  });
}
