import { MapPinned } from 'lucide-react';
import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import EmailCaptureCard from '@/components/forms/EmailCaptureCard';
import { buildFAQSchema } from '@/lib/jsonLd';
import { PlaceMapLink } from '@/components/find/MapLinks';

export const metadata: Metadata = {
  title: { absolute: 'DEXA Scan Cost Atlanta: 2026 Price Guide & Clinics' },
  alternates: { canonical: 'https://vitalityscout.com/guides/dexa-scan-cost-atlanta' },
  description: 'Check regular DEXA scan prices in metro Atlanta, from a $50 single visit in Duluth to a $149 visit in Chamblee. Compare fees and membership minimums.',
};

// Real conversational / People-Also-Ask questions, answered only from facts
// already stated on this page. Every price answer ends with the verify-with-
// provider hedge (consistent with MedicalDisclaimer). The visible FAQ block
// below mirrors this schema exactly — schema clarifies the page, never invents.
const FAQ_ITEMS = [
  {
    question: 'How much does a DEXA scan cost in Atlanta?',
    answer:
      'Regular advertised prices for a single body composition scan range from $50 at Basemarks in Duluth to $149 at DexaFit Atlanta in Chamblee. Live Lean Rx lists $75. Confirm the total and report contents with each provider.',
  },
  {
    question: 'Where is the cheapest DEXA scan in Atlanta?',
    answer:
      'Basemarks lists a $50 single visit, the lowest regular single price on this page. Its $20 monthly membership requires three payments, or $60 minimum, even if you only go once. Verify current terms before booking.',
  },
  {
    question: 'Is a DEXA scan covered by insurance in Atlanta?',
    answer:
      'A DEXA scan ordered for bone-density screening can be covered — Medicare Part B covers a bone-mass measurement once every 24 months for people who qualify, and many commercial plans cover osteoporosis screening. A DEXA scan for body composition (body fat and lean mass) is generally elective and paid out of pocket. The good news for Atlanta: Live Lean Rx, Dexa Body and DexaFit accept HSA/FSA funds for body-composition testing, and Basemarks says HSA and FSA plans can reimburse you from its receipt. Confirm coverage with your insurer and the clinic.',
  },
  {
    question: 'How much radiation is in a body-composition DEXA scan?',
    answer:
      'A full-body composition DEXA scan delivers roughly 4-5 microsieverts (µSv) of radiation, per BodySpec’s published figures. For context, the U.S. average background dose is about 8-10 µSv per day, and a chest X-ray is roughly 20 µSv. The dose is low, but it is still ionizing radiation — discuss frequency with a clinician if you are pregnant or scan often. This is information, not medical advice.',
  },
  {
    question: 'How long does a DEXA scan take in Atlanta?',
    answer:
      'Fast. Live Lean Rx advertises a head-to-toe DXA scan completed in five to ten minutes with same-day emailed data, and DexaFit Atlanta lists a roughly five-to-seven-minute scan with an instant interactive report. Plan for a little extra time on a first visit for check-in and, at studios like Dexa Body, a results walkthrough with a registered dietitian.',
  },
  {
    question: 'What does a DEXA scan measure?',
    answer:
      'A DEXA (dual-energy X-ray absorptiometry) scan measures body fat, lean (muscle) mass, and bone density, and breaks those down by region — arms, legs, and trunk — plus a visceral-fat estimate. UCSF notes DXA is highly accurate compared with most other body-composition methods and tells a clearer story than BMI; in one UCSF-cited study, 18.5% of women with a normal BMI had excess fat visible on DXA.',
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

// Real, pre-verified Atlanta DEXA clinics (source: src/data/dexa-clinics-georgia.ts,
// lastVerified 2026-06-11; prices independently re-checked against each clinic
// site June 2026; Live Lean Rx re-read 2026-12-07; Basemarks added 2026-12-14 from its own pricing
// page). Prices are advertised estimates to confirm with the provider.
const ATL_CLINICS = [
  {
    name: 'Basemarks',
    neighborhood: 'Duluth (Gwinnett County) — 2550 Pleasant Hill Rd, Suite 440',
    price: '$50/scan',
    addOns: 'Membership costs $20 monthly for at least three months ($60 minimum). Three-scan pack $120.',
    note: 'Owner-run, appointment-only studio in Duluth, about 20 miles northeast of downtown Atlanta. Scans run on a Hologic Horizon Wi under its medical director’s standing order, so no referral is needed, and the report is emailed right after the scan.',
    website: 'https://basemarks.health/pricing',
  },
  {
    name: 'Live Lean Rx Atlanta',
    neighborhood: 'Sandy Springs — 6100 Lake Forrest Dr, Ste 125',
    price: '$75/scan',
    addOns: 'RMR $105; VO2 max $125; Longevity pack $275; 15% off 4+ tests',
    note: 'Sandy Springs performance-testing clinic with transparent a-la-carte pricing. DEXA completed in under six minutes with same-day emailed data; leans toward physique and athletic clients tracking bulk/cut cycles.',
    website: 'https://liveleanrx.com/locations/atlanta-georgia',
  },
  {
    name: 'Dexa Body Atlanta',
    neighborhood: 'Buckhead — 3355 Lenox Rd, Ste 750',
    price: 'Request a local quote',
    addOns: 'Ask the Buckhead studio what a single visit includes.',
    note: 'Buckhead studio that pairs the DEXA with an in-house registered dietitian and health coaching rather than a scan-and-go model. Also runs a mobile testing unit for corporate-wellness and group bookings.',
    website: 'https://dexabody.com/',
  },
  {
    name: 'DexaFit Atlanta',
    neighborhood: 'Chamblee — 5553 Peachtree Rd, Ste 180',
    price: '$149 regular',
    addOns: 'The holiday offer with Fit3D was $134.10 when checked. Confirm availability.',
    note: 'Compare the single scan with any current bundle and confirm your report and review options before paying.',
    website: 'https://www.atlanta.dexafit.com/appointments',
  },
];

export default function DexaScanCostAtlanta() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    name: 'DEXA Scan Cost in Atlanta (2026)',
    description:
      'A 2026 price guide to DEXA body-composition scans in Atlanta — what they cost, where to get one across Buckhead, Sandy Springs, Chamblee, and Duluth, what affects the price, and how to save.',
    url: 'https://vitalityscout.com/guides/dexa-scan-cost-atlanta',
    mainEntity: { '@type': 'FAQPage', '@id': 'https://vitalityscout.com/guides/dexa-scan-cost-atlanta#faq' },
    inLanguage: 'en-US',
    medicalAudience: { '@type': 'MedicalAudience', audienceType: 'Patient' },
    about: {
      '@type': 'MedicalTest',
      name: 'DEXA (dual-energy X-ray absorptiometry) body composition scan',
    },
    author: { '@type': 'Organization', name: 'VitalityScout', url: 'https://vitalityscout.com' },
    reviewedBy: { '@type': 'Organization', name: 'VitalityScout Editorial Team' },
    lastReviewed: '2026-06-24',
    dateModified: '2026-12-23',
    citation: [
      { '@type': 'CreativeWork', name: 'Basemarks — Pricing', url: 'https://basemarks.health/pricing' },
      { '@type': 'CreativeWork', name: 'Live Lean Rx — Atlanta location pricing', url: 'https://liveleanrx.com/locations/atlanta-georgia' },
      { '@type': 'CreativeWork', name: 'Dexa Body — Plans & Pricing', url: 'https://dexabody.com/plans-pricing/' },
      { '@type': 'CreativeWork', name: 'DexaFit Atlanta', url: 'https://www.atlanta.dexafit.com/appointments' },
      { '@type': 'CreativeWork', name: 'BodySpec — DEXA Scan Radiation: How Much Is It', url: 'https://www.bodyspec.com/blog/post/dexa_scan_radiation_how_much_is_it_and_is_it_safe' },
      { '@type': 'CreativeWork', name: 'UCSF Radiology — Why DXA/DEXA beats BMI', url: 'https://radiology.ucsf.edu/blog/dxadexa-beats-bmi-using-x-ray-exam-measure-body-composition-fat-loss' },
      { '@type': 'CreativeWork', name: 'Medicare — Bone mass measurements coverage', url: 'https://www.medicare.gov/coverage/bone-mass-measurements' },
    ],
  };

  const faqSchema = { ...buildFAQSchema(FAQ_ITEMS), '@id': 'https://vitalityscout.com/guides/dexa-scan-cost-atlanta#faq', url: 'https://vitalityscout.com/guides/dexa-scan-cost-atlanta' };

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
              Atlanta Guide
            </span>
          </div>

          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            DEXA Scan Cost in Atlanta
          </h1>

          <p className="text-xl text-gray-600 mb-6">
            What a body-composition DEXA scan actually costs across metro Atlanta in 2026,
            where to get one from Buckhead to Duluth, and how to read the price spread.
          </p>

          {/* Direct-answer lead: a self-contained 40-80 word summary of the head
              query, restating facts detailed below — the extractable answer box. */}
          <div className="rounded-lg border-l-4 border-green-600 bg-green-50 p-5">
            <p className="aeo-answer text-base text-gray-800">
              Regular one-visit prices we found range from <strong>$50 to $149</strong>.
              Basemarks in Duluth lists $50, Live Lean Rx in Sandy Springs $75 and DexaFit Atlanta in Chamblee $149.
              The $20 monthly Basemarks membership requires three payments, or <strong>$60 minimum</strong>.
              Confirm prices, discounts and fees before booking.
              This is information, not medical advice.
            </p>
          </div>

          <PlaceMapLink service="dexa" place="georgia/atlanta" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-blue-700">
            <MapPinned aria-hidden="true" className="h-5 w-5 shrink-0" />
            Compare Atlanta clinics on the map
          </PlaceMapLink>
          <div>
            <Link href="/dexa-scans/booking-prices#atlanta" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 underline underline-offset-4">
              Compare clinic and marketplace prices in Atlanta
            </Link>
          </div>
          <p className="mt-2 text-sm text-gray-600">
            Filter by verified prices or ask for a quote where a price is missing.
          </p>

          <p className="mt-4 text-sm text-gray-500">
            Last updated: December 2026 • 9 min read
          </p>
        </div>
      </section>

      {/* Quick price snapshot */}
      <section className="mx-auto max-w-6xl px-4 py-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Atlanta DEXA Scan Price Snapshot (2026)</h2>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-gray-50">
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Clinic</th>
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Where</th>
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Single Scan</th>
                <th className="border border-gray-200 px-4 py-3 text-left text-sm font-semibold text-gray-900">Add-ons / Packages</th>
              </tr>
            </thead>
            <tbody>
              {ATL_CLINICS.map((c, i) => (
                <tr key={c.name} className={i % 2 === 1 ? 'bg-gray-50' : ''}>
                  <td className="border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900">{c.name}</td>
                  <td className="border border-gray-200 px-4 py-3 text-sm text-gray-700">{c.neighborhood}</td>
                  <td className="border border-gray-200 px-4 py-3 text-sm font-semibold text-green-700">{c.price}</td>
                  <td className="border border-gray-200 px-4 py-3 text-sm text-gray-700">{c.addOns}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-sm text-gray-600 mt-4">
          We checked the regular single prices at Basemarks, Live Lean Rx and DexaFit on December 23, 2026.
          Ask Dexa Body for its current Buckhead rate. Confirm current
          pricing, location, and equipment directly with each clinic before booking. See the full,
          regularly updated list on the{' '}
          <Link href="/dexa-scans/georgia/atlanta" className="text-blue-600 hover:underline">
            Atlanta DEXA clinic directory
          </Link>.
        </p>
      </section>

      {/* What drives the price */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">What Drives the Price Difference</h2>

          <div className="prose prose-lg max-w-none">
            <p>
              Prices depend on what you buy and what each seller includes. Check these four details.
            </p>
            <ul>
              <li>
                <strong>One visit or several tests.</strong> Live Lean Rx lists a $75 scan and a $275 package
                with RMR and VO2 max testing. Only compare offers that include the tests you intend to buy.
              </li>
              <li>
                <strong>Results.</strong> Ask whether a written report and a results review are included.
              </li>
              <li>
                <strong>Additional costs.</strong> Ask for required charges and optional services on separate lines.
              </li>
              <li>
                <strong>Membership minimums.</strong> Basemarks lists a $50 single scan.
                Its <a href="https://basemarks.health/membership" className="text-blue-700 underline" rel="noreferrer">membership</a> costs
                $20 per month with a three-month minimum. You commit to $60 even if you only use one credit.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Clinic cards */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Where to Get a DEXA Scan in Atlanta</h2>
        <p className="text-gray-600 mb-6">
          We found regular single prices for three of these four metro locations on December 23, 2026.
          Contact the Buckhead studio to check what it charges for a single visit.
        </p>

        <div className="grid gap-4 md:grid-cols-2">
          {ATL_CLINICS.map((c) => (
            <div key={c.name} className="bg-white rounded-lg border border-gray-200 p-5">
              <div className="flex items-start justify-between mb-2">
                <h3 className="font-bold text-gray-900">{c.name}</h3>
                <span className="text-sm font-semibold text-green-700 whitespace-nowrap pl-2">{c.price}</span>
              </div>
              <div className="text-xs text-gray-500 mb-2">{c.neighborhood}</div>
              <p className="text-sm text-gray-600 mb-3">{c.note}</p>
              <a
                href={c.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-sm font-medium text-blue-600 hover:underline"
              >
                Visit clinic site →
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* How Atlanta compares */}
      <section className="bg-blue-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">How Atlanta Pricing Compares</h2>
          <div className="prose prose-lg max-w-none">
            <p>
              Compare one visit at a time. At the Lake Forrest Drive location, Live Lean Rx listed $75,
              while the marketplace advertised $99 before discounts. Both numbers can change.
            </p>
            <p>
              <Link className="text-blue-700 underline" href="/dexa-scans/booking-prices#atlanta">Check both source pages</Link>{' '}
              and ask what the report includes before choosing how to book.
            </p>
          </div>
        </div>
      </section>

      {/* Is it safe / radiation */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Is a DEXA Scan Safe? Radiation in Context</h2>
        <div className="prose prose-lg max-w-none">
          <p>
            A DEXA scan uses low-dose ionizing X-rays. A full-body composition scan delivers roughly{' '}
            <strong>4-5 microsieverts (&micro;Sv)</strong> per scan, per BodySpec&apos;s published
            figures. For perspective:
          </p>
          <ul>
            <li>Average U.S. background radiation: about <strong>8-10 &micro;Sv per day</strong></li>
            <li>A chest X-ray: roughly <strong>20 &micro;Sv</strong></li>
            <li>A cross-country flight: about <strong>35 &micro;Sv</strong></li>
          </ul>
          <p>
            So a single body-composition scan is in the neighborhood of half a day of ordinary
            background exposure. The dose is low, but it is still radiation — if you are pregnant,
            or scanning very frequently, discuss the cadence with a clinician.
          </p>

          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 not-prose my-6">
            <p className="text-sm text-yellow-800">
              <strong>Note:</strong> A DEXA scan for bone density may be covered by insurance, but a
              DEXA scan for body composition is generally elective and paid out of pocket. The cash
              prices in this guide are body-composition scans — and the studios here either accept
              HSA/FSA funds or give you a receipt to submit for reimbursement.
            </p>
          </div>
        </div>
      </section>

      {/* How to choose */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">How to Choose an Atlanta DEXA Clinic</h2>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="bg-white rounded-lg border-2 border-green-200 p-6">
              <h3 className="text-xl font-bold text-gray-900 mb-4">Best for cost & repeat tracking</h3>
              <ul className="space-y-3 text-sm text-gray-700">
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Basemarks</strong> (Duluth) lists $50 for one visit or $20 per month with a $60 minimum.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Live Lean Rx</strong> (Sandy Springs) at $75, with package discounts and 15% off 4+ tests</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Dexa Body</strong> (Buckhead) can confirm current local rates and package terms.</span>
                </li>
              </ul>
            </div>
            <div className="bg-white rounded-lg border-2 border-blue-200 p-6">
              <h3 className="text-xl font-bold text-gray-900 mb-4">Best for a fuller picture</h3>
              <ul className="space-y-3 text-sm text-gray-700">
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>DexaFit Atlanta</strong> (Chamblee) for an AI-enhanced interactive report plus VO2 max and RMR</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Dexa Body</strong> for DEXA paired with an in-house registered dietitian and coaching</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="prose prose-lg max-w-none mt-8">
            <p>Before you book, confirm a few practical points with the clinic:</p>
            <ul>
              <li>Is the price for the scan only, or does it include a results consultation?</li>
              <li>Will you see the same machine each visit? (Switching devices reduces tracking accuracy.)</li>
              <li>How fast do you get your report, and is it delivered online?</li>
              <li>For repeat tracking, does a package beat the single-scan price?</li>
              <li>Can you pay with HSA/FSA funds? (Three studios here say yes; Basemarks gives a receipt for reimbursement.)</li>
            </ul>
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
          <h3 className="text-2xl font-bold text-gray-900 mb-3">Find a DEXA Scan in Atlanta</h3>
          <p className="text-gray-600 mb-6">
            Compare every verified Atlanta DEXA provider — prices, neighborhoods, and add-on testing.
          </p>
          <Link
            href="/dexa-scans/georgia/atlanta"
            className="inline-block rounded-lg bg-green-600 px-8 py-4 text-lg font-medium text-white hover:bg-green-700"
          >
            View Atlanta DEXA Clinics →
          </Link>
          <PlaceMapLink service="dexa" place="georgia/atlanta" className="mt-4 block text-sm font-semibold text-blue-700 hover:underline">
            See Atlanta DEXA clinics on the map
          </PlaceMapLink>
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

          <Link href="/guides/is-dexa-scan-hsa-fsa-eligible" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">💳</span>
              <div>
                <div className="font-bold text-gray-900">Is a DEXA Scan HSA/FSA Eligible?</div>
                <div className="text-sm text-gray-600">Rules, Letters of Medical Necessity, and how to pay</div>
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

          <Link href="/local-clinics" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📍</span>
              <div>
                <div className="font-bold text-gray-900">Local Clinics</div>
                <div className="text-sm text-gray-600">Cash-pay health services near you</div>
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
            <li>• <a href="https://basemarks.health/pricing" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Basemarks — Pricing</a></li>
            <li>• <a href="https://liveleanrx.com/locations/atlanta-georgia" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Live Lean Rx — Atlanta location (pricing & packages)</a></li>
            <li>• <a href="https://dexabody.com/plans-pricing/" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Dexa Body — Plans &amp; Pricing</a></li>
            <li>• <a href="https://www.atlanta.dexafit.com/appointments" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">DexaFit Atlanta (services & report)</a></li>
            <li>• <a href="https://www.bodyspec.com/blog/post/dexa_scan_radiation_how_much_is_it_and_is_it_safe" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">BodySpec — DEXA Scan Radiation: How Much Is It</a></li>
            <li>• <a href="https://radiology.ucsf.edu/blog/dxadexa-beats-bmi-using-x-ray-exam-measure-body-composition-fat-loss" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">UCSF Radiology — Why DXA/DEXA beats BMI</a></li>
            <li>• <a href="https://www.medicare.gov/coverage/bone-mass-measurements" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Medicare — Bone mass measurements coverage</a></li>
          </ul>
        </div>
      </section>

      {/* Medical + affiliate disclosure */}
      <MedicalDisclaimer />

      <div className="mx-auto max-w-4xl px-4 py-8">
        <EmailCaptureCard
          title="Tracking Your Body Composition?"
          description="Get our Atlanta DEXA price comparison plus tips for reading your scan and tracking real progress."
          source="guide_dexa_scan_cost_atlanta"
        />
      </div>

      </SidebarShell>
      <Footer />
    </main>
  );
}
