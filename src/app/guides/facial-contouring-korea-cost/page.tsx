import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import GuideQuoteOffer from '@/components/quote/GuideQuoteOffer';
import { JourneyRail, JourneyNext } from '@/components/destinations/JourneyRail';
import { buildFAQSchema } from '@/lib/jsonLd';
import type { ReactNode } from 'react';

const PATH = '/guides/facial-contouring-korea-cost';
const PAGE_URL = `https://vitalityscout.com${PATH}`;
const TITLE = 'Facial Contouring Cost in South Korea (2026): Clinic Prices';
const DESCRIPTION =
  'Cheekbone or square-jaw reduction costs ₩3.0M to ₩7.7M (about $2,236 to $5,740) at 4 Korean clinics that post prices, read Dec 15, 2026.';
const READ_ON = '15 December 2026';
// Every US-dollar figure on this page uses this one rate: the ECB euro reference
// rates for 15 December 2026 (USD 1.0733 and KRW 1439.89 per euro), so
// KRW 1,341.55 = USD 1. Recompute every dollar figure if the rate changes.
const RATE = 'KRW 1,341.55 = US$1';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  alternates: { canonical: PAGE_URL },
  description: DESCRIPTION,
};

// One array feeds the visible FAQ and the FAQPage JSON-LD. Every number here
// also appears in the answer box, the table or the body, from the same source.
const FAQ_ITEMS = [
  {
    question: 'How much does facial contouring cost in South Korea?',
    answer:
      `For one bone area, cheekbone (zygoma) reduction or square-jaw (mandible angle) reduction, the four clinics we found that post a fixed price or a price range list ₩3,000,000 to ₩7,700,000, about $2,236 to $5,740 at ${RATE}. Three are in Seoul and one is in Busan; we read their price pages on ${READ_ON}. Three of the four say VAT is added on top. AB Plastic Surgery in Seoul posts "from" prices only: V-line from $3,740, cheekbone, square jaw or chin from $5,240, and three-area contouring from $15,650. Confirm a written, itemized quote with the clinic.`,
  },
  {
    question: 'How much is V-line surgery in Korea?',
    answer:
      'Clinics use "V-line" for different operations, so compare what is cut, not the name. AB Plastic Surgery lists "V line facial contouring" from $3,740. Banobagi Plastic Surgery lists a "mini V-line", which trims the line where the chin meets the jaw angle, at ₩7,700,000 (about $5,740), the same as its square-jaw reduction. Ask each clinic which bones its V-line includes.',
  },
  {
    question: 'Do foreign patients still get the VAT refund on cosmetic surgery in Korea?',
    answer:
      `No, not for surgery in 2026. The current text of Article 107-3 of Korea's Restriction of Special Taxation Act limits the foreign-tourist VAT refund on cosmetic medical services to services received by 31 December 2025. Three of the four clinics behind our range (VL and Lienjang in Seoul, VS in Busan) say VAT is charged on top of their listed price. Lienjang states the rate, 10%, so its ₩4,000,000 to ₩6,500,000 becomes ₩4,400,000 to ₩7,150,000.`,
  },
  {
    question: 'How long do I need to stay in Korea for facial contouring?',
    answer:
      'Plan around the stitches. id Hospital in Seoul lists stitch removal about two weeks after cheekbone reduction and after lower-face contouring, with no overnight stay for cheekbone reduction and one night for lower-face contouring. Banobagi recommends planning at least five days up to two weeks in Korea after surgery, and at least a month for two-jaw surgery; it says simple stitch removal can be done by a clinic at home if your time is short. Agree a follow-up plan in writing before you book.',
  },
  {
    question: 'How do I check a Korean clinic and surgeon before booking?',
    answer:
      'Search the clinic on Medical Korea\'s register of institutions registered to treat foreign patients (4,412 listed, updated October 2026); registered institutions must carry malpractice liability insurance. Check whether it is on the separate accreditation list for international patients (26 entries, including AB Plastic Surgery for 2025 to 2029). Search your surgeon\'s name in the Korean Society of Plastic and Reconstructive Surgeons\' specialist finder. Korean law requires written consent that names the main operating doctor and written notice if that doctor changes.',
  },
  {
    question: 'How does the Korean price compare with the United States?',
    answer:
      'There is no like-for-like US figure. We found no American Society of Plastic Surgeons average fee for cheekbone or jaw reduction. The society\'s nearest figures are surgeon fees for implant procedures: cheek implants $3,876 and chin augmentation $3,641 on average, which the society says exclude anesthesia, operating room facilities and other related expenses. Because the operations differ, this page does not compute a saving. Ask US surgeons for an all-in quote for the same procedure if you want to compare.',
  },
  {
    question: 'What complications do studies report after facial bone contouring?',
    answer:
      'A 2017 meta-analysis of 14 studies covering 3,149 cheekbone reductions reported transient numbness in 5.8% of cases, soft-tissue drooping in 2.8%, bone nonunion in 2.2%, asymmetry and restricted mouth opening in 1.8% each, uncontrolled bleeding in 1.3% and facial nerve injury in 0.9%. A 2006 survey of 33 Korean surgeons covering 1,251 jaw-angle operations reported complications in 9.9%, including 8 fractures below the jaw joint and 6 cases of severe bleeding. Discuss your own risk with a surgeon and with your own doctor.',
  },
];

