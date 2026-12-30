// Server only. Use the same government snapshots as the destination directories.
// No phone numbers, emails, credential claims or estimated prices in map packets.
import areas from '@/data/international/areas.json';
import bogota from '@/data/international/bogota-points.json';
import points from '@/data/international/clues-points.json';
import { categoryLabel, getRegistry, rowsFor } from '@/lib/registries';
import type { Area, Point, PublicRecord } from './international';

const mx = points as unknown as Record<string, Point>;
const co = bogota as unknown as Record<string, Point>;
function publicPoint(a: Area, id: string) {
  return a.country === 'mexico' ? mx[id] : a.key === 'bogota' ? co[id] : undefined;
}
export const markets = areas as Area[];

function records(a: Area) {
  return a.region ? rowsFor(a.country, a.region).filter(r =>
    !r.historical && (!a.district || r.district === a.district)
    // Exclude the site from discovery until current status can be reconciled.
    && !(a.country === 'mexico' && r.id === 'QRSMP002300')
  ) : [];
}

export function catalog(): Area[] {
  return markets.map(a => {
    const r = getRegistry(a.country);
    const rows = records(a);
    if (!r || !rows.length) return a;
    return { ...a, registry: {
      count: rows.length, mapped: rows.filter(row => publicPoint(a, row.id)).length, date: r.meta.asOf, source: r.meta.sourceUrl,
      name: r.config.listName, region: a.district || rows[0].region,
    } };
  });
}

export function directory(key: string): PublicRecord[] | undefined {
  const a = markets.find(area => area.key === key && area.region);
  if (!a) return;
  return records(a).map(r => ({
    id: r.id, name: r.name, district: r.district,
    type: categoryLabel(a.country, r.category),
    // Thailand's address field contains facility types, not street addresses.
    address: a.country === 'thailand' ? undefined : r.address || undefined,
    pin: publicPoint(a, r.id),
  }));
}
