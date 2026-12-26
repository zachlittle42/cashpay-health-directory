# Growth measurement contract

Implemented September 17 and released September 19, 2026. Live PostHog pageview and provider-click delivery was verified at 19:53:42 UTC; use 19:54 UTC as the conservative funnel cutover and September 20 as the first complete UTC day. See the [release evidence](growth/release-2026-09-19.md). This verifies instrumentation, not human traffic, operational contact delivery, partnerships, bookings or revenue.

## Release status: PostHog and Google Analytics

Google Analytics was re-enabled September 19 after the owner authorized browser authentication. Enhanced Measurement is now disabled for stream `G-FLPFRH1862`, the production opt-in flag is `true`, and live sanitized pageviews/provider clicks were verified alongside PostHog. Use **2026-09-19T23:22:00Z** as the conservative GA4 reporting boundary, separately from PostHog's 19:54 UTC boundary. September 20 is the first complete UTC day afterward. See the [reactivation evidence](growth/google-analytics-reactivation-2026-09-19.md); preserve GA4's property reporting timezone and do not combine counts across instruments.

The initial release used PostHog alone at the owner's request because the read-only Google reporting account could not edit Enhanced Measurement and browser access required sign-in. That paused interval remains historical coverage, not zero traffic or an account authentication failure.

Google remains disabled by default in code: `NEXT_PUBLIC_ENABLE_GOOGLE_ANALYTICS` must equal the exact string `true` before either GA4/GTM scripts, consent initialization or the event queue can run. Existing Google IDs alone do not enable it. PostHog continues independently, and Vercel Web Analytics/Speed Insights count every visit without consent (see below). Future reactivation must retain the verified Enhanced Measurement setting and controlled checks for sanitized events and duplicate pageviews. Public environment variables require rebuilding; changing the flag alone does not change a running deployment.

## Optional finder counts

Finder counts require a build with NEXT_PUBLIC_ENABLE_FINDER_METRICS=true, PostHog configured, /find as the current path, vs_consent=granted and no browser opt-out. The default is off. A visitor who clicks OK after load can generate later actions without a load. Do not divide these event counts by total pageviews or treat them as unique people.

PostHog alone receives finder_rendered on each map instance's load, finder_filtered on service or city changes and verified-only toggles, and finder_pin_selected or finder_list_selected for positive selection actions. No location or selection data accompanies these events. Existing quote CTA placement values find_card and find_handoff map to form sources quote_find_card and quote_find_handoff. Quote metrics retain their existing consent and transport rules. Do not infer a request from a click.

## Events and denominator

| Stage | Canonical event | Meaning |
| --- | --- | --- |
| Consented page visit | PostHog `$pageview`; GA4 `page_view` | A page was viewed by a visitor who had not opted out. |
| Provider action | `provider_click` | A visitor activated an explicitly marked external provider link. This is not a lead or a booking. |
| Contact request | `contact_received` | The server received a valid form and the configured email service accepted its notification with a receipt ID. This is not confirmed inbox delivery, a newsletter subscription, provider acceptance, or a booking. |
| Accepted lead | External confirmation only | A named provider accepted a referral under agreed qualification rules. No automatic event is implemented or inferred. |
| Booking / payment | External confirmation only | A provider/network confirmed a booking or settled commission. No automatic event is implemented or inferred. |

Count distinct `lead_id` for `contact_received`. Historical `lead_email_capture` and `lead_inquiry` events are preserved as compatibility aliases with the same opaque `lead_id` and `legacy_alias: true`. `form_complete` and `email_capture` are diagnostic events. **Never add these event totals together to count contacts.** Earlier events may lack attribution; leave it unknown rather than assigning organic traffic from the page topic.

The canonical browser events are sent once to PostHog and, while Google is explicitly enabled, once through its configured transport. A direct `NEXT_PUBLIC_GA4_ID` takes precedence over GTM; the application does not also load a GTM container in this mode. GA4 automatic initial pageviews are disabled and route pageviews are explicit. Remote Enhanced Measurement settings are not controlled by this code. In GTM-only mode the container must map the dataLayer events and must be audited for duplicate tags and URL/form autocapture. GA4 key events and custom dimensions require account configuration; receipt of event parameters alone does not establish their availability in every report.

## Provider link contract

