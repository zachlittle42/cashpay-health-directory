import DexaPriceLinks from '@/components/DexaPriceLinks';
import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import EmailCaptureCard from '@/components/forms/EmailCaptureCard';
import { buildFAQSchema } from '@/lib/jsonLd';

export const metadata: Metadata = {
  title: { absolute: 'Cheapest DEXA Scan: Single Visits, Packages and Memberships' },
  alternates: { canonical: 'https://vitalityscout.com/guides/cheapest-dexa-scan' },
  description: 'Compare the cost of one body-composition DEXA scan with prepaid packs and recurring plans. See how a $50 visit compares with a $60 membership minimum in Duluth, GA.',
};

// Real conversational / People-Also-Ask questions, answered only from facts
// already stated on this page. Every price answer ends with the verify-with-
// provider hedge (consistent with MedicalDisclaimer). The visible FAQ block
// below mirrors this schema exactly — schema clarifies the page, never invents.
const FAQ_ITEMS = [
  {
    question: 'What is the cheapest way to get a DEXA scan?',
    answer:
      'For one visit, compare the total price at nearby studios, mobile vans and university labs. Basemarks in Duluth, Georgia lists a single body-composition scan for $50. Its $20 monthly plan requires at least three payments, or $60. Check current prices and travel costs before you book.',
  },
  {
    question: 'How much does the cheapest DEXA scan cost in 2026?',
    answer:
      'Basemarks lists a single scan for $50 in Duluth, Georgia. BodySpec lists $59.95 in most cities and $109.95 in New York. The $120 three-pack averages $40 per scan if you use all three. Basemarks also charges $40 to add a scan to a $100 RMR or VO₂ max test. Confirm the price and location before booking.',
  },
  {
    question: 'Do DEXA scan packages or memberships actually save money?',
    answer:
      'Divide the total you will pay by the number of scans you will use. At Basemarks, three single scans cost $150. A prepaid pack costs $120 and can be shared. Membership costs at least $60 for three monthly payments and adds one personal credit per payment. Unused membership credits expire when membership ends. Verify current terms with the studio.',
  },
  {
    question: 'Can I get a DEXA scan at a university or research lab?',
    answer:
      'Yes. Some university human-performance and exercise-science labs offer DEXA body-composition scans to the public — for example, Colorado State University’s Human Performance Clinical Research Lab lists a DEXA scan at $210. Pricing varies by school and some labs note their composition scan does not report clinical bone-mineral density. You may also find low-cost or free scans by enrolling in a recruiting research study on ClinicalTrials.gov that includes DEXA. Confirm availability and price with the lab directly.',
  },
  {
    question: 'Is a cheap DEXA scan less accurate?',
    answer:
      'A budget body-composition scan from a reputable provider is not inherently less accurate — DEXA whole-body precision is typically about 1% to 2% under controlled conditions (Shepherd et al., 2017). What matters most for tracking is consistent pre-scan prep each time; pre-scan factors like hydration and food can move results as much as machine error. As general best practice, returning to the same machine and scanning under the same conditions removes one more variable. So choose a provider you can return to, not just the lowest price. This is information, not medical advice.',
  },
  {
    question: 'Is a body-composition DEXA scan covered by insurance?',
    answer:
      'Generally no. A DEXA scan for body composition (body fat and lean mass) is considered elective and paid out of pocket, which is why the cash prices on this page apply. A DEXA scan ordered for bone-density screening can be covered — Medicare and many commercial plans cover osteoporosis screening for people who qualify. You can often pay for a body-composition scan with HSA or FSA funds. Confirm coverage and HSA/FSA eligibility with your insurer, administrator, and the clinic.',
  },
];

function FAQItem({ question, answer }: { question: string; answer: string }) {
  return (
    <details className="group border-b border-gray-200 py-6">
      <summary className="flex cursor-pointer items-start justify-between text-lg font-semibold text-gray-900 hover:text-blue-600">
        <span className="pr-4">{question}</span>
        <span className="text-blue-600 group-open:rotate-180 transition-transform">▼</span>
      </summary>
      <p className="mt-4 text-gray-700">{answer}</p>
    </details>
  );
}

