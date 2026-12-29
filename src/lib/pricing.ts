// Accessors + aggregates over the verified pricing stores. Server-only reads of
// generated data (src/data/pricing/*.ts) — no client bundle, no layout shift.
//
// Comparability is config-driven (COMPARABLE_KEYS), not special-cased per
// serviceKey: only STANDARD rows whose serviceKey is in the comparable set feed
// numeric compare/sort/aggregation. intro/floor/package + membership rows never
// distort a "typical cost" figure. See
// wiki/centurion/gtm/vitalityscout-pricing-pipeline.md §2.
//
// The headline is what anyone pays for one visit. A membership is its own
// serviceKey and a members-only rate is priceType 'member'; both are shown with
// their label under the headline, never in its place.
// scripts/ingest/pricing/merge_to_ts.py files rows that way when it writes a store.

import { ClinicPrice, PriceType } from './pricing-types';
import { DEXA_PRICING } from '@/data/pricing/dexa-pricing';
import { dexaScanClinics } from '@/data/dexa-clinics-index';
import { LABS_PRICING } from '@/data/pricing/labs-pricing';
import { WEIGHTLOSS_PRICING as storedWeightLossPrices } from '@/data/pricing/weightloss-pricing';
import { DESTINATION_PRICING } from '@/data/pricing/destination-pricing';
import { publishHormoneRow } from './hormone-terms';
import { HORMONE_PRICING as storedHormonePrices } from '@/data/pricing/hormone-pricing';
import { MEDSPA_PRICING } from '@/data/pricing/medspa-pricing';

// Preserve the original ingest while the four-shot unit, treatment and
// promotional discrepancies are reviewed. The same filter must cover
// finder menus, program comparisons and national statistics.
export const WEIGHTLOSS_PRICING = storedWeightLossPrices.filter(p => {
  if (p.clinicId === 'c_ac0c1f7877') {
    return p.serviceKey === 'weight-loss-program' && /^Phentermine /.test(p.serviceLabel ?? '');
  }
  if (p.clinicId === 'c_da354c2eb2') {
    return p.serviceKey === 'weight-loss-program' && p.unit === 'week' && p.priceType === 'floor';
  }
  if (p.clinicId === 'c_51ac147390') return p.display === '$250/mo' && p.medsIncluded === false;
  // The corresponding service pages show a different period, offer or setting.
  // Keep the previous menu private until the office and terms are reconciled.
  return !['c_9cddf9951a', 'c_644e0110d3', 'c_f0ff647e83', 'c_e3615aee65',
    'c_110c6a6fa8', 'c_4cfdd91f27', 'c_e7df9af803'].includes(p.clinicId);
});

export const HORMONE_PRICING = storedHormonePrices.filter(publishHormoneRow);

export interface CityPricingStats {
  n: number;       // distinct clinics with a standard dexa-scan price
  median: number;  // median of per-clinic cheapest standard scan
  low: number;     // cheapest clinic
  high: number;    // most expensive clinic
}

// Every verified pricing store, merged for per-clinic lookups. Clinic ids are
// globally unique across verticals (Foundation #1), so a merge never collides.
const ALL_PRICING: ClinicPrice[] = [
  ...DEXA_PRICING,
  ...LABS_PRICING,
  ...WEIGHTLOSS_PRICING,
  ...DESTINATION_PRICING,
  ...HORMONE_PRICING,
  ...MEDSPA_PRICING,
];

// serviceKeys whose STANDARD rows are numerically comparable / aggregatable.
// Per-vertical single-service keys: dexa-scan (DEXA), lab-panel + single-test
// (labs). membership + package + other-lab are deliberately excluded — they are
// bundles/subscriptions/consults, not apples-to-apples unit prices.
//
// The GLP-1 program keys are deliberately NOT here: monthly recurring program
// prices must never pool with one-time unit prices, and must split by
// meds-included status. They aggregate only through getGlp1ProgramStats below.
const COMPARABLE_KEYS = new Set<string>(['dexa-scan', 'lab-panel', 'single-test']);

