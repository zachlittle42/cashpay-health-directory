import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';
import MedicalDisclaimer from '@/components/MedicalDisclaimer';
import HormoneProgramAggregate from '@/components/HormoneProgramAggregate';
import PriceEstimateDisclaimer from '@/components/PriceEstimateDisclaimer';
import { getStatesWithClinics, allHormoneClinics } from '@/data/hormone-clinics-index';
import { getHormoneProgramStats, getHormoneProgramAsOf, formatPrice } from '@/lib/pricing';
import { buildFAQSchema } from '@/lib/jsonLd';
import { ServiceMapLink } from '@/components/find/MapLinks';

// National verified-pricing line, computed over the store (never hardcoded) and
// gated at n >= 3. Feeds the title, meta description, and the cost FAQ answer.
const hrtStats = getHormoneProgramStats();
const hrtMedianLabel =
  hrtStats.medsIncluded.n >= 3 ? formatPrice(hrtStats.medsIncluded.median) : null;

export const metadata: Metadata = {
  title: hrtMedianLabel
    ? { absolute: `Hormone Replacement Therapy Near You: ${hrtMedianLabel}/mo Median Cost` }
    : { absolute: 'Hormone Replacement Therapy Near You: HRT & TRT Clinic Costs' },
  alternates: { canonical: '/hormone-therapy' },
  description: hrtMedianLabel
    ? `Compare hormone replacement therapy clinics near you. VitalityScout verified a ${hrtMedianLabel}/mo median across HRT and TRT clinics that publish a price, by state.`
    : 'Compare hormone replacement therapy clinics near you. Find HRT and TRT providers by state plus national telehealth, and what each monthly price includes.',
};

// Cost + near-me FAQ — targets "hormone replacement therapy", "hrt for women",
// "trt clinic", "hormone therapy near me", and "testosterone therapy cost",
// phrased the way those queries are typed. Mirrors the sibling money pages
// (/trt, /guides/trt-cost) that already ship FAQPage schema, and feeds the
// AI-Overview / PAA capture surface. Every answer is drawn from content already
// published on this site; every price answer keeps the verify-with-provider hedge.
const FAQ_ITEMS = [
  {
    question: 'How much does hormone replacement therapy cost per month?',
    answer: hrtMedianLabel
      ? `Across the clinics that publish a monthly hormone-program price, VitalityScout verified a median of ${hrtMedianLabel}/mo. National telehealth HRT and TRT programs commonly run about $99–$249/mo, and local clinics often more. The spread reflects what is bundled: a membership-only fee bills the medication separately, while an all-in program folds the hormones, supplies, and visits into one number. Most clinics quote only after a consult, so confirm the current figure and what it includes before committing.`
      : 'National telehealth HRT and TRT programs commonly run about $99–$249/mo, and local clinics often more, depending on what is bundled. A membership-only fee bills the medication separately, while an all-in program folds the hormones, supplies, and visits into one number. Most clinics quote only after a consult, so confirm the current figure and what it includes before committing.',
  },
  {
    question: 'How much does testosterone therapy cost?',
    answer:
      'TRT (testosterone replacement, most common in men) and broader HRT (estrogen, progesterone, and testosterone optimization, common in perimenopause and menopause) overlap on price. Standard telehealth TRT commonly runs about $99–$249/mo; comprehensive HRT and bioidentical-pellet protocols can run higher because more hormones and in-office procedures are involved. Labs are frequently an added cost either way, and a low membership fee that excludes medication can cost more all-in than a mid-priced all-inclusive program. See our verified TRT cost breakdown for the per-clinic table.',
  },
  {
    question: 'How do I find hormone replacement therapy near me?',
    answer:
      'Browse the local clinics by state below to find in-person HRT and TRT providers near you, or compare national telehealth clinics that run at-home labs and ship medication to your door. In-person clinics make sense for pellet insertion, physical exams, and complex optimization; telehealth is usually the lower-friction, lower-cost path for standard testosterone or hormone replacement.',
  },
  {
    question: 'What is HRT for women, and what does it cost?',
    answer:
      'For women in perimenopause and menopause, hormone replacement therapy usually means estradiol plus micronized progesterone, prescribed to manage symptoms such as hot flashes and sleep disruption. Per ACOG and The Menopause Society, the distinction that matters most is FDA-approved versus compounded: many FDA-approved products are already bioidentical, while custom compounded bioidentical therapy is not FDA-regulated for quality or dosing. FDA-approved options such as generic estradiol and micronized progesterone commonly run roughly $15–$75/mo cash and are often covered by insurance; compounded therapy and pellets are typically cash-pay and higher, often several hundred dollars per pellet insertion. These are typical ranges that vary by pharmacy, dose, and clinic. Which therapy is appropriate is a clinical decision for a licensed clinician.',
  },
  {
    question: 'How do I choose a TRT clinic?',
    answer:
      'Judge a TRT clinic on monitoring and on what the price includes, not on the headline number. Ask whether baseline and follow-up bloodwork are included, who the prescribing clinician is and whether they are licensed in your state, whether the medication and injection supplies are in the monthly fee, and how side effects such as elevated hematocrit or estradiol are managed. Per the American Urological Association and Endocrine Society guidelines, testosterone therapy is for men with symptoms plus consistently low levels confirmed on two separate morning blood tests, with the AUA using a total testosterone threshold of 300 ng/dL. A clinic that will prescribe without confirmatory labs is a flag. This page is information, not medical advice.',
  },
  {
    question: 'Is telehealth or a local HRT clinic better?',
    answer:
      'Telehealth is usually cheaper and more convenient for standard hormone replacement: home labs, video visits, and medication shipped to you. A local clinic is worth it when you want pellets, peptides, in-person exams, or more personalized care for perimenopause and menopause. Many people start with telehealth and add a local clinic only if they need hands-on procedures. This page is information, not medical advice.',
  },
];

