import Link from 'next/link';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import type { Metadata } from 'next';

import { JourneyRail, JourneyNext } from '@/components/destinations/JourneyRail';
import GuideQuoteOffer from '@/components/quote/GuideQuoteOffer';
export const metadata: Metadata = {
  title: { absolute: 'Gastric Sleeve in Mexico: Safety Guide, Costs & What to Expect' },
  alternates: { canonical: 'https://vitalityscout.com/guides/gastric-sleeve-mexico-safety' },
  description: 'Is bariatric surgery in Tijuana safe? Complete guide to gastric sleeve in Mexico including safety data, choosing a surgeon, costs, and recovery.',
};

export default function GastricSleeveGuide() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: 'Gastric Sleeve in Mexico: Safety Guide, Costs & What to Expect',
    description: 'Complete safety guide to bariatric surgery in Mexico including complication data, surgeon selection, costs, and recovery expectations.',
    author: { '@type': 'Organization', name: 'VitalityScout' },
    publisher: { '@type': 'Organization', name: 'VitalityScout' },
    datePublished: '2024-12-01',
    dateModified: '2024-12-21',
    mainEntityOfPage: 'https://vitalityscout.com/guides/gastric-sleeve-mexico-safety',
    keywords: ['gastric sleeve Mexico', 'bariatric surgery Tijuana', 'weight loss surgery', 'medical tourism safety', 'Mexico Bariatric Center']
  };

  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <header className="border-b border-gray-200 px-4 py-4">
        <div className="mx-auto max-w-4xl">
          <Link href="/" className="text-sm text-blue-600 hover:underline">
            ← Back to directory
          </Link>
        </div>
      </header>

      <section className="bg-gradient-to-b from-purple-50 to-white px-4 py-12">
        <div className="mx-auto max-w-4xl">
          <div className="mb-4">
            <span className="rounded-full bg-purple-100 px-3 py-1 text-sm font-medium text-purple-700">
              Medical Tourism Guide
            </span>
          </div>
          <div className="mb-4"><JourneyRail currentPath="/guides/gastric-sleeve-mexico-safety" /></div>
          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            Gastric Sleeve in Mexico: Safety & Complete Guide
          </h1>
          <p className="text-xl text-gray-600">
            Honest answers about bariatric surgery safety in Tijuana, how to choose a qualified surgeon, and what to expect.
          </p>
          <p className="mt-4 text-sm text-gray-500">
            Last updated: December 2024 • 12 min read
          </p>
        </div>
      </section>

      <article className="mx-auto max-w-4xl px-4 py-12 prose prose-lg">
        <div className="bg-purple-50 border border-purple-200 rounded-lg p-6 mb-8">
          <h3 className="text-lg font-bold text-purple-900 mt-0 mb-2">Quick Takeaway</h3>
          <p className="mb-0 text-gray-700">
            Gastric sleeve in Mexico is safe when performed at certified facilities by experienced surgeons. Complication rates at top centers match or beat US averages. Tijuana offers 75% savings ($4,000-6,500 vs $15,000-25,000) with easy access from San Diego. The key is choosing JCI-accredited or Certified Centers of Excellence.
          </p>
        </div>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">The Honest Safety Picture</h2>
        <p>
          Let&apos;s address the elephant in the room: &quot;Is it safe to have major surgery in Mexico?&quot;
        </p>
        <p>
          A 2018 study of 500 bariatric surgeries performed in Mexico found:
        </p>
        <ul>
          <li>Early complications: 9.8%</li>
          <li>Late complications: 12.2%</li>
          <li>Mortality: 0% (zero deaths)</li>
          <li>Leak rate for gastric sleeve: 1.06%</li>
        </ul>
        <p>
          <strong>For context:</strong> US complication rates for gastric sleeve range from 10-17%, so these Mexican centers are performing at or above US standards. The difference is in the facility you choose.
        </p>

        <div className="bg-green-50 border border-green-200 rounded-lg p-6 my-6">
          <h4 className="text-green-900 mt-0 mb-2">Top Centers Are Legitimately Safe</h4>
          <p className="text-sm text-green-800 mb-0">
            Facilities like Mexico Bariatric Center (Hospital Azar), ALO Bariatrics (Dreams Hospital), and others hold Joint Commission International accreditation or are Certified International Centers of Excellence. These exceed many American hospital standards for bariatric care.
          </p>
        </div>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">Why Mexico for Bariatric Surgery?</h2>
        <p>
          Tijuana has become the bariatric surgery capital for Americans for good reasons:
        </p>
        <ul>
          <li><strong>Proximity</strong> - 20 minutes from San Diego. Drive across or quick flight.</li>
          <li><strong>Volume = Experience</strong> - Top surgeons perform 300-500 sleeves/year (vs 50-100 for US surgeons)</li>
          <li><strong>All-inclusive packages</strong> - Hospital, hotel, transportation, nutritionist all bundled</li>
          <li><strong>No insurance hassles</strong> - Many US insurers require 6-month supervised diet first</li>
          <li><strong>Massive savings</strong> - 75-80% less than US cash pay</li>
        </ul>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">Understanding the Procedure</h2>
        <p>
          Gastric sleeve (or sleeve gastrectomy) permanently removes about 80% of your stomach, leaving a banana-shaped sleeve. This:
        </p>
        <ul>
          <li>Reduces stomach capacity to ~4 ounces</li>
          <li>Removes the part that produces ghrelin (hunger hormone)</li>
          <li>Leads to 50-70% excess weight loss over 12-24 months</li>
          <li>Is permanent—cannot be reversed</li>
        </ul>

        <h3>The Typical Timeline</h3>
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-6 my-6">
          <div className="space-y-4">
            <div>
              <div className="font-semibold text-gray-900">Day 1: Arrival & Pre-Op</div>
              <p className="text-sm text-gray-700">Pickup from airport, hotel check-in, meet surgeon, final tests, sign consent forms</p>
            </div>
            <div>
              <div className="font-semibold text-gray-900">Day 2: Surgery Day</div>
              <p className="text-sm text-gray-700">Laparoscopic surgery (4-5 small incisions), 1-2 hours. General anesthesia. Overnight in hospital.</p>
            </div>
            <div>
              <div className="font-semibold text-gray-900">Days 3-4: Recovery</div>
              <p className="text-sm text-gray-700">Hospital to hotel. Walking encouraged. Liquid diet only. Daily check-ins with medical team.</p>
            </div>
            <div>
              <div className="font-semibold text-gray-900">Day 5: Fly Home</div>
              <p className="text-sm text-gray-700">Most patients cleared to fly. Return home with medications, diet plan, and follow-up schedule.</p>
            </div>
          </div>
        </div>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">Costs: What&apos;s Actually Included</h2>

        <div className="bg-white border border-gray-300 rounded-lg p-6 my-6">
          <h4 className="mt-0 mb-4 text-gray-900">Typical All-Inclusive Package ($4,000-6,500)</h4>
          <div className="grid gap-2 md:grid-cols-2 text-sm">
            <div>
              <div className="font-semibold text-gray-700 mb-2">Medical:</div>
              <ul className="text-gray-600 space-y-1">
                <li>• Surgeon fees</li>
                <li>• Anesthesiologist</li>
                <li>• Hospital stay (2-3 nights)</li>
                <li>• All surgical supplies</li>
                <li>• Pre-op testing</li>
                <li>• Post-op medications</li>
              </ul>
            </div>
            <div>
              <div className="font-semibold text-gray-700 mb-2">Support:</div>
              <ul className="text-gray-600 space-y-1">
                <li>• Ground transportation</li>
                <li>• Hotel (1-2 nights post-hospital)</li>
                <li>• Nutritionist consultation</li>
                <li>• Vitamins/supplements starter</li>
                <li>• 24/7 support line</li>
                <li>• Lifetime aftercare (email/WhatsApp)</li>
              </ul>
            </div>
          </div>
        </div>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">Potential Complications (Be Informed)</h2>
        <p>
          This is major surgery. Complications can happen, though they&apos;re rare at quality centers:
        </p>

        <h3>Minor (Common, Manageable):</h3>
        <ul>
          <li>Nausea and vomiting - Very common first 2-4 weeks</li>
          <li>Gas pain and bloating</li>
          <li>Acid reflux/GERD (30% of patients)</li>
          <li>Nutrient deficiencies (requires lifelong vitamins)</li>
          <li>Hair thinning months 3-6 (temporary, protein-related)</li>
        </ul>

        <h3>Serious (Rare, ~1-2%):</h3>
        <ul>
          <li><strong>Leak (1.06% rate):</strong> Most serious complication. Requires immediate intervention.</li>
          <li>Bleeding requiring transfusion</li>
          <li>Blood clots (deep vein thrombosis)</li>
          <li>Infection</li>
          <li>Stricture (narrowing requiring dilation)</li>
        </ul>

        <p className="text-sm text-gray-600">
          <strong>Critical:</strong> Choose a center with a clear complication protocol and US-based aftercare coordinator. Mexico Bariatric Center and ALO Bariatrics both have 24/7 hotlines and relationships with US doctors.
        </p>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">Choosing a Bariatric Surgeon in Mexico</h2>

        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-6 my-6">
          <h4 className="text-yellow-900 mt-0 mb-4">Your Safety Checklist</h4>
          <ul className="space-y-2 mb-0 text-sm">
            <li className="flex gap-2">
              <span>□</span>
              <span>Certified by Mexican Board of General Surgery</span>
            </li>
            <li className="flex gap-2">
              <span>□</span>
              <span>Member of ASMBS (American Society for Metabolic & Bariatric Surgery)</span>
            </li>
            <li className="flex gap-2">
              <span>□</span>
              <span>300+ sleeve procedures performed per year minimum</span>
            </li>
            <li className="flex gap-2">
              <span>□</span>
              <span>Operates at JCI-accredited or COE-certified hospital</span>
            </li>
            <li className="flex gap-2">
              <span>□</span>
              <span>Leak rate under 1.5%</span>
            </li>
            <li className="flex gap-2">
              <span>□</span>
              <span>Clear complication protocol and US aftercare support</span>
            </li>
            <li className="flex gap-2">
              <span>□</span>
              <span>Comprehensive pre-op education and post-op program</span>
            </li>
          </ul>
        </div>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">Life After Gastric Sleeve</h2>
        <p>
          Surgery is just the beginning. Success requires permanent lifestyle changes:
        </p>

        <h3>Forever Changes:</h3>
        <ul>
          <li><strong>Small portions:</strong> You&apos;ll eat 4-6 oz per meal, max</li>
          <li><strong>Protein first:</strong> 60-80g daily to prevent muscle loss</li>
          <li><strong>Daily vitamins:</strong> Multivitamin, calcium, B12, iron for life</li>
          <li><strong>No carbonation:</strong> Can stretch the sleeve</li>
          <li><strong>Eat slowly:</strong> 20-30 minutes per meal</li>
          <li><strong>No drinking with meals:</strong> Separate liquids by 30 minutes</li>
        </ul>

        <h3>Expected Weight Loss:</h3>
        <ul>
          <li><strong>Month 1:</strong> 15-25 lbs (rapid, mostly water)</li>
          <li><strong>Months 2-6:</strong> 8-12 lbs per month average</li>
          <li><strong>Months 6-12:</strong> Slowing to 4-6 lbs per month</li>
          <li><strong>12-18 months:</strong> Reaching goal weight (50-70% excess weight lost)</li>
        </ul>

        <h2 className="text-2xl font-bold text-gray-900 mt-10 mb-4">The Honest Bottom Line</h2>
        <p>
          <strong>Gastric sleeve in Mexico can be just as safe as the US</strong> when you choose certified facilities with experienced surgeons. The 75% cost savings are real, and proximity to San Diego makes it accessible.
        </p>
        <p>
          However, this is irreversible major surgery. It&apos;s not a shortcut—it&apos;s a tool that forces portion control. You still need to:
        </p>
        <ul>
          <li>Change your relationship with food</li>
          <li>Exercise regularly</li>
          <li>Take vitamins forever</li>
          <li>Follow strict dietary rules</li>
        </ul>
        <p>
          <strong>Best candidates:</strong> BMI 35+ with obesity-related health issues, tried traditional methods, psychologically prepared for permanent lifestyle changes, and comfortable with medical tourism logistics.
        </p>

        <div className="bg-gradient-to-r from-purple-50 to-blue-50 border border-purple-200 rounded-lg p-8 my-12 text-center">
          <h3 className="text-2xl font-bold text-gray-900 mb-3">Compare Bariatric Surgeons in Mexico</h3>
          <p className="text-gray-600 mb-6">
            See certified surgeons, facility accreditations, and all-inclusive package pricing.
          </p>
          <Link
            href="/bariatric"
            className="inline-block rounded-lg bg-purple-600 px-8 py-4 text-lg font-medium text-white hover:bg-purple-700"
          >
            View Bariatric Providers →
          </Link>
        </div>

        <div className="bg-gray-100 border border-gray-300 rounded-lg p-6 my-8">
          <h4 className="text-gray-900 font-bold mb-2">Medical Disclaimer</h4>
          <p className="text-sm text-gray-700 mb-0">
            Bariatric surgery carries significant risks and is not suitable for everyone. This guide is educational only. Consult with qualified bariatric surgeons and complete a comprehensive medical evaluation before proceeding. Verify all surgeon credentials and facility accreditations independently.
          </p>
        </div>

        <div className="border-t border-gray-200 pt-8 mt-12">
          <h3 className="text-lg font-bold text-gray-900 mb-4">Sources</h3>
          <ul className="text-sm text-gray-600 space-y-2">
            <li>• <a href="https://pubmed.ncbi.nlm.nih.gov/29933896/" target="_blank" rel="noopener" className="text-blue-600 hover:underline">Safety & Efficacy of Bariatric Surgery in Mexico (500 Surgeries Analysis)</a></li>
            <li>• <a href="https://mexicobariatriccenter.com/gastric-sleeve-surgery-costs/" target="_blank" rel="noopener" className="text-blue-600 hover:underline">Mexico Bariatric Center: Gastric Sleeve Costs & Information</a></li>
          </ul>
        </div>
        <GuideQuoteOffer />
      </article>

      <div className="mx-auto max-w-5xl px-4 pb-8"><JourneyNext currentPath="/guides/gastric-sleeve-mexico-safety" /></div>
      </SidebarShell>
      <footer className="border-t border-gray-200 px-4 py-8">
        <div className="mx-auto max-w-4xl text-center">
          <Link href="/guides" className="text-blue-600 hover:underline text-sm">
            ← Back to all guides
          </Link>
        </div>
      </footer>
    </main>
  );
}
