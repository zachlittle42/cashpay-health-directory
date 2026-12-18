// Kinds of price and units: the words that say what kind of price a line holds, the price
// types and units the stores use, and unit words as the stores' units. Shared by the
// reading checks (reading.mjs) and the display writer (display.mjs). Pure; no I/O.

// What the lines a quote stands on say about the kind of price. A reading on such a line is
// a person's call unless the row is that kind of price.
export const FROM_BEFORE = /(?:^|[^\p{L}])(?:from|starting|starts?|as low as|desde|a partir de)(?:[^\p{L}\p{N}]+(?:at|just|only|of|price|prices))*[^\p{L}\p{N}]*$/u;
export const MEMBER_RE = /\b(?:members?|membership|vip|subscribers?|subscription)\b/i;
export const INTRO_RE = /\b(?:first[- ]?(?:time|visit|session|treatment|appointment|month)|1st (?:visit|time|session|month)|new (?:patients?|clients?|customers?)|intro(?:ductory)?|trial)\b/i;
export const SALE_RE = /\b(?:sale|specials?|promo(?:tion|tional)?|limited[- ]time|holiday|discount(?:ed)?|black friday|clearance)\b|\d\s?% off\b/i;

/** The price types of src/lib/pricing-types.ts. */
export const PRICE_TYPES = ['standard', 'intro', 'floor', 'package', 'per-unit', 'range', 'member'];
/** Kinds a site shows as a regular price (a headline, a typical-price figure, a comparison). */
export const REGULAR_KINDS = new Set(['standard', 'per-unit', 'range', 'package']);
/** The units the stores use (27 on 2026-12-17). A new unit is a code change here. */
export const UNITS = ['package', 'month', 'treatment', 'visit', 'panel', 'unit', 'scan', 'arch', 'test', 'implant', 'tooth', 'procedure',
  'syringe', 'dose', 'quarter', 'area', 'week', 'crown', 'year', 'pellet-insertion', 'vial', 'session', 'graft', 'day', 'denture', 'refill',
  'registration'];

/** Words a page uses for one of the stores' units: word -> unit. */
const UNIT_WORD = {};
for (const [unit, words] of Object.entries({
  month: 'mo mos mth month months monthly', week: 'wk wks week weeks weekly', year: 'yr yrs year years yearly annual annually',
  quarter: 'qtr quarter quarters quarterly', day: 'day days daily', unit: 'unit units', syringe: 'syringe syringes', vial: 'vial vials',
  session: 'session sessions', treatment: 'treatment treatments tx', visit: 'visit visits appointment appointments',
  dose: 'dose doses injection injections shot shots', area: 'area areas zone zones', scan: 'scan scans', test: 'test tests',
  panel: 'panel panels', arch: 'arch arches', tooth: 'tooth teeth veneer veneers', implant: 'implant implants', crown: 'crown crowns',
  graft: 'graft grafts', denture: 'denture dentures', refill: 'refill refills', 'pellet-insertion': 'insertion insertions pellet pellets pelleting',
  package: 'package packages pack packs bundle bundles', procedure: 'procedure procedures surgery', registration: 'registration',
})) for (const w of words.split(' ')) UNIT_WORD[w] = unit;
/** The store unit a word names, or null ("mo" -> month, "injection" -> dose, "Per Week" -> week). */
export function unitOfWord(w) {
  const s = String(w || '').toLowerCase().replace(/^(?:per|each|every|a|an)\s+/, '').trim();
  if (UNITS.includes(s)) return s;
  return UNIT_WORD[s] ?? null;
}
/** Units one price may be counted in without contradiction: one visit is one treatment,
 *  session or procedure; a crown is priced per tooth. */
const SAME_UNIT = [new Set(['visit', 'treatment', 'session', 'procedure']), new Set(['tooth', 'crown'])];
export const unitsAgree = (a, b) => a === b || SAME_UNIT.some((s) => s.has(a) && s.has(b));
/** Units a price needs no unit word for: one visit, treatment, procedure or session. */
export const ONE_VISIT_UNITS = new Set(['visit', 'treatment', 'procedure', 'session']);

/** Words that say the kind of a price, in a display's suffix or parenthetical. */
export const KIND_WORD_RE = /\b(?:from|starting(?: at)?|starts?(?: at)?|as (?:low|little) as|members?|membership|member's|vip|intro(?:ductory)?|first(?:[- ](?:time|visit|month|session|treatment))?|1st|new[- ](?:patients?|clients?|customers?)|special|sale|promo|trial|initial)\b/gi;