// Services explained
const hormoneServices = [
  {
    name: 'TRT (Testosterone Replacement)',
    icon: '💪',
    description: 'Testosterone replacement therapy for men with low T. Typically delivered via injections, gels, or pellets.',
    candidates: 'Men with symptoms of low testosterone and confirmed low levels via blood test.',
    priceRange: '$150-500/month',
  },
  {
    name: 'HRT (Hormone Replacement)',
    icon: '⚡',
    description: 'Broader hormone optimization including estrogen, progesterone, and testosterone for both men and women.',
    candidates: 'Women in perimenopause/menopause, men wanting comprehensive optimization.',
    priceRange: '$200-600/month',
  },
  {
    name: 'Bioidentical Hormones',
    icon: '🧬',
    description: 'Hormones chemically identical to those your body produces. Often delivered via pellets or creams.',
    candidates: 'Those preferring "natural" hormone replacement.',
    priceRange: '$300-700/insertion or month',
  },
  {
    name: 'Thyroid Optimization',
    icon: '🦋',
    description: 'Optimizing T3, T4, and TSH levels beyond standard "normal" ranges.',
    candidates: 'Those with fatigue, weight gain, or brain fog despite "normal" thyroid tests.',
    priceRange: '$100-300/month',
  },
  {
    name: 'Peptide Therapy',
    icon: '💉',
    description: 'Peptides like BPC-157, Sermorelin, and others for recovery, anti-aging, and optimization.',
    candidates: 'Those wanting advanced optimization beyond basic hormone replacement.',
    priceRange: '$200-500/month',
  },
];

