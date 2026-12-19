# VitalityScout - Claude Code Instructions

## Project Overview

VitalityScout is a cash-pay healthcare directory comparing traditional healthcare, telehealth, local clinics, and medical tourism options. Built with Next.js 14 (App Router), TypeScript, and Tailwind CSS.

## Key Commands

```bash
npm run dev      # Development server
npm run build    # Production build (verify before committing)
npm run lint     # ESLint check
npm run geo:clinics   # Geocode clinic addresses that have no map coordinates yet
```

## Project Structure

```
src/
├── app/                    # Next.js App Router pages
│   ├── [category]/         # Dynamic category pages (labs, glp1, dental, etc.)
│   ├── destinations/       # Medical tourism destinations
│   ├── guides/             # Educational content guides
│   ├── longevity/          # Longevity hub and regional pages
│   ├── traditional-healthcare/  # US hospital directory
│   └── ...
├── components/             # Shared React components
└── lib/                    # Data, types, utilities
    ├── types.ts            # Core type definitions
    ├── providers-*.ts      # Provider data by category
    └── ...
```

## Content Guidelines

### Medical Content Requirements
- Include disclaimers for unproven treatments (stem cells, peptides)
- Use FDA/FTC compliant language - no efficacy claims without evidence
- For international treatments, note they're "not FDA-approved"
- Always include "consult your physician" guidance