Use real stable identifiers, not the visible link text:

```tsx
<a href={providerUrl}
   data-provider-id="hims"
   data-category="mens-health"
   data-placement="comparison-table">
  Check current pricing
</a>
```

Attributes can live on a containing card; the link may override category/placement. Use `data-link-purpose="source"` on editorial/source links inside such cards to exclude them. Internal links, email/phone links, unmarked citations, and source links do not count as provider referrals. Primary and middle-button activations are supported. Approved referral URLs come from the separate partner configuration; this tracker never invents affiliate parameters or puts contact details in a URL.

## Attribution and privacy

The first consented landing path, external referrer **hostname**, coarse channel, last acquisition source, and safe campaign labels persist for up to 30 days with a random journey ID. Internal navigation does not overwrite the first acquisition. A subsequent tagged/external acquisition updates the last touch. Only an observed search referrer is classified organic; search query data belongs in aggregate GSC/Bing reports, not visitor records.

No full query strings, fragments, search terms, UTM term/content, email, names, messages, conditions, or form values enter funnel analytics. Analytics properties use a fixed vocabulary. PostHog automatic DOM/form capture, heatmaps, recording, person profiles, IP geolocation, and automatic raw-URL events are disabled; a final event filter removes SDK-added person/URL/referrer payloads. Google advertising signals are disabled. Analytics consent does not load Meta Pixel or grant advertising consent.

**Opt-out since 2026-12-14.** Detailed analytics (PostHog, Google) and attribution storage run unless the visitor opts out: `analyticsAllowed()` in `src/lib/tracking/consent.ts` is true unless the `vs_consent` cookie is `denied` or the browser sends DNT/GPC. No choice yet means allowed; the server applies the same rule to form attribution (`src/lib/forms/actions.ts`). The banner is a notice with "Opt out" (`denied`) and "OK" (`granted`); the footer's "Privacy settings" reopens it. Google consent mode grants `analytics_storage` unless opted out; the three advertising settings stay denied. Opting out stops new funnel capture, disables Google analytics, resets PostHog, and clears both current attribution and old UTM storage; it does not affect the Vercel traffic instrument described below. The page referrer policy sends only an origin. Contact requests still work after opting out; they simply lack analytics attribution. Before 2026-12-14 the funnel was opt-in, so PostHog/GA4 counts jump at the switch: do not compare across that date. Opted-out and DNT/GPC visitors are still missing, so these instruments are not all visitors or all contacts.