// A numerically comparable row: standard price on a comparable serviceKey.
function isComparable(p: ClinicPrice): boolean {
  return p.priceType === 'standard' && COMPARABLE_KEYS.has(p.serviceKey);
}

// Only a sourced, single-visit scan can be compared. Plans and unlabelled
// bundles must not qualify even if a future batch files them as standard.
function isStandardDexa(p: ClinicPrice): boolean {
  return p.serviceKey === 'dexa-scan' && isComparable(p) && p.unit === 'scan'
    && p.source === 'clinic-site' && !!p.citation.url && !!p.citation.quote;
}

// A local price page is evidence only for that market. One reviewed batch
// assigned San Francisco prices to several cities sharing a chain ID, and to
// a separate Chicago ID. Keep the narrower scope until there is local proof.
// National pricing pages have no such override.
const citationMarkets = new Map([
  ['https://www.bodyspec.com/dexa-scan-san-francisco', 'california/san-francisco'],
  ['https://www.bodyspec.com/dexa-scan-nyc', 'new-york/new-york-city'],
  ['https://www.bodyspec.com/dexa-scan-seattle', 'washington/seattle'],
  ['https://www.bodyspec.com/dexa-scan-houston', 'texas/houston'],
]);

export function appliesIn(p: ClinicPrice, place?: string): boolean {
  if (place && p.places && !p.places.includes(place)) return false;
  const market = citationMarkets.get(p.citation.url);
  if (!market) return true;
  if (place && place !== market) return false;
  // Also keep orphaned prices out of chain-wide and national summaries.
  return (!p.places || p.places.includes(market)) && dexaScanClinics.some(
    (c) => c.id === p.clinicId && `${c.stateSlug}/${c.citySlug}` === market,
  );
}

// All pricing rows for one clinic (keyed by stable entity id), across stores.
export function getClinicPricing(clinicId: string, place?: string): ClinicPrice[] {
  return ALL_PRICING.filter((p) => p.clinicId === clinicId && appliesIn(p, place));
}

