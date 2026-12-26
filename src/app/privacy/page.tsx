import type { Metadata } from 'next';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import SidebarShell from '@/components/SidebarShell';
import Footer from '@/components/Footer';

// Every statement on this page describes what the code does. When the forms
// (src/lib/forms), the analytics (src/lib/tracking, src/lib/posthog-analytics.ts,
// src/components/tracking) or the map (src/components/find) change how they
// handle information, change this page in the same pull request.
const CONTACT_EMAIL = 'dev@centurionmovement.com';

export const metadata: Metadata = {
  title: 'Privacy Notice',
  description: 'What information VitalityScout handles when you browse or send a request, where it goes, which analytics need your permission, and the choices you have.',
  alternates: { canonical: 'https://vitalityscout.com/privacy' },
};

const H2 = 'mb-3 text-2xl font-semibold text-gray-900';
const LINK = 'font-medium text-blue-600 hover:underline';

export default function PrivacyNotice() {
  return (
    <>
      <Navigation />
      <SidebarShell>
        <main className="mx-auto max-w-3xl px-4 py-12">
          <Link href="/" className="text-sm text-blue-600 hover:underline">Home</Link>
          <h1 className="mt-4 text-4xl font-bold text-gray-900">Privacy notice</h1>
          <p className="mt-5 text-lg text-gray-700">
            You can read every price, listing and guide on VitalityScout without telling us who you are. This page sets out what
            information the site handles when you browse or send us a request, where it goes, and the choices you have.
          </p>
          <p className="mt-3 text-sm text-gray-500">Last updated December 15, 2026</p>

          <div className="mt-10 space-y-9 leading-relaxed text-gray-700">
            <section>
              <h2 className={H2}>Requests you send us</h2>
              <p>The site has three forms. What we receive is what you type into them:</p>
              <ul className="mt-3 list-disc space-y-2 pl-6">
                <li><strong>Quote request:</strong> your name, your email address and what you want a quote for. If you choose to add them: a phone number, a location, your timing and a note.</li>
                <li><strong>Inquiry form</strong> (on some guides): your name, your email address and a topic. If you choose to add them: a condition and a message.</li>
                <li><strong>Price-report updates:</strong> your email address.</li>
              </ul>
              <p className="mt-3">
                Each request also carries a random reference number, the part of the site the form was on and, when you started from a
                clinic&apos;s listing, that clinic&apos;s name. Unless you have opted out of analytics (see below), it also carries how you
                reached the site: the pages you landed on, the site that referred you and any campaign tags in the link.
              </p>
              <p className="mt-3">
                <strong>Where it goes.</strong> A request is sent as one email to the VitalityScout team&apos;s inbox. The inbox is a
                Google Workspace (Gmail) mailbox, so Google carries and stores that email. The site keeps no separate database of
                requests. We reply by email.
              </p>
              <p className="mt-3">
                <strong>Clinics.</strong> A quote request is passed to a clinic, with your contact details, only if you tick the box on
                the form. A clinic-specific choice applies only to that clinic. For comparison help, we ask you to confirm the clinics and details first. Leave the box unticked and we do not pass your details to a clinic. An inquiry
                is not sent to a provider.
              </p>
              <p className="mt-3">
                <strong>Sensitive details.</strong> What you ask about can say something about your health. Please leave medical records
                and other sensitive details out of the forms. We do not need them to find a price.
              </p>
              <p className="mt-3">
                <strong>Kept out of analytics.</strong> Names, email addresses, phone numbers and messages are never sent to our
                analytics tools.
              </p>
              <p className="mt-3">
                <strong>Repeated requests.</strong> Each server uses a temporary secret to turn your internet (IP) address
                into a code. The request limit uses only that code and the times of attempts allowed in the last ten minutes.
                Each check clears older times, so they may stay in memory longer while the server is idle.
              </p>
              <p className="mt-3">
                <strong>Duplicate messages.</strong> A server can recognize the same quote or inquiry while sending it.
                If the mail service accepts it or the outcome is uncertain, that server can reuse the result for ten minutes
                from that point. The next quote or inquiry check clears expired results. This check keeps temporary codes
                and results in memory without saving a copy of your contact details.
              </p>
            </section>

            <section>
              <h2 className={H2}>Analytics</h2>
              <p>
                <strong>Basic counts, on every visit.</strong> The site uses Vercel Web Analytics and Speed Insights to count page views
                and measure loading speed. They do not use cookies. They receive the address of the page, without anything after a
                question mark, and the site that linked you here. Vercel also works out your browser, device type and approximate
                location from the request. Vercel also counts a short list of actions: opening a quote request, starting or sending a
                form, a form that failed to send, and clicks on outbound, phone and email links. Each action carries the page it
                happened on and at most two labels, such as which button or which clinic&apos;s listing; never what you type, and never
                the phone number or email address of a link. These counts run on every visit and are not affected by opting out.
              </p>
              <p className="mt-3">
                <strong>Detailed analytics, unless you opt out.</strong> The site also records a short list of events with PostHog and
                Google Analytics: page views, clicks on provider links and buttons, how far down a page you scrolled, and whether a
                form was started or sent. An event can carry the page path, the provider or button involved, how you reached the site,
                campaign tags and random identifiers. Events do not carry what you typed into a form, and they do not carry full web
                addresses.
              </p>
              <p className="mt-3">
                PostHog is set up without cookies, session recordings or location lookups. Google Analytics sets its own cookies unless
                you opt out; its advertising features are switched off.
              </p>
              <p className="mt-3">
                If you send a request without having opted out, the request&apos;s reference number is recorded in analytics as well,
                so our team can see which pages led to it.
              </p>
              <p className="mt-3">
                <strong>Opting out.</strong> The first time you visit, a banner says the site uses analytics. It moves out of the way
                once you scroll into the page, without recording a choice. Choose &ldquo;Opt out&rdquo; there, or &ldquo;Privacy settings&rdquo; at the bottom of any page to see the banner again. Detailed analytics
                also stop if your browser sends a Global Privacy Control or Do Not Track signal, whatever you chose in the banner.
                Opting out stops PostHog and Google Analytics from recording anything new.
              </p>
              <p className="mt-3">
                <strong>Remembering how you arrived.</strong> Unless you opt out, the site keeps a small record in your browser for up
                to 30 days: a random identifier, the first and the most recent page you landed on, the site that referred you and any
                campaign tags. It is removed when you opt out.
              </p>
            </section>

            <section>
              <h2 className={H2}>Cookies and browser storage</h2>
              <ul className="list-disc space-y-2 pl-6">
                <li><strong>Your analytics choice.</strong> One cookie, <code>vs_consent</code>, remembers it for a year.</li>
                <li><strong>How you arrived.</strong> The record described above, not kept once you opt out.</li>
                <li><strong>Repeat requests.</strong> This tab can save a reminder for each kind of form (quote or inquiry).
                  If confirmation is lost, it can warn you after a reload for up to ten minutes from submission.
                  It saves only the expiry time. An expired reminder may remain until you submit that kind of form again
                  or close the tab.</li>
                <li><strong>Closed banners.</strong> When you close a banner or the quote bar, or the analytics banner moves out of the way, your browser remembers that so it stays closed.</li>
                <li><strong>Google Analytics cookies.</strong> Set unless you opt out.</li>
              </ul>
              <p className="mt-3">The site loads no advertising or social-media trackers, and it has no accounts or logins.</p>
            </section>

            <section>
              <h2 className={H2}>The clinic map</h2>
              <p>
                The <Link href="/find" className={LINK}>clinic map</Link> can order clinics by distance when you choose &ldquo;Near
                me&rdquo;. Your browser asks you first. Your position is used inside your browser to centre the map and sort the list.
                It is not sent to us.
              </p>
              <p className="mt-3">
                If map analytics are enabled and you have chosen &ldquo;OK&rdquo; on our analytics banner, PostHog can count
                map loads, filter changes and selections on the map or in the list. These events carry the page path and
                analytics identifiers without your position, choice of filter or selected clinic. Browser privacy signals
                and opting out stop these counts.
              </p>
              <p className="mt-3">
                Your browser loads the map&apos;s images directly from OpenFreeMap. Like any web server, OpenFreeMap receives your IP
                address and the areas of the map your browser asks for.
              </p>
            </section>

            <section>
              <h2 className={H2}>Links to clinics and other sites</h2>
              <p>
                Clinic and provider links open websites we do not run, which have their own privacy practices. Some provider buttons
                open an approved referral link, and a comparison that uses commission-bearing links includes a disclosure.{' '}
                <Link href="/editorial-policy" className={LINK}>How we compare</Link> explains more. Unless you opt out of analytics,
                the site records which provider link was clicked.
              </p>
            </section>

            <section>
              <h2 className={H2}>Who handles the information</h2>
              <p>Besides the VitalityScout team, these companies process information for the site:</p>
              <ul className="mt-3 list-disc space-y-2 pl-6">
                <li><strong>Vercel</strong> hosts the site. As with any website, its servers receive your IP address and browser details with each request.</li>
                <li><strong>Google</strong> provides our email (Google Workspace). Form requests are sent to our inbox there and kept in it.</li>
                <li><strong>PostHog</strong> and <strong>Google</strong> provide the detailed analytics, unless you opt out.</li>
                <li><strong>OpenFreeMap</strong> serves the map images.</li>
              </ul>
              <p className="mt-3">A clinic receives a quote request only as described under &ldquo;Requests you send us&rdquo;.</p>
            </section>

            <section>
              <h2 className={H2}>Children</h2>
              <p>The site is written for adults and is not directed to children.</p>
            </section>

            <section>
              <h2 className={H2}>Questions and requests</h2>
              <p>
                To ask about this notice, or about a request you sent us, including asking us to delete it, email{' '}
                <a href={`mailto:${CONTACT_EMAIL}?subject=Privacy%20question`} className={LINK}>{CONTACT_EMAIL}</a>.
              </p>
            </section>

            <section>
              <h2 className={H2}>Changes to this notice</h2>
              <p>When the way the site handles information changes, we update this page and the date at the top.</p>
            </section>
          </div>
        </main>
      </SidebarShell>
      <Footer />
    </>
  );
}
