import Link from 'next/link';

export default function DexaPriceLinks() {
  const link = 'inline-flex min-h-11 items-center font-semibold text-blue-700 underline underline-offset-4 hover:text-blue-900';
  return (
    <aside className="mt-5 rounded-xl border border-teal-100 bg-teal-50 px-4 py-3 text-left text-sm text-slate-800">
      <p className="font-semibold">Shopping for one scan?</p>
      <p className="mt-1">Compare the price at a clinic with the price on a booking site, then check what each includes.</p>
      <div className="mt-1 flex flex-wrap gap-x-5">
        <Link href="/dexa-scans/booking-prices" className={link}>Five side-by-side comparisons</Link>
        <Link href="/guides/dexa-scan-cost-atlanta" className={link}>Atlanta prices</Link>
        <Link href="/guides/dexa-scan-cost-denver" className={link}>Denver prices</Link>
      </div>
    </aside>
  );
}
