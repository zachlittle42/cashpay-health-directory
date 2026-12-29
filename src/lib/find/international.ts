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
  registry?: { count: number; date: string; source: string; name: string; region: string };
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
  campus?: boolean;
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
