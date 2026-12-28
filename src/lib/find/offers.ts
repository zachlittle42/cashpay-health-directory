// Build itemised fees from the already market-filtered directory rows. A fee
// here never becomes the listing's headline, sort value or comparison group.
import type { ClinicPrice, PriceType } from '../pricing-types';
import { formatAsOfMonth } from '../pricing';
import { publishHormoneRow } from '../hormone-terms';

const order: PriceType[] = ['standard', 'per-unit', 'range', 'package', 'member', 'floor', 'intro'];
const qualification: Partial<Record<PriceType, string>> = {
  intro: 'intro offer', floor: 'starting price', member: 'member price', range: 'price range',
};
const unitNames: Record<string, string> = {
  'pellet-insertion': 'per insertion', visit: 'per visit', dose: 'per dose',
  area: 'per area', treatment: 'per treatment', session: 'per session', vial: 'per vial',
  test: 'per test', panel: 'per panel', refill: 'per refill', unit: 'per unit', syringe: 'per syringe',
};

// Some reviewed DEXA bundles have no serviceLabel and only "$…/package"
// in display. Recognise the actual inclusions in the receipt, never an
// inferred scan count based on price. Leave unidentified bundles out.
function bundle(quote: string): string | undefined {
  if (/2 scans, baseline and follow-up/i.test(quote)) return 'Two scans, baseline and follow-up';
  if (/2 scans \/ (month|quarter)/i.test(quote)) return 'Two-scan plan';
  if (/body composition and bone density/i.test(quote)) return 'Body composition and bone density';
  if (/DEXA \+ Comprehensive Blood Panel/i.test(quote)) return 'DEXA and comprehensive blood panel';
  if (/DEXA \+ RMR \+ Fit3D/i.test(quote)) return /nutrition/i.test(quote) ? 'DEXA, RMR, Fit3D and nutrition' : 'DEXA, RMR and Fit3D';
  const named = quote.match(/^(?:Longevity|Starting Line|Live Leaner|Performance) Package (.+?) \$/);
  if (named) return named[1];
  if (/^Dexa Scan 4 pack/i.test(quote)) return 'Four DEXA scans';
  if (/LLRx Starter Pack/i.test(quote)) return /^Couples/.test(quote) ? 'Couples starter pack, two DEXA scans, RMR and VO2' : 'DEXA, RMR and VO2';
  return quote.match(/^(?:\d+ Pack Mix and Match )?(?:DEXA(?: Scan)?|RMR)(?: \| (?:RMR|VO2)){1,2}(?= \$)/i)?.[0];
}

function serviceName(p: ClinicPrice, names: Record<string, string>) {
  if (p.serviceLabel?.trim()) return p.serviceLabel.trim();
  const q = p.citation.quote;
  if (p.serviceKey === 'other-body-comp' && /Bod Pod/i.test(p.display) && /Bod Pod/i.test(q)) return 'Bod Pod test';
  if (p.serviceKey === 'body-comp-package' && /^\$[\d,.]+\/(?:package|month|quarter)$/.test(p.display)) return bundle(q);
  if (p.serviceKey === 'consult-fee' && /^\$[\d,.]+$/.test(p.display)) {
    if (/follow-up (consultation|appointment)/i.test(q)) return 'Follow-up consultation';
    if (/initial (consultation|appointment)/i.test(q)) return 'Initial consultation';
  }
  if (p.serviceKey === 'membership' && !/scan/i.test(p.display) && /(?:1|one(?: DEXA)?) scan\b/i.test(q)) return 'Membership with one scan';
  return names[p.serviceKey];
}

