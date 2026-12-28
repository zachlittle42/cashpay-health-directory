// Verified-price badge for a hormone (TRT/HRT) clinic card. Server component —
// no client bundle, server-rendered so it never shifts layout.
//
// Headline = the clinic's cheapest STANDARD MONTHLY program price, tagged with
// whether the medication is included ("meds included" vs "plus medication"), so
// a monthly recurring price is never confused with a one-time or med-excluded
// one. intro/floor rows render only as qualifier lines and never as the
// headline. A consult fee shows as a secondary line, but only here — where a
// program price exists. Noncomparable fees stay in the clinic notes.
// See wiki/centurion/gtm/vitalityscout-pricing-pipeline.md §2.
import { getHormoneTerms } from '@/lib/hormone-terms';
import { PriceNotVerified, PriceVerified } from './Verified';
import {
  getHormoneProgramPrice,
  getHormoneQualifiedPrices,
  getHormoneConsultFee,
  formatAsOfMonth,
} from '@/lib/pricing';

export default function HormonePriceBadge({ clinicId }: { clinicId: string }) {
  const standard = getHormoneProgramPrice(clinicId);

  const terms = getHormoneTerms(clinicId);
  const details = terms && (
    <div className="mb-2 text-sm leading-5 text-gray-700 md:max-w-64">
      <p>{terms.note}</p>
      <a href={terms.url} target="_blank" rel="noopener noreferrer" className="inline-block py-2 font-medium text-purple-700 underline">Clinic details</a>
      {terms.other && <a href={terms.other.url} target="_blank" rel="noopener noreferrer" className="ml-3 inline-block py-2 font-medium text-purple-700 underline">{terms.other.label}</a>}
    </div>
  );
  if (!standard) return terms ? (
    <div>
      <PriceNotVerified estimate="" className="mb-2" />
      {details}
    </div>
  ) : null;

  const qualified = getHormoneQualifiedPrices(clinicId);
  const consult = getHormoneConsultFee(clinicId);
  const medsTag =
    standard.medsIncluded === true
      ? 'meds included'
      : standard.medsIncluded === false
        ? 'plus medication'
        : null;

  return (
    <div>
      <div className="text-2xl font-bold text-green-600 mb-0.5">{standard.display}</div>
      {medsTag && <div className="text-xs font-medium text-gray-600 mb-0.5">{medsTag}</div>}
      <PriceVerified month={formatAsOfMonth(standard.asOf)} className="mb-2" />
      {details}
      {qualified.map((p) => (
        <div key={`${p.priceType}-${p.display}`} className="text-xs text-gray-500 mb-1">
          {p.display}{' '}
          <span className="text-gray-400">
            &middot; {p.priceType === 'intro' ? 'intro offer' : 'starting price'}
          </span>
        </div>
      ))}
      {consult && (
        <div className="text-xs text-gray-500 mb-1">consult: {consult.display}</div>
      )}
    </div>
  );
}
