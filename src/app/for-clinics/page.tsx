import Link from 'next/link';
import type { Metadata } from 'next';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';

export const metadata: Metadata = {
  title: { absolute: 'Add or Update a Clinic Listing | VitalityScout' },
  alternates: { canonical: 'https://vitalityscout.com/for-clinics' },
  description:
    'Request a free clinic listing review, update public cash prices or report a directory error. See how VitalityScout checks prices and when to use the optional badge.',
};

const CONTACT_EMAIL = 'dev@centurionmovement.com';
const requests = [
  {
    label: 'Add a clinic',
    subject: 'VitalityScout - Add a clinic',
    details: 'Include the clinic name, city, services and official website. Link to your cash prices if available.',
  },
  {
    label: 'Update a listing',
    subject: 'VitalityScout - Update a listing',
    details: 'Include the listing link, what changed and the public page showing the new details or prices.',
  },
  {
    label: 'Report a problem',
    subject: 'VitalityScout - Report a problem',
    details: 'Anyone can flag a closed clinic, wrong number or other error. Include the listing link and what needs checking.',
  },
];

const EMBED_SNIPPET = '<img src="https://vitalityscout.com/badge/vitalityscout-verified.svg" alt="Price-verified listing on VitalityScout" width="220" height="48" />';

export default function ForClinics() {
  return (
    <main className="min-h-screen bg-white">
      <Navigation />
      <SidebarShell>
        <section className="bg-gradient-to-b from-blue-50 to-white px-4 py-10 sm:py-14">
          <div className="mx-auto max-w-3xl">
            <p className="mb-3 text-sm font-semibold text-blue-800">For clinics · Free editorial review</p>
            <h1 className="text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">
              List your clinic or correct a listing
            </h1>
            <p className="mt-4 text-lg text-gray-700">
              Help people compare your services and cash prices before they call. Listings are free.
              You can’t buy a higher ranking. No badge or link back to us is required.
            </p>
            <p className="mt-6 text-sm text-gray-700">
              Choose a topic to open a draft in your email app. Review it and press Send yourself.
              Use public business details only. <strong>Do not include patient information or medical records.</strong>
            </p>
            <ul className="mt-5 divide-y divide-gray-200 rounded-2xl border border-gray-200 bg-white px-4 shadow-sm sm:px-6">
              {requests.map(({ label, subject, details }) => (
                <li key={subject} className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:gap-5">
                  <a
                    href={'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent(subject)}
                    className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-lg bg-blue-700 px-4 py-3 text-center font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 sm:w-48"
                  >
                    {label}
                  </a>
                  <p className="text-sm leading-6 text-gray-700">{details}</p>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-gray-700">
              If your email app doesn’t open, write to <strong className="break-all">{CONTACT_EMAIL}</strong> with
              the topic above as your subject. Need a listing link?{' '}
              <Link href="/find" className="font-medium text-blue-700 underline">Search the clinic map</Link>
              {' '}or <Link href="/local-clinics" className="font-medium text-blue-700 underline">browse the directory</Link>.
            </p>
          </div>
        </section>

        <section className="bg-gray-50 px-4 py-10">
          <div className="mx-auto max-w-3xl space-y-4 text-gray-700">
            <h2 className="text-2xl font-bold text-gray-900">How we review requests</h2>
            <p>
              We check public sources before publishing changes. For clinic updates, use a work email
              so we can check that you represent the business. A request does not guarantee a listing or give
              anyone control of an existing profile.
            </p>
            <p>
              For price updates, include the service, location, cash price, what it covers and any required fees.
              We mark a price verified when we check it on the clinic’s own website. Look for the source and
              date on the listing. Other prices and locations may still be unverified.
            </p>
            <p>
              A price check does not assess clinical quality or guarantee what a patient will pay.{' '}
              <Link href="/editorial-policy" className="font-medium text-blue-700 underline">How we compare services</Link>
              {' · '}<Link href="/privacy" className="font-medium text-blue-700 underline">Privacy</Link>
            </p>
          </div>
        </section>

        <section className="px-4 py-10">
          <div className="mx-auto max-w-3xl">
            <h2 className="text-2xl font-bold text-gray-900">Optional price-verified badge</h2>
            <p className="mt-3 text-gray-700">
              Use this free badge only if your current listing shows a verified price for that service
              and location. Remove it if the price changes or the verification is no longer shown.
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="my-5" src="/badge/vitalityscout-verified.svg" alt="Price-verified listing on VitalityScout" width="220" height="48" />
            <details>
              <summary className="cursor-pointer py-3 font-medium text-blue-700">Get the badge embed code</summary>
              <pre className="whitespace-pre-wrap break-all rounded-lg border border-gray-200 bg-gray-50 p-4 text-xs text-gray-800"><code>{EMBED_SNIPPET}</code></pre>
            </details>
          </div>
        </section>
      </SidebarShell>
      <Footer />
    </main>
  );
}
