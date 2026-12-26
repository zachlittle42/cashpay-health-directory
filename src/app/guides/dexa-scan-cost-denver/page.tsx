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
  title: { absolute: 'DEXA Scan Cost Denver: 2026 Price Guide & CO Clinics' },
  alternates: { canonical: 'https://vitalityscout.com/guides/dexa-scan-cost-denver' },
  description: 'Compare Denver DEXA scan prices from $75 to $260, see what each visit includes and find out which providers require a quote.',
};

// Real conversational / People-Also-Ask questions, answered only from facts
// already stated on this page. Every price answer ends with the verify-with-
// provider hedge (consistent with MedicalDisclaimer). The visible FAQ block
// below mirrors this schema exactly — schema clarifies the page, never invents.
const FAQ_ITEMS = [
  {
    question: 'How much does a DEXA scan cost in Denver?',
    answer:
      'Four advertised prices for one visit in December 2026 ranged from $75 to $260. Live Lean Rx Denver South listed $75, Body Fat USA $85, DexaFit Denver $99 and Fitnescity $260 with physician review. Ask about fees and report contents before booking.',
  },
  {
    question: 'Where is the cheapest DEXA scan in Denver?',
    answer:
      'The lowest single price on this page was $75 at Live Lean Rx Denver South. This is a small sample. Ask BodySpec for a local price without a membership and compare current totals directly.',
  },
  {
    question: 'Is a DEXA scan covered by insurance in Colorado?',
    answer:
      'A DEXA scan ordered for bone-density screening can be covered — Medicare Part B covers a bone-mass measurement once every 24 months for people who qualify, and many commercial plans cover osteoporosis screening. A DEXA scan for body composition (body fat and lean mass) is generally considered elective and paid out of pocket. The cash prices on this page are body-composition scans, and several Denver providers note that scans are HSA/FSA eligible. Confirm coverage with your insurer and the clinic.',
  },
  {
    question: 'How much radiation is in a body-composition DEXA scan?',
    answer:
      'A full-body composition DEXA scan delivers roughly 4-5 microsieverts (µSv) of radiation, per BodySpec’s published figures. For context, the U.S. average background dose is about 8-10 µSv per day, and a chest X-ray is roughly 20 µSv. The dose is low, but it is still ionizing radiation — and Denver’s mile-high elevation already raises everyday background exposure versus sea level. Discuss frequency with a clinician if you are pregnant or scan often. This is information, not medical advice.',
  },
  {
    question: 'How often should I get a DEXA scan?',
    answer:
      'For active body recomposition, every 3 months is a common cadence so you can see whether you are losing fat and preserving muscle between scans. If you are maintaining, twice a year is usually enough. Because body composition does not change quickly, monthly scanning is generally unnecessary. If you plan to track over time, a Denver studio package or combo usually beats paying single-scan rates. Talk to your clinician about the right interval for your goals.',
  },
  {
    question: 'What does a DEXA scan measure?',
    answer:
      'A DEXA (dual-energy X-ray absorptiometry) scan measures body fat, lean (muscle) mass, and bone density, and breaks those down by region — arms, legs, and trunk — plus a visceral-fat estimate. UCSF notes DXA is highly accurate compared with most other body-composition methods and tells a clearer story than BMI; in one UCSF figure, 18.5% of women with a normal BMI had excess fat visible on DXA.',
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

// Real, pre-verified Denver DEXA clinics (source: src/data/dexa-clinics-colorado.ts,
// lastVerified 2026-06-11; prices independently re-checked against each clinic
// site June 2026; verified prices re-read 2026-12-07). Prices are advertised estimates to confirm with the provider.
const DENVER_CLINICS = [
  {
    name: 'BodySpec',
    neighborhood: 'Cherry Creek — 250 Steele St, Suite 350 (+ mobile stops in Edgewater and Highlands Ranch)',
    price: 'Request a local quote',
    addOns: 'Ask about membership and multi-scan options',
    note: 'BodySpec offers a Cherry Creek location and mobile stops. Ask for the total for one visit at your preferred location before comparing it with a package.',
    website: 'https://www.bodyspec.com/dexa-scan-denver',
  },
  {
    name: 'Live Lean Rx Denver South',
    neighborhood: 'Greenwood Village — 9350 E Arapahoe Rd, Ste 205',
    price: '$75/scan',
    addOns: 'VO2 Max $125; RMR $105; food-sensitivity panels; tiered packages',
    note: 'Metabolic-testing studio in the Denver Tech Center area running a 5-10 minute whole-body DXA with segmental breakdown. Part of a regional chain that bundles scans with optional nutrition coaching. The lowest verified single-scan price in this comparison.',
    website: 'https://liveleanrx.com/locations/denver-south-colorado',
  },
  {
    name: 'Body Fat USA',
    neighborhood: 'University — 1776 S Jackson St #1111',
    price: '$85/scan',
    addOns: 'RMR $100; DEXA+RMR combo $175 (no membership)',
    note: 'Independent, locally owned testing center running a GE Lunar densitometer (the clinic describes its hardware as medical-grade). Positions itself as a testing facility, not a coaching or supplement program — results in about 5 minutes with no upsell.',
    website: 'https://www.bodyfatusa.com/',
  },
  {
    name: 'DexaFit Denver',
    neighborhood: 'Auraria / downtown — 1143 Auraria Pkwy #204',
    price: '$99/scan',
    addOns: 'Report and results walkthrough included',
    note: 'The Auraria Parkway studio lists its standard single visit without a membership.',
    website: 'https://www.denver.dexafit.com/dexa-scan-cost-denver',
  },
  {
    name: 'Fitnescity (Denver)',
    neighborhood: 'Central Park / Northfield — 8560 Northfield Blvd',
    price: '$260/scan',
    addOns: 'Four visits for $940 ($235 each if all four are used)',
    note: 'A booking marketplace rather than its own studio, routing Denver clients to a partner imaging center with physician review included. Results return within two business days via a secure online dashboard — the clinical-grade, premium end of the local range.',
    website: 'https://www.fitnescity.com/dexa-scan-in-denver-co',
  },
];

export default function DexaScanCostDenver() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    name: 'DEXA Scan Cost in Denver (2026)',
    description:
      'A 2026 price guide to DEXA body-composition scans in Denver — what they cost, where to get one, what affects the price, and how Denver pricing compares.',
    url: 'https://vitalityscout.com/guides/dexa-scan-cost-denver',
    mainEntity: { '@type': 'FAQPage', '@id': 'https://vitalityscout.com/guides/dexa-scan-cost-denver#faq' },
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
      { '@type': 'CreativeWork', name: 'BodySpec — Denver locations', url: 'https://www.bodyspec.com/dexa-scan-denver' },
      { '@type': 'CreativeWork', name: 'Live Lean Rx Denver South — pricing', url: 'https://liveleanrx.com/locations/denver-south-colorado' },
      { '@type': 'CreativeWork', name: 'Body Fat USA — DEXA & RMR pricing', url: 'https://www.bodyfatusa.com/' },
      { '@type': 'CreativeWork', name: 'Fitnescity — DEXA Scan in Denver, CO pricing', url: 'https://www.fitnescity.com/dexa-scan-in-denver-co' },
      { '@type': 'CreativeWork', name: 'BodySpec — DEXA Scan Radiation: How Much Is It', url: 'https://www.bodyspec.com/blog/post/dexa_scan_radiation_how_much_is_it_and_is_it_safe' },
      { '@type': 'CreativeWork', name: 'UCSF Radiology — Why DXA/DEXA beats BMI', url: 'https://radiology.ucsf.edu/blog/dxadexa-beats-bmi-using-x-ray-exam-measure-body-composition-fat-loss' },
      { '@type': 'CreativeWork', name: 'Medicare — Bone mass measurements coverage', url: 'https://www.medicare.gov/coverage/bone-mass-measurements' },
    ],
  };

  const faqSchema = { ...buildFAQSchema(FAQ_ITEMS), '@id': 'https://vitalityscout.com/guides/dexa-scan-cost-denver#faq', url: 'https://vitalityscout.com/guides/dexa-scan-cost-denver' };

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
              Denver Guide
            </span>
          </div>

          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            DEXA Scan Cost in Denver
          </h1>

          <p className="text-xl text-gray-600 mb-6">
            What a body-composition DEXA scan actually costs in the Denver metro in 2026, where to
            get one and how to compare the services included in the price.
          </p>

          {/* Direct-answer lead: a self-contained 40-80 word summary of the head
              query, restating facts detailed below — the extractable answer box. */}
          <div className="rounded-lg border-l-4 border-green-600 bg-green-50 p-5">
            <p className="aeo-answer text-base text-gray-800">
              Four advertised prices for one visit in the Denver area ranged from{' '}
              <strong>$75 to $260</strong>. Live Lean Rx Denver South listed $75, Body Fat USA $85,
              DexaFit Denver $99 and Fitnescity $260 with physician review. Ask BodySpec for a local quote.
              Check the total and what it includes before booking.
              This is information, not medical advice.
            </p>
          </div>

          <PlaceMapLink service="dexa" place="colorado/denver" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-blue-700">
            <MapPinned aria-hidden="true" className="h-5 w-5 shrink-0" />
            Compare Denver clinics on the map
          </PlaceMapLink>
          <div>
            <Link href="/dexa-scans/booking-prices#denver" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 underline underline-offset-4">
              Compare clinic and marketplace prices in Denver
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
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Denver DEXA Scan Price Snapshot (2026)</h2>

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
              {DENVER_CLINICS.map((c, i) => (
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
          We checked the four public rates in December 2026. The directory counts only prices in its separately reviewed
          comparison data, so its sample may be smaller. Confirm current
          pricing, location, and equipment directly with each clinic before booking. See the full,
          regularly updated list on the{' '}
          <Link href="/dexa-scans/colorado/denver" className="text-blue-600 hover:underline">
            Denver DEXA clinic directory
          </Link>.
        </p>
      </section>

      {/* What drives the price */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">What Drives the Price Difference</h2>

          <div className="prose prose-lg max-w-none">
            <p>
              The $75 and $260 visits include different services. Consider these four factors
              when comparing a quote with the published rates.
            </p>
            <ul>
              <li>
                <strong>Booking a scan.</strong> BodySpec runs a Cherry Creek store and mobile stops.
                Ask for the price at the location you plan to visit. Fitnescity books a visit at a
                partner imaging center and includes physician review in its $260 price.
              </li>
              <li>
                <strong>Bundled testing and coaching.</strong> Live Lean Rx Denver South and DexaFit
                Denver pair the scan with VO2 max, resting metabolic rate (RMR), or a consultation
                and coaching. A standalone DEXA costs less than a metabolic-plus-coaching bundle.
              </li>
              <li>
                <strong>Equipment and reporting.</strong> Body Fat USA scans on a GE Lunar
                densitometer and returns results in about five minutes with no upsell; Fitnescity
                includes physician review and a two-business-day clinical report. Different reporting
                depth, different price.
              </li>
              <li>
                <strong>Package minimums.</strong> Fitnescity lists $260 for one visit. Its $235 rate requires
                a $940 four-pack. Check expiration and cancellation terms before paying.
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Clinic cards */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Where to Get a DEXA Scan in Denver</h2>
        <p className="text-gray-600 mb-6">
          These five Denver-area providers offer DEXA scans. Four listed single prices in December 2026. Ask BodySpec for a local quote.
        </p>

        <div className="grid gap-4 md:grid-cols-2">
          {DENVER_CLINICS.map((c) => (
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

      {/* How Denver compares */}
      <section className="bg-blue-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">How Denver Pricing Compares</h2>
          <div className="prose prose-lg max-w-none">
            <p>
              The lowest verified Denver-area price in this comparison is <strong>$75</strong>
              at Live Lean Rx Denver South. For comparison, our{' '}
              <Link href="/guides/dexa-scan-cost-new-york" className="text-blue-600 hover:underline">
                NYC guide
              </Link>{' '}
              lists a <strong>$99</strong> visit at NYC Dexa Scans in the West Village.
            </p>
            <p>
              Fitnescity includes physician review, while DexaFit Denver lists a report and walkthrough.
              Ask who reviews the scan and when you receive your results.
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
            background exposure. One Denver-specific note: at a mile of elevation, everyday cosmic
            background radiation is already somewhat higher than at sea level, which is a reason
            Denverites&apos; total annual dose runs above the national average — but a single DEXA
            scan&apos;s contribution remains very small. The dose is low, but it is still radiation;
            if you are pregnant or scanning very frequently, discuss the cadence with a clinician.
          </p>

          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 not-prose my-6">
            <p className="text-sm text-yellow-800">
              <strong>Note:</strong> A DEXA scan for bone density may be covered by insurance, but a
              DEXA scan for body composition is generally elective and paid out of pocket. The cash
              prices in this guide are body-composition scans. Several Denver providers note these
              scans are HSA/FSA eligible.
            </p>
          </div>
        </div>
      </section>

      {/* How to choose */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">How to Choose a Denver DEXA Clinic</h2>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="bg-white rounded-lg border-2 border-green-200 p-6">
              <h3 className="text-xl font-bold text-gray-900 mb-4">Best for cost</h3>
              <ul className="space-y-3 text-sm text-gray-700">
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Live Lean Rx Denver South</strong> listed $75 for one scan in Greenwood Village.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Body Fat USA</strong> listed $85 for one scan in the University neighborhood.</span>
                </li>
              </ul>
            </div>
            <div className="bg-white rounded-lg border-2 border-blue-200 p-6">
              <h3 className="text-xl font-bold text-gray-900 mb-4">Best for a fuller picture</h3>
              <ul className="space-y-3 text-sm text-gray-700">
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>Body Fat USA</strong> for an objective GE Lunar scan with no upsell</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-500 mt-1">✓</span>
                  <span><strong>DexaFit Denver / Fitnescity</strong> for DEXA bundled with a consultation, VO2 max, RMR, or physician review</span>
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
              <li>For repeat tracking, does a package or combo beat the single-scan price?</li>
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
          <h3 className="text-2xl font-bold text-gray-900 mb-3">Find a DEXA Scan in Denver</h3>
          <p className="text-gray-600 mb-6">
            Compare every verified Denver DEXA provider — prices, neighborhoods, and add-on testing.
          </p>
          <Link
            href="/dexa-scans/colorado/denver"
            className="inline-block rounded-lg bg-green-600 px-8 py-4 text-lg font-medium text-white hover:bg-green-700"
          >
            View Denver DEXA Clinics →
          </Link>
          <PlaceMapLink service="dexa" place="colorado/denver" className="mt-4 block text-sm font-semibold text-blue-700 hover:underline">
            See Denver DEXA clinics on the map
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

          <Link href="/guides/dexa-scan-cost-los-angeles" className="block bg-white rounded-lg border border-gray-200 p-5 hover:shadow-lg transition-shadow">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📊</span>
              <div>
                <div className="font-bold text-gray-900">DEXA Scan Cost in Los Angeles</div>
                <div className="text-sm text-gray-600">LA prices by provider, and how to save</div>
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
            <li>• <a href="https://www.bodyspec.com/dexa-scan-denver" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">BodySpec — Denver locations</a></li>
            <li>• <a href="https://liveleanrx.com/locations/denver-south-colorado" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Live Lean Rx Denver South (pricing)</a></li>
            <li>• <a href="https://www.bodyfatusa.com/" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Body Fat USA — DEXA & RMR (pricing)</a></li>
            <li>• <a href="https://www.denver.dexafit.com/dexa-scan-cost-denver" rel="noreferrer" className="text-blue-700 underline">DexaFit Denver single visit and inclusions</a></li>
            <li>• <a href="https://www.fitnescity.com/dexa-scan-in-denver-co" rel="noreferrer" className="text-blue-700 underline">Fitnescity Denver price and packages</a></li>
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
          description="Get our Denver DEXA price comparison plus tips for reading your scan and tracking real progress."
          source="guide_dexa_scan_cost_denver"
        />
      </div>

      </SidebarShell>
      <Footer />
    </main>
  );
}