type PriceLine = { clinic: string; place: string; krw: string; usd: string; note?: string; href: string };
type PriceRow = { procedure: string; lines: PriceLine[]; us: string; usHref?: string };

const BANOBAGI = 'https://www.banobagi.com/page/u_price_241212';
const VL = 'https://vlprs.com/pricing';
const LIENJANG = 'https://ps.lienjang.com/page/info';
const VS = 'http://m.vlinesline.co.kr/page/pay.php';
const BSW = 'https://believesewoong.co.kr/medical/noncoveredMedicalExpenses';
const AB = 'https://abplasticsurgerykorea.com/plastic-surgery-cost-in-korea';
const WONJIN = 'https://m.k-wonjin.co.kr/hospitalinfo/unpaid';
const ASPS_CHIN = 'https://www.plasticsurgery.org/cosmetic-procedures/chin-surgery/cost';
const ASPS_IMPLANTS = 'https://www.plasticsurgery.org/cosmetic-procedures/facial-implants/cost';

const PRICE_ROWS: PriceRow[] = [
  {
    procedure: 'Cheekbone (zygoma) reduction',
    lines: [
      { clinic: 'VL Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: '₩3,000,000 + VAT', usd: '$2,236', note: 'fee page last changed 26 Feb 2026', href: VL },
      { clinic: 'Lienjang Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: '₩4,000,000 to ₩6,500,000 + 10% VAT', usd: '$2,982 to $4,845', note: 'materials included, medicines not; price last changed 25 Oct 2024', href: LIENJANG },
      { clinic: 'Banobagi Plastic Surgery', place: 'Seoul', krw: '₩6,050,000', usd: '$4,510', note: 'cut, repositioned and fixed; price last changed 1 Dec 2023', href: BANOBAGI },
      { clinic: 'VS Plastic Surgery', place: 'Busan (Dongnae-gu), inside Believe Sewoong Hospital', krw: '₩4,500,000 + VAT', usd: '$3,354', note: 'the same price is on the hospital\'s own fee list, last changed 1 Apr 2024', href: VS },
      { clinic: 'AB Plastic Surgery', place: 'Seoul', krw: 'not given in won', usd: 'from $5,240', note: '"from" price', href: AB },
      { clinic: 'Wonjin Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: 'from ₩5,000,000', usd: 'from $3,727', note: '"from" price', href: WONJIN },
    ],
    us: 'No ASPS average fee found for reduction. Cheek implants: $3,876 average surgeon fee (an implant, not a reduction).',
    usHref: ASPS_IMPLANTS,
  },
  {
    procedure: 'Square-jaw (mandible angle) reduction',
    lines: [
      { clinic: 'VL Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: '₩3,000,000 + VAT', usd: '$2,236', note: 'fee page last changed 26 Feb 2026', href: VL },
      { clinic: 'Lienjang Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: '₩4,000,000 to ₩6,500,000 + 10% VAT', usd: '$2,982 to $4,845', note: 'materials included, medicines not; price last changed 25 Oct 2024', href: LIENJANG },
      { clinic: 'Banobagi Plastic Surgery', place: 'Seoul', krw: '₩7,700,000', usd: '$5,740', note: 'includes masseter reduction and buccal fat removal; price last changed 1 Dec 2023', href: BANOBAGI },
      { clinic: 'VS Plastic Surgery', place: 'Busan (Dongnae-gu), inside Believe Sewoong Hospital', krw: '₩4,500,000 + VAT', usd: '$3,354', note: 'the same price is on the hospital\'s own fee list, last changed 1 Apr 2024', href: VS },
      { clinic: 'AB Plastic Surgery', place: 'Seoul', krw: 'not given in won', usd: 'from $5,240', note: '"from" price', href: AB },
      { clinic: 'Wonjin Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: 'from ₩5,000,000', usd: 'from $3,727', note: '"from" price', href: WONJIN },
    ],
    us: 'No ASPS average fee found.',
  },
  {
    procedure: 'Chin surgery (genioplasty)',
    lines: [
      { clinic: 'VL Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: '₩3,000,000 + VAT', usd: '$2,236', note: 'listed as "chin"; fee page last changed 26 Feb 2026', href: VL },
      { clinic: 'Banobagi Plastic Surgery', place: 'Seoul', krw: '₩4,950,000', usd: '$3,690', note: 'chin reduction or lengthening; price last changed 1 Dec 2023', href: BANOBAGI },
      { clinic: 'AB Plastic Surgery', place: 'Seoul', krw: 'not given in won', usd: 'from $5,240', note: '"from" price', href: AB },
      { clinic: 'Wonjin Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: 'from ₩4,000,000', usd: 'from $2,982', note: '"from" price, listed as front chin', href: WONJIN },
    ],
    us: 'No ASPS average fee found for bony genioplasty. Chin augmentation (mentoplasty): $3,641 average surgeon fee.',
    usHref: ASPS_CHIN,
  },
  {
    procedure: 'V-line',
    lines: [
      { clinic: 'AB Plastic Surgery', place: 'Seoul', krw: 'not given in won', usd: 'from $3,740', note: '"V line facial contouring", "from" price', href: AB },
      { clinic: 'Banobagi Plastic Surgery', place: 'Seoul', krw: '₩7,700,000', usd: '$5,740', note: '"mini V-line": trims where the chin meets the jaw angle', href: BANOBAGI },
    ],
    us: 'No ASPS average fee found.',
  },
  {
    procedure: 'Three areas: cheekbone + jaw angle + chin',
    lines: [
      { clinic: 'AB Plastic Surgery', place: 'Seoul', krw: 'not given in won', usd: 'from $15,650', note: '"3-set Facial Contouring", "from" price', href: AB },
      { clinic: 'Banobagi Plastic Surgery', place: 'Seoul', krw: '₩18,700,000 if the three listed prices are added', usd: '$13,939', note: 'no combined price posted; ask whether one applies', href: BANOBAGI },
    ],
    us: 'No ASPS average fee found.',
  },
  {
    procedure: 'Two-jaw (orthognathic) surgery, for reference',
    lines: [
      { clinic: 'Banobagi Plastic Surgery', place: 'Seoul', krw: '₩18,150,000; with the three contouring areas ₩25,300,000', usd: '$13,529; $18,859', note: 'last changed 1 Dec 2023', href: BANOBAGI },
      { clinic: 'Wonjin Plastic Surgery', place: 'Seoul (Seocho-gu)', krw: 'from ₩15,000,000', usd: 'from $11,181', note: '"from" price', href: WONJIN },
    ],
    us: 'No ASPS average fee found.',
  },
];

const SOURCES = [
  { name: 'Banobagi Plastic Surgery: non-covered fee list (비급여 항목별 진료비), in Korean', publisher: 'Banobagi Plastic Surgery', url: BANOBAGI },
  { name: 'VL Plastic Surgery: non-covered fee notice (비급여 진료비용 안내), in Korean', publisher: 'VL Plastic Surgery (뷔엘성형외과의원)', url: VL },
  { name: 'Lienjang Plastic Surgery: non-covered fee notice, in Korean', publisher: 'Lienjang Plastic Surgery (리엔장성형외과의원)', url: LIENJANG },
  { name: 'VS Plastic Surgery: non-covered fee notice (비급여 진료비용 안내), in Korean', publisher: 'VS Plastic Surgery, Busan', url: VS },
  { name: 'Believe Sewoong Hospital: non-covered fee list (비급여진료비), in Korean', publisher: 'Believe Sewoong Hospital (빌리브세웅병원), Busan', url: BSW },
  { name: 'AB Plastic Surgery: plastic surgery cost in Korea (USD "minimum starting price")', publisher: 'AB Plastic Surgery', url: AB },
  { name: 'WJ Wonjin Plastic Surgery: non-covered fee list (비급여진료안내), in Korean', publisher: 'WJ Wonjin Plastic Surgery', url: WONJIN },
  { name: 'Euro foreign exchange reference rates, 15 December 2026', publisher: 'European Central Bank', url: 'https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html' },
  { name: 'How much does chin surgery cost?', publisher: 'American Society of Plastic Surgeons', url: ASPS_CHIN },
  { name: 'How much do facial implants cost?', publisher: 'American Society of Plastic Surgeons', url: ASPS_IMPLANTS },
  { name: 'Restriction of Special Taxation Act (조세특례제한법), Article 107-3, version in force from 18 September 2026', publisher: 'Korea Ministry of Government Legislation, National Law Information Center', url: 'https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=284389&efYd=20260918&chrClsCd=010202&ancYnChk=0' },
  { name: 'Medical Service Act (의료법), Articles 24-2, 38-2 and 45, version in force from 10 December 2026', publisher: 'Korea Ministry of Government Legislation, National Law Information Center', url: 'https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=286719&efYd=20261210&chrClsCd=010202&ancYnChk=0' },
  { name: 'Registered hospitals (institutions registered to treat foreign patients)', publisher: 'Medical Korea (Korea Health Industry Development Institute and Korea Tourism Organization)', url: 'https://www.medicalkorea.or.kr/en/registeredhospitals' },
  { name: 'Registration system for institutions serving foreign patients', publisher: 'Medical Korea (Korea Health Industry Development Institute and Korea Tourism Organization)', url: 'https://www.medicalkorea.or.kr/en/registeredsystem' },
  { name: 'KAHF accredited hospitals list', publisher: 'Medical Korea (Korea Health Industry Development Institute and Korea Tourism Organization)', url: 'https://www.medicalkorea.or.kr/en/kahfAccreditedHospitals' },
  { name: 'Find a plastic surgery specialist (성형외과 전문의 찾기), in Korean', publisher: 'Korean Society of Plastic and Reconstructive Surgeons', url: 'https://www.plasticsurgery.or.kr/about/hospital/search2.php' },
  { name: 'Korea Medical Dispute Mediation and Arbitration Agency, English site', publisher: 'K-MEDI', url: 'https://www.k-medi.or.kr/eng/' },
  { name: 'High-L cheekbone reduction (surgery information)', publisher: 'id Hospital', url: 'https://www.idhospital.com/en/face-contouring/high-l-cheekbone-reduction' },
  { name: 'Lower face contouring (surgery information)', publisher: 'id Hospital', url: 'https://www.idhospital.com/en/face-contouring/lower-face-contouring' },
  { name: 'Banobagi English site, FAQ on length of stay', publisher: 'Banobagi Plastic Surgery', url: 'https://eng.banobagi.com/' },
  { name: 'Myung Y, et al. Postoperative complications associated with reduction malarplasty via intraoral approach: a meta-analysis. Ann Plast Surg. 2017;78(4):371-378', publisher: 'Annals of Plastic Surgery (PubMed 27801697)', url: 'https://pubmed.ncbi.nlm.nih.gov/27801697/' },
  { name: 'Yoon ES, et al. Analysis of incidences and types of complications in mandibular angle ostectomy in Koreans. Ann Plast Surg. 2006;57(5):541-4', publisher: 'Annals of Plastic Surgery (PubMed 17060736)', url: 'https://pubmed.ncbi.nlm.nih.gov/17060736/' },
];

const h2 = 'text-2xl font-bold text-gray-900 mt-12 mb-4';
const h3 = 'text-lg font-bold text-gray-900 mt-6 mb-2';
const p = 'text-gray-700 mb-4';
const a = 'text-blue-600 hover:underline';

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className={a}>
      {children}
    </a>
  );
}

export default function FacialContouringKoreaCost() {
  const articleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: TITLE,
    description: DESCRIPTION,
    url: PAGE_URL,
    mainEntityOfPage: PAGE_URL,
    inLanguage: 'en-US',
    datePublished: '2026-12-15',
    dateModified: '2026-12-15',
    author: { '@type': 'Organization', name: 'VitalityScout', url: 'https://vitalityscout.com' },
    publisher: { '@type': 'Organization', name: 'VitalityScout', url: 'https://vitalityscout.com' },
    about: { '@type': 'MedicalProcedure', name: 'Facial bone contouring surgery (cheekbone reduction, mandible angle reduction, genioplasty)' },
    citation: SOURCES.map((s) => ({ '@type': 'CreativeWork', name: s.name, publisher: s.publisher, url: s.url })),
  };

  const faqSchema = { ...buildFAQSchema(FAQ_ITEMS), '@id': `${PAGE_URL}#faq`, url: PAGE_URL };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vitalityscout.com' },
      { '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://vitalityscout.com/guides' },
      { '@type': 'ListItem', position: 3, name: 'Facial Contouring Cost in South Korea', item: PAGE_URL },
    ],
  };

  return (
    <>
      <Navigation />
      <SidebarShell>
        <main className="min-h-screen bg-white">
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }} />
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }} />

          <div className="bg-gray-50 border-b border-gray-200">
            <div className="mx-auto max-w-4xl px-4 py-3">
              <nav className="text-sm text-gray-600" aria-label="Breadcrumb">
                <Link href="/" className="hover:text-blue-600">Home</Link>
                <span className="mx-2">→</span>
                <Link href="/guides" className="hover:text-blue-600">Guides</Link>
                <span className="mx-2">→</span>
                <span className="text-gray-900">Facial Contouring Cost in South Korea</span>
              </nav>
            </div>
          </div>
          <JourneyRail currentPath={PATH} destinationSlug="south-korea" />

          <section className="bg-gradient-to-b from-pink-50 to-white px-4 py-12">
            <div className="mx-auto max-w-4xl">
              <div className="mb-4">
                <span className="rounded-full bg-pink-100 px-3 py-1 text-sm font-medium text-pink-700">Cost Guide</span>
              </div>
              <h1 className="text-4xl font-bold text-gray-900 mb-4">
                Facial Contouring in South Korea: What V-Line, Cheekbone and Chin Surgery Cost
              </h1>
              <p className="text-xl text-gray-600 mb-6">
                Prices that Korean clinics post themselves, in won and US dollars, with what they leave out and the
                official checks you can run before you book.
              </p>

              <div className="rounded-lg border-l-4 border-pink-600 bg-pink-50 p-5">
                <h2 className="text-lg font-bold text-pink-900 mb-2">The short answer</h2>
                <p className="aeo-answer text-base text-gray-800 mb-3">
                  Cheekbone (zygoma) reduction or square-jaw (mandible angle) reduction, one bone area, costs{' '}
                  <strong>₩3,000,000 to ₩7,700,000 (about $2,236 to $5,740)</strong> at the four South Korean clinics we
                  found that post a fixed price or a price range for it: three in Seoul and one in Busan. We read their
                  price pages on {READ_ON}. That is the clinic&apos;s posted fee for the operation; ask what it leaves out. Three of the four say VAT is added
                  on top, and since 2026 foreign patients no longer get that VAT back.
                </p>
                <p className="text-sm text-gray-700 mb-0">
                  AB Plastic Surgery in Seoul posts &quot;from&quot; prices only: V-line from $3,740; cheekbone, square jaw or
                  chin from $5,240; three-area contouring from $15,650. Dollar figures use {RATE} (European Central Bank
                  reference rates, {READ_ON}). Flights, lodging and time off work are extra. This is information, not
                  medical advice.
                </p>
              </div>
              <p className="mt-4 text-sm text-gray-500">
                Published and last checked: {READ_ON} • Built from 4 clinics with a fixed price or range, plus 2 with
                &quot;from&quot; prices only
              </p>
            </div>
          </section>

          <article className="mx-auto max-w-4xl px-4 pb-12">
            <GuideQuoteOffer position="top" />

            <h2 id="prices" className={h2}>Price table: Korean clinic prices against the US</h2>
            <p className={p}>
              Each line below is a price a clinic posts on its own website, read on {READ_ON}. Korean clinics must post
              their prices for treatments outside national health insurance (Medical Service Act, Article 45), and the
              same article bars a clinic from charging more than the amounts it has posted. Ask each clinic to quote
              against its posted list. A &quot;from&quot; price is a floor, not a typical price, so it is not counted in our
              range. Where a page shows the date a price last changed, we give it.
            </p>
            <div className="overflow-x-auto not-prose">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Procedure</th>
                    <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">South Korea: clinic, won, US dollars</th>
                    <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">United States (ASPS)</th>
                  </tr>
                </thead>
                <tbody>
                  {PRICE_ROWS.map((row) => (
                    <tr key={row.procedure} className="align-top">
                      <td className="border border-gray-200 px-3 py-2 font-medium text-gray-900">{row.procedure}</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">
                        <ul className="space-y-1">
                          {row.lines.map((l) => (
                            <li key={l.clinic}>
                              <Ext href={l.href}>{l.clinic}</Ext>, {l.place}: <strong>{l.krw}</strong> ({l.usd})
                              {l.note ? <span className="text-gray-500"> ({l.note})</span> : null}
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">
                        {row.us}
                        {row.usHref ? <> <Ext href={row.usHref}>ASPS</Ext></> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-500 mt-3">
              Won prices as posted; &quot;+ VAT&quot; means the clinic says VAT is charged on top (Lienjang states the
              rate, 10%). VS Plastic Surgery&apos;s site says its surgeon has practised as director of Believe Sewoong
              Hospital, at the same Busan address, since April 2024; the hospital&apos;s own fee list shows the same
              ₩4,500,000 prices and does not mention VAT. AB Plastic Surgery posts its
              contouring prices in US dollars, shown as published. Dollar conversions: {RATE}, from the European Central
              Bank&apos;s euro reference rates for {READ_ON} (USD 1.0733 and KRW 1,439.89 per euro). The Banobagi
              three-area figure is our sum of its three listed prices (₩6,050,000 + ₩7,700,000 + ₩4,950,000), not a
              price it posts. Only four clinics stand behind the range, so treat it as a starting point, not a market
              average.
            </p>

            <h3 className={h3}>The US comparison, and why we do not give a saving</h3>
            <p className={p}>
              We found no average fee from the American Society of Plastic Surgeons (ASPS) for cheekbone or jaw-angle
              reduction. The society&apos;s nearest figures are for implant procedures: an average surgeon fee of $3,876 for cheek
              implants and $3,641 for chin augmentation. ASPS says these averages do not include anesthesia, operating
              room facilities or other related expenses. Its pages do not state
              which year the averages come from. Because an implant is a different operation from cutting bone, this
              page does not compute a saving. If you want a US comparison, ask a US surgeon for an all-in written quote
              for the same procedure.
            </p>

            <h2 id="includes" className={h2}>What the price includes, and what changes it</h2>
            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-4">
              <li>
                <strong>VAT.</strong> VL, Lienjang and VS say VAT is charged on top of the listed price. Lienjang states
                the rate, 10%, so its ₩4,000,000 to ₩6,500,000 becomes ₩4,400,000 to ₩7,150,000 (about $3,280 to
                $5,330). Banobagi&apos;s list does not mention VAT, so ask.
              </li>
              <li>
                <strong>Materials and medicines.</strong> Lienjang marks treatment materials as included and medicines as
                not included. Banobagi says materials and medicines are charged separately when needed.
              </li>
              <li>
                <strong>What the operation covers.</strong> Banobagi&apos;s square-jaw price includes masseter (chewing
                muscle) reduction and buccal fat removal. Its cheekbone price covers cutting, repositioning and fixing
                the bone. Other clinics do not itemize, so ask what each line covers.
              </li>
              <li>
                <strong>Scope and method.</strong> VL says the cost can vary with the surgical method and difficulty, and can be adjusted at consultation. AB says
                its final price is set after assessing your anatomy and the scope of surgery.
              </li>
              <li>
                <strong>Extras clinics list separately.</strong> Banobagi lists revision contouring at ₩1,100,000 extra
                per area, and removal of foreign material during contouring at ₩2,200,000 per area. Wonjin lists a
                contouring simulation at ₩50,000.
              </li>
              <li>
                <strong>Combining areas.</strong> AB&apos;s three-area price starts at $15,650. Banobagi posts no combined
                price; its three single prices add up to ₩18,700,000 (about $13,939). Ask whether a combination price
                applies.
              </li>
            </ul>
            <div className="bg-red-50 border-2 border-red-200 rounded-lg p-6 my-6">
              <h3 className="text-lg font-bold text-red-900 mb-3">Important regulatory notice</h3>
              <p className="text-sm text-red-800">
                Surgery performed in South Korea is regulated by Korean authorities, not the US Food and Drug
                Administration. Plates, screws and implants used abroad may not be FDA-approved or FDA-cleared
                products; ask the clinic to name them in writing. This guide is educational only. Talk to your own
                doctor before deciding on facial bone surgery.
              </p>
            </div>

            <h2 id="trip" className={h2}>The whole trip: hospital stay and time in Korea</h2>
            <p className={p}>
              id Hospital lists general anesthesia for both of the contouring operations below. What clinics in this
              site&apos;s records say about the stay:
            </p>
            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-4">
              <li>
                <Ext href="https://www.idhospital.com/en/face-contouring/high-l-cheekbone-reduction">id Hospital</Ext>{' '}
                (Seoul) lists cheekbone reduction under general anesthesia with no hospital stay, stitches out about two
                weeks later and a one-week recovery time. For{' '}
                <Ext href="https://www.idhospital.com/en/face-contouring/lower-face-contouring">lower-face contouring</Ext>{' '}
                it lists one night in hospital, stitches out about two weeks later and a one-week recovery time.
              </li>
              <li>
                <Ext href="https://eng.banobagi.com/">Banobagi</Ext> (Seoul) recommends planning at least five days up to
                two weeks in Korea after surgery, and at least a month for two-jaw surgery. It says simple stitch removal
                can be done by a clinic in your home country if your time is short.
              </li>
            </ul>
            <p className={p}>
              Price the rest yourself: a round-trip flight to Seoul or Busan for your dates, lodging
              for the full stay, local transport to follow-up visits, and your time off work. Ask the clinic in writing
              whether it includes airport pick-up or nights in a hotel, and who you contact about a problem after you
              fly home. For the wider trip, see the{' '}
              <Link href="/guides/plastic-surgery-korea-guide" className={a}>Korea plastic surgery guide</Link> and the{' '}
              <Link href="/destinations/south-korea" className={a}>South Korea destination guide</Link>.
            </p>

            <h2 id="check" className={h2}>How to check a clinic and a surgeon</h2>
            <ol className="list-decimal pl-6 space-y-3 text-gray-700 mb-4">
              <li>
                <strong>Is the clinic registered to treat foreign patients?</strong> Open{' '}
                <Ext href="https://www.medicalkorea.or.kr/en/registeredhospitals">Medical Korea&apos;s registered hospitals</Ext>{' '}
                page (run by the Korea Health Industry Development Institute and the Korea Tourism Organization). We used
                it in a browser on {READ_ON}; it asked for no login and showed no human check. Type the clinic&apos;s
                name in the search box and press the search button (pressing Enter did not run the search for us); the
                hospital type and region filters are optional. Press &quot;open&quot; beside a result to see its address
                and phone number, and for some its website. The list held 4,412 institutions, updated October 2026.
                Medical Korea says registered institutions must carry medical malpractice liability insurance
                (<Ext href="https://www.medicalkorea.or.kr/en/registeredsystem">registration system</Ext>). Names are
                spelled differently between sites, so check that the address matches the clinic you are talking to.
                On {READ_ON} we found these clinics from the price table, each with an address, website or e-mail
                domain matching the clinic&apos;s own site: &quot;BANOBAGI Plastic Surgery Clinic&quot; (Seoul,
                M-2013-01-08-2841), &quot;Lienjang Plastic Surgery • Dermatology&quot; (403 Gangnam-daero, Seocho-gu,
                M-2017-01-08-4729), &quot;Wonjin Aesthetic Surgery Clinic&quot; (419 Gangnam-daero, Seocho-gu,
                M-2009-01-08-0527), &quot;AB Plastic Surgery&quot; (Seocho-gu, M-2021-01-08-6134) and &quot;Belive
                Sewoong Hospital&quot; (455 Chungnyeol-daero, Dongnae-gu, Busan, M-2024-02-02-7918), the hospital where
                VS Plastic Surgery&apos;s surgeon practises.
              </li>
              <li>
                <strong>Is it accredited for international patients?</strong> The separate{' '}
                <Ext href="https://www.medicalkorea.or.kr/en/kahfAccreditedHospitals">accreditation list</Ext> held 26
                institutions on {READ_ON}. Four list plastic surgery as a specialty: AB Plastic Surgery (Seoul, 2025 to 2029),
                JIWOO Clinic (Seoul, 2026 to 2030), JK Plastic Surgery Center (Seoul, no period shown) and SHE&apos;S
                Plastic Surgery Clinic (Busan, 2025 to 2029). Pixelab plastic surgery clinic (Seoul, 2025 to 2029) is also
                on the list, under dermatology. A clinic that is not on this list can still be registered.
              </li>
              <li>
                <strong>Is your surgeon a plastic surgery specialist?</strong> Ask for the full name of the surgeon who will
                operate. Search it in the Korean Society of Plastic and Reconstructive Surgeons&apos;{' '}
                <Ext href="https://www.plasticsurgery.or.kr/about/hospital/search2.php">specialist finder</Ext> (in Korean:
                search for the name, press 검색, and read the 전문의명 (specialist) and 병원명 (hospital) columns). It
                lists plastic surgery specialists who are active society members; the society counts 2,922 government-certified plastic surgery specialists as
                of September 2026. A name that does not appear is a question to ask, not proof of anything.
              </li>
              <li>
                <strong>Get the surgeon named in writing.</strong> Korea&apos;s Medical Service Act (Article 24-2) requires
                written consent before surgery or general anesthesia that names the doctor explaining it and the main
                doctors taking part, and written notice of the reason if the main doctor changes. Ask for a copy; the law
                says the clinic may not refuse without good reason.
              </li>
              <li>
                <strong>Know where to take a dispute.</strong> The{' '}
                <Ext href="https://www.k-medi.or.kr/eng/">Korea Medical Dispute Mediation and Arbitration Agency (K-MEDI)</Ext>{' '}
                handles mediation and arbitration of medical disputes, with an English site, an online request form and a
                counselling line (+82-2-1670-2545).
              </li>
            </ol>
            <p className={p}>
              Our step-by-step <Link href="/guides/how-to-verify-korea-clinic" className={a}>guide to verifying a Korean clinic</Link>{' '}
              goes through these checks in more detail.
            </p>

            <h2 id="risks" className={h2}>Risks and rules</h2>
            <h3 className={h3}>What published studies report</h3>
            <p className={p}>
              A 2017 meta-analysis in the Annals of Plastic Surgery pooled 14 retrospective studies covering 3,149
              cheekbone reductions done through the mouth. It reported transient numbness in 5.8% of cases, soft-tissue
              drooping in 2.8%, bone nonunion (the cut bone not healing together) in 2.2%, asymmetry in 1.8%, restricted
              mouth opening in 1.8%, uncontrolled bleeding in 1.3% and facial nerve injury in 0.9%.
            </p>
            <p className={p}>
              For the jaw angle, a 2006 survey of 33 Korean plastic surgeons, published in the same journal, covered 1,251
              operations. Complications occurred in 124 of them (9.9%), including 8 fractures of the jaw just below the
              joint and 6 cases of severe bleeding; others included temporary facial nerve injury, infection, limited
              mouth opening and asymmetry. Both studies are older and pool many surgeons, so they cannot tell you the
              risk at any one clinic. Ask your surgeon for their own complication figures and discuss your health with
              your own doctor.
            </p>
            <h3 className={h3}>Operating-room cameras</h3>
            <p className={p}>
              Under Article 38-2 of the Medical Service Act, a clinic that operates on patients under general anesthesia
              must have CCTV inside the operating room. It must record your operation if you or your guardian ask,
              unless one of the listed exceptions applies, such as an emergency. Sound is not recorded unless everyone
              agrees. The clinic must keep the footage for at least 30 days, and may show it only to investigators or
              courts, to K-MEDI during a mediation with your consent, or with the consent of everyone recorded. Make
              the request in writing before the day of surgery.
            </p>
            <h3 className={h3}>The VAT refund ended</h3>
            <p className={p}>
              Foreign tourists used to be able to reclaim the VAT on cosmetic procedures at registered clinics. The
              current text of Article 107-3 of the Restriction of Special Taxation Act, on Korea&apos;s national law
              portal for the version in force from 18 September 2026, limits that refund to medical services received
              by 31 December 2025. Surgery in December 2026 does not qualify. Budget for the VAT the clinic adds.
            </p>

            <h2 id="clinics" className={h2}>Clinics this site lists in South Korea that publish a price</h2>
            <p className={p}>
              Three clinics on our <Link href="/destinations/south-korea" className={a}>South Korea page</Link> post a
              facial contouring price on their own websites. We do not rank them.
            </p>
            <ul className="list-disc pl-6 space-y-2 text-gray-700 mb-4">
              <li>
                <strong>Banobagi Plastic Surgery</strong> (Seoul): cheekbone reduction ₩6,050,000 (about $4,510),
                square-jaw reduction ₩7,700,000 (about $5,740), chin reduction or lengthening ₩4,950,000 (about $3,690),
                two-jaw surgery ₩18,150,000 (about $13,529), on its{' '}
                <Ext href={BANOBAGI}>Korean fee list</Ext>, which shows these prices last changed on 1 December 2023.
                Not on the accreditation list for international patients on {READ_ON}.
              </li>
              <li>
                <strong>AB Plastic Surgery</strong> (Seoul): V-line from $3,740; cheekbone, square jaw or chin from $5,240;
                three-area contouring from $15,650, on its <Ext href={AB}>price page</Ext>. On Medical Korea&apos;s
                accreditation list for 2025 to 2029.
              </li>
              <li>
                <strong>Wonjin Plastic Surgery</strong> (Seoul): cheekbone or square jaw from ₩5,000,000 (about $3,727),
                front chin from ₩4,000,000 (about $2,982), two-jaw from ₩15,000,000 (about $11,181), on its{' '}
                <Ext href={WONJIN}>Korean fee list</Ext>.
              </li>
            </ul>
            <p className={p}>
              The id Hospital contouring pages we read show no price. For other procedures, see{' '}
              <Link href="/guides/korea-plastic-surgery-cost" className={a}>South Korea plastic surgery cost</Link>.
            </p>

            <h2 id="faq" className={h2}>Frequently asked questions</h2>
            <div className="space-y-4">
              {FAQ_ITEMS.map((item) => (
                <div key={item.question} className="bg-gray-50 border border-gray-200 rounded-lg p-5">
                  <h3 className="text-lg font-bold text-gray-900 mb-2">{item.question}</h3>
                  <p className="text-sm text-gray-700">{item.answer}</p>
                </div>
              ))}
            </div>

            <h2 id="sources" className={h2}>Sources</h2>
            <p className="text-sm text-gray-600 mb-3">Every source was read on {READ_ON}.</p>
            <ul className="text-sm text-gray-600 space-y-2">
              {SOURCES.map((s) => (
                <li key={s.url}>
                  • <Ext href={s.url}>{s.name}</Ext>. {s.publisher}. Read 2026-12-15.
                </li>
              ))}
            </ul>

            <GuideQuoteOffer position="end" />
          </article>

          <JourneyNext currentPath={PATH} destinationSlug="south-korea" />
          <MedicalDisclaimer />
        </main>
      </SidebarShell>
      <Footer />
    </>
  );
}
