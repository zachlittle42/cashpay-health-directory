import type { RegistryRow } from './index';

// Keep the dated government record intact. Suppress disputed contact data
// in every rendered list until a new authoritative record is verified.
// Match on name and jurisdiction. Row numbers can move on a registry refresh.
export function reviewContact(row: RegistryRow): RegistryRow {
  if (row.regionSlug !== 'istanbul' || row.category !== 'polyclinic') return row;
  const name = row.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ı/g,'i').trim();
  if (name.replace(/\s+/g, ' ') !== 'ozel alana poliklinigi') return row;
  return { ...row, address: '', phone: '', email: undefined, website: undefined, historical: true };
}
