import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import InternationalFinder from '@/components/find/InternationalFinder';
import { catalog } from '@/lib/find/international-records';
import offices from '@/data/international/offices.json';
import type { Office } from '@/lib/find/international';

export const metadata: Metadata = {
  title: 'International clinic map',
  description: 'Explore clinics abroad by city and service, compare published fees and check public facility registers.',
  alternates: { canonical: 'https://vitalityscout.com/find/international' },
  robots: { index: false, follow: true },
};

export default function InternationalMapPage() {
  return (
    <main className="flex h-screen min-h-[500px] flex-col bg-white supports-[height:100dvh]:h-dvh">
      <Navigation />
      <InternationalFinder areas={catalog()} offices={offices as Office[]} />
    </main>
  );
}