// The single headline standard DEXA-scan price for a clinic (cheapest, when a
// clinic publishes more than one). Undefined when the clinic has no verified
// standard scan price — the caller then falls back to the estimate.
export function getStandardDexaPrice(clinicId: string, place?: string): ClinicPrice | undefined {
  const rows = getClinicPricing(clinicId, place).filter(
    (p) => isStandardDexa(p) && typeof p.low === 'number',
  );
  if (rows.length === 0) return undefined;
  return rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// intro/floor dexa-scan rows — rendered ONLY with their qualifier ("first
// visit", "starting at"), never as the headline price.
export function getQualifiedDexaPrices(clinicId: string, place?: string): ClinicPrice[] {
  return getClinicPricing(clinicId, place).filter(
    (p) => p.serviceKey === 'dexa-scan' && (p.priceType === 'intro' || p.priceType === 'floor'),
  );
}

// The clinic's lowest membership price (a plan billed by the month or quarter).
// Rendered under the headline with its label, never in its place.
export function getDexaMembershipPrice(clinicId: string, place?: string): ClinicPrice | undefined {
  const rows = DEXA_PRICING.filter(
    (p) => p.clinicId === clinicId && appliesIn(p, place) && p.serviceKey === 'membership' && typeof p.low === 'number',
  );
  if (rows.length === 0) return undefined;
  return rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

function statsFromClinicMap(perClinic: Map<string, number>): CityPricingStats | null {
  const values = Array.from(perClinic.values()).sort((a, b) => a - b);
  const n = values.length;
  if (n === 0) return null;
  const mid = Math.floor(n / 2);
  const median = n % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  return { n, median, low: values[0], high: values[n - 1] };
}

function cheapestStandardByClinic(rows: ClinicPrice[]): Map<string, number> {
  const perClinic = new Map<string, number>();
  for (const p of rows) {
    if (!isStandardDexa(p) || typeof p.low !== 'number') continue;
    const cur = perClinic.get(p.clinicId);
    if (cur === undefined || p.low < cur) perClinic.set(p.clinicId, p.low);
  }
  return perClinic;
}

// City aggregate over the passed clinic set, at that city's prices. Null when no
// clinic in the set has a standard dexa-scan price; callers gate the visible line
// on n >= 3.
export function getCityPricingStats(clinicIds: string[], place?: string): CityPricingStats | null {
  const ids = new Set(clinicIds);
  const rows = DEXA_PRICING.filter((p) => ids.has(p.clinicId) && appliesIn(p, place));
  return statsFromClinicMap(cheapestStandardByClinic(rows));
}

// National aggregate over every standard dexa-scan row in the store.
export function getNationalDexaStats(): CityPricingStats | null {
  return statsFromClinicMap(cheapestStandardByClinic(DEXA_PRICING.filter((p) => appliesIn(p))));
}

// Most-recent asOf among the standard dexa-scan rows (national when clinicIds
// is omitted). Drives the "verified {Month} {Year}" freshness stamp.
export function getStandardDexaAsOf(clinicIds?: string[], place?: string): string | undefined {
  const ids = clinicIds ? new Set(clinicIds) : null;
  let latest: string | undefined;
  for (const p of DEXA_PRICING) {
    if (ids && !ids.has(p.clinicId)) continue;
    if (!appliesIn(p, place)) continue;
    if (!isStandardDexa(p)) continue;
    if (!latest || p.asOf > latest) latest = p.asOf;
  }
  return latest;
}

// --- Labs (at-home lab testing) ---------------------------------------------
// The labs comparison surfaces two shapes: à-la-carte panel/test prices (the
// comparable set) and membership/subscription prices (never numerically
// compared — see §2). A provider may publish one, both, or neither.

// Flagship à-la-carte panel for a labs provider: the cheapest standard lab-panel
// (a fair "panels from" figure), falling back to the cheapest comparable
// single-test when the provider lists no panel. Undefined for
// membership/consult-only providers, which publish no à-la-carte panel.
export function getLabsFlagshipPanel(clinicId: string): ClinicPrice | undefined {
  const comparable = getClinicPricing(clinicId).filter(
    (p) => isComparable(p) && typeof p.low === 'number',
  );
  if (comparable.length === 0) return undefined;
  const panels = comparable.filter((p) => p.serviceKey === 'lab-panel');
  const pool = panels.length ? panels : comparable;
  return pool.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// Representative membership/subscription price for a labs provider: the cheapest
// standard membership row, falling back to the cheapest intro membership (shown
// with its qualifier). Undefined when the provider sells no membership.
export function getLabsMembership(clinicId: string): ClinicPrice | undefined {
  const rows = getClinicPricing(clinicId).filter(
    (p) => p.serviceKey === 'membership' && typeof p.low === 'number',
  );
  if (rows.length === 0) return undefined;
  const standard = rows.filter((p) => p.priceType === 'standard');
  const pool = standard.length ? standard : rows;
  return pool.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// --- Weight-loss / GLP-1 programs -------------------------------------------
// GLP-1 program prices are MONTHLY RECURRING and never comparable to one-time
// prices, to non-month units, or across meds-included status. They are kept out
// of COMPARABLE_KEYS and aggregated only here, through a dedicated stat that
// SPLITS by whether the medication is included. A first-month hook (intro), a
// "starting at" floor, and a multi-month package are all excluded from the
// monthly-standard pool. See the weightloss batch Gate-P1 audit + §2.

const GLP1_PROGRAM_KEYS = new Set<string>([
  'semaglutide-program',
  'tirzepatide-program',
  'glp1-program',
]);

// A qualifying monthly program row: a program serviceKey, steady-state standard
// price, priced per month. intro/floor/package and non-month units never feed
// the aggregate — a hook or a multi-month bundle is not a monthly rate.
function isStandardMonthlyProgram(p: ClinicPrice): boolean {
  return (
    GLP1_PROGRAM_KEYS.has(p.serviceKey) &&
    p.priceType === 'standard' &&
    p.unit === 'month' &&
    typeof p.low === 'number'
  );
}

// Which meds-included bucket a program row belongs to. The buckets never mix: a
// $199/mo membership-only price and a $199/mo meds-included price are not the
// same product, and an indeterminate row is neither.
type MedsBucket = 'medsIncluded' | 'medsExtra' | 'unknown';
function medsBucket(p: ClinicPrice): MedsBucket {
  if (p.medsIncluded === true) return 'medsIncluded';
  if (p.medsIncluded === false) return 'medsExtra';
  return 'unknown';
}

export interface Glp1GroupStat {
  n: number;       // distinct clinics with a qualifying monthly-standard price in this bucket
  median: number;  // median of per-clinic cheapest qualifying price
  low: number;
  high: number;
}
export interface Glp1ProgramStats {
  medsIncluded: Glp1GroupStat;  // price includes the medication (the headline group)
  medsExtra: Glp1GroupStat;     // membership-only; medication billed separately
  unknown: { n: number };       // page did not state meds inclusion — counted, never priced
}

function groupStat(perClinic: Map<string, number>): Glp1GroupStat {
  const values = Array.from(perClinic.values()).sort((a, b) => a - b);
  const n = values.length;
  if (n === 0) return { n: 0, median: 0, low: 0, high: 0 };
  const mid = Math.floor(n / 2);
  const median = n % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  return { n, median, low: values[0], high: values[n - 1] };
}

// GLP-1 program aggregate over the passed clinic set (national when omitted),
// SPLIT by meds-included status. Each bucket uses ONE representative price per
// clinic — the cheapest qualifying monthly-standard row — so a clinic that
// lists several program prices counts once. Callers gate the meds-included line
// on n >= 3 and the meds-billed-separately split line on n >= 2.
export function getGlp1ProgramStats(clinicIds?: string[]): Glp1ProgramStats {
  const ids = clinicIds ? new Set(clinicIds) : null;
  const buckets: Record<MedsBucket, Map<string, number>> = {
    medsIncluded: new Map(),
    medsExtra: new Map(),
    unknown: new Map(),
  };
  for (const p of WEIGHTLOSS_PRICING) {
    if (ids && !ids.has(p.clinicId)) continue;
    if (!isStandardMonthlyProgram(p)) continue;
    const bucket = buckets[medsBucket(p)];
    const low = p.low as number;
    const cur = bucket.get(p.clinicId);
    if (cur === undefined || low < cur) bucket.set(p.clinicId, low);
  }
  return {
    medsIncluded: groupStat(buckets.medsIncluded),
    medsExtra: groupStat(buckets.medsExtra),
    unknown: { n: buckets.unknown.size },
  };
}

// Latest asOf among qualifying monthly-standard program rows (national when
// clinicIds omitted) — drives the "verified {Month} {Year}" freshness stamp.
export function getGlp1ProgramAsOf(clinicIds?: string[]): string | undefined {
  const ids = clinicIds ? new Set(clinicIds) : null;
  let latest: string | undefined;
  for (const p of WEIGHTLOSS_PRICING) {
    if (ids && !ids.has(p.clinicId)) continue;
    if (!isStandardMonthlyProgram(p)) continue;
    if (!latest || p.asOf > latest) latest = p.asOf;
  }
  return latest;
}

// The single headline monthly program price for a clinic card: the cheapest
// qualifying monthly-standard program row. Undefined when the clinic publishes
// no steady-state monthly program price — the card then keeps its estimate.
export function getGlp1ProgramPrice(clinicId: string): ClinicPrice | undefined {
  const rows = getClinicPricing(clinicId).filter(isStandardMonthlyProgram);
  if (rows.length === 0) return undefined;
  return rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// intro/floor program rows for a clinic — rendered ONLY with their qualifier
// ("intro offer", "starting price"), never as the headline.
export function getGlp1QualifiedPrices(clinicId: string): ClinicPrice[] {
  return getClinicPricing(clinicId).filter(
    (p) =>
      GLP1_PROGRAM_KEYS.has(p.serviceKey) &&
      (p.priceType === 'intro' || p.priceType === 'floor'),
  );
}

// Cheapest consult / visit fee for a clinic — a secondary line on the card,
// rendered by the caller ONLY when the clinic also has a headline program price
// (a consult fee alone is not program pricing).
export function getGlp1ConsultFee(clinicId: string): ClinicPrice | undefined {
  const rows = getClinicPricing(clinicId).filter(
    (p) => p.serviceKey === 'consult-fee' && typeof p.low === 'number',
  );
  if (rows.length === 0) return undefined;
  return rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// --- Per-drug index guides (/guides/semaglutide-cost + tirzepatide-cost) ------
// The two index guides target ONE program serviceKey in isolation
// ('semaglutide-program' OR 'tirzepatide-program'), not the pooled GLP-1
// aggregate. Same discipline as getGlp1ProgramStats: only standard-monthly rows
// feed the numbers (intro hooks, "from" floors, prepay packages, and non-month
// units are excluded by isStandardMonthlyProgram), one representative (cheapest)
// price per clinic, and the medians SPLIT by meds-included status so a
// membership-only price is never conflated with an all-in one. A serviceKey
// outside GLP1_PROGRAM_KEYS yields empty buckets (isStandardMonthlyProgram gates
// it), so these never silently pool the wrong rows.

// Per-service aggregate, split by meds-included status — powers each index
// headline. medsIncluded is the headline group; callers gate its visible line on
// n >= 3 and the meds-billed-separately split line on n >= 2.
export function getGlp1ServiceStats(serviceKey: string): Glp1ProgramStats {
  const buckets: Record<MedsBucket, Map<string, number>> = {
    medsIncluded: new Map(),
    medsExtra: new Map(),
    unknown: new Map(),
  };
  for (const p of WEIGHTLOSS_PRICING) {
    if (p.serviceKey !== serviceKey) continue;
    if (!isStandardMonthlyProgram(p)) continue;
    const bucket = buckets[medsBucket(p)];
    const low = p.low as number;
    const cur = bucket.get(p.clinicId);
    if (cur === undefined || low < cur) bucket.set(p.clinicId, low);
  }
  return {
    medsIncluded: groupStat(buckets.medsIncluded),
    medsExtra: groupStat(buckets.medsExtra),
    unknown: { n: buckets.unknown.size },
  };
}

// Latest asOf among a single service's qualifying monthly-standard rows — drives
// the "verified {Month} {Year}" freshness stamp on the index page.
export function getGlp1ServiceAsOf(serviceKey: string): string | undefined {
  let latest: string | undefined;
  for (const p of WEIGHTLOSS_PRICING) {
    if (p.serviceKey !== serviceKey) continue;
    if (!isStandardMonthlyProgram(p)) continue;
    if (!latest || p.asOf > latest) latest = p.asOf;
  }
  return latest;
}

// One representative (cheapest) standard-monthly row per clinic for a single
// program serviceKey — powers the index-page verified-price table. Sorted
// cheapest-first; each returned row carries its own medsIncluded flag for the tag.
export function getGlp1ServiceRows(serviceKey: string): ClinicPrice[] {
  const perClinic = new Map<string, ClinicPrice>();
  for (const p of WEIGHTLOSS_PRICING) {
    if (p.serviceKey !== serviceKey) continue;
    if (!isStandardMonthlyProgram(p)) continue;
    const cur = perClinic.get(p.clinicId);
    if (cur === undefined || (p.low as number) < (cur.low ?? Infinity)) perClinic.set(p.clinicId, p);
  }
  return Array.from(perClinic.values()).sort((a, b) => (a.low ?? 0) - (b.low ?? 0));
}

// --- Hormone therapy / TRT + HRT programs ------------------------------------
// Hormone program prices are MONTHLY RECURRING and follow the GLP-1 rules: never
// comparable to one-time prices, to non-month units, or across meds-included
// status. A "from" floor, a limited intro, and a multi-month prepay package are
// all excluded from the monthly-standard pool. The aggregate SPLITS by whether
// medication is included (a $199/mo all-in price and a $199/mo membership where
// meds are billed separately are not the same product). Keys are the two program
// serviceKeys — trt-program (men) and hrt-program (women) — NOT pellet-therapy
// (per-insertion), consult-fee, or labs-panel (one-time). See the hormone batch
// Gate-P1 audit + §2.

const HORMONE_PROGRAM_KEYS = new Set<string>(['trt-program', 'hrt-program']);

// A qualifying monthly program row: a program serviceKey, steady-state standard
// price, priced per month. intro/floor/package and non-month units never feed
// the aggregate — a hook, a "from" floor, or a prepay bundle is not a monthly rate.
function isStandardMonthlyHormone(p: ClinicPrice): boolean {
  return (
    HORMONE_PROGRAM_KEYS.has(p.serviceKey) &&
    p.priceType === 'standard' &&
    p.unit === 'month' &&
    typeof p.low === 'number'
  );
}

export interface HormoneProgramStats {
  medsIncluded: Glp1GroupStat; // price includes the medication (the headline group)
  medsExtra: Glp1GroupStat;    // membership-only; medication billed separately
  unknown: { n: number };      // page did not state meds inclusion — counted, never priced
}

// Hormone program aggregate over the passed clinic set (national when omitted),
// SPLIT by meds-included status. One representative price per clinic (the
// cheapest qualifying monthly-standard row). Callers gate the meds-included line
// on n >= 3 and the meds-billed-separately split line on n >= 2.
export function getHormoneProgramStats(clinicIds?: string[]): HormoneProgramStats {
  const ids = clinicIds ? new Set(clinicIds) : null;
  const buckets: Record<MedsBucket, Map<string, number>> = {
    medsIncluded: new Map(),
    medsExtra: new Map(),
    unknown: new Map(),
  };
  for (const p of HORMONE_PRICING) {
    if (ids && !ids.has(p.clinicId)) continue;
    if (!isStandardMonthlyHormone(p)) continue;
    const bucket = buckets[medsBucket(p)];
    const low = p.low as number;
    const cur = bucket.get(p.clinicId);
    if (cur === undefined || low < cur) bucket.set(p.clinicId, low);
  }
  return {
    medsIncluded: groupStat(buckets.medsIncluded),
    medsExtra: groupStat(buckets.medsExtra),
    unknown: { n: buckets.unknown.size },
  };
}

// Latest asOf among qualifying monthly-standard hormone program rows (national
// when clinicIds omitted) — drives the "verified {Month} {Year}" freshness stamp.
export function getHormoneProgramAsOf(clinicIds?: string[]): string | undefined {
  const ids = clinicIds ? new Set(clinicIds) : null;
  let latest: string | undefined;
  for (const p of HORMONE_PRICING) {
    if (ids && !ids.has(p.clinicId)) continue;
    if (!isStandardMonthlyHormone(p)) continue;
    if (!latest || p.asOf > latest) latest = p.asOf;
  }
  return latest;
}

// The single headline monthly program price for a hormone clinic card: the
// cheapest qualifying monthly-standard program row. Undefined when the clinic
// publishes no steady-state monthly program price — the card keeps its estimate.
export function getHormoneProgramPrice(clinicId: string): ClinicPrice | undefined {
  const rows = getClinicPricing(clinicId).filter(isStandardMonthlyHormone);
  if (rows.length === 0) return undefined;
  return rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// intro/floor program rows for a hormone clinic — rendered ONLY with their
// qualifier ("intro offer", "starting price"), never as the headline.
export function getHormoneQualifiedPrices(clinicId: string): ClinicPrice[] {
  return getClinicPricing(clinicId).filter(
    (p) =>
      HORMONE_PROGRAM_KEYS.has(p.serviceKey) &&
      (p.priceType === 'intro' || p.priceType === 'floor'),
  );
}

// Cheapest consult / visit fee for a hormone clinic — a secondary line, rendered
// by the caller ONLY when the clinic also has a headline program price.
export function getHormoneConsultFee(clinicId: string): ClinicPrice | undefined {
  const rows = getClinicPricing(clinicId).filter(
    (p) => p.serviceKey === 'consult-fee' && typeof p.low === 'number',
  );
  if (rows.length === 0) return undefined;
  return rows.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
}

// Every verified standard-monthly TRT-program row (national), one representative
// price per clinic — powers the /guides/trt-cost verified-price table. Only
// trt-program (not hrt-program), only steady-state monthly standard rows.
export function getTrtProgramRows(): ClinicPrice[] {
  const perClinic = new Map<string, ClinicPrice>();
  for (const p of HORMONE_PRICING) {
    if (p.serviceKey !== 'trt-program' || p.medsIncluded !== true || (p.high != null && p.high !== p.low)) continue;
    if (p.priceType !== 'standard' || p.unit !== 'month' || typeof p.low !== 'number') continue;
    const cur = perClinic.get(p.clinicId);
    if (cur === undefined || (p.low as number) < (cur.low ?? Infinity)) perClinic.set(p.clinicId, p);
  }
  return Array.from(perClinic.values()).sort((a, b) => (a.low ?? 0) - (b.low ?? 0));
}

// National TRT-program aggregate (trt-program only, standard monthly, one price
// per clinic) for the /guides/trt-cost headline. Require 3 comparable clinics.
export function getTrtProgramStats(): CityPricingStats | null {
  const perClinic = new Map<string, number>();
  for (const p of getTrtProgramRows()) perClinic.set(p.clinicId, p.low as number);
  return perClinic.size >= 3 ? statsFromClinicMap(perClinic) : null;
}

// --- Med-spa / aesthetics per-unit + steady prices ---------------------------
// Injectable and aesthetic prices are quoted per-unit (Botox/Dysport per unit),
// per-syringe (filler), or per-treatment. The comparable "steady-state" set is
// priceType standard OR per-unit (the per-unit analog of standard); intro,
// floor, range, package and members-only rows never feed a median. Aggregation is
// per-service (a botox-per-unit price never pools with a filler-per-syringe
// price) and always per-clinic-deduped. See the medspa batch Gate-P1 audit + §2.

const MEDSPA_STEADY_TYPES = new Set<PriceType>(['standard', 'per-unit']);

function isMedspaSteady(p: ClinicPrice, serviceKey: string): boolean {
  return (
    p.serviceKey === serviceKey &&
    MEDSPA_STEADY_TYPES.has(p.priceType) &&
    typeof p.low === 'number'
  );
}

// National per-service aggregate over verified steady-state med-spa prices, one
// representative (cheapest) price per clinic. Callers gate the visible line on
// stats.n >= 3. Used for the botox-cost-per-unit national median.
export function getMedspaServiceStats(serviceKey: string): CityPricingStats | null {
  const perClinic = new Map<string, number>();
  for (const p of MEDSPA_PRICING) {
    if (!isMedspaSteady(p, serviceKey)) continue;
    const cur = perClinic.get(p.clinicId);
    if (cur === undefined || (p.low as number) < cur) perClinic.set(p.clinicId, p.low as number);
  }
  return statsFromClinicMap(perClinic);
}

// Latest asOf among steady-state rows for a med-spa service (national).
export function getMedspaServiceAsOf(serviceKey: string): string | undefined {
  let latest: string | undefined;
  for (const p of MEDSPA_PRICING) {
    if (!isMedspaSteady(p, serviceKey)) continue;
    if (!latest || p.asOf > latest) latest = p.asOf;
  }
  return latest;
}

// One representative (cheapest) steady-state row per clinic for a med-spa
// service — powers the per-unit verified-price table. Sorted cheapest-first.
export function getMedspaServiceRows(serviceKey: string): ClinicPrice[] {
  const perClinic = new Map<string, ClinicPrice>();
  for (const p of MEDSPA_PRICING) {
    if (!isMedspaSteady(p, serviceKey)) continue;
    const cur = perClinic.get(p.clinicId);
    if (cur === undefined || (p.low as number) < (cur.low ?? Infinity)) perClinic.set(p.clinicId, p);
  }
  return Array.from(perClinic.values()).sort((a, b) => (a.low ?? 0) - (b.low ?? 0));
}

// The med-spa services shown on a clinic card badge, in priority order. Only the
// curated named services (never the heterogeneous other-aesthetic catch-all).
const MEDSPA_BADGE_SERVICES: { key: string; label: string }[] = [
  { key: 'botox-per-unit', label: 'Botox' },
  { key: 'dysport-per-unit', label: 'Dysport/neurotoxin' },
  { key: 'filler-per-syringe', label: 'Filler' },
  { key: 'laser-hair-removal', label: 'Laser hair removal' },
  { key: 'microneedling', label: 'Microneedling' },
  { key: 'hydrafacial', label: 'HydraFacial' },
  { key: 'chemical-peel', label: 'Chemical peel' },
  { key: 'membership', label: 'Membership' },
];

export interface MedspaBadgeRow { label: string; price: ClinicPrice; from?: boolean; }

// The verified anchor prices for a med-spa clinic card: the cheapest steady-state
// row for each curated service the clinic prices, in priority order. Empty when
// the clinic has no verified steady price in the curated set — the card then
// keeps its estimate. intro/floor/range/package rows never appear here.
export function getMedspaClinicBadgeRows(clinicId: string): MedspaBadgeRow[] {
  const rows = getClinicPricing(clinicId);
  const out: MedspaBadgeRow[] = [];
  for (const svc of MEDSPA_BADGE_SERVICES) {
    const matches = rows.filter((p) => isMedspaSteady(p, svc.key));
    if (matches.length === 0) continue;
    const cheapest = matches.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
    out.push({ label: svc.label, price: cheapest });
  }
  return out;
}

// Members-only rates for the curated services, cheapest per service (`from` when
// the clinic has more than one tier). Rendered under the regular prices with the
// "member price" label: a walk-in customer does not pay them, so they are never
// the headline.
export function getMedspaMemberRows(clinicId: string): MedspaBadgeRow[] {
  const rows = MEDSPA_PRICING.filter(
    (p) => p.clinicId === clinicId && p.priceType === 'member' && typeof p.low === 'number',
  );
  const out: MedspaBadgeRow[] = [];
  for (const svc of MEDSPA_BADGE_SERVICES) {
    const matches = rows.filter((p) => p.serviceKey === svc.key);
    if (matches.length === 0) continue;
    const price = matches.reduce((a, b) => ((a.low ?? Infinity) <= (b.low ?? Infinity) ? a : b));
    out.push({ label: svc.label, price, from: matches.some((p) => p.low !== price.low) });
  }
  return out;
}

// Deterministic, locale-free formatting (SSR-stable, no hydration/CLS drift).
const MONTHS_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function formatPrice(n: number): string {
  return '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2));
}

export function formatAsOfMonth(iso: string, long = false): string {
  const [year, month] = iso.split('-');
  const idx = parseInt(month, 10) - 1;
  const name = (long ? MONTHS_LONG : MONTHS_ABBR)[idx] ?? month;
  return `${name} ${year}`;
}
