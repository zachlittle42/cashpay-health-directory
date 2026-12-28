// Finder-only branches use the same reviewed stores and freshness checks as the guides.
import { DEXA_PRICING } from '@/data/pricing/dexa-pricing';
import { MEDSPA_PRICING } from '@/data/pricing/medspa-pricing';
import locations from './finder-locations.json';

const branchIds = new Set(locations.locations.map(row => row.id));
export const FINDER_PRICING = [...DEXA_PRICING, ...MEDSPA_PRICING].filter(row => branchIds.has(row.clinicId));

export const FINDER_PRICE_NOTES: Partial<Record<string, string>> = {
  "c_ce495fd9388b": "Includes results review. A resident rate may apply.",
  "c_cea0f8d87142": "A first visit includes a complimentary 3D scan.",
  "c_da49120ce58d": "A separate consultation-only visit costs $50.",
  "c_7238b694f9b3": "Full-face Botox rate per unit.",
  "c_7ed1b20d92ad": "Consultation required. Confirm any separate fee.",
  "c_b4a174af6cd4": "Basic scan only. Limited appointments. No expert interpretation.",
  "c_441b35b2b1fa": "Basic scan only. Limited appointments. No expert interpretation."
};
