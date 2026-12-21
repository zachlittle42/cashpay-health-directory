import { clinicPrices, getClinicMeta } from './destination-pricing';
import { providerIndexable } from './indexability';
import type { Provider } from './types';

// The visitor chooses the procedure and whether anyone may be contacted.
// Only suggest an editable destination when the two public records agree.
export function profileQuoteLocation(provider: Provider): string | undefined {
  if (provider.deliveryModel !== 'in_person_destination' || provider.referralType !== 'direct_link'
    || !providerIndexable(provider)) return;
  const place = getClinicMeta(provider.id);
  if (!place?.city?.trim() || !place.country?.trim() || place.name !== provider.name
    || place.city !== provider.destinationCity || place.country !== provider.destinationCountry) return;
  const location = `${place.city}, ${place.country}`;
  if (location.length > 120 || /[\r\n]/.test(location)) return;
  if (!clinicPrices(provider.id).some(row => row.source === 'clinic-site' && row.citation?.url && row.citation.quote)) return;
  return location;
}