export default function HormoneTherapyHub() {
  const states = getStatesWithClinics();
  const totalClinics = allHormoneClinics.length;
  const mensClinics = allHormoneClinics.filter(c => c.menOnly).length;
  const womensClinics = allHormoneClinics.filter(c => c.womenOnly).length;

  // National verified-pricing line (standard monthly TRT/HRT program prices,
  // computed over the whole store — never hardcoded). Renders only at n >= 3.
  const nationalStats = getHormoneProgramStats();
  const nationalAsOf = getHormoneProgramAsOf();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'MedicalWebPage',
    name: 'Hormone Therapy Clinics Directory',
    description: 'Find TRT and HRT clinics across the United States. Compare telehealth and local options.',
    author: { '@type': 'Organization', name: 'VitalityScout' },
    dateModified: '2026-08-03',
  };
  const faqSchema = buildFAQSchema(FAQ_ITEMS);

  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />

      {/* Hero */}
      <section className="bg-gradient-to-b from-purple-50 to-white px-4 py-16">
        <div className="mx-auto max-w-4xl text-center">
          <span className="text-5xl mb-4 block">💪</span>
          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            Hormone Replacement Therapy (HRT) &amp; TRT Clinics Near You
          </h1>
          <p className="text-xl text-gray-600 mb-6">
            Testosterone therapy for men, HRT for women in perimenopause and menopause, and comprehensive
            hormone optimization. Compare local clinics by state or national telehealth.
            {hrtMedianLabel
              ? ` VitalityScout verified a ${hrtMedianLabel}/mo median across the clinics that publish a monthly program price. Most publish none.`
              : ' Most clinics publish no price at all and quote only after a consult.'}
          </p>
          <div className="flex flex-wrap justify-center gap-4 text-sm">
            <span className="bg-purple-100 text-purple-800 px-4 py-2 rounded-full font-medium">
              {totalClinics}+ Local Clinics
            </span>
            <span className="bg-blue-100 text-blue-800 px-4 py-2 rounded-full font-medium">
              {states.length} States Covered
            </span>
            <span className="bg-green-100 text-green-800 px-4 py-2 rounded-full font-medium">
              Telehealth Available
            </span>
          </div>
          <ServiceMapLink service="hormone" />
        </div>
      </section>

      {/* National verified-pricing line — computed, gated at n >= 3 */}
      {nationalStats.medsIncluded.n >= 3 && (
        <section className="mx-auto max-w-4xl px-4 pt-8">
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-5 space-y-2">
            <HormoneProgramAggregate stats={nationalStats} asOf={nationalAsOf} placeLabel="the US" />
            <p className="text-sm text-gray-600">
              A national baseline from clinics that publish a monthly program price. Most clinics
              gate the number behind a consult — see the{' '}
              <Link href="/guides/trt-cost" className="text-purple-700 hover:underline">
                verified TRT cost breakdown
              </Link>{' '}
              for the per-clinic table.
            </p>
            <PriceEstimateDisclaimer />
          </div>
        </section>
      )}

      {/* Quick Navigation */}
      <section className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-wrap gap-3 justify-center">
          <a href="#local-clinics" className="px-4 py-2 rounded-lg border-2 border-gray-200 hover:border-purple-400 text-sm font-medium">
            Local Clinics by State
          </a>
          <a href="#services" className="px-4 py-2 rounded-lg border-2 border-gray-200 hover:border-purple-400 text-sm font-medium">
            Services Explained
          </a>
          <a href="#comparison" className="px-4 py-2 rounded-lg border-2 border-gray-200 hover:border-purple-400 text-sm font-medium">
            Telehealth vs Local
          </a>
        </div>
      </section>

      {/* Telehealth vs Local Comparison */}
      <section id="comparison" className="mx-auto max-w-6xl px-4 py-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-6 text-center">Telehealth vs Local Clinic</h2>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="bg-blue-50 rounded-lg p-6 border-2 border-blue-200">
            <h3 className="text-xl font-bold text-blue-900 mb-4 flex items-center gap-2">
              <span>📱</span> Telehealth TRT/HRT
            </h3>
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <span className="text-green-600">✓</span>
                <span><strong>Convenience:</strong> Consults from home, meds shipped to door</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-green-600">✓</span>
                <span><strong>Often cheaper:</strong> $150-300/month typical</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-green-600">✓</span>
                <span><strong>Good for:</strong> Standard TRT, basic hormone replacement</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-red-500">✗</span>
                <span><strong>Limitations:</strong> No physical exams, some state restrictions</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-red-500">✗</span>
                <span><strong>May not offer:</strong> Pellets, advanced protocols, in-person labs</span>
              </div>
            </div>
            <Link href="#telehealth" className="mt-4 inline-block text-sm font-medium text-blue-700 hover:text-blue-800">
              View Telehealth Options →
            </Link>
          </div>

          <div className="bg-green-50 rounded-lg p-6 border-2 border-green-200">
            <h3 className="text-xl font-bold text-green-900 mb-4 flex items-center gap-2">
              <span>🏥</span> Local In-Person Clinic
            </h3>
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <span className="text-green-600">✓</span>
                <span><strong>Hands-on care:</strong> Physical exams, in-office procedures</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-green-600">✓</span>
                <span><strong>Advanced options:</strong> Pellets, peptides, HGH protocols</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-green-600">✓</span>
                <span><strong>Relationship:</strong> Same provider, face-to-face accountability</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-red-500">✗</span>
                <span><strong>Higher cost:</strong> $200-600/month typical</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-red-500">✗</span>
                <span><strong>Requires:</strong> Office visits, travel time</span>
              </div>
            </div>
            <Link href="#local-clinics" className="mt-4 inline-block text-sm font-medium text-green-700 hover:text-green-800">
              Find Local Clinics →
            </Link>
          </div>
        </div>
      </section>

      {/* Prefer online? Cross-link to the national TRT telehealth hub.
          The provider comparison lives on /trt — this geo directory stays
          focused on in-person clinics by state. */}
      <section className="mx-auto max-w-6xl px-4 py-8">
        <div className="rounded-lg bg-blue-50 border border-blue-200 p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-blue-900 mb-1">Prefer online treatment?</h2>
            <p className="text-sm text-blue-800">
              Compare national TRT telehealth providers — at-home labs and medications shipped to your door.
            </p>
          </div>
          <Link
            href="/trt"
            className="inline-block whitespace-nowrap px-5 py-2.5 rounded-lg bg-blue-600 text-white font-medium text-sm hover:bg-blue-700"
          >
            Compare national TRT telehealth providers →
          </Link>
        </div>
      </section>

      {/* Local Clinics by State */}
      <section id="local-clinics" className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Local Clinics by State</h2>
        <p className="text-gray-600 mb-8">
          Find in-person hormone therapy clinics near you. Click a state to view all clinics and cities.
        </p>

        <div className="grid gap-4 md:grid-cols-3">
          {states.map((state) => (
            <Link
              key={state.stateSlug}
              href={`/hormone-therapy/${state.stateSlug}`}
              className="block rounded-lg border-2 border-gray-200 p-6 hover:border-purple-400 hover:shadow-lg transition-all"
            >
              <div className="flex justify-between items-start mb-3">
                <h3 className="text-xl font-bold text-gray-900">{state.state}</h3>
                <span className="text-sm font-semibold bg-purple-100 text-purple-800 px-2 py-1 rounded">
                  {state.count} clinics
                </span>
              </div>
              <p className="text-sm text-gray-600 mb-4">
                {state.cities.slice(0, 3).join(', ')}{state.cities.length > 3 ? `, +${state.cities.length - 3} more` : ''}
              </p>
              <span className="text-sm font-medium text-purple-600">
                View clinics →
              </span>
            </Link>
          ))}
        </div>

        <div className="mt-8 bg-amber-50 rounded-lg p-6 border border-amber-200">
          <h3 className="font-bold text-amber-900 mb-2">More States Coming Soon</h3>
          <p className="text-sm text-amber-800">
            We&apos;re expanding coverage to California, New York, and more. Currently featuring Texas, Florida, and Arizona
            with {totalClinics}+ verified hormone clinics. Check back for updates or use telehealth for nationwide access.
          </p>
        </div>
      </section>

      {/* Services Explained */}
      <section id="services" className="bg-purple-50 px-4 py-12">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Hormone Services Explained</h2>
          <p className="text-gray-600 mb-8">
            Understanding the different types of hormone therapy available.
          </p>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {hormoneServices.map((service) => (
              <div key={service.name} className="bg-white rounded-lg border border-gray-200 p-6">
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-3xl">{service.icon}</span>
                  <h3 className="font-bold text-gray-900">{service.name}</h3>
                </div>
                <p className="text-sm text-gray-600 mb-4">{service.description}</p>
                <div className="space-y-2 text-sm">
                  <div>
                    <span className="text-gray-500">Good candidates:</span>
                    <p className="text-gray-700">{service.candidates}</p>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-gray-100">
                    <span className="text-gray-500">Typical cost:</span>
                    <span className="font-semibold text-green-600">{service.priceRange}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Our Take */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Our Take: Telehealth vs Local</h2>
        <div className="prose prose-gray max-w-none">
          <p className="text-gray-700 mb-4">
            <strong>For straightforward TRT:</strong> Telehealth is often the best value. If you need standard testosterone
            replacement without complex protocols, services like Fountain TRT or Hone Health offer convenience and competitive
            pricing. You&apos;ll get labs (often at a Quest or Labcorp near you), video consultations, and medications shipped to your door.
          </p>
          <p className="text-gray-700 mb-4">
            <strong>For comprehensive optimization:</strong> Local clinics shine when you want advanced protocols - peptides,
            HGH, pellet therapy, or if you have complex health issues requiring hands-on care. The relationship with a local
            provider who knows your history has value, especially for women navigating perimenopause/menopause.
          </p>
          <p className="text-gray-700 mb-4">
            <strong>Men vs Women:</strong> Men have more telehealth options for TRT specifically. Women seeking HRT
            (especially bioidentical) often find better options at local clinics with providers experienced in female hormone
            optimization. That said, telehealth options for women are expanding.
          </p>
          <p className="text-gray-700">
            <strong>Our recommendation:</strong> Start with telehealth if you want convenience and cost savings. Move to a
            local clinic if you want pellets, peptides, or more personalized care. Many people use both - telehealth for
            basic TRT, local clinic for advanced treatments.
          </p>
        </div>
      </section>

      {/* Learn More Section */}
      <section className="bg-gray-50 px-4 py-12">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Learn More About Hormone Therapy</h2>
          <p className="text-gray-600 mb-8">
            Explore our guides to make an informed decision about hormone optimization.
          </p>

          <div className="grid gap-6 md:grid-cols-3">
            <Link href="/guides/trt-testosterone-therapy" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
              <span className="text-3xl mb-3 block">📖</span>
              <h3 className="font-bold text-gray-900 mb-2">Complete TRT Guide</h3>
              <p className="text-sm text-gray-600 mb-3">
                Everything you need to know about testosterone replacement - symptoms, treatment options, costs, and what to expect.
              </p>
              <span className="text-sm font-medium text-purple-600">Read guide →</span>
            </Link>

            <Link href="/guides/best-online-trt-clinics" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
              <span className="text-3xl mb-3 block">🏆</span>
              <h3 className="font-bold text-gray-900 mb-2">Best Online TRT Clinics</h3>
              <p className="text-sm text-gray-600 mb-3">
                Compare Fountain TRT, Marek Health, TRT Nation and other top telehealth providers.
              </p>
              <span className="text-sm font-medium text-purple-600">Read guide →</span>
            </Link>

            <Link href="/guides/peptide-therapy-guide" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
              <span className="text-3xl mb-3 block">💉</span>
              <h3 className="font-bold text-gray-900 mb-2">Peptide Therapy Guide</h3>
              <p className="text-sm text-gray-600 mb-3">
                BPC-157, Sermorelin, and other peptides often used alongside hormone replacement therapy.
              </p>
              <span className="text-sm font-medium text-purple-600">Read guide →</span>
            </Link>

            <Link href="/guides/bioidentical-vs-traditional-hrt" className="block bg-white rounded-lg border border-gray-200 p-6 hover:shadow-lg transition-shadow">
              <span className="text-3xl mb-3 block">⚖️</span>
              <h3 className="font-bold text-gray-900 mb-2">Bioidentical vs Traditional HRT</h3>
              <p className="text-sm text-gray-600 mb-3">
                Bioidentical vs synthetic hormones compared — safety evidence, FDA-approved vs compounded, and the real cash-pay cost difference.
              </p>
              <span className="text-sm font-medium text-purple-600">Read guide →</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Cost & testing guides — in-context cluster links, mirroring the
          /dexa-scans related-guides grid that earns this hub's sibling its CTR. */}
      <section id="guides" className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Hormone Therapy Cost &amp; Testing Guides</h2>
        <p className="text-gray-600 mb-8">
          What each protocol costs cash-pay, how to test before you commit, and how the options compare.
        </p>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            { slug: 'trt-cost', label: 'TRT Cost: Verified Per-Clinic Prices' },
            { slug: 'hormone-pellet-therapy-cost', label: 'Hormone Pellet Therapy Cost' },
            { slug: 'bioidentical-vs-traditional-hrt', label: 'Bioidentical vs Traditional HRT' },
            { slug: 'online-menopause-treatment', label: 'Online Menopause Treatment & HRT' },
            { slug: 'at-home-hormone-test', label: 'At-Home Hormone Test' },
            { slug: 'at-home-testosterone-test', label: 'At-Home Testosterone Test' },
            { slug: 'at-home-thyroid-test', label: 'At-Home Thyroid Test' },
            { slug: 'trt-testosterone-therapy', label: 'Complete TRT Guide' },
            { slug: 'best-online-trt-clinics', label: 'Best Online TRT Clinics' },
          ].map((guide) => (
            <Link
              key={guide.slug}
              href={`/guides/${guide.slug}`}
              className="block bg-white rounded-lg border border-gray-200 p-4 hover:border-purple-400 hover:shadow-lg transition-all"
            >
              <span className="text-sm font-medium text-purple-600">{guide.label} →</span>
            </Link>
          ))}
        </div>

        <h3 className="text-lg font-bold text-gray-900 mt-10 mb-2">If you are also on a GLP-1</h3>
        <p className="text-gray-600 mb-6">
          Many people arrive at hormone therapy from a weight-loss program. These guides cover the overlap:
          how much of GLP-1 weight loss comes from lean mass, and what the medications cost cash-pay.
        </p>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            { slug: 'glp1-and-muscle-loss', label: 'GLP-1 & Muscle Loss: Protecting Lean Mass' },
            { slug: 'glp1-weight-loss-complete-guide', label: 'GLP-1 Weight Loss: Complete Guide' },
            { slug: 'semaglutide-cost', label: 'Semaglutide Cost' },
          ].map((guide) => (
            <Link
              key={guide.slug}
              href={`/guides/${guide.slug}`}
              className="block bg-white rounded-lg border border-gray-200 p-4 hover:border-purple-400 hover:shadow-lg transition-all"
            >
              <span className="text-sm font-medium text-purple-600">{guide.label} →</span>
            </Link>
          ))}
        </div>
      </section>

      {/* FAQ — head-query phrasing (cost, near me, HRT for women, TRT clinic),
          mirrored byte-for-byte into FAQPage schema */}
      <section className="mx-auto max-w-4xl px-4 py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Hormone Replacement Therapy FAQ: Cost, Clinics &amp; What to Ask</h2>
        <div>
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="group border-b border-gray-200 py-5">
              <summary className="flex cursor-pointer items-start justify-between text-base font-semibold text-gray-900 hover:text-purple-600">
                <span className="pr-4">{item.question}</span>
                <span className="text-purple-600 transition-transform group-open:rotate-180">▼</span>
              </summary>
              <p className="mt-3 text-sm text-gray-700">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="bg-gradient-to-r from-purple-600 to-indigo-600 px-4 py-16">
        <div className="mx-auto max-w-4xl text-center">
          <h2 className="text-3xl font-bold text-white mb-4">
            Ready to Optimize Your Hormones?
          </h2>
          <p className="text-purple-100 mb-8 text-lg">
            Whether you choose telehealth convenience or local expertise, getting your hormones tested is the first step.
          </p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link
              href="/labs"
              className="inline-block rounded-lg bg-white px-6 py-3 font-medium text-purple-600 hover:bg-purple-50"
            >
              At-Home Lab Testing
            </Link>
            <Link
              href="/trt"
              className="inline-block rounded-lg border-2 border-white px-6 py-3 font-medium text-white hover:bg-white/10"
            >
              Compare TRT Telehealth
            </Link>
          </div>
        </div>
      </section>

      <MedicalDisclaimer />
      </SidebarShell>
      <Footer />
    </main>
  );
}
