// Verified-price badge for a DEXA clinic card. Server component — no client
// bundle, server-rendered so it never shifts layout.
//
// Renders what one scan costs bought on its own (the clinic's cheapest STANDARD
// dexa-scan price) as the headline, with a source/freshness line so no number
// ever appears without provenance. intro/floor rows and memberships render only
// as labelled lines under it and never as the headline. A clinic
// with no standard verified price renders nothing — the card falls back to its
// estimate. See wiki/centurion/gtm/vitalityscout-pricing-pipeline.md §2.
import { PriceVerified } from './Verified';
import { getStandardDexaPrice, getQualifiedDexaPrices, getDexaMembershipPrice, formatAsOfMonth, formatPrice } from '@/lib/pricing';

// `place` is the listing's "state/city": a chain's price can differ by city.
export default function PriceBadge({ clinicId, place }: { clinicId: string; place?: string }) {
  const standard = getStandardDexaPrice(clinicId, place);

  // No verified headline price → render nothing (never a placeholder).
  if (!standard) return null;

  const qualified = getQualifiedDexaPrices(clinicId, place);
  const membership = getDexaMembershipPrice(clinicId, place);

  return (
    <div>
      <div className="text-2xl font-bold text-blue-600 mb-0.5">{standard.display}</div>
      <PriceVerified month={formatAsOfMonth(standard.asOf)} className="mb-2" />
      {qualified.map((p) => (
        <div key={`${p.priceType}-${p.display}`} className="text-xs text-gray-500 mb-1">
          {p.priceType === 'intro' ? 'First visit ' : 'Starting at '}
          {p.display}
        </div>
      ))}
      {membership && (
        <div className="text-xs text-gray-500 mb-1">
          Membership from {formatPrice(membership.low as number)}/{membership.unit}
        </div>
      )}
    </div>
  );
}
