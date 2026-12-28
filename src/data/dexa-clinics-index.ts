// Body-composition directory. Service-specific listings require an explicit DEXA match.

import { DexaClinic, DEXA_STATES } from '@/lib/dexa-clinic-types';
import { MIN_CLINICS_FOR_PAGE } from '@/lib/indexability';
import {
  californiaDexaClinics,
  getCaliforniaDexaCitiesWithClinics,
} from './dexa-clinics-california';
import {
  texasDexaClinics,
  getTexasDexaCitiesWithClinics,
} from './dexa-clinics-texas';
import {
  newYorkDexaClinics,
  getNewYorkDexaCitiesWithClinics,
} from './dexa-clinics-new-york';
import { floridaDexaClinics, getFloridaDexaCitiesWithClinics } from './dexa-clinics-florida';
import { arizonaDexaClinics, getArizonaDexaCitiesWithClinics } from './dexa-clinics-arizona';
import { washingtonDcDexaClinics, getWashingtonDcDexaCitiesWithClinics } from './dexa-clinics-washington-dc';
import { georgiaDexaClinics, getGeorgiaDexaCitiesWithClinics } from './dexa-clinics-georgia';
import { illinoisDexaClinics, getIllinoisDexaCitiesWithClinics } from './dexa-clinics-illinois';
import { massachusettsDexaClinics, getMassachusettsDexaCitiesWithClinics } from './dexa-clinics-massachusetts';
import { washingtonDexaClinics, getWashingtonDexaCitiesWithClinics } from './dexa-clinics-washington';
import { coloradoDexaClinics, getColoradoDexaCitiesWithClinics } from './dexa-clinics-colorado';
import { nevadaDexaClinics, getNevadaDexaCitiesWithClinics } from './dexa-clinics-nevada';
import { tennesseeDexaClinics, getTennesseeDexaCitiesWithClinics } from './dexa-clinics-tennessee';
import { northCarolinaDexaClinics, getNorthCarolinaDexaCitiesWithClinics } from './dexa-clinics-north-carolina';

// Keep every location for geocoding and the separate alternatives section.
export const allDexaClinics: DexaClinic[] = [
  ...californiaDexaClinics,
  ...texasDexaClinics,
  ...newYorkDexaClinics,
  ...floridaDexaClinics,
  ...arizonaDexaClinics,
  ...washingtonDcDexaClinics,
  ...georgiaDexaClinics,
  // BZ now publishes its own rate. Keep its original marketplace-based ID.
  ...illinoisDexaClinics.map(c => c.id === 'c_e75774da63'
    ? { ...c, website: 'https://www.bzlongevity.com/service-page/dexa-scan-body-composition-scan' }
    : c),
  ...massachusettsDexaClinics,
  ...washingtonDexaClinics,
  ...coloradoDexaClinics,
  ...nevadaDexaClinics,
  ...tennesseeDexaClinics,
  ...northCarolinaDexaClinics,
];

const offersDexa = (clinic: DexaClinic) => clinic.scanTypes.includes('DEXA');
export const dexaScanClinics = allDexaClinics.filter(offersDexa);

export function getDexaClinicsByState(stateSlug: string): DexaClinic[] {
  return dexaScanClinics.filter(c => c.stateSlug === stateSlug);
}

export function getDexaClinicsByCity(stateSlug: string, citySlug: string): DexaClinic[] {
  return getDexaClinicsByState(stateSlug).filter(c => c.citySlug === citySlug);
}

export function getOtherTestsByCity(stateSlug: string, citySlug: string): DexaClinic[] {
  return allDexaClinics.filter(c => c.stateSlug === stateSlug && c.citySlug === citySlug && !offersDexa(c));
}

// Keep the existing page threshold on the complete directory, including local alternatives.
// The DEXA count alone controls service listings, price comparisons and indexing.
function directoryCities(stateSlug: string) {
  let cities: { city: string; citySlug: string; count: number }[];
  switch (stateSlug) {
    case 'california':
      cities = getCaliforniaDexaCitiesWithClinics();
      break;
    case 'texas':
      cities = getTexasDexaCitiesWithClinics();
      break;
    case 'new-york':
      cities = getNewYorkDexaCitiesWithClinics();
      break;
    case 'florida':
      return getFloridaDexaCitiesWithClinics();
    case 'arizona':
      return getArizonaDexaCitiesWithClinics();
    case 'washington-dc':
      return getWashingtonDcDexaCitiesWithClinics();
    case 'georgia':
      return getGeorgiaDexaCitiesWithClinics();
    case 'illinois':
      return getIllinoisDexaCitiesWithClinics();
    case 'massachusetts':
      return getMassachusettsDexaCitiesWithClinics();
    case 'washington':
      return getWashingtonDexaCitiesWithClinics();
    case 'colorado':
      return getColoradoDexaCitiesWithClinics();
    case 'nevada':
      return getNevadaDexaCitiesWithClinics();
    case 'tennessee':
      return getTennesseeDexaCitiesWithClinics();
    case 'north-carolina':
      return getNorthCarolinaDexaCitiesWithClinics();
    default:
      cities = [];
  }
  return cities;
}

export function getDexaCitiesWithClinics(stateSlug: string) {
  return directoryCities(stateSlug)
    .filter(city => city.count >= MIN_CLINICS_FOR_PAGE)
    .map(city => {
      const count = getDexaClinicsByCity(stateSlug, city.citySlug).length;
      return { ...city, count, alternatives: city.count - count };
    })
    .filter(city => city.count > 0);
}

// Get all states with clinic counts (for the hub grid). Only states with at
// least one shippable city appear.
export function getDexaStatesWithClinics(): { state: string; stateSlug: string; count: number; cities: string[] }[] {
  return DEXA_STATES.map((state) => {
    const cities = getDexaCitiesWithClinics(state.slug);
    const count = cities.reduce((sum, c) => sum + c.count, 0);
    return {
      state: state.name,
      stateSlug: state.slug,
      count,
      cities: cities.map((c) => c.city),
    };
  }).filter((s) => s.count > 0);
}

// Get a single clinic by slug.
export function getDexaClinicBySlug(slug: string): DexaClinic | undefined {
  return dexaScanClinics.find((clinic) => clinic.slug === slug);
}

// State metadata for hub/state pages (heroColor + description per state).
export const dexaStateMetadata: Record<string, { heroColor: string; description: string }> = {
  california: {
    heroColor: 'blue',
    description: 'Find DEXA scan and body-composition studios across California. Los Angeles, San Francisco, San Diego, Orange County, and San Jose all have BodySpec mobile units, DexaFit studios, and research-grade options.',
  },
  texas: {
    heroColor: 'red',
    description: 'DEXA scan and body-composition testing across Texas. Austin, Dallas, and Houston have BodySpec and DexaFit locations for affordable, accurate body-fat and bone-density scans.',
  },
  'new-york': {
    heroColor: 'green',
    description: 'DEXA scan studios in New York City. Composition ID and DexaFit Manhattan offer fixed-studio body-composition testing for athletes and longevity-minded New Yorkers.',
  },
  colorado: {
    heroColor: 'orange',
    description: 'DEXA scan and body-composition testing in Denver. Strong body-comp and longevity audience with BodySpec and DexaFit options.',
  },
  washington: {
    heroColor: 'green',
    description: 'DEXA scan studios in Seattle. DexaFit and local body-composition labs for accurate body-fat and bone-density tracking.',
  },
};
