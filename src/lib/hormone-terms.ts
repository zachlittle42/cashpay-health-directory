import type { ClinicPrice } from './pricing-types';

// Reviewed against saved provider pages on December 27–28, 2026. These fee explanations
// never supply the verified amount, date or a value for comparisons.
export type HormoneTerms = { note: string; url: string; other?: { label: string; url: string } };
const terms: Record<string, HormoneTerms> = {
  c_0b31e99b65: {
    note: 'Confirm local hormone fees separately from seasonal wellness and cosmetic packages.',
    url: 'http://www.lvwell.com/',
  },
  // Dec 28 review. The Boston-area example is not an office quote.
  c_8594d48462: {
    note: 'The site gives a regional estimate. Confirm location, visit charges, testing and medication costs.',
    url: 'https://regenerisboston.com/regenerative-medicine/bioidentical-hormone-replacement/',
  },
  c_e3f3791f99: {
    note: 'The Texas virtual membership is separate. Confirm the Austin office and its in-person fees before booking.',
    url: 'https://hormonesbydesign.com/location/austin/',
  },
  c_dbf5b98885: {
    note: 'TRT fees depend on your treatment plan. Confirm the San Antonio office and ask for a local quote.',
    url: 'https://gamedaymenshealth.com/stone-oak/blogs/how-to-buy-trt-in-stone-oak',
    other: { label: 'Find an office', url: 'https://gamedaymenshealth.com/location-directory' },
  },
  c_c76eeebb3a: {
    note: 'Confirm the Phoenix office and ask for its TRT fees. Other injection prices cover different services.',
    url: 'https://gamedaymenshealth.com/location-directory',
  },
  c_7b2ccf9fe7: {
    note: 'Confirm local availability. National membership gives access to member rates for labs and treatment, which cost extra.',
    url: 'https://www.bodylogicmd.com/pricing',
    other: { label: 'Texas locations', url: 'https://www.bodylogicmd.com/locations/texas/' },
  },
  c_d331924a63: {
    note: 'Hormone and fertility membership costs $499 initially, then $159/month. One visit per month is included. Additional member visits cost $50 each.',
    url: 'https://herdownthere.com/membership/',
    other: { label: "Other visits", url: 'https://herdownthere.com/pricing-insurance/' },
  },
  c_3c5395f8fe: {
    note: 'Menopause care starts with a $700 assessment, then $250/month for at least six months. Medication costs extra.',
    url: 'https://luminoushealthandwellness.com/hormonetherapy/',
  },
  c_90b9a439e7: {
    note: 'Testosterone costs $109 per vial for women or $209 per vial for men. The clinic estimates 10–16 weeks per vial.',
    url: 'https://www.activelifetx.com/product/testosterone-women',
    other: { label: 'Men’s vial', url: 'https://www.activelifetx.com/product/testosterone-cypionate' },
  },
  c_7527c34dab: {
    note: 'TRT injections start at $189/month. The pellet program costs $220/month. Consultation and labs cost extra.',
    url: 'https://www.drvigor.com/',
  },
  c_1f080fb89e: {
    note: 'The clinic gives examples of potential costs. Ask for an Atlanta quote covering your tests, visits and medication.',
    url: 'https://healthgains.com/locations/georgia/atlanta-ga/bioidentical-hormone-therapy-clinic/',
  },
  c_6bf70e6eb3: {
    note: 'Medication is included. A one-time $99 setup fee covers initial labs.',
    url: 'https://www.allureesthetic.com/medical-treatment/testosterone-replacement-therapy-seattle/',
  },
  c_40eb4d7a81: {
    note: 'The first visit costs $99. Membership is $35/month or $175 prepaid for six months. Checkups cost $329 every six months. Follow-up labs and medication cost extra.',
    url: 'https://revivelowt.com/pricing',
  },
  c_cab9e6dd5a: {
    note: 'Silver membership for existing patients costs $89/month plus $49 registration, with a six-month minimum. Confirm eligibility and medication costs.',
    url: 'https://cunninghamclinic.com/functional-wellness-membership/',
  },
  c_ce03e9a5d7: {
    note: 'The clinic lists different rates on its TRT page and FAQ. Confirm the monthly fee and lab coverage directly.',
    url: 'https://www.sharehealthwellness.com/programs/testosterone-optimization',
    other: { label: 'Clinic FAQ', url: 'https://www.sharehealthwellness.com/faq' },
  },
};

export function getHormoneTerms(id: string): HormoneTerms | undefined {
  return terms[id];
}

// Keep historical ingest for rechecks. Hold mismatched units, memberships
// and superseded fees across cards, expanded fees, tables and statistics.
export function publishHormoneRow(p: ClinicPrice): boolean {
  if (!getHormoneTerms(p.clinicId)) return true;
  switch (p.clinicId) {
    case 'c_6bf70e6eb3':
      return p.serviceKey === 'trt-program' && p.medsIncluded === true && p.unit === 'month' && p.priceType === 'standard';
    case 'c_90b9a439e7':
      return p.unit === 'pellet-insertion' || p.unit === 'panel';
    case 'c_7527c34dab':
      return p.serviceKey === 'pellet-therapy' && p.unit === 'month';
    case 'c_3c5395f8fe':
      return p.serviceKey === 'consult-fee' && p.unit === 'visit';
    default:
      return false;
  }
}