### Cost guides
- Every number comes from a source opened on the date the page states, and the page says where it came from.
- Clinic-published prices lead. A third-party estimate (a marketplace, an aggregator, a society's average) is labelled as one, and "from" floors never set the headline range.
- When fewer than three clinics publish a price, the page says how many the range rests on.
- Before publishing, a second pass re-opens every source and corrects or removes what it cannot confirm.
- New guides carry `<GuideQuoteOffer position="top" />` after the answer box and `<GuideQuoteOffer />` at the end, are registered in `src/lib/guide-quote-subjects.ts`, and have no `EmailCaptureCard`.
- Headings carry explicit Tailwind classes: `prose` does nothing by itself because the typography plugin is not installed. A small rule in `src/app/globals.css` (components layer) gives only class-less `p`, `ul`, `ol`, `h3` and `h4` inside `.prose` spacing, bullets and heading style; anything with classes, or inside `not-prose`, is untouched.

### Standard Disclaimer Block (for experimental treatments)
```tsx
<div className="bg-red-50 border-2 border-red-200 rounded-lg p-6">
  <h3 className="text-lg font-bold text-red-900 mb-3">Important Regulatory Notice</h3>
  <p className="text-sm text-red-800">
    These treatments are NOT approved by the US FDA. The FDA has issued warnings
    about unproven therapies. This information is educational only—consult qualified
    medical professionals before pursuing any treatment.
  </p>
</div>
```

### Page Patterns
- All pages include `<Navigation />` and `<Footer />`
- Use JSON-LD schema markup for SEO
- Export metadata with title and description
- Include breadcrumb navigation back to parent sections
- Clinic cards carry a `<RequestQuoteButton>` first in their action group (see `docs/growth-measurement.md`, "Quote requests")
- Guides about something a clinic can quote carry the quote offer (`GuideQuoteOffer`). Which guides, and the service and place they prefill, live in `src/lib/guide-quote-subjects.ts`: add a new quotable guide there
- Visitor actions are counted in Vercel Web Analytics on every visit through `vercelEvent` in `src/lib/tracking/vercel-events.ts` (list in `docs/growth-measurement.md`, "Vercel custom events"). At most two short labels per event, never personal data or form values; change `/privacy` with any change to the list
- Detailed analytics (PostHog, Google) are opt-out: `analyticsAllowed()` in `src/lib/tracking/consent.ts` is true unless the visitor chose "Opt out" or the browser sends GPC/DNT. Gate any new funnel tracking on it
- `/privacy` (`src/app/privacy/page.tsx`) states what the forms, the analytics and the map do with information. Every sentence there describes the code: change the page, and its date, in the same pull request as any change to them

## Forms and email

- A form request is one email sent through Google Workspace. `src/lib/forms/delivery.ts` signs in to `smtp.gmail.com` as the mailbox in `GOOGLE_SMTP_USER` with `GOOGLE_APP_PASSWORD` and sends to `LEAD_NOTIFICATION_EMAIL`. Setup steps and failure codes are in `docs/growth-measurement.md`, "Contact delivery configuration".
- Forms and quote buttons render only when all three values are in the build. Static pages take the setting at build time, so a change in Vercel needs a new deployment.
- **This repository is public.** Never write an owner's personal email address into a page, a doc or a commit. Readers are shown the team mailbox only: `CONTACT_EMAIL` in `src/app/privacy/page.tsx`, and the "Email for an intro" links in three medical-tourism cost guides. Commit with the GitHub noreply address.

## Addresses

- The site has one address: `https://vitalityscout.com`. Everything else answers with a permanent (308) redirect that keeps the path and query string: `www.vitalityscout.com` (a domain redirect in the Vercel project, not in code) and `cashpay-health-directory.vercel.app` (pages in `src/middleware.ts`, every other path in `next.config.mjs`). Check with `curl -sI`; a 307 on `www` means the domain redirect was removed in Vercel.

## Clinic map (`/find`)

- Page `src/app/find/page.tsx`; screen `src/components/find/ClinicFinder.tsx`; map `src/components/find/ClinicMap.tsx` (MapLibre GL, OpenFreeMap tiles, loaded only in the browser).
- Data: `src/lib/find/listings.ts` builds one static JSON file per service (`/find/data/<service>`) from the clinic directories and the pricing stores. Coordinates live in `src/data/geo/clinic-coordinates.json`, keyed by address (`src/lib/address-key.ts`), because one clinic id can cover several cities.
- A new clinic appears on the map once `npm run geo:clinics` has added its address. Addresses the geocoder cannot match go to `scripts/geo/unmatched.csv`; fix them by hand in `scripts/geo/manual-pins.json`.
- **Gotcha: the map's web worker.** MapLibre 6 ships its worker as a separate ES module. Do not hand that file to webpack (`new URL('maplibre-gl/dist/…worker.mjs', import.meta.url)`): `next dev` works, but `next build` fails in the minifier ("'import', and 'export' cannot be used outside of module code"). The site serves the file from the static route `src/app/find/worker/route.ts`, and `ClinicMap.tsx` points the library at it with `setWorkerUrl('/find/worker')`.
- Prices on the map compare only within a group (one scan, Botox per unit, a month with medication included); never rank or average across groups.
- **Linking to the map.** Use `src/components/find/MapLinks.tsx`: `ServiceMapLink` on a service hub, `StateMapLinks` on a state page, `PlaceMapLink` in a guide or regional page about one city (city pages use `MapLink.tsx`). Each renders nothing when the map has no pin for that service or place. A view's address is `/find?service=<dexa|hormone|weight-loss|med-spa>&city=<state/city>`; every view is canonical to `/find`.
- The sidebar and the site search read `src/lib/nav-tree.ts`, which has one entry per service map. The home page's goal cards show the first four entries of each group, so an entry added near the top of a group changes the home page.
- **Text for search and answer engines.** `/find` renders its FAQ and its FAQPage JSON-LD from one array in `src/app/find/page.tsx`, with counts computed from the data: never type a count by hand. `public/llms.txt` and `public/ai.txt` each have a Clinic Map entry; update them if the services or the address format change.

## Prices and verification

- **The headline price is what anyone pays for one visit.** A membership (`serviceKey: 'membership'`) or a members-only rate (`priceType: 'member'`) is shown under it with its label and never counts toward a typical price. The same goes for intro offers and "from" floors. One exception to the headline: a med spa that publishes only a membership leads with that fee, labelled "Membership" (it has no comparison group, so the map never averages or ranks it against other clinics).
- The files in `src/data/pricing/` are generated: do not hand-edit them. `scripts/ingest/pricing/merge_to_ts.py` writes them from a reviewed batch and its `normalize()` step files memberships and member rates correctly, so a regenerated store keeps the rule. The batches are not in this repo; to re-run the step on an existing store, dump its rows to JSON and pass that file to the script (a round trip with no rule change is byte-identical).
- **A chain's price belongs to a city.** One clinic id covers every city of a chain, so a price row may carry `places` (`"state/city"` slugs): the cities it applies to. Without it, the row applies wherever the clinic is listed. Pass the listing's place to every per-listing lookup (`getStandardDexaPrice(id, place)`, `getCityPricingStats(ids, place)`, `<PriceBadge place>`); a lookup without one sees the whole chain. Before adding a chain's price, read that city's own page: BodySpec charges $109.95 in New York against $59.95 elsewhere, and a city can be a waitlist with no price at all. Never change a clinic id to split a chain (`python3 scripts/ingest/mint_ids.py --check` must stay clean).
- **Prices are also written by hand in prose.** The guides (`src/app/guides/*`, and their descriptions in `src/app/guides/page.tsx`), the hub and regional pages (`src/app/dexa-scans/page.tsx`, `src/app/local-clinics/*`), `src/lib/bayarea-clinics-data.ts`, `src/lib/socal-clinics-data.ts` and `src/lib/providers-telehealth.ts` restate chain prices and "not launched here yet" claims as text. When a chain's price or footprint changes, grep those too (on macOS use `grep '[$]39'`, not `"\$39"`), and recompute the ranges, "cheapest" claims and spread ratios built on the old number. Prose follows the headline rule too: lead with a clinic's regular price and name a special or intro offer beside it ("$185, on special at $99 in December 2026"), and describe a chain's footprint in a city from its own city page (stores and mobile stops), never from memory.
- **Re-reading a chain's prices.** Regenerate the DEXA store with `python3 scripts/ingest/pricing/merge_to_ts.py <rows.json> --out src/data/pricing/dexa-pricing.ts --export-name DEXA_PRICING --batch-id pricing-batch-dexa-national`, run `npm run geo:clinics` for new addresses, and keep `python3 scripts/ingest/mint_ids.py --check` clean. BodySpec lists its stores and mobile stops on each city page (`bodyspec.com/dexa-scan-<city>`): a listing with a street address is a store, and `mobile: true` means that page listed a mobile stop for the city when it was read. Cite the address a page ends at after redirects (`/dexa-scan-sf` now lands on `/dexa-scan-san-francisco`).
- **Freshness tools.** The verifier (`scripts/freshness`, state in `~/.vitalityscout`) re-checks stored prices against saved page snapshots; its verdicts are triage only. A row's price and "Price verified" date change only through checked readings applied with `node scripts/freshness/corrections.mjs apply`, which regenerates the store through `merge_to_ts.py`. A reader may read a price from another page of the clinic's own site only through `corrections.mjs fetch-page` (`--render` for pages drawn by scripts), on a copy of the state, never the live one; a row filed under the wrong kind or unit is re-described with a `restate` reading; both need a second reader. Limits: `scripts/freshness/README.md`, "Known limits"; the tool: `scripts/freshness/CORRECTIONS.md`. The provider listings (`src/lib/providers-*.ts`) are checked too: each link, and each amount typed in `pricingDisplay` or `pricingNotes`, looked for on the listing's page, the pricing pages in `scripts/freshness/provider-pages.json` (rebuilt only with `npm run freshness -- provider-pages`, never by hand) and the pages its clinic's price rows cite. A found amount "appears on the provider's site"; that is not a verification and never changes a listing's "Last verified" date.
- **One vocabulary for what has been checked:** "Price verified" / "Price not verified" and "Location verified" / "Location not verified". Use the marks in `src/components/Verified.tsx` (and `LocationCheck.tsx` on server-rendered cards) rather than new wording. A location is verified when its address has coordinates in `src/data/geo/clinic-coordinates.json`. `/find#verified` holds the reader-facing definitions; keep it in step with any change.

## Data Patterns

### Clinic/Provider Structure
```typescript
{
  name: string;
  location: string;
  region: string;
  priceRange: string;
  focus: string[];
  description: string;
  notable: string;
  tier: 'premium' | 'mid' | 'accessible';
}
```

### Destination Structure
```typescript
{
  slug: string;
  country: string;
  flag: string;
  categories: Category[];
  stats: { tourists, savings, topProcedures, flightTime };
  costExamples: { procedure, usPrice, localPrice }[];
  guideLinks: { title, href }[];
}
```

## Workflow

1. Read existing code before making changes
2. Follow established patterns in similar pages
3. Run `npm run build` before committing to verify compilation
4. Write clear commit messages describing what changed and why

## Git & Deployment Workflow

- **Commit frequently** as you complete features (don't batch everything at the end)
- **Run `npm run build`** before each commit to verify compilation
- **Push to main** triggers auto-deploy to Vercel (production)
- **After significant work sessions**, ensure all changes are committed and pushed
- **Update PRODUCT_STATUS_AND_DEVELOPMENT_SPRINTS.md** with completed work before ending sessions

## Documentation Files

- `README.md` - Repository documentation
- `BUSINESS_PLAN.md` - Business strategy and monetization
- `PRODUCT_STATUS_AND_DEVELOPMENT_SPRINTS.md` - Current status and development sprints
- `SEO_GROWTH_PLAN.md` - SEO keyword strategy, content roadmap, and growth marketing plan
- `CLAUDE.md` - This file (Claude Code instructions)

## Content Creation Guidelines

When creating new content, reference `SEO_GROWTH_PLAN.md` for:
- Priority keywords to target
- Content templates (money pages, guides, comparisons)
- Missing content opportunities by category
- FAQ expansion topics
