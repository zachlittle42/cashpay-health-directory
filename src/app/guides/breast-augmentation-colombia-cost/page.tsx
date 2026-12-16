import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import GuideQuoteOffer from '@/components/quote/GuideQuoteOffer';
import { JourneyRail, JourneyNext } from '@/components/destinations/JourneyRail';
import { buildFAQSchema } from '@/lib/jsonLd';

const PAGE_PATH = '/guides/breast-augmentation-colombia-cost';
const PAGE_URL = `https://vitalityscout.com${PAGE_PATH}`;
const TITLE = 'Breast Augmentation Cost in Colombia (2026): Clinic Prices';
const DESCRIPTION =
  'Breast augmentation in Colombia: two Medellín surgeons publish US$3,800 to US$6,500 (read 15 Dec 2026); clinic starting prices and the ASPS US average.';
const READ_ON = '2026-12-15';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  alternates: { canonical: PAGE_URL },
  description: DESCRIPTION,
};

// Every figure below was read on 2026-12-15 from the page cited beside it.
// The research ledger for this page lists the evidence for each claim.
// COP to US$ at the TRM certified by the Superintendencia Financiera for
// 2026-12-15: COP 3,502.50 per US$1.

const SOURCES = [
  { id: 'almo', label: 'Breast augmentation cost in Colombia 2026: implant prices in Bogotá', publisher: 'ALMO Clinic, Bogotá', url: 'https://www.almoclinic.com/en/plastic-surgery/breast-augmentation-bogota/pricing/' },
  { id: 'correa-en', label: 'Breast Augmentation in Medellín, Colombia', publisher: 'Dr. Daniela Correa', url: 'https://danielacorreacirujana.com/breast-augmentation-surgery/' },
  { id: 'correa-es', label: 'Precio cirugía de senos en Colombia 2026', publisher: 'Dr. Daniela Correa', url: 'https://danielacorreacirujana.com/precio-de-la-cirugia-de-senos/' },
  { id: 'delgado', label: 'Mamoplastia aumento de senos', publisher: 'Dr. David Delgado, Medellín', url: 'https://daviddelgadocirujano.com/cirugias-corporales/mamoplastia/' },
  { id: 'hb', label: '¿Cuánto cuesta una cirugía plástica en Colombia? Guía de precios 2026 (dated April 15, 2026)', publisher: 'Health and Beauty Clinic', url: 'https://healthandbeautyclinic.com.co/blog/cuanto-cuesta-cirugia-plastica-colombia/' },
  { id: 'hb-home', label: 'Home page (locations)', publisher: 'Health and Beauty Clinic', url: 'https://healthandbeautyclinic.com.co/' },
  { id: 'asps', label: 'How much does breast augmentation cost?', publisher: 'American Society of Plastic Surgeons', url: 'https://www.plasticsurgery.org/cosmetic-procedures/breast-augmentation/cost' },
  { id: 'trm', label: 'Tasa de Cambio Representativa del Mercado (TRM), open-data series', publisher: 'Superintendencia Financiera de Colombia, via datos.gov.co', url: 'https://www.datos.gov.co/resource/32sa-8pi3.json?vigenciadesde=2026-12-15T00:00:00.000' },
  { id: 'fda-labeling', label: 'Labeling for Approved Breast Implants', publisher: 'US Food and Drug Administration', url: 'https://www.fda.gov/medical-devices/breast-implants/labeling-approved-breast-implants' },
  { id: 'fda-pma', label: 'Premarket Approval database: MemoryGel Xtra Silicone Gel-Filled Breast Implant, P030053/S056', publisher: 'US Food and Drug Administration', url: 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?id=P030053S056' },
  { id: 'fda-pma-motiva', label: 'openFDA premarket approval records for P230005 (Motiva SmoothSilk Round and Round Ergonomix)', publisher: 'US Food and Drug Administration', url: 'https://api.fda.gov/device/pma.json?search=pma_number:P230005&limit=20' },
  { id: 'fda-risks', label: 'Risks and Complications of Breast Implants', publisher: 'US Food and Drug Administration', url: 'https://www.fda.gov/medical-devices/breast-implants/risks-and-complications-breast-implants' },
  { id: 'fda-consider', label: 'Things to Consider Before Getting Breast Implants', publisher: 'US Food and Drug Administration', url: 'https://www.fda.gov/medical-devices/breast-implants/things-consider-getting-breast-implants' },
  { id: 'cdc-yb', label: 'Yellow Book: Medical Tourism', publisher: 'US Centers for Disease Control and Prevention', url: 'https://www.cdc.gov/yellow-book/hcp/health-care-abroad/medical-tourism.html' },
  { id: 'cdc-2026', label: 'CDC Highlights Adverse Outcomes Linked to Travel-Related Cosmetic Procedures (June 2, 2026)', publisher: 'US Centers for Disease Control and Prevention', url: 'https://www.cdc.gov/media/releases/2026/cdc-highlights-adverse-outcomes-linked-to-travel-related-cosmetic-procedures.html' },
  { id: 'embassy-advisory', label: 'Travel Advisory: Colombia, March 2026', publisher: 'US Embassy in Colombia', url: 'https://co.usembassy.gov/travel-advisory-colombia-march-2026/' },
  { id: 'embassy-atlantico', label: 'Security Alert: Do Not Travel: Malambo, Baranoa and other towns, Departamento de Atlántico (June 16, 2026)', publisher: 'US Embassy in Colombia', url: 'https://co.usembassy.gov/security-alert-do-not-travel-malambo-baranoa-and-other-towns-departmento-de-atlantico-june-16-2026/' },
  { id: 'cali-reps', label: 'En Cali es prioridad la calidad en la prestación de servicios de salud (how to consult REPS)', publisher: 'Alcaldía de Santiago de Cali', url: 'https://www.cali.gov.co/publicaciones/176378/en-cali-es-prioridad-la-calidad-en-la-prestacion-de-servicios-de-salud/' },
  { id: 'minsalud-rethus', label: 'Registro Único Nacional del Talento Humano en Salud (ReTHUS)', publisher: 'Ministerio de Salud y Protección Social', url: 'https://www.minsalud.gov.co/salud/PO/paginas/registro-unico-nacional-del-talento-humano-en-salud-rethus.aspx' },
  { id: 'sccp', label: 'Buscar Cirujano (member directory)', publisher: 'Sociedad Colombiana de Cirugía Plástica, Estética y Reconstructiva (SCCP)', url: 'https://cirugiaplastica.org.co/buscar-cirujano/' },
  { id: 'invima', label: 'Alerta sanitaria 280-2026 (how to check a device’s registro sanitario)', publisher: 'INVIMA', url: 'https://www.invima.gov.co/alertas-sanitarias/sistema-de-implante-de-cadera-e-instrumental-stryker-sistema-para-la-artroplastia-parcial-yo-total-de-cadera-con-su-inst-280-2026' },
  { id: 'mccrossan', label: 'McCrossan S, Martin S, Hill C. Medical Tourism in Aesthetic Breast Surgery: A Systematic Review. Aesthetic Plast Surg. 2021;45(4):1895-1909', publisher: 'Aesthetic Plastic Surgery (PubMed 33876284)', url: 'https://pubmed.ncbi.nlm.nih.gov/33876284/' },
  { id: 'premiumcare', label: 'Premium Care Plastic Surgery, Cartagena (home page)', publisher: 'Premium Care Plastic Surgery', url: 'https://www.premiumcareplasticsurgery.com/' },
  { id: 'reps-open', label: 'Registro Especial de Prestadores y Sedes de Servicios de Salud (open-data extract of REPS; data last updated 17 April 2026)', publisher: 'Ministerio de Salud y Protección Social, via datos.gov.co', url: 'https://www.datos.gov.co/d/c36g-9fc2' },
];

// One row per published price. COP is shown only where the clinic gives COP.
// The headline range uses only the regular prices (the first three rows);
// starting prices and the reference range are shown beside it, labelled.
const PRICE_ROWS = [
  {
    variant: 'Breast augmentation with Mentor MemoryGel Xtra implants',
    clinic: 'Dr. Daniela Correa (Medellín and Rionegro)',
    colombia: 'US$3,800 to US$5,500 (no COP price given)',
    note: 'Her range for a standard primary augmentation. Part of the headline range.',
    us: 'US$4,875 average (ASPS)',
    source: 'correa-en',
  },
  {
    variant: 'Breast augmentation with Motiva Ergonomix+ implants',
    clinic: 'Dr. Daniela Correa (Medellín and Rionegro)',
    colombia: 'US$4,500 to US$6,500 (no COP price given)',
    note: 'Listed as her premium augmentation. Part of the headline range.',
    us: 'US$4,875 average (ASPS)',
    source: 'correa-en',
  },
  {
    variant: 'Breast augmentation with implants',
    clinic: 'Dr. David Delgado (Medellín)',
    colombia: 'About US$5,000 (no COP price given)',
    note: 'Stated as an approximate price. Part of the headline range.',
    us: 'US$4,875 average (ASPS)',
    source: 'delgado',
  },
  {
    variant: 'Breast augmentation with implants',
    clinic: 'ALMO Clinic (Bogotá)',
    colombia: 'From COP 13,000,000 (US$3,712)',
    note: 'A starting price, so not part of the headline range. The clinic converts at COP 4,000 per dollar and shows about US$3,250.',
    us: 'US$4,875 average (ASPS)',
    source: 'almo',
  },
  {
    variant: 'Breast augmentation (mamoplastia de aumento)',
    clinic: 'Dr. Daniela Correa (Medellín and Rionegro)',
    colombia: 'From US$3,000 (no COP price given)',
    note: 'A starting price on her undated Spanish-language page, which the page says is confirmed after an assessment. Not part of the headline range; her English page starts at US$3,800.',
    us: 'US$4,875 average (ASPS)',
    source: 'correa-es',
  },
  {
    variant: 'Breast augmentation with implants: reference range for Colombia',
    clinic: 'Health and Beauty Clinic (Medellín and Cartagena; the range is not tied to one city)',
    colombia: 'COP 11,000,000 to 17,000,000 (US$3,141 to US$4,854)',
    note: 'A clinic’s estimate for the market, not its own fee: the page calls its ranges references for 2026, with the low end for simple cases with recently qualified surgeons and the high end for complex cases with very experienced surgeons at premium clinics. Its own dollar figures are US$2,700 to US$4,200. Not part of the headline range.',
    us: 'US$4,875 average (ASPS)',
    source: 'hb',
  },
  {
    variant: 'Augmentation plus breast lift',
    clinic: 'Dr. Daniela Correa (Medellín and Rionegro)',
    colombia: 'US$5,800 to US$8,500 (no COP price given)',
    note: 'Not part of the headline range.',
    us: 'No ASPS figure for this combination was read',
    source: 'correa-en',
  },
  {
    variant: 'Revision or implant exchange',
    clinic: 'Dr. Daniela Correa (Medellín and Rionegro)',
    colombia: 'US$4,200 to US$6,000 (no COP price given)',
    note: 'Not part of the headline range.',
    us: 'No ASPS figure for revision was read',
    source: 'correa-en',
  },
];

const FAQ_ITEMS = [
  {
    question: 'How much does breast augmentation with implants cost in Colombia?',
    answer:
      'Two Medellín plastic surgeons publish a price for a primary breast augmentation with implants of about US$3,800 to US$6,500 (read 15 December 2026). Dr. Daniela Correa lists US$3,800 to US$5,500 with Mentor implants and US$4,500 to US$6,500 with Motiva implants, and Dr. David Delgado gives about US$5,000. That range rests on these two providers only. Two pages give starting prices instead: ALMO Clinic in Bogotá from COP 13 million (US$3,712), and Dr. Correa’s Spanish-language page from US$3,000. Health and Beauty Clinic publishes a reference range for Colombia of COP 11 million to 17 million (US$3,141 to US$4,854), which it does not present as its own fee. Peso prices are converted at COP 3,502.50 per dollar, the official rate for 15 December 2026. Each clinic sets the final quote or surgical plan at a consultation.',
  },
  {
    question: 'Is it cheaper than in the United States?',
    answer:
      'Not always, and the two numbers measure different things. The American Society of Plastic Surgeons gives an average cost of US$4,875 for breast augmentation with implants in the US, and says that figure is only part of the total price: it does not include anesthesia, operating room facilities or other related expenses. The two Medellín surgeons’ prices run from US$1,075 below that average (US$3,800) to US$1,625 above it (US$6,500). A full US bill adds anesthesia and the facility to the ASPS figure; a Colombian trip adds flights, lodging and time off work.',
  },
  {
    question: 'Are the implants included in the Colombian price?',
    answer:
      'It depends on the clinic, and not every page says. Health and Beauty Clinic labels its reference range "with implants" and lists implants among the supplies its full quote includes. ALMO Clinic says its written quote should list the implants. Dr. Daniela Correa prices by implant brand and says the final price depends on implant brand, size, placement, hospital and anesthesia time. Dr. David Delgado’s page does not say what its price includes. Ask for a written, itemized quote that names the implant maker and model.',
  },
  {
    question: 'How long do I need to stay in Colombia?',
    answer:
      'Dr. Daniela Correa’s page plans 10 days in total for a breast augmentation on its own, with medical clearance to fly at day 7 to 10, and 12 to 14 days for combined operations. Dr. David Delgado’s page gives a recovery of 7 to 12 days. The CDC advises medical tourists not to fly for 10 days after chest or abdominal surgery. Ask your surgeon for a written date before you book a return flight.',
  },
  {
    question: 'How do I check a clinic and a surgeon in Colombia?',
    answer:
      'Use three public registers. REPS, the Ministry of Health register of health providers, shows whether a provider and its sites are registered and which services they are authorised for. ReTHUS, the national register of health workers, shows whether a professional has met the requirements to practise. The SCCP directory lists members of the Colombian plastic surgery society by city. For the implant itself, ask for its INVIMA registro sanitario and check it at invima.gov.co/consulte.',
  },
  {
    question: 'Are the implants used in Colombia approved by the FDA?',
    answer:
      'Check the exact model. The FDA’s list of approved breast implants includes Mentor MemoryGel, Motiva SmoothSilk Round and Round Ergonomix, and Allergan Natrelle silicone implants. Mentor MemoryGel Xtra is not named on that list, but the FDA’s premarket approval database lists it under the MemoryGel approval (P030053). The name "Motiva Ergonomix+", used on a Colombian surgeon’s page, appears on neither. Ask the clinic for the maker, model and catalogue number and compare them with the FDA’s records.',
  },
  {
    question: 'What are the main risks?',
    answer:
      'The FDA says breast implants are not lifetime devices and that the longer you have them, the more likely complications become. It lists capsular contracture, rupture, infection, pain, asymmetry and changes in nipple or breast sensation among complications seen in at least 1 percent of patients, and it describes breast implant-associated anaplastic large cell lymphoma (BIA-ALCL). A 2021 review of 24 published studies covering 171 patients who had aesthetic breast surgery abroad recorded wound infection in 39% of them and implant removal in 39% of implant-augmentation patients; the review says most of this literature is retrospective case series with no comparison group, so these are not rates for everyone who travels. Talk to your own doctor before you decide.',
  },
];

function SourceRef({ id }: { id: string }) {
  const n = SOURCES.findIndex((s) => s.id === id) + 1;
  return (
    <a href={`#source-${id}`} className="text-xs text-blue-600 hover:underline align-super">
      [{n}]
    </a>
  );
}

export default function BreastAugmentationColombiaCost() {
  const articleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'Breast augmentation with implants: what it costs in Colombia',
    description: DESCRIPTION,
    author: { '@type': 'Organization', name: 'VitalityScout', url: 'https://vitalityscout.com' },
    publisher: { '@type': 'Organization', name: 'VitalityScout', url: 'https://vitalityscout.com' },
    datePublished: READ_ON,
    dateModified: READ_ON,
    mainEntityOfPage: PAGE_URL,
    inLanguage: 'en-US',
    about: { '@type': 'MedicalProcedure', name: 'Breast augmentation with implants' },
    citation: SOURCES.map((s) => ({ '@type': 'CreativeWork', name: `${s.publisher}: ${s.label}`, url: s.url })),
  };

  const faqJsonLd = { ...buildFAQSchema(FAQ_ITEMS), '@id': `${PAGE_URL}#faq`, url: PAGE_URL };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://vitalityscout.com' },
      { '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://vitalityscout.com/guides' },
      { '@type': 'ListItem', position: 3, name: 'Breast Augmentation Cost in Colombia', item: PAGE_URL },
    ],
  };

  return (
    <>
      <Navigation />
      <SidebarShell>
        <main className="min-h-screen bg-white">
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }} />
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />

          {/* Breadcrumb */}
          <div className="bg-gray-50 border-b border-gray-200">
            <div className="mx-auto max-w-4xl px-4 py-3">
              <nav aria-label="Breadcrumb" className="text-sm text-gray-600">
                <Link href="/" className="hover:text-blue-600">Home</Link>
                <span className="mx-2">→</span>
                <Link href="/guides" className="hover:text-blue-600">Guides</Link>
                <span className="mx-2">→</span>
                <span className="text-gray-900">Breast Augmentation Cost in Colombia</span>
              </nav>
            </div>
          </div>
          <JourneyRail currentPath={PAGE_PATH} destinationSlug="colombia" />

          {/* Hero and short answer */}
          <section className="bg-gradient-to-b from-emerald-50 to-white px-4 py-12">
            <div className="mx-auto max-w-4xl">
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-700">Cost Guide</span>
              <h1 className="mt-4 text-4xl font-bold text-gray-900 mb-4">
                Breast Augmentation With Implants: What It Costs in Colombia
              </h1>
              <p className="text-xl text-gray-600 mb-6">
                The prices Colombian clinics publish, what they cover, the stay they ask for, and the
                public registers you can use to check a clinic, a surgeon and an implant.
              </p>

              <div className="rounded-lg border-l-4 border-emerald-600 bg-emerald-50 p-5">
                <h2 className="text-lg font-bold text-emerald-900 mb-2">The short answer</h2>
                <p className="aeo-answer text-base text-gray-800 mb-3">
                  Two Medellín plastic surgeons publish a price for a primary breast augmentation with
                  implants of about <strong>US$3,800 to US$6,500</strong>, read on{' '}
                  <strong>15 December 2026</strong>: Dr. Daniela Correa (US$3,800 to US$6,500, by implant
                  brand) and Dr. David Delgado (about US$5,000). This range rests on{' '}
                  <strong>those two providers&apos; prices only</strong>. ALMO Clinic in Bogotá gives a
                  starting price of COP 13 million (US$3,712), and Dr. Correa&apos;s Spanish-language page a
                  starting price of US$3,000. Peso prices are converted at COP 3,502.50 per dollar, the
                  official rate for that day.
                </p>
                <p className="text-sm text-gray-700 mb-0">
                  What the price covers differs by clinic, and each clinic sets the final quote or surgical
                  plan at a consultation. For comparison, the American Society of Plastic Surgeons gives an
                  average US cost of <strong>US$4,875</strong>, which it says leaves out anesthesia and
                  operating room facilities. This is information, not medical advice.
                </p>
              </div>

              <p className="mt-4 text-sm text-gray-500">Prices read 15 December 2026. Last updated: 15 December 2026.</p>
            </div>
          </section>

          <article className="mx-auto max-w-4xl px-4 pb-12">
            <GuideQuoteOffer position="top" />

            {/* Price table */}
            <section className="mt-4">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">Prices Colombian clinics publish</h2>
              <p className="text-gray-700 mb-4">
                Each row is a price a clinic or surgeon publishes on its own website. They are listed, not
                ranked. Only the first three rows, from two surgeons, make up the headline range; the
                starting prices and Health and Beauty Clinic&apos;s reference range are shown with their
                labels. We tried to look these four providers up in REPS and ReTHUS on 15 December 2026, but
                neither register opened for us (see the steps further down), so this page says nothing about
                their registration. Run those checks yourself before you pay a deposit.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-gray-50">
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Procedure</th>
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Clinic and city</th>
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Colombia price</th>
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">US comparison</th>
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PRICE_ROWS.map((r, i) => {
                      const src = SOURCES.find((s) => s.id === r.source)!;
                      return (
                        <tr key={`${r.variant}-${r.clinic}`} className={i % 2 === 1 ? 'bg-gray-50' : ''}>
                          <td className="border border-gray-200 px-3 py-2 font-medium text-gray-900">{r.variant}</td>
                          <td className="border border-gray-200 px-3 py-2 text-gray-700">{r.clinic}</td>
                          <td className="border border-gray-200 px-3 py-2 text-gray-900">
                            <span className="font-semibold">{r.colombia}</span>
                            <span className="block text-xs text-gray-600 mt-1">{r.note}</span>
                          </td>
                          <td className="border border-gray-200 px-3 py-2 text-gray-700">{r.us}</td>
                          <td className="border border-gray-200 px-3 py-2">
                            <a href={src.url} target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">
                              {src.publisher}
                            </a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-600 mt-3">
                Peso prices converted at COP 3,502.50 per US$1, the TRM certified by Colombia&apos;s
                Superintendencia Financiera for 15 December 2026 <SourceRef id="trm" />. The US figure is
                the average cost of breast augmentation with implants published by the American Society of
                Plastic Surgeons, which says it does not include anesthesia, operating room facilities or
                other related expenses <SourceRef id="asps" />; ASPS gives it as its latest statistics and
                does not date it on that page. Prices change; confirm the current price and what it covers with the clinic in writing.
              </p>
              <p className="text-gray-700 mt-4">
                <strong>Cities.</strong> We found clinic-published prices for Bogotá and Medellín. Health and
                Beauty Clinic lists sites in Medellín and Cartagena <SourceRef id="hb-home" />, but its range
                is not tied to either. We found no clinic-published breast augmentation price for Cali or
                Barranquilla, so this page gives none.
              </p>
            </section>

            {/* Inclusions */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">What the price includes, what it leaves out, and what changes it</h2>
              <h3 className="text-xl font-semibold text-gray-900 mt-6 mb-3">What each clinic says</h3>
              <ul className="list-disc pl-6 space-y-3 text-gray-700">
                <li>
                  <strong>Health and Beauty Clinic</strong> says its full quote covers the surgeon and team,
                  the anesthesiologist, the operating room, an overnight hospital stay when the procedure
                  needs one, specific supplies such as implants, a compression garment, check-ups and the
                  first medicines. It says pre-operative tests, lymphatic drainage,
                  extra compression stockings, add-on operations or touch-ups, and transport, lodging and food
                  are usually quoted separately <SourceRef id="hb" />.
                </li>
                <li>
                  <strong>ALMO Clinic</strong> says what a quote covers is confirmed in writing at the
                  consultation, and that the written quote should list the surgeon, anesthesiologist,
                  operating room, implants, garment and check-ups <SourceRef id="almo" />.
                </li>
                <li>
                  <strong>Dr. Daniela Correa</strong> says the final price depends on implant brand, size,
                  placement, hospital and anesthesia time, that a compression bra is included, and that a
                  personalized quote follows a virtual consultation. Her English page does not say whether
                  the listed ranges include the implants or the hospital <SourceRef id="correa-en" />. Her
                  Spanish-language page says its starting prices are confirmed after an assessment
                  <SourceRef id="correa-es" />.
                </li>
                <li>
                  <strong>Dr. David Delgado</strong> gives the price and says the surgical plan is set at the
                  assessment. His page does not say what the price includes <SourceRef id="delgado" />.
                </li>
              </ul>
              <h3 className="text-xl font-semibold text-gray-900 mt-6 mb-3">What changes the price</h3>
              <ul className="list-disc pl-6 space-y-3 text-gray-700">
                <li>
                  <strong>The implant.</strong> Dr. Correa prices Motiva Ergonomix+ implants above Mentor
                  MemoryGel Xtra (US$4,500 to US$6,500 against US$3,800 to US$5,500)
                  <SourceRef id="correa-en" />. Health and Beauty Clinic names Mentor, Motiva and Natrelle as
                  examples of premium implants that raise the price <SourceRef id="hb" />.
                </li>
                <li>
                  <strong>Adding a lift.</strong> Augmentation with a lift is US$5,800 to US$8,500 at
                  Dr. Correa&apos;s practice <SourceRef id="correa-en" />.
                </li>
                <li>
                  <strong>Revision.</strong> Replacing implants is US$4,200 to US$6,000 there
                  <SourceRef id="correa-en" />.
                </li>
                <li>
                  <strong>The exchange rate.</strong> ALMO Clinic notes that the dollar rate on the day you
                  pay will differ from the rate it used <SourceRef id="almo" />.
                </li>
              </ul>
              <h3 className="text-xl font-semibold text-gray-900 mt-6 mb-3">What the US figure leaves out</h3>
              <p className="text-gray-700">
                ASPS says its US$4,875 average is only part of the total and does not include anesthesia,
                operating room facilities or other related expenses. Beside the surgeon&apos;s fee, it lists
                anesthesia fees, hospital or surgical facility costs, medical tests, post-surgery garments
                and prescriptions among the costs a breast augmentation may include. The page does not say
                whether the US$4,875 covers the implants <SourceRef id="asps" />. So the two Medellín
                surgeons&apos; prices, from US$1,075 below the ASPS average (US$3,800) to US$1,625 above it
                (US$6,500), are not a like-for-like comparison with a full US bill.
              </p>
            </section>

            {/* The whole trip */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">The whole trip</h2>
              <ul className="list-disc pl-6 space-y-3 text-gray-700">
                <li>
                  <strong>Stay the clinics state.</strong> Dr. Correa plans 10 days in total for a breast
                  augmentation on its own, with clearance to fly at day 7 to 10, and 12 to 14 days for
                  combined operations. She lists 1.5 to 2.5 hours of surgery under general anesthesia and an
                  overnight observation <SourceRef id="correa-en" />. Dr. Delgado lists 2 to 3 hours of
                  surgery under general anesthesia, an outpatient stay and a recovery of 7 to 12 days
                  <SourceRef id="delgado" />.
                </li>
                <li>
                  <strong>Flying home.</strong> The CDC says medical tourists should not fly for 10 days after
                  chest or abdominal surgery, and that they should get a complete set of medical records
                  before returning home <SourceRef id="cdc-yb" />.
                </li>
                <li>
                  <strong>Flights and lodging.</strong> We did not find a source we could cite for these.
                  Price a changeable return ticket and at least the clinic&apos;s stated stay in lodging near
                  the clinic, plus local transport, meals and a companion if you bring one.
                </li>
                <li>
                  <strong>Safety advice by city.</strong> The State Department rates Colombia Level 3,
                  Reconsider Travel. It advises against all travel to Valle del Cauca except Cali, and says US
                  government employees may travel to Cali with permission only <SourceRef id="embassy-advisory" />.
                  In June 2026 the US Embassy told Americans not to travel to several municipalities in the
                  department of Atlántico, including Puerto Colombia, Malambo and Galapa{' '}
                  <SourceRef id="embassy-atlantico" />.
                </li>
              </ul>
            </section>

            {/* Verification */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">How to check a clinic, a surgeon and the implant</h2>
              <ol className="list-decimal pl-6 space-y-4 text-gray-700">
                <li>
                  <strong>The clinic, in REPS.</strong> The Ministry of Health register is at{' '}
                  <a href="http://prestadores.minsalud.gov.co/habilitacion" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">prestadores.minsalud.gov.co/habilitacion</a>.
                  We opened that address in a browser on 15 December 2026, from the United States, several
                  times over about 15 minutes: the page never answered (the connection timed out), so we
                  could not test the search. It may work from Colombia or at another time. Cali&apos;s city
                  government describes the steps: open the current REPS module and click &quot;Registro
                  Actual&quot;, then search by provider, by site, or by service, with its mode and level of
                  complexity. Check that the site where you will be operated on is listed with surgical
                  services, not only the consulting office <SourceRef id="cali-reps" />. The Ministry also
                  publishes an older extract of REPS as open data on datos.gov.co, which did open for us: it
                  lists providers and their sites, not their services, and its rows carry a REPS cut-off date
                  of 12 March 2026 <SourceRef id="reps-open" />.
                </li>
                <li>
                  <strong>The surgeon, in ReTHUS.</strong> ReTHUS is the national register of health workers
                  who meet the requirements of Ley 1164 de 2007; registration means a professional is
                  authorised to practise, and the register also records sanctions from ethics tribunals.
                  The Ministry&apos;s ReTHUS page links its public lookup (&quot;Consulta al ciudadano&quot;) at{' '}
                  <a href="http://web.sispro.gov.co/THS/Cliente/ConsultasPublicas/ConsultaPublicaDeTHxIdentificacion.aspx" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">web.sispro.gov.co</a>,
                  where you can check whether a health worker has met the requirements to practise
                  <SourceRef id="minsalud-rethus" />. We followed that link in a browser on 15 December 2026,
                  from the United States, and the lookup did not answer (the connection timed out), so we
                  could not test it. Ask the surgeon for the details you need to find their record.
                </li>
                <li>
                  <strong>Society membership, in the SCCP directory.</strong> The Colombian Society of Plastic,
                  Aesthetic and Reconstructive Surgery lists members on its{' '}
                  <a href="https://cirugiaplastica.org.co/buscar-cirujano/" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">Buscar Cirujano</a>{' '}
                  page. Choose the city, press Buscar, and look for the surgeon&apos;s name. Results show the
                  name and the cities where the surgeon practises <SourceRef id="sccp" />. Dr. Delgado&apos;s
                  page states SCCP membership and Dr. Correa&apos;s states SCCP certification <SourceRef id="delgado" />{' '}
                  <SourceRef id="correa-en" />; check the directory yourself.
                </li>
                <li>
                  <strong>The implant, with INVIMA.</strong> INVIMA, Colombia&apos;s medicines and device
                  regulator, tells the public to check a product&apos;s registro sanitario at{' '}
                  <a href="https://www.invima.gov.co/consulte" target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">invima.gov.co/consulte</a>{' '}
                  <SourceRef id="invima" />. Ask the clinic for the implant&apos;s maker, model and registro
                  sanitario number before surgery.
                </li>
                <li>
                  <strong>The implant, against the FDA&apos;s records.</strong> Compare the model with the
                  FDA&apos;s list of approved breast implants (table below) <SourceRef id="fda-labeling" />{' '}
                  and, if it is not named there, with the FDA&apos;s premarket approval database{' '}
                  <SourceRef id="fda-pma" />.
                </li>
              </ol>
            </section>

            {/* Implant brands and FDA */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">Implant brands the clinics name, and their FDA status</h2>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-gray-50">
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Named by</th>
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">Implant as named by the clinic</th>
                      <th className="border border-gray-200 px-3 py-2 text-left font-semibold text-gray-900">FDA records</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Dr. Daniela Correa; Health and Beauty Clinic (as &quot;Mentor&quot;)</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Mentor MemoryGel Xtra</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">The FDA list names Mentor MemoryGel (P030053), MemoryGel Enhance and MemoryShape, not &quot;MemoryGel Xtra&quot;. The FDA&apos;s premarket approval database lists MemoryGel Xtra under the MemoryGel approval, P030053.</td>
                    </tr>
                    <tr className="bg-gray-50">
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Dr. Daniela Correa; Health and Beauty Clinic (as &quot;Motiva&quot;)</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Motiva Ergonomix+</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Motiva SmoothSilk Round and Round Ergonomix (P230005) are listed. &quot;Ergonomix+&quot; does not appear by that name on the list or in the FDA&apos;s premarket approval records for Motiva.</td>
                    </tr>
                    <tr>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Health and Beauty Clinic</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Natrelle</td>
                      <td className="border border-gray-200 px-3 py-2 text-gray-700">Allergan Natrelle silicone gel-filled (P020056) and Natrelle 410 (P040046) are listed.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-600 mt-3">
                FDA, Labeling for Approved Breast Implants, content current as of 6 February 2025, read
                15 December 2026 <SourceRef id="fda-labeling" />; FDA premarket approval database, P030053
                supplement S056, decided 21 December 2020 <SourceRef id="fda-pma" />; openFDA records for
                P230005, five entries to 2 October 2026 <SourceRef id="fda-pma-motiva" />. Dr. Correa&apos;s page
                says she no longer uses Allergan/Natrelle <SourceRef id="correa-en" />. ALMO Clinic and
                Dr. Delgado name no brand.
              </p>
              <div className="bg-red-50 border-2 border-red-200 rounded-lg p-6 mt-6">
                <h3 className="text-lg font-bold text-red-900 mb-3">Important Regulatory Notice</h3>
                <p className="text-sm text-red-800">
                  The implant model &quot;Motiva Ergonomix+&quot;, named on a Colombian surgeon&apos;s page,
                  does not appear under that name on the US FDA&apos;s list of approved breast implants or in
                  its premarket approval records for Motiva. Ask the clinic for the exact maker and model and
                  check it against the FDA&apos;s records before surgery. This information is educational
                  only: consult your own physician and a qualified plastic surgeon before pursuing any
                  procedure.
                </p>
              </div>
            </section>

            {/* Risks */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">Risks and rules</h2>
              <h3 className="text-xl font-semibold text-gray-900 mt-6 mb-3">What the FDA says about implants</h3>
              <ul className="list-disc pl-6 space-y-3 text-gray-700">
                <li>
                  Breast implants are not lifetime devices, and the longer you have them, the greater the
                  chance of complications, some of which need another operation <SourceRef id="fda-risks" />.
                </li>
                <li>
                  Complications seen in at least 1 percent of patients include asymmetry, breast pain,
                  capsular contracture, malposition, infection, rupture, and changes in nipple or breast
                  sensation <SourceRef id="fda-risks" />.
                </li>
                <li>
                  Breast implant-associated anaplastic large cell lymphoma (BIA-ALCL) is a T-cell lymphoma
                  that can develop after breast implants. The FDA also lists systemic symptoms such as
                  fatigue, memory loss, rash and joint pain, and says they are poorly understood
                  <SourceRef id="fda-risks" />.
                </li>
                <li>
                  Silicone implants can rupture at any time after surgery. The FDA calls MRI the most effective
                  way to find a silent rupture and ultrasound an acceptable alternative for screening patients
                  without symptoms <SourceRef id="fda-risks" />.
                </li>
                <li>
                  In the US, implant labeling carries a boxed warning, and the surgeon and patient sign a
                  patient decision checklist before surgery <SourceRef id="fda-consider" />. Ask a clinic in
                  Colombia for the implant&apos;s patient labeling before you agree to surgery.
                </li>
              </ul>
              <h3 className="text-xl font-semibold text-gray-900 mt-6 mb-3">What studies and the CDC say about surgery abroad</h3>
              <ul className="list-disc pl-6 space-y-3 text-gray-700">
                <li>
                  A 2021 systematic review in <em>Aesthetic Plastic Surgery</em> pooled 24 published studies
                  covering 171 patients who had aesthetic breast surgery abroad. It recorded wound infection
                  in 39% of them, and 39% of implant-augmentation patients had their implants removed. The
                  review says most of this literature is retrospective case series with no comparison group,
                  so the figures are not the rate among everyone who travels <SourceRef id="mccrossan" />.
                </li>
                <li>
                  In June 2026 the CDC reported a review of reports from 2014 to 2024 on US residents with
                  complications after travel for cosmetic procedures: 21 reports involved about 145 patients
                  with adverse outcomes, four consultations involved deaths, and there were 12 cases of
                  suspected or confirmed nontuberculous mycobacteria infection. Breast augmentation was among
                  the procedures named. The CDC advises patients to understand the
                  risks and consult their own healthcare professionals before travelling
                  <SourceRef id="cdc-2026" />.
                </li>
                <li>
                  The CDC Yellow Book says medical tourists should talk with their primary healthcare
                  professional in the US well in advance of travel and bring home a complete set of medical
                  records. It also cites the American College of Surgeons&apos; advice to use internationally
                  accredited facilities and professionals certified in their specialties{' '}
                  <SourceRef id="cdc-yb" />.
                </li>
              </ul>
            </section>

            {/* Clinics this site lists */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">Clinics this site lists in Colombia</h2>
              <p className="text-gray-700">
                When we checked the Colombian hospitals and plastic surgery practices in our records, in
                November 2026, none had a breast augmentation price on its own site that we could read (a few
                sites could not be read or were not found), so none is named in the price table. We re-read Premium Care Plastic Surgery in Cartagena on 15 December 2026: it still asks
                visitors to request an all-inclusive quote and publishes no price <SourceRef id="premiumcare" />.
                The four providers in the table above are not in our records. See every documented provider,
                with its REPS and SCCP checks, in the{' '}
                <Link href="/destinations/colombia" className="text-blue-600 hover:underline font-medium">Colombia medical tourism guide</Link>.
              </p>
            </section>

            {/* FAQ */}
            <section className="mt-12" id="faq">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">Frequently asked questions</h2>
              <div className="space-y-4">
                {FAQ_ITEMS.map((item) => (
                  <div key={item.question} className="bg-gray-50 border border-gray-200 rounded-lg p-5">
                    <h3 className="text-lg font-semibold text-gray-900 mb-2">{item.question}</h3>
                    <p className="text-sm text-gray-700">{item.answer}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Related */}
            <section className="mt-12">
              <h2 className="text-2xl font-bold text-gray-900 mb-4">Related guides</h2>
              <ul className="list-disc pl-6 space-y-2 text-gray-700">
                <li>
                  <Link href="/guides/colombia-plastic-surgery-cost" className="text-blue-600 hover:underline">Colombia plastic surgery cost</Link>: other procedures in Colombia.
                </li>
                <li>
                  <Link href="/guides/breast-augmentation-cost-by-country" className="text-blue-600 hover:underline">Breast augmentation cost by country</Link>: Colombia against Mexico, Turkey and Thailand.
                </li>
                <li>
                  <Link href="/guides/plastic-surgery-abroad-cost-comparison" className="text-blue-600 hover:underline">Plastic surgery abroad cost comparison</Link>: six destinations side by side.
                </li>
                <li>
                  <Link href="/destinations/colombia" className="text-blue-600 hover:underline">Colombia medical tourism guide</Link>: clinics, the safety record and travel.
                </li>
              </ul>
            </section>

            {/* Sources */}
            <section className="mt-12 border-t border-gray-200 pt-8">
              <h2 className="text-xl font-bold text-gray-900 mb-4">Sources</h2>
              <ol className="list-decimal pl-6 space-y-2 text-sm text-gray-600">
                {SOURCES.map((s) => (
                  <li key={s.id} id={`source-${s.id}`}>
                    {s.publisher}:{' '}
                    <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-blue-600 hover:underline">{s.label}</a>.
                    {' '}Read {READ_ON}.
                  </li>
                ))}
              </ol>
            </section>

            <GuideQuoteOffer position="end" />
          </article>

          <div className="mx-auto max-w-5xl px-4 pb-8">
            <JourneyNext currentPath={PAGE_PATH} destinationSlug="colombia" />
          </div>
          <MedicalDisclaimer />
        </main>
      </SidebarShell>
      <Footer />
    </>
  );
}