Vercel Web Analytics and Speed Insights are the cookieless basic-traffic instrument and are **not** consent-gated: they load for every visit, including DNT/GPC and opted-out visitors, and the consent banner says so. The page URL they report is reduced to the canonical origin plus pathname (no query, fragment or UTM values; paths outside the site's slug character set are dropped rather than sent). The Web Analytics script additionally sends the external referrer on the first pageview of each hard page load, as far as the referring site's referrer policy exposes it, and Vercel derives device, browser and coarse geolocation server-side; the site's sanitizer cannot alter those fields. Treat the Vercel visitors chart as the broadest browser instrument (JavaScript-executing, non-blocking visits), not as all visitors, and keep GSC/Bing clicks as the independent acquisition denominator. PostHog/GA4 describe the consented funnel. Vercel's UTM panel stays empty by design; campaign attribution lives in the consented instruments. Speed Insights reports only while its project-level toggle is on; that toggle has been off since 2026-09-16T00:00Z (a machine-shaped timestamp of unconfirmed cause; last data 2026-09-15T15:32Z), so vitals stay empty until it is re-enabled.

The consent gate shipped in `b1e6e6b` and first served production in deployment `dpl_G2AmgjG7edcLZZxDKdSJQZjaKMjR` (`b7750c3`), Ready **2026-09-19T20:01:14Z**. From then until the restore deployment, Vercel counted only consenting visitors: 1,401 visitors in the seven UTC days before September 20 versus 2 across September 20-21. Treat that interval as a Vercel coverage gap, not a traffic drop, and do not compare it against earlier or later days. The restore deployment `dpl_3Qv1ULT68nfsUCV5e9g7LunfsobH` (`996713a`) reached Ready **2026-09-22T04:47:56Z**; use **2026-09-22T04:48:00Z** as the conservative end of the gap and September 23 as the first complete UTC day of restored coverage. See the [restore evidence](growth/vercel-analytics-restore-2026-09-21.md).

## Contact delivery configuration

A form request is one email sent through Google Workspace. The server (`src/lib/forms/delivery.ts`, with `nodemailer`) signs in to Gmail's mail server (`smtp.gmail.com`, port 465) as one Workspace mailbox and sends the notification from that mailbox. There is no separate email service.

Required server configuration:

- `GOOGLE_SMTP_USER`: the Workspace mailbox that sends, as a plain address.
- `GOOGLE_APP_PASSWORD`: an app password for that mailbox. Spaces in it are ignored. In Vercel, mark it Sensitive and set it for Production only.
- `LEAD_NOTIFICATION_EMAIL`: one plain address that receives the requests, such as `name@example.com`. A display name or a list of addresses leaves the forms hidden. No recipient is assumed.
- Optional `LEAD_FROM_EMAIL`: the From line. The default is `VitalityScout <GOOGLE_SMTP_USER>`. Gmail replaces any address the mailbox is not set up to send as.

Setting it up:

1. Sign in to the sending mailbox and turn on 2-Step Verification (Google Account, Security). Google offers app passwords only to an account that has it.
2. Create an app password at `https://myaccount.google.com/apppasswords`. Google shows it once.
3. Save the three values in the Vercel project, then redeploy. Static pages take the setting at build time.
4. Send one request through a form on the live site and check that it arrives in the inbox.

What to expect from Google:

- **Changing the mailbox's password revokes its app passwords.** Sending then fails until a new app password is saved in Vercel and the site is redeployed.
- **A failed send is logged without its contents.** The server logs `Contact delivery failed` with the error code, the mail server's response code and the command, and never the request or an address. A wrong or revoked app password shows as `EAUTH` with response code 535. Look in Vercel's runtime logs.
- **The sending mailbox keeps a copy.** Gmail files every message sent this way in the mailbox's Sent folder. To delete a request, delete it from the inbox and from Sent.
- **The team mailbox forwards to the owner's inbox.** This is a mailbox setting, not a site setting. Since 2026-12-13 a Gmail filter in the team mailbox forwards new mail, leaving out bulk senders (TikTok, Google's own mail, DMARC reports). Gmail filed the first forwarded request under Spam in the receiving inbox, so that inbox has its own filter: mail addressed to the team mailbox is never sent to Spam. If requests stop showing up there, check both filters and the Spam folder before the site. A request now sits in three places: the team inbox, its Sent folder and the forwarded copy.
- **Daily limit.** Google's help pages gave 2,000 messages a day for one mailbox when read on 2026-12-12.

Until all three required values exist, the form components expose no contact inputs. Email offers link to the public `/price-index`; inquiries link to the provider directory. Availability means configuration is present, not that the app password works or that delivery has been tested.