// Individual examples have different dates and purchase requirements.
const CHEAP_ROUTES = [
  {
    route: 'Single studio visit',
    example: 'Basemarks · Duluth, GA',
    price: '$50 once',
    bestFor: 'One scan without a subscription',
  },
  {
    route: 'Mobile vans / pop-ups',
    example: 'BodySpec mobile vans',
    price: '$59.95/scan (one-time)',
    bestFor: 'One visit at a nearby mobile stop',
  },
  {
    route: 'Mobile provider membership',
    example: 'BodySpec monthly membership',
    price: '$39.95/month (membership)',
    bestFor: 'Frequent scanners tracking over time',
  },
  {
    route: 'Multi-scan package',
    example: 'Basemarks · Duluth, GA',
    price: '$120 for three ($40 each)',
    bestFor: 'Sharing scans or spacing visits out. No expiration.',
  },
  {
    route: 'Monthly studio membership',
    example: 'Basemarks · Duluth, GA',
    price: '$20 a month ($60 minimum)',
    bestFor: 'One person who can use a credit each month',
  },
  {
    route: 'University / performance lab',
    example: 'CSU Human Performance Lab',
    price: '~$80-$150 (CSU lists $210)',
    bestFor: 'Public-access scan with lab oversight',
  },
  {
    route: 'Research study',
    example: 'ClinicalTrials.gov recruiting study',
    price: 'Often free (if eligible)',
    bestFor: 'Free scan if you qualify and enroll',
  },
  {
    route: 'Boutique studio',
    example: 'Fitness / longevity studio',
    price: '~$99-$250/scan',
    bestFor: 'In-person consult + add-on testing',
  },
];

