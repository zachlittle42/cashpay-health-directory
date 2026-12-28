// The directory groups some branches by metro. Use street locations for finder
// geography without changing guide slugs or quote IDs. One ID can have many offices.
type Branch = { id: string; address?: string };
type Office = Branch & { city: string; citySlug: string; pin: [number, number]; website: string };

const offices: Office[] = [
  {"id": "c_7ca7b5cacd", "address": "295 Broadway, San Francisco, CA", "city": "San Francisco", "citySlug": "san-francisco", "pin": [37.7983574, -122.4020076], "website": "https://www.bodyspec.com/scan-me/bodyspec_san_francisco"},
  {"id": "c_5daa27dacc", "address": "1887 Union St, San Francisco, CA", "city": "San Francisco", "citySlug": "san-francisco", "pin": [37.797637, -122.430226], "website": "https://www.bodyspec.com/scan-me/bodyspec_sf_marina"},
  {"id": "c_5daa27dacc", "address": "416 Mission St, Ste 150, San Francisco, CA", "city": "San Francisco", "citySlug": "san-francisco", "pin": [37.78998, -122.397276], "website": "https://www.bodyspec.com/scan-me/bodyspec_sf_rincon_hill"},
  {"id": "c_15317a832f", "address": "555 12th St Ste #110, Oakland, CA", "city": "Oakland", "citySlug": "oakland", "pin": [37.8036861, -122.2752692], "website": "https://www.bodyspec.com/scan-me/bodyspec_oakland_downtown"},
  {"id": "c_760b711227", "address": "3160 De La Cruz Blvd, Suite 110, Santa Clara, CA", "city": "Santa Clara", "citySlug": "santa-clara", "pin": [37.38018, -121.940888], "website": "https://www.bodyspec.com/scan-me/bodyspec_santa_clara_moved_new_location_de_la_cruz_blvd"},
  {"id": "c_5daa27dacc", "address": "3775 El Camino Real, Palo Alto, CA", "city": "Palo Alto", "citySlug": "palo-alto", "pin": [37.4180037, -122.1317797], "website": "https://www.bodyspec.com/scan-me/bodyspec_palo_alto"},
  {"id": "c_5daa27dacc", "address": "4020 Fremont Hub, Fremont, CA", "city": "Fremont", "citySlug": "fremont", "pin": [37.5470532, -121.988099], "website": "https://www.bodyspec.com/scan-me/bodyspec_fremont_hub/"},
  {"id": "c_78652b4c83", "address": "One Embarcadero Center, R-1203, San Francisco, CA 94111", "city": "San Francisco", "citySlug": "san-francisco", "pin": [37.7944882, -122.3996223], "website": "https://jumpstartmd.com/location/embarcadero-center/"},
];

// Hold these exact records from the finder pending a verifiable street address
// and body-composition service. The SF Bay DexaFit office is in San Carlos.
// UCSF describes skinfolds at https://hpc.ucsf.edu/performance-evaluations.
const held: Branch[] = [
  {"id": "c_a7d94a662b", "address": "2001 Union St, San Francisco, CA 94123"},
  {"id": "c_76f5ba709f", "address": "UCSF Mission Bay, San Francisco, CA"},
  {"id": "c_5352a3a761", "address": ""},
  {"id": "c_a008238275", "address": "Palo Alto, CA"},
  {"id": "c_a9f6748b81", "address": "Walnut Creek, CA"},
  {"id": "c_1640913a49", "address": "San Jose, CA"},
];

const matches = (row: Branch) => (ref: Branch) =>
  row.id === ref.id && (row.address ?? '') === (ref.address ?? '');

export const reviewedOffice = (row: Branch) => offices.find(matches(row));
export const isHeldScan = (row: Branch) => held.some(matches(row));

export function locateOffice<T extends Branch>(row: T): T {
  const office = reviewedOffice(row);
  if (!office) return row;
  const { city, citySlug, website } = office;
  return { ...row, city, citySlug, website };
}
