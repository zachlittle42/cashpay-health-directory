import type { QuoteRequestData } from './validation';

// These describe the words next to the checkbox. Nothing here verifies a
// recipient or authorizes a disclosure. New placements need an explicit review.
const withId = new Set([
  'quote_destination_price_table', 'quote_dexa_city_card', 'quote_find_card',
  'quote_hormone_city_card', 'quote_medspa_city_card', 'quote_stemcell_country_card',
  'quote_weightloss_city_card',
]);
const withName = new Set(['quote_destination_hub_record', 'quote_local_clinic_card']);
const comparison = new Set([
  'quote_price_comparison', 'quote_destination_hub', 'quote_find_handoff', 'quote_floating_bar', 'quote_footer',
  'quote_guide_end', 'quote_guide_top', 'quote_home_hero', 'quote_nav', 'quote_nav_drawer',
  'quote_nav_mobile', 'quote_provider_profile', 'quote_search_results',
]);

export type ReportedChoice = 'named' | 'comparison' | 'internal' | 'hold';

export function reportedChoice(form: FormData, quote: QuoteRequestData, source: string): ReportedChoice {
  const answers = form.getAll('share_with_clinics');
  if (!answers.includes('yes')) return 'internal';
  // Check the original fields before optional context can disappear into
  // defaults. Every public quote form includes both hidden fields, even empty.
  const names = form.getAll('clinic_name');
  const ids = form.getAll('clinic_id');
  if (answers.length !== 1 || form.getAll('source').length !== 1 || names.length !== 1 || ids.length !== 1) return 'hold';
  if (comparison.has(source) && names[0] === '' && ids[0] === '') return 'comparison';
  if (!quote.clinicName || names[0] !== quote.clinicName) return 'hold';
  if (withName.has(source) && ids[0] === '') return 'named';
  if (withId.has(source) && quote.clinicId && ids[0] === quote.clinicId) return 'named';
  return 'hold';
}