export default function CheapestDexaScan() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    name: 'Cheapest DEXA Scan: Single Visits, Packages and Memberships',
    description:
      'Compare the cost of one body-composition DEXA scan with prepaid packs and recurring plans. See how a $50 visit compares with a $60 membership minimum in Duluth, GA.',
    url: 'https://vitalityscout.com/guides/cheapest-dexa-scan',
    mainEntity: { '@type': 'FAQPage', '@id': 'https://vitalityscout.com/guides/cheapest-dexa-scan#faq' },
    inLanguage: 'en-US',
    medicalAudience: { '@type': 'MedicalAudience', audienceType: 'Patient' },
    about: {
      '@type': 'MedicalTest',
      name: 'DEXA (dual-energy X-ray absorptiometry) body composition scan',
    },
    author: { '@type': 'Organization', name: 'VitalityScout', url: 'https://vitalityscout.com' },
    reviewedBy: { '@type': 'Organization', name: 'VitalityScout Editorial Team' },
    lastReviewed: '2026-12-06',
    dateModified: '2026-12-31',
    citation: [
      { '@type': 'CreativeWork', name: 'Basemarks pricing in Duluth, Georgia', url: 'https://basemarks.health/pricing' },
      { '@type': 'CreativeWork', name: 'Membership and three-pack comparison', url: 'https://basemarks.health/membership' },
      { '@type': 'CreativeWork', name: 'Basemarks credit and cancellation terms', url: 'https://basemarks.health/faq' },
      { '@type': 'CreativeWork', name: 'BodySpec — Pricing & Packages', url: 'https://www.bodyspec.com/pricing-packages' },
      { '@type': 'CreativeWork', name: 'BodySpec — What’s the Real Cost of a DEXA Scan?', url: 'https://www.bodyspec.com/blog/post/whats_the_real_cost_of_a_dexa_scan' },
      { '@type': 'CreativeWork', name: 'BodySpec — What Is a DEXA Membership?', url: 'https://www.bodyspec.com/blog/post/what_is_a_dexa_membership' },
      { '@type': 'CreativeWork', name: 'BodySpec — DEXA Scan Accuracy: Understanding the Gold Standard', url: 'https://www.bodyspec.com/blog/post/dexa_scan_accuracy_understanding_the_gold_standard' },
      { '@type': 'CreativeWork', name: 'Primary.MD — DEXA Scan Cost: 2026 Pricing With and Without Insurance', url: 'https://www.primary-md.com/blog/dexa-scan-cost' },
      { '@type': 'CreativeWork', name: 'Colorado State University — Human Performance Clinical Research Lab: DEXA Scan', url: 'https://www.chhs.colostate.edu/hes-hpcrl/performance-health-analysis/dexa-scan/' },
    ],
  };

  const faqSchema = { ...buildFAQSchema(FAQ_ITEMS), '@id': 'https://vitalityscout.com/guides/cheapest-dexa-scan#faq', url: 'https://vitalityscout.com/guides/cheapest-dexa-scan' };

  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />

      {/* Hero */}
      <section className="bg-gradient-to-b from-green-50 to-white px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <Link href="/dexa-scans" className="text-sm text-blue-600 hover:underline mb-4 inline-block">
            &larr; DEXA Scan Hub
          </Link>

          <div className="mb-4">
            <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
              DEXA Cost Guide
            </span>
          </div>

          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            The Cheapest Way to Get a DEXA Scan
          </h1>

          <p className="text-xl text-gray-600 mb-6">
            Compare what you pay for one visit with the full cost of a package or recurring plan.
          </p>

          {/* Direct-answer lead: a self-contained 40-80 word summary of the head
              query, restating facts detailed below — the extractable answer box. */}
          <div className="rounded-lg border-l-4 border-green-600 bg-green-50 p-5">
            <p className="aeo-answer text-base text-gray-800">
              For one body-composition scan, compare the total you would owe. In Duluth, Georgia,
              Basemarks charges <strong>$50 for one visit</strong>. Its $20 monthly plan requires
              three payments, so one visit on that plan costs at least <strong>$60</strong>. A
              three-pack costs <strong>$120 up front</strong>, or $40 each if you use all three.
              Confirm prices before booking.
            </p>
          </div>

          <p className="mt-4 text-sm text-gray-500">
            Price example updated December 31, 2026 • 9 min read
          </p>
        </div>
      </section>

      {/* Cheapest routes table */}
      <section className="mx-auto max-w-6xl px-4 py-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">What you pay for a DEXA scan</h2>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-gray-50">
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Route</th>
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Example</th>
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Typical Price</th>
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Best For</th>
              </tr>
            </thead>
            <tbody>
              {CHEAP_ROUTES.map((r, i) => (
                <tr key={r.route} className={i % 2 === 1 ? 'bg-gray-50' : ''}>
                  <td className="border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900">{r.route}</td>
                  <td className="border border-gray-200 px-4 py-3 text-sm text-gray-700">{r.example}</td>
                  <td className="border border-gray-200 px-4 py-3 text-sm font-semibold text-green-700">{r.price}</td>
                  <td className="border border-gray-200 px-4 py-3 text-sm text-gray-700">{r.bestFor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-sm text-gray-600 mt-4">
          Basemarks is a local example checked December 31, 2026. Other estimates date from
          June 2026, with BodySpec checked again in December 2026.
          Confirm current pricing, location, and equipment directly with each provider before booking.
          To find providers near you, browse the{' '}
          <Link href="/dexa-scans" className="text-blue-600 hover:underline">
            DEXA scan directory by state and city
          </Link>.
        </p>
        <DexaPriceLinks />
      </section>

      {/* Route 1 — mobile vans */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">1. Compare single visits near you</h2>
          <div className="prose prose-lg max-w-none">
            <p>
              A nearby mobile van may cost less once you include travel. BodySpec lists a single scan at
              <strong> $59.95</strong> in most cities and $109.95 in New York. Compare the nearest
              stop with local studio prices. In the Atlanta area, for example, Basemarks in Duluth
              lists a single visit for <strong>$50</strong>.
            </p>
          </div>
        </div>
      </section>

      <section id="basemarks" className="mx-auto max-w-4xl scroll-mt-24 px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-4">2. What if you want three scans?</h2>
        <p className="text-gray-700 mb-5">
          At Basemarks in Duluth, Georgia, three single visits cost $150. Which plan costs less
          depends on when you visit and who uses the scans.
        </p>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-gray-200 p-5">
            <dt className="font-semibold">Prepaid pack · $120 once</dt>
            <dd className="mt-2 text-gray-700">
              All three scans are available up front. They cost $40 each if you use all three,
              can be shared and have no expiration. If you only use two, you pay $60 per scan.
            </dd>
          </div>
          <div className="rounded-lg border border-gray-200 p-5">
            <dt className="font-semibold">Membership · $20 a month</dt>
            <dd className="mt-2 text-gray-700">
              Each payment adds one personal credit. You can cancel after three payments
              ($60 minimum). Billing continues monthly until you cancel. Credits roll over
              while active and expire at the end of the paid term.
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-gray-600">
          Checked December 31, 2026 against the{' '}
          <a className="text-blue-700 underline" href="https://basemarks.health/membership" rel="noopener noreferrer nofollow" target="_blank">membership terms</a>.
          These prices cover whole-body composition scans. Hip and spine bone density testing is priced separately.
        </p>
      </section>

      {/* Route 3 — university labs + research */}
      <section className="bg-blue-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">3. University Labs and Research Studies</h2>
          <div className="prose prose-lg max-w-none">
            <p>
              Two often-overlooked low-cost routes sit on college campuses:
            </p>
            <ul>
              <li>
                <strong>University performance labs.</strong> Some exercise-science and human-performance
                labs sell DEXA body-composition scans to the public. Colorado State University’s Human
                Performance Clinical Research Lab, for example, lists a DEXA scan at <strong>$210</strong> —
                and explicitly notes that its composition scan does <em>not</em> report clinical
                bone-mineral density. Pricing varies widely by school; some are cheaper than nearby
                boutique studios.
              </li>
              <li>
                <strong>Research studies.</strong> Many body-composition, nutrition, and metabolic-health
                studies include a DEXA scan at no cost to enrolled participants. Search ClinicalTrials.gov
                for recruiting studies near you that list DEXA or body composition. You will need to meet
                the study’s eligibility criteria, and the scan happens on the study’s timeline — but it can
                be free.
              </li>
            </ul>
            <p>
              Call or email the lab to confirm public availability, the current price, and exactly what the
              scan reports before you plan a visit.
            </p>
          </div>
        </div>
      </section>

      {/* What to watch for */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">What to Watch For Before You Book the Cheapest Option</h2>
        <div className="prose prose-lg max-w-none">
          <p>
            Cheapest is not automatically a bad scan — DEXA whole-body precision is typically about
            <strong> 1% to 2%</strong> under controlled conditions, and a budget scan from a reputable
            provider is genuinely accurate. But the lowest price can cost you in other ways if you skip
            these checks:
          </p>
          <ul>
            <li>
              <strong>Standardize where you can — ideally the same machine.</strong> The biggest tracking
              variable is usually pre-scan prep, not the hardware; reputable mobile fleets use harmonized
              calibration and QA to keep their van and storefront scanners aligned. Even so, differences
              between devices <em>can</em> shift body-fat readings, so as best practice pick a provider you
              can return to — a van route that visits your city regularly, or a single studio — rather than
              chasing the cheapest scan each visit.
            </li>
            <li>
              <strong>Composition is not a diagnostic bone-density test.</strong> A cheap body-composition
              scan measures fat, lean mass, and bone mass, but it is <em>not</em> the same as a clinical
              bone-density (osteoporosis) DEXA. If you need bone-density screening, that is a different,
              insurance-relevant test.
            </li>
            <li>
              <strong>Check what the price includes.</strong> Is it scan-only, or does it include a results
              consultation? Are there interpretation or cancellation fees? The lowest sticker price can hide
              add-ons.
            </li>
            <li>
              <strong>Standardize your prep.</strong> Pre-scan factors — hydration, food, time of day,
              positioning — can move results as much as machine error. Scan under the same conditions each
              time for a clean comparison.
            </li>
          </ul>

          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 not-prose my-6">
            <p className="text-sm text-yellow-800">
              <strong>Note:</strong> The cash prices in this guide are body-composition scans, which are
              generally elective and paid out of pocket. A DEXA scan ordered for bone-density screening
              may be covered by insurance. You can often pay for a body-composition scan with HSA or FSA
              funds — see our{' '}
              <Link href="/guides/is-dexa-scan-hsa-fsa-eligible" className="font-medium text-yellow-900 underline">
                HSA/FSA eligibility guide
              </Link>.
            </p>
          </div>
        </div>
      </section>

      {/* How the cheapest options compare to the rest */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">How the Cheap Options Compare to Studios and Hospitals</h2>
          <div className="prose prose-lg max-w-none">
            <p>
              Compare the same service across locations. A basic body-composition scan at a
              studio may cost less than a visit that includes a consultation or other tests.
              University labs vary too. Colorado State University lists $210.
            </p>
            <p>
              A hospital quote for a hip and spine bone density exam covers a different service.
              Check which scan is included before comparing those prices.
            </p>
          </div>
        </div>
      </section>

      {/* FAQ — visible block mirrors the FAQPage schema above exactly */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Frequently Asked Questions</h2>
        <div>
          {FAQ_ITEMS.map((item) => (
            <FAQItem key={item.question} question={item.question} answer={item.answer} />
          ))}
        </div>
      </section>

      {/* CTA to money page */}
      <section className="mx-auto max-w-4xl px-4 py-8">
        <div className="bg-gradient-to-r from-green-50 to-blue-50 border border-green-200 rounded-lg p-8 text-center">
          <h3 className="text-2xl font-bold text-gray-900 mb-3">Find a Cheap DEXA Scan Near You</h3>
          <p className="text-gray-600 mb-6">
            Compare verified DEXA providers by state and city — prices, locations, and add-on testing.
          </p>
          <Link
            href="/dexa-scans"
            className="inline-block rounded-lg bg-green-600 px-8 py-4 text-lg font-medium text-white hover:bg-green-700"
          >
            Browse DEXA Clinics →
          </Link>
        </div>
      </section>

      {/* Related Guides */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Related Guides</h2>

        <div className="grid gap-4 md:grid-cols-2">
          <Link href="/guides/dexa-scan-guide" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📊</span>
              <div>
                <div className="font-bold text-gray-900">DEXA Scan: Complete Guide</div>
                <div className="text-sm text-gray-600">What it measures, accuracy, and how to use it</div>
              </div>
            </div>
          </Link>

          <Link href="/guides/dexa-vs-inbody-vs-bodpod" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📊</span>
              <div>
                <div className="font-bold text-gray-900">DEXA vs InBody vs Bod Pod</div>
                <div className="text-sm text-gray-600">Body-composition tests compared on cost and accuracy</div>
              </div>
            </div>
          </Link>

          <Link href="/guides/is-dexa-scan-hsa-fsa-eligible" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">💳</span>
              <div>
                <div className="font-bold text-gray-900">Is a DEXA Scan HSA/FSA Eligible?</div>
                <div className="text-sm text-gray-600">How to pay for a scan with pre-tax dollars</div>
              </div>
            </div>
          </Link>

          <Link href="/dexa-scans" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">🧭</span>
              <div>
                <div className="font-bold text-gray-900">DEXA Scan Hub</div>
                <div className="text-sm text-gray-600">Find body-composition clinics by city</div>
              </div>
            </div>
          </Link>
        </div>
      </section>

      {/* Sources */}
      <section className="mx-auto max-w-4xl px-4 pb-4">
        <div className="border-t border-gray-200 pt-8">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Sources</h3>
          <ul className="text-sm text-gray-600 space-y-2">
            <li>• <a href="https://basemarks.health/pricing" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Basemarks pricing in Duluth, Georgia</a></li>
            <li>• <a href="https://basemarks.health/membership" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Membership and three-pack comparison</a></li>
            <li>• <a href="https://basemarks.health/faq" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Basemarks credit and cancellation terms</a></li>
            <li>• <a href="https://www.bodyspec.com/pricing-packages" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">BodySpec — Pricing &amp; Packages</a></li>
            <li>• <a href="https://www.bodyspec.com/blog/post/whats_the_real_cost_of_a_dexa_scan" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">BodySpec — What&apos;s the Real Cost of a DEXA Scan?</a></li>
            <li>• <a href="https://www.bodyspec.com/blog/post/what_is_a_dexa_membership" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">BodySpec — What Is a DEXA Membership?</a></li>
            <li>• <a href="https://www.bodyspec.com/blog/post/dexa_scan_accuracy_understanding_the_gold_standard" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">BodySpec — DEXA Scan Accuracy: Understanding the Gold Standard</a></li>
            <li>• <a href="https://www.primary-md.com/blog/dexa-scan-cost" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Primary.MD — DEXA Scan Cost: 2026 Pricing With and Without Insurance</a></li>
            <li>• <a href="https://www.chhs.colostate.edu/hes-hpcrl/performance-health-analysis/dexa-scan/" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Colorado State University — Human Performance Clinical Research Lab: DEXA Scan</a></li>
          </ul>
        </div>
      </section>

      {/* Medical + affiliate disclosure */}
      <MedicalDisclaimer />

      <div className="mx-auto max-w-4xl px-4 py-8">
        <EmailCaptureCard
          title="Tracking Your Body Composition?"
          description="Get our DEXA price comparison plus tips for reading your scan and tracking real progress."
          source="guide_cheapest_dexa_scan"
        />
      </div>

      </SidebarShell>
      <Footer />
    </main>
  );
}
