import Link from 'next/link';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import type { Metadata } from 'next';
import GuideQuoteOffer from '@/components/quote/GuideQuoteOffer';

export const metadata: Metadata = {
  title: { absolute: 'BodySpec vs DexaFit: DEXA Scan Comparison (2026)' },
  alternates: { canonical: 'https://vitalityscout.com/guides/bodyspec-vs-dexafit' },
  description: 'BodySpec vs DexaFit DEXA scan comparison. Compare pricing ($59.95 vs $119-199), locations, reports, and which body composition scanning service is best for you.',
  keywords: ['BodySpec', 'DexaFit', 'DEXA scan', 'body composition', 'body fat test', 'DEXA near me', 'bone density scan'],
};

export default function BodySpecVsDexaFitGuide() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'BodySpec vs DexaFit: DEXA Scan Comparison',
    description: 'Detailed comparison of BodySpec and DexaFit body composition scanning services.',
    author: {
      '@type': 'Organization',
      name: 'VitalityScout'
    },
    publisher: {
      '@type': 'Organization',
      name: 'VitalityScout',
      logo: {
        '@type': 'ImageObject',
        url: 'https://vitalityscout.com/logo.png'
      }
    },
    datePublished: '2025-01-01',
    dateModified: '2026-12-07',
    mainEntityOfPage: 'https://vitalityscout.com/guides/bodyspec-vs-dexafit',
    articleSection: 'Comparison Guides',
    keywords: ['BodySpec', 'DexaFit', 'DEXA', 'body composition', 'body fat']
  };

  return (
    <>
      <Navigation />
      <SidebarShell>
      <main className="min-h-screen bg-white">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />

        {/* Breadcrumb */}
        <div className="bg-gray-50 border-b border-gray-200">
          <div className="mx-auto max-w-4xl px-4 py-3">
            <nav className="text-sm text-gray-600">
              <Link href="/" className="hover:text-blue-600">Home</Link>
              <span className="mx-2">→</span>
              <Link href="/guides" className="hover:text-blue-600">Guides</Link>
              <span className="mx-2">→</span>
              <span className="text-gray-900">BodySpec vs DexaFit</span>
            </nav>
          </div>
        </div>

        {/* Hero */}
        <section className="bg-gradient-to-b from-green-50 to-white px-4 py-12">
          <div className="mx-auto max-w-4xl">
            <div className="mb-4">
              <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
                Comparison
              </span>
            </div>
            <h1 className="text-4xl font-bold text-gray-900 mb-4">
              BodySpec vs DexaFit: Which DEXA Scan Service Is Right for You?
            </h1>
            <p className="text-xl text-gray-600">
              A complete comparison of the two leading body composition scanning services—pricing, locations, reporting, and which delivers the best value.
            </p>
            <p className="mt-4 text-sm text-gray-500">
              Last updated: December 2026 • 8 min read
            </p>
          </div>
        </section>

        {/* Content */}
        <article className="mx-auto max-w-4xl px-4 py-12">
          {/* Quick Comparison Box */}
          <div className="bg-gradient-to-r from-green-50 to-teal-50 border border-green-200 rounded-lg p-6 mb-8">
            <h3 className="text-lg font-bold text-gray-900 mb-4">Quick Comparison</h3>
            <div className="grid md:grid-cols-2 gap-4 text-sm">
              <div className="bg-white rounded-lg p-4 border border-gray-200">
                <div className="font-bold text-green-600 mb-2">BodySpec</div>
                <ul className="space-y-1 text-gray-700">
                  <li>• $59.95 per scan in most cities ($39.95 a month on a membership)</li>
                  <li>• Mobile vans + fixed locations</li>
                  <li>• California, Texas, Seattle, New York, Chicago and more</li>
                  <li>• Best for: Budget-conscious, tracking over time</li>
                </ul>
              </div>
              <div className="bg-white rounded-lg p-4 border border-gray-200">
                <div className="font-bold text-teal-600 mb-2">DexaFit</div>
                <ul className="space-y-1 text-gray-700">
                  <li>• $119-199 per scan at the four locations we checked (packages lower)</li>
                  <li>• Independently owned studios, so prices differ by location</li>
                  <li>• Locations in 41 states, by its own count</li>
                  <li>• Best for: RMR and VO2 max bundles, cities BodySpec does not serve</li>
                </ul>
              </div>
            </div>
          </div>

          <GuideQuoteOffer position="top" />

          {/* Winner Summary */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-6 mb-8">
            <h3 className="text-lg font-bold text-gray-900 mb-3">The Bottom Line</h3>
            <div className="grid md:grid-cols-2 gap-6 text-sm">
              <div>
                <div className="font-semibold text-blue-600 mb-1">Choose BodySpec if:</div>
                <ul className="text-gray-700 space-y-1">
                  <li>• Price is your primary concern</li>
                  <li>• You&apos;re in one of its metros (listed below)</li>
                  <li>• You want to track body composition over time affordably</li>
                </ul>
              </div>
              <div>
                <div className="font-semibold text-blue-600 mb-1">Choose DexaFit if:</div>
                <ul className="text-gray-700 space-y-1">
                  <li>• You want additional tests (RMR, VO2max)</li>
                  <li>• You&apos;re outside BodySpec&apos;s coverage area</li>
                  <li>• You want your results explained in person (ask your studio)</li>
                </ul>
              </div>
            </div>
          </div>

          {/* Table of Contents */}
          <div className="bg-gray-50 rounded-lg p-6 mb-8">
            <h3 className="text-lg font-bold text-gray-900 mb-3">What We&apos;ll Cover</h3>
            <ul className="space-y-2 text-gray-700">
              <li><a href="#what-is-dexa" className="text-blue-600 hover:underline">1. What Is a DEXA Scan?</a></li>
              <li><a href="#pricing" className="text-blue-600 hover:underline">2. Pricing Comparison</a></li>
              <li><a href="#locations" className="text-blue-600 hover:underline">3. Locations & Availability</a></li>
              <li><a href="#experience" className="text-blue-600 hover:underline">4. The Scan Experience</a></li>
              <li><a href="#reports" className="text-blue-600 hover:underline">5. Reports & Data</a></li>
              <li><a href="#additional" className="text-blue-600 hover:underline">6. Additional Services</a></li>
              <li><a href="#verdict" className="text-blue-600 hover:underline">7. Final Verdict</a></li>
            </ul>
          </div>

          <div className="prose prose-lg max-w-none">
            <p className="lead text-xl text-gray-700 mb-8">
              If you&apos;re looking to get a DEXA scan for body composition analysis, you&apos;ve probably come across BodySpec and DexaFit—the two major consumer-focused DEXA scanning services. But with significant price differences, how do you choose? Let&apos;s break it down.
            </p>

            <h2 id="what-is-dexa" className="text-2xl font-bold text-gray-900 mt-12 mb-6">What Is a DEXA Scan?</h2>

            <p className="text-gray-700 mb-4">
              DEXA (Dual-Energy X-ray Absorptiometry) uses low-dose X-rays to measure your body composition with exceptional accuracy. Unlike bathroom scales or bioelectrical impedance (like InBody), DEXA provides:
            </p>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li><strong>Precise body fat percentage</strong> (±1-2% accuracy)</li>
              <li><strong>Lean muscle mass</strong> in total and by region (arms, legs, trunk)</li>
              <li><strong>Bone mineral density</strong> (important for osteoporosis screening)</li>
              <li><strong>Visceral fat measurement</strong> (the dangerous fat around organs)</li>
              <li><strong>Left-right asymmetry</strong> detection (muscle imbalances)</li>
            </ul>

            <p className="text-gray-700 mb-4">
              DEXA is the clinical gold standard—the same technology used in medical research and osteoporosis diagnosis. Both BodySpec and DexaFit use legitimate, medical-grade DEXA machines.
            </p>

            <div className="bg-blue-50 border-l-4 border-blue-400 p-4 my-6">
              <p className="text-gray-700">
                <strong>Pro tip:</strong> For tracking progress, consistency matters more than absolute accuracy. Use the same provider and follow the same protocols (fasting, hydration, time of day) for comparable results.
              </p>
            </div>

            <h2 id="pricing" className="text-2xl font-bold text-gray-900 mt-12 mb-6">Pricing Comparison</h2>

            <p className="text-gray-700 mb-4">
              This is where the services differ most dramatically:
            </p>

            <div className="overflow-x-auto mb-8">
              <table className="min-w-full border border-gray-300">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">Service</th>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">Single Scan</th>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">2-Pack</th>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">4-Pack</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-gray-300 px-4 py-3 font-medium">BodySpec</td>
                    <td className="border border-gray-300 px-4 py-3">$59.95</td>
                    <td className="border border-gray-300 px-4 py-3">$114.95 ($57.48/scan)</td>
                    <td className="border border-gray-300 px-4 py-3">No 4-pack; quarterly membership $49.95 a scan</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="border border-gray-300 px-4 py-3 font-medium">DexaFit</td>
                    <td className="border border-gray-300 px-4 py-3">$119-199</td>
                    <td className="border border-gray-300 px-4 py-3">$219-358 ($109.50-179/scan)</td>
                    <td className="border border-gray-300 px-4 py-3">$419-677 ($104.75-169.25/scan)</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="text-sm text-gray-600 mb-4">
              DexaFit locations are independently owned and set their own prices. These figures come from the four we checked in December 2026. A single scan was $119 in Nashua, New Hampshire, $140 in Las Vegas, $179 in New York and $199 in Cincinnati. Packs: Packs: Nashua sells a two-service pack for $219 and a four-service pack for $419, Cincinnati sells two DEXA scans for $358 and four for $677, and New York sells four tests (DEXA or RMR) for $499.
            </p>

            <p className="text-gray-700 mb-4">
              <strong>The math:</strong> BodySpec&apos;s standard $59.95 is roughly 50-70% below the single-scan price at those four DexaFit locations. For regular tracking (quarterly scans), you&apos;d spend about $200-240/year with BodySpec vs roughly $420-800/year with DexaFit, depending on the studio and whether you buy a pack. New York is the one city where we checked both: BodySpec charges $109.95 a scan there and DexaFit NY charges $179.
            </p>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">Why the Price Difference?</h3>

            <p className="text-gray-700 mb-4">
              BodySpec sells one thing, the DEXA scan, on the same price list in every city except New York, from its own stores and mobile vans. DexaFit studios are independently owned, each sets its own prices, and they carry more equipment: RMR and VO2 max testing, and at some locations 3D body scanning.
            </p>

            <p className="text-gray-700 mb-4">
              If you only need DEXA body composition scans, BodySpec offers essentially the same test for significantly less.
            </p>

            <h2 id="locations" className="text-2xl font-bold text-gray-900 mt-12 mb-6">Locations & Availability</h2>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">BodySpec Coverage</h3>

            <p className="text-gray-700 mb-4">
              BodySpec operates primarily in:
            </p>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li><strong>California:</strong> Los Angeles, San Francisco Bay Area, San Diego, Orange County</li>
              <li><strong>Texas:</strong> Dallas-Fort Worth, Houston, Austin</li>
              <li><strong>Washington:</strong> Seattle area</li>
              <li><strong>Elsewhere:</strong> New York City, Chicago, Boston, Denver, Miami, and the Washington, DC area</li>
              <li><strong>Waitlist only (December 2026):</strong> Phoenix, Las Vegas, Atlanta, Nashville, Raleigh/Durham</li>
            </ul>

            <p className="text-gray-700 mb-4">
              They use a mix of their own stores and clinics and mobile vans that stop at gyms and studios on scheduled days. Boston, Chicago, Miami, New York and the DC area (a store in Bethesda, Maryland) had a store and no van stops listed when we checked in December 2026. In the other metros the vans reach more neighborhoods, but you may need to plan around their schedule.
            </p>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">DexaFit Coverage</h3>

            <p className="text-gray-700 mb-4">
              DexaFit&apos;s site counts locations in 41 states and on four continents, and says each one is independently owned and operated. That reach is its main advantage, and it is also why prices and opening hours differ from studio to studio. Check your local studio&apos;s own page before you book.
            </p>

            <div className="bg-green-50 border border-green-200 rounded-lg p-6 my-8">
              <h4 className="font-bold text-gray-900 mb-2">Location Winner: DexaFit</h4>
              <p className="text-gray-700">
                If you&apos;re in one of the metros above, BodySpec likely has convenient options. For everyone else, DexaFit&apos;s wider footprint makes it the only choice of the two.
              </p>
            </div>

            <h2 id="experience" className="text-2xl font-bold text-gray-900 mt-12 mb-6">The Scan Experience</h2>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">BodySpec Experience</h3>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li>One of BodySpec&apos;s own stores, or a mobile van stop at a gym or studio</li>
              <li>In and out in under 15 minutes, by BodySpec&apos;s own description</li>
              <li>Results usually within a few hours, in your BodySpec account, with a link by email</li>
              <li>An AI voice consultant in the dashboard explains the report and answers questions</li>
            </ul>

            <p className="text-gray-700 mb-4">
              BodySpec is built for speed and repeat tracking. You&apos;re there for data, not ambiance.
            </p>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">DexaFit Experience</h3>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li>Independently owned studios, so the visit differs from one location to the next</li>
              <li>Longer appointments: DexaFit NY books 30 minutes for a single test and 60 for a package</li>
              <li>Results sent to your phone before you leave, and a professional to explain them, by DexaFit&apos;s own description</li>
              <li>Cincinnati sells a physician-guided review as an add-on ($100 for 15 minutes on a single test)</li>
              <li>The DexaFit app keeps your numbers between visits</li>
            </ul>

            <p className="text-gray-700 mb-4">
              If you want more time and a person to walk you through the numbers, a DexaFit studio is the likelier fit. Studios are independently owned, so ask yours what its review includes.
            </p>

            <h2 id="reports" className="text-2xl font-bold text-gray-900 mt-12 mb-6">Reports & Data Quality</h2>

            <p className="text-gray-700 mb-4">
              Both services describe their technology as medical-grade and provide a full report. Here&apos;s what you get:
            </p>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">Standard Report Includes:</h3>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li>Body fat percentage</li>
              <li>Lean tissue mass</li>
              <li>Bone density</li>
              <li>Visceral fat</li>
              <li>Progress against your earlier scans</li>
            </ul>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">Key Differences</h3>

            <div className="overflow-x-auto mb-8">
              <table className="min-w-full border border-gray-300">
                <thead className="bg-gray-100">
                  <tr>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">Feature</th>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">BodySpec</th>
                    <th className="border border-gray-300 px-4 py-3 text-left font-semibold">DexaFit</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-gray-300 px-4 py-3 font-medium">Where results live</td>
                    <td className="border border-gray-300 px-4 py-3">BodySpec account (online dashboard)</td>
                    <td className="border border-gray-300 px-4 py-3">Sent to your phone; the DexaFit app</td>
                  </tr>
                  <tr className="bg-gray-50">
                    <td className="border border-gray-300 px-4 py-3 font-medium">Results Review</td>
                    <td className="border border-gray-300 px-4 py-3">AI voice consultant in the dashboard, at any time</td>
                    <td className="border border-gray-300 px-4 py-3">A professional at the studio</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p className="text-gray-700 mb-4">
              The core DEXA data is equivalent between both services, and both now keep your results online so you can track them over time. The difference is who explains them: BodySpec&apos;s AI voice consultant, or a person at a DexaFit studio.
            </p>

            <h2 id="additional" className="text-2xl font-bold text-gray-900 mt-12 mb-6">Additional Services</h2>

            <p className="text-gray-700 mb-4">
              This is where DexaFit pulls ahead for those wanting comprehensive metabolic testing:
            </p>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">DexaFit Additional Tests</h3>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li><strong>RMR (Resting Metabolic Rate):</strong> $119-229 standalone at the four locations we checked, often bundled with DEXA</li>
              <li><strong>VO2max Testing:</strong> $119-249 for true cardiorespiratory fitness measurement</li>
              <li><strong>3D Body Scanning:</strong> at some studios; the Las Vegas location charges $75 for a Styku scan</li>
              <li><strong>Bone density scans:</strong> at some studios; $199 in Cincinnati and $319 in Nashua</li>
            </ul>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">BodySpec Additional Services</h3>

            <p className="text-gray-700 mb-4">
              BodySpec&apos;s price list and city pages offered DEXA scans only when we read them in December 2026: single scans, a two-scan pack and memberships. None listed RMR, VO2max or 3D scanning.
            </p>

            <div className="bg-teal-50 border border-teal-200 rounded-lg p-6 my-8">
              <h4 className="font-bold text-gray-900 mb-2">Bundle Value at DexaFit</h4>
              <p className="text-gray-700">
                If you want DEXA + RMR together, a DexaFit bundle was $219 in Nashua, $270 in Las Vegas and $385 in Cincinnati in December 2026—more than BodySpec&apos;s DEXA alone, but that buys two tests. The RMR data is genuinely useful for understanding your calorie needs.
              </p>
            </div>

            <h2 id="verdict" className="text-2xl font-bold text-gray-900 mt-12 mb-6">Final Verdict: Who Should Choose What</h2>

            <div className="bg-green-50 rounded-lg p-6 my-8">
              <h3 className="font-bold text-gray-900 mb-4 text-lg">Choose BodySpec If:</h3>
              <ul className="list-disc pl-6 space-y-2 text-gray-700">
                <li>You&apos;re in one of its metros (California, Texas, Seattle, New York, Chicago, Boston, Denver, Miami, or the DC area)</li>
                <li>You want the most affordable DEXA scans for regular tracking</li>
                <li>You&apos;re happy with a quick visit at a store or a van stop</li>
                <li>You only need body composition data (not RMR/VO2)</li>
                <li>You&apos;re budget-conscious but want gold-standard accuracy</li>
              </ul>
              <p className="mt-4 text-gray-700 font-semibold">
                Best value for: Athletes, fitness enthusiasts, anyone wanting to track body comp quarterly
              </p>
            </div>

            <div className="bg-teal-50 rounded-lg p-6 my-8">
              <h3 className="font-bold text-gray-900 mb-4 text-lg">Choose DexaFit If:</h3>
              <ul className="list-disc pl-6 space-y-2 text-gray-700">
                <li>You&apos;re outside BodySpec&apos;s coverage area</li>
                <li>You want additional metabolic testing (RMR, VO2max)</li>
                <li>You want your results explained in person (ask your studio what its review includes)</li>
              </ul>
              <p className="mt-4 text-gray-700 font-semibold">
                Best value for: Those needing comprehensive metabolic testing, anyone not near BodySpec locations
              </p>
            </div>

            <h3 className="text-xl font-semibold text-gray-900 mt-8 mb-4">Other Options to Consider</h3>

            <p className="text-gray-700 mb-4">
              If neither service is available in your area:
            </p>

            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-6">
              <li><strong>University labs:</strong> Some scan the public. The Fitness Institute of Texas at UT Austin charges $75 (checked December 2026)</li>
              <li><strong>Hospital radiology departments:</strong> May do body composition DEXA (typically need physician order)</li>
              <li><strong>Local clinics and studios:</strong> Many cities have independent DEXA providers. See our <Link href="/dexa-scans" className="text-blue-600 hover:underline">DEXA scan directory</Link></li>
              <li><strong>InBody scans:</strong> Less accurate but widely available at gyms</li>
            </ul>
          </div>

          {/* CTA Section */}
          <div className="mt-12 rounded-xl bg-gradient-to-r from-green-500 to-teal-500 p-8 text-center text-white">
            <h3 className="text-2xl font-bold mb-3">Ready to Track Your Body Composition?</h3>
            <p className="mb-6 text-green-100">
              Learn more about DEXA scans and what the results mean.
            </p>
            <Link
              href="/guides/dexa-scan-guide"
              className="inline-block rounded-lg bg-white px-6 py-3 font-semibold text-green-600 hover:bg-green-50 transition-colors"
            >
              Complete DEXA Scan Guide
            </Link>
          </div>

          {/* Disclaimer */}
          <div className="mt-12 rounded-lg bg-gray-100 p-6">
            <h3 className="font-semibold text-gray-800 mb-2">Disclaimer</h3>
            <p className="text-sm text-gray-600">
              Pricing and availability were checked on each company&apos;s own site in December 2026: BodySpec&apos;s prices and locations on its city pages, and DexaFit&apos;s prices at four locations (Nashua, Las Vegas, New York and Cincinnati). DexaFit locations are independently owned, so prices at other studios will differ. We are not affiliated with BodySpec or DexaFit. Always verify current pricing directly with the provider before booking. DEXA involves minimal radiation exposure and may not be appropriate for pregnant women or those who have had recent contrast imaging.
            </p>
          </div>

          {/* Sources */}
          <div className="mt-8 border-t border-gray-200 pt-8">
            <h3 className="font-semibold text-gray-800 mb-4">Sources & References</h3>
            <ul className="space-y-2 text-sm text-gray-600">
              <li>• BodySpec: <a href="https://www.bodyspec.com/pricing-packages" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">price list</a> and city pages (checked December 2026)</li>
              <li>• DexaFit pricing pages, checked December 2026: <a href="https://www.nashua.dexafit.com/pricing" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Nashua</a>, <a href="https://www.dexafitlv.com/pricing" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Las Vegas</a>, <a href="https://www.dexafitny.com/book-now" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">New York</a>, <a href="https://www.cincinnati.dexafit.com/pricing" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Cincinnati</a>; and <a href="https://www.dexafit.com/" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">dexafit.com</a> for the network</li>
              <li>• Journal of Clinical Densitometry: DEXA accuracy standards</li>
              <li>• International Society for Clinical Densitometry guidelines</li>
            </ul>
          </div>
          <GuideQuoteOffer />
        </article>
      </main>
      </SidebarShell>
      <Footer />
    </>
  );
}