A confirmation requires [Nodemailer](https://nodemailer.com/) to report acceptance by [Gmail SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp) for the configured team recipient. Inbox arrival, a reply, a clinic lead and a booking each need independent evidence. A definite refusal, missing configuration or a setup failure allows a retry. A network interruption can leave delivery uncertain even after acceptance ([RFC 1047](https://www.rfc-editor.org/rfc/rfc1047)). A Message-ID helps reconcile repeats but does not ensure a single delivery.

For quotes and inquiries, an uncertain result gives a warning and a separate action to send another request. No sent, failed or keyed receipt event is emitted for an uncertain result. Session storage holds only an expiry time per form type. It can warn across a reload in the same tab for up to ten minutes from submission. A definite result clears its own reminder and restores an earlier unresolved deadline if still active. An expired time can remain until the next submission of that kind or the end of the tab session. An unresolved warning on the mounted form still requires an explicit choice. If storage is blocked, that protection ends when the form unmounts.

Within one warm server runtime, an exact repeat of the same request ID waits for an in-flight send. For ten minutes after the send settles, it reuses an accepted or uncertain result without sending again. Different details under that ID are refused, including a change in clinic sharing permission. Changing a field in the UI or explicitly sending a separate request creates a new ID. The server retains keyed digests and outcomes in memory, bounded to 5,000 entries. The next quote or inquiry delivery check removes all expired entries. They can remain longer in an idle process. It keeps no request database. This cannot guarantee deduplication across restarts, runtime instances, tabs or new IDs. Operators should reconcile repeats privately before responding or forwarding. A timeout alone never authorizes an automatic resend.

The attribution snapshot belongs to the original request. An opt-out or a different journey suppresses keyed success telemetry. The price-report email signup remains separate. No confirmation email or automated newsletter sequence is sent.

## Quote requests

"Request a quote" is one site-wide dialog (`src/components/quote/`) opened by `RequestQuoteButton`. It submits through `submitQuoteRequest` as contact type `quote_request` and follows every rule above: success only when the email service accepts the notification, contact details only in the notification, and one `contact_received` per `lead_id` (`form_type: quote_request`). Quote requests have no legacy alias.

- **Hidden until configured.** The root layout passes `contactDeliveryConfigured()` to `QuoteProvider`. Without all three required values no quote button renders anywhere and every page looks as it did before. Static pages take the value at build time, so adding the values needs a new deployment.
- **Click event.** Quote buttons send only request_quote and the placement. A clinic selection stays in the private request. An open is neither a lead nor an introduction.
- **Sharing is opt-in.** Treat the reported choice as an instruction to review. Scout-only stays internal. For comparison, confirm recipients and details first. Verify the recipient and scope before any named introduction. Hold ambiguous requests. Require approval for all outreach.
- **Reply-to.** Every notification sets reply-to to the person who sent the request, so replying from the inbox answers them and not the sending mailbox.
- **Adding it to a clinic card.** Put the button first in the action group and add `AFTER_QUOTE_BUTTON` (`src/components/quote/styles.ts`) to the website link after it. That link becomes the secondary action only while a quote button is rendered. Keep prefilled `service` and `where` short: the form allows 120 characters each.
- **Floating bar.** `QuoteBar` (in the root layout) floats the hand-off offer at the bottom of every page, with `ctaLocation: floating_bar`. It waits until the cookie question is answered, hides while the footer is in view (the footer makes the same offer), and stays closed for the rest of the visit once dismissed. It sets `--quote-bar` on `<html>` to the room it takes; anything else pinned to the bottom of the screen should sit above that. To leave it off a page, add the path to `WITHOUT_BAR` in `QuoteBar.tsx`.
- **Page topic.** A results page renders `<QuoteTopic service="…" where="…" />`. Buttons that are not about one clinic (header, footer, floating bar) then open the form already filled in with it, so the request says what the person was looking at. The four city templates and `/search` do this.
- **Guides.** A guide about something a clinic can quote (a procedure, scan, test or treatment given in person, in the US or abroad) carries `GuideQuoteOffer` (`src/components/quote/GuideQuoteOffer.tsx`), prefilled with the guide's subject from `src/lib/guide-quote-subjects.ts`. Guides about a medicine's price, a telehealth brand or app, an at-home test kit, a wearable, or insurance, tax and HSA rules are left out of that map and get no offer. `EmailCaptureCard` renders the end-of-guide offer above itself (`ctaLocation: guide_end`); guides without the card place `<GuideQuoteOffer />` at the end of the article. The ten quotable guides with the most Bing clicks also carry `<GuideQuoteOffer position="top" />` after the first price summary (`guide_top`). Four additional comparison pages use the same placement with a question specific to their service. BodySpec vs DexaFit and laser vs electrolysis place it just after the quick comparison. Dental implants abroad and LASIK by country place it after the safety notice and the at-a-glance summary. The floating request steps aside while a comparison offer is in view. The form keeps the destination blank so the reader can compare a U.S. location and international options. Only the reader can authorize sharing. To add a guide, add its slug to the map.
- **Floating bar and the analytics notice.** On a first visit the notice holds the bottom of the screen until the visitor chooses or scrolls half a screen into the page; it then moves away without recording a choice (`vs_notice_seen` in local storage) and the bar takes its place. A notice reopened from "Privacy settings" stays until a choice.
- **Clinic map.** `/find` carries the hand-off offer in its own list (`ctaLocation: find_handoff`; on a phone it sits in the closed sheet), so the floating bar is off there. Every clinic card on the map has its own button (`find_card`), and both open the form filled in with the service and city on screen.
- **Limit on repeated requests.** One warm server process allows up to ten attempts per address in a rolling ten-minute window (`src/lib/forms/rate-limit.ts`). It counts attempts admitted to delivery, even if the mail service later refuses them. Invalid forms, duplicate checks that reuse an outcome and rate refusals do not consume slots. The limiter stores timestamps under a keyed digest of the IP address with a random secret local to that process. It drops the least recently used entry above 5,000 keys. Each check removes expired times across all keys, including on a refusal. Expired entries may remain in idle memory. Restarting the process clears its state, and separate instances do not share counts.
- **Privacy notice.** The form, the cookie banner and the footer link to `/privacy`. That page states what the forms, the analytics and the map do with information, so change it in the same pull request as any change to them.
- **Local check.** Run `npm run test:growth` with its in-memory transports. Never send synthetic requests through the production inbox or analytics.

## Vercel custom events

Vercel Web Analytics counts a short list of visitor actions as custom events, so they show next to the page views in the Vercel dashboard. They are sent by `vercelEvent` in `src/lib/tracking/vercel-events.ts`.

- **Every visit.** Like the page views, they run without the analytics-consent check and are not affected by Do Not Track or Global Privacy Control. PostHog and Google receive nothing new and keep their consent gate.
- **At most two labels per event** (the plan's limit), each a short string: whitespace collapsed, cut to 80 characters, empty values dropped. Never a form value, a name, an email address, a phone number or a whole URL. The page URL is reduced to its path by `vercelBeforeSend`.
- **Change `/privacy` in the same pull request** as any change to the list below.

| Event | When | Labels |
| --- | --- | --- |
| `Quote opened` | A "Request a quote" button was clicked (mirrors `cta_click` with `request_quote`) | `placement` (for example `guide_top` or `guide_end` in a guide) |
| `Form started` | First deliberate quote input for a quote. Other forms can start on focus (mirrors `form_start`) | `form` (form type), `source` |
| `Form sent` | A form was accepted (sent from `useContactForm`, because `form_complete` is skipped for opted-out visitors) | `form`, `source` |
| `Form failed` | A definite failure. Uncertain quote and inquiry delivery stays uncounted | `form`, `source` |
| `Outbound click` | A click on an http(s) link to another host | `host`, `placement` (when the link or its `[data-provider-id]` card carries `data-placement`) |
| `Phone click` | A click on a `tel:` link; the number is not sent | `placement` |
| `Email click` | A click on a `mailto:` link | none |

Not sent to Vercel: scroll depth, page views (already counted) and the duplicate lead events (`contact_received`, `lead_*`, `email_capture`).

**Reading them.** Vercel dashboard, the project, Analytics, Events. Or, with the signed-in Vercel CLI:

```bash
vercel api "/v1/query/web-analytics/events/aggregate?projectId=prj_cDE9EsHY4g0UfIs2JdsPmJq8jaqk&teamId=team_KN88AGVgyt3mzJHkynL0Ecdt&by=eventName&since=<ISO>&until=<ISO>" --method GET
```

The claude.ai Vercel connector answers "Web Analytics not found" for this project; the CLI works.

## Weekly scorecard and outcome reconciliation

Report aggregate impressions/clicks/CTR/position by query and landing page from GSC and Bing, separately. In analytics report consented page visits, provider clicks by provider/placement, distinct contact requests, and attribution coverage. Use the same date window and filters for numerator and denominator. Inspect bot/internal/test filtering rather than assuming every historical analytics event was a person.

For verified provider outcomes, maintain a separate operational reconciliation table with: opaque `lead_id` or partner-issued click ID, provider, status (`accepted`, `rejected`, `booked`, `paid`), confirmation source/reference, confirmation date, settled amount/currency and refunds. Leave unknown stages blank. Do not upload contact details or medical free text to analytics. No partner postback, conversion import, paid-outcome event, or payout assumption is shipped here. Add one only when a real provider agreement and authenticated confirmation source exist.

## Verification

Run `npm run test:growth` for mocked transport, consent, attribution, privacy, event and delivery checks. No test sends email or analytics externally. Then typecheck/build, inspect the important pages on mobile/desktop, and verify configured transport receipt with consent in a controlled production check. Do not submit a real contact or send test email without an approved recipient. Record the deployment date as a measurement change; historical rates are not directly comparable to consented funnel coverage.