function noteFor(p: ClinicPrice, label: string) {
  const notes: string[] = [];
  const text = label + ' ' + p.display;
  const unit = p.unit || '';
  if (p.serviceKey === 'membership' && !/membership/i.test(label)) notes.push('Membership');
  if (p.priceType === 'package' && !/\b(package|bundle|pack|series)\b/i.test(text)) notes.push('Package');
  if (/\b(special|promo code)\b/i.test(p.citation.quote) && p.priceType === 'package') notes.push('Confirm offer availability and terms');
  if (p.serviceKey === 'consult-fee' && /free with enrollment/i.test(p.citation.quote)) notes.push('Waived with qualifying enrollment');
  if (/\bone[ -]time\b/i.test(p.citation.quote) && !/\bone[ -]time\b/i.test(text)) notes.push('One-time fee');
  if (/^\$[\d,.]+$/.test(p.display) && unitNames[unit] && !label.toLowerCase().includes(unitNames[unit])) notes.push(unitNames[unit]);
  // Avoid imposing an interval on a trial, a prepay or a price whose cited
  // wording does not say how often it is charged.
  if (['month','quarter','week','year','day'].includes(unit) && !/\/|one.time|month|week|quarter|year|day/i.test(p.display)) {
    notes.push(p.citation.quote.toLowerCase().includes('per ' + unit) ? 'per ' + unit : 'Confirm billing interval');
  }
  if (p.medsIncluded !== undefined) notes.push(p.medsIncluded ? 'Medication included' : 'Medication billed separately');
  return notes.join(' · ') || undefined;
}

// A receipt must actually contain the quoted fee, including both ends of
// a range. Some BodySpec receipts join dollar cents to the following scan
// quantity ("$39.951 scan"). Split only this documented extraction pattern.
function hasAmount(p: ClinicPrice) {
  const receipt = p.citation.quote.replace(/(\$\d+\.\d\d)([12] scans?\b)/gi, '$1 $2').replace(/,/g, '');
  const numbers = (receipt.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return p.low !== undefined && numbers.includes(p.low)
    && (p.high === undefined || (p.high >= p.low && numbers.includes(p.high)));
}

export function reviewedOffer(p: ClinicPrice, names: Record<string, string>) {
  if (p.source !== 'clinic-site' || !p.citation?.quote?.trim() || !p.display?.trim() ||
      !p.unit || !p.low || p.low <= 0 || !Number.isFinite(p.low) || (p.currency && p.currency !== 'USD') ||
      !order.includes(p.priceType) || !publishHormoneRow(p) || !hasAmount(p) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(p.asOf) || !Number.isFinite(Date.parse(p.asOf)) ||
      new Date(p.asOf).toISOString().slice(0, 10) !== p.asOf) return;
  let url: URL;
  try { url = new URL(p.citation.url); } catch { return; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
  const name = serviceName(p, names);
  if (!name) return;
  const qualifier = qualification[p.priceType];
  const label = qualifier && !(p.priceType === 'member' && /\bmember(?:ship)?\b/i.test(name))
    ? name + ' (' + qualifier + ')' : name;
  return {label, price: p.display, source: p.citation.url, asOf: formatAsOfMonth(p.asOf), note: noteFor(p, name)};
}

export function reviewedOffers(rows: ClinicPrice[], names: Record<string, string>, top?: ClinicPrice) {
  type Offer = NonNullable<ReturnType<typeof reviewedOffer>>;
  const unique = new Map<string, {offer: Offer; date: string}>();
  // Same visible offer and terms, even when re-cited. Preserve genuinely
  // different tiers, medicines and billing units at the same amount.
  const key = (o: Offer) => JSON.stringify([o.label, o.price, o.note]).toLowerCase();
  const headline = top && reviewedOffer(top, names);
  const skip = headline && key(headline);
  for (const p of [...rows].sort((a,b) => order.indexOf(a.priceType) - order.indexOf(b.priceType))) {
    if (p === top) continue;
    const offer = reviewedOffer(p, names);
    if (!offer) continue;
    const id = key(offer);
    if (id !== skip && p.asOf > (unique.get(id)?.date ?? '')) unique.set(id, {offer, date: p.asOf});
  }
  return Array.from(unique.values(), value => value.offer);
}
