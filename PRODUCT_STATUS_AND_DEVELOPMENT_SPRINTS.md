# VitalityScout - Project Status & Development Sprints

**Last Updated:** December 21, 2026
**Live Site:** https://vitalityscout.com
**Status:** ✅ Live in Production

> ⚠️ **Note:** The "Current State" and dated sprint sections below this banner are
> historical (Dec 2024) and understate the site. The banner here reflects current reality.

### 2026-12-21 · A price comparison in the San Francisco DEXA guide

The bundled testing paragraph links to the VO2 max test cost guide. The link loads on request, with no tracking parameters. Prices, quote offers and the Boston guide stay unchanged.

### 2026-12-21 · Request options in four comparison guides

BodySpec vs DexaFit, laser hair removal vs electrolysis, dental implants abroad and LASIK by country now offer the existing request form near the first comparison. The top and end actions keep separate placement labels. The floating bar yields to the inline request. Readers choose a destination and whether to share with a clinic.

Browser checks used synthetic configuration. They established reachability and preserved service selection. Measure guide visits, request opens, starts, completed requests and clinic acceptance separately. No submissions were sent by these tests.

### 2026-12-18 Daily check: a new fact is checked at the next run

- **What changed.** A page was fetched only when its own tier came round (daily, weekly or monthly), so a fact the state had never held waited for it: a new listing on a page already fetched for a guide link could wait 30 days, and a price row re-read in a corrections pass (its quote, and so its id, changed) waited up to 7. Now an address with such a fact is due at the next run (`neverCheckedUrls` and `isDue` in `scripts/freshness/lib/due.mjs`). This holds for a page that blocks automated reading or needs a browser too: it is asked once more, the fact gets its row (no verdict, and why), and the page is back on its monthly pace. (The first version left such pages out; the run after it showed 8 listings on 11 blocked pages still without a row, so the exception was removed the same day.)
- **Why now.** The first scheduled run after the provider listings were added checked 288 of 315 listings and 629 of 695 typed amounts: the other 27 listings sit on pages the state had already fetched. The same wait held back the first scheduled check of 571 price rows re-read since 2026-12-16.

### 2026-12-18 Daily check now covers the provider listings

- **What changed.** The daily freshness check (`scripts/freshness`) now reads the 315 provider listings in `src/lib/providers-*.ts` (311 ids: four ids cover two listings each). Each listing's link is checked like a guide link (alive, moved, dead). Each currency amount typed in a listing's `pricingDisplay` or `pricingNotes` (695 amounts on 263 listings) is looked for on the listing's page, on up to 3 pricing pages of the same site, and on the pages its clinic's price rows cite. An amount found beside a word of its field "appears on the provider's site"; nothing ties it to the listing's item, and it never changes a listing's "Last verified" date. The pricing pages are in `scripts/freshness/provider-pages.json`, written only by `npm run freshness -- provider-pages`, which the scheduled job never runs. Amounts in `pricingComparison` (U.S. estimates) and the editorial fields are not checked. Provider links are counted in their own block of the report, so the report's count of links in guides and destination pages is unchanged. Provider facts never enter the change queue, the existing kinds give the same verdicts as before (compared row by row on a copy of the saved pages), and nothing the site renders changes.
- **Baseline (pages read 2026-12-19 UTC, on a copy of the state).** Links: alive 257, failing once 4, dead 0, moved to a home page 1, moved to another site 8, no verdict 45. Amounts: appear on the provider's site 151 (on the listing's page 125, on a pricing page 25, on a page a price row cites 1); the number only, with no word of its field near it or only in embedded data, 18; on none of the pages that could be read 182; no verdict 344 (no amount in the page's HTML 215, blocked 58, network errors 26, other 45). By listing (263 with amounts): every amount appears 22, at least one on none of the pages read 83, no page readable 151, other 7. Pricing pages were found for 127 listings (219 pages). 27 sites refused the requests; none was worked around. 1,813 requests in all.
- **How it was checked.** An independent reviewer judged 100 sampled amounts by hand on the saved pages. Appears on the provider's site: 40 judged, 35 the price of the listed item, 4 another figure (U.S. comparison costs or another procedure, all on pricing pages), 1 unclear. On none of the pages read: 40 judged, 40 truly absent. Other verdicts: 20 judged, 16 right, 4 wrong (pages that list prices in koruna, or with the currency in a table header or on another line, reported as having no amount). After the review, the pricing-page picker stopped taking sign-in, cart, checkout, blog and FAQ pages, shop links with a coupon or add-to-cart query, and success-rate pages (239 pages became 219), and an empty or broken `provider-pages.json` no longer stops the daily run.
- **First scheduled run.** About 425 addresses (278 sites) the live state has never fetched are read once; after that, pages carrying provider amounts are read weekly and link-only pages monthly.
- **Left for a person.** Whether a listing whose readable pages carry no amount at all should count as not found (151 of 263 listings have no readable page for their amounts today); whether to skip hits on a line labelled U.S. or average cost; the to-check list in the daily digest (girin-plastic-surgery-seoul 7 of 7, vejthani-hospital-plastic-surgery 6 of 6, heyallergy 5 of 7 first); a read of `provider-pages.json` before relying on pricing pages. Files: ~/.vitalityscout-work/providers-1/measure.md and review/hand-judged.json there.

### 2026-12-18 Guides: Superpower's current price and plan, NovoCare's current Ozempic price

- **What was read and how.** Saved pages only (run of 2026-12-16). Two readers read superpower.com, the Function pages and NovoCare's Ozempic list-price page on their own; a fact was used only when both gave the same value from the same page: 19 facts agreed, 17 used. An independent reviewer read every changed sentence against its page: 49 of 54 right, 4 wrong, 1 nit.
- **Changes.** function-vs-superpower-cost, cheapest-blood-test-panels, ulta-vs-quest-vs-labcorp-ondemand, the guides index and related guides: Superpower $349/year for 150+ tests over two draws -> $199/year for 100+ biomarkers from one blood draw (December 16, 2026), with the $179 Black Friday sale named beside it; the Function gap $16 -> $166; "rose from ~$199" removed. ozempic-cost: the $997.58 figure and the passages built on a difference between two NovoCare figures removed; the page shows $1,027.51 for every package.
- **Review fixes.** The 4 wrong sentences were rewritten, none restored from main (0 of 54): "still lists $199" (FAQ, price box, price-history paragraph) now says the page lists $199/year and shows no price history; the new claim "The extra $166 pays for more markers, a second draw and the review model" was deleted. The header now dates Superpower to December 16, 2026, and the table's prior Superpower price reads "None shown on the page".
- **Dates.** No page-level date moved. Each of the four guides gains one sentence saying its Superpower or NovoCare page was re-read on December 16, 2026.
- **Not done.** The earlier ~$199 (~$17/month) and ~$179 extra-test history stays in function-vs-superpower-cost: no saved page shows it, and the guide no longer mentions its own September reading of $349. Function's 100+ then 60+ split, Galleri as a Function add-on, and the ~$399 NY/NJ figure are not confirmed. List: ~/.vitalityscout/baseline-20261216/guides-2/for-a-person.md.

### 2026-12-18 Price pass 6 (trial): prices re-found on the clinic's own site

- **What changed.** A trial of version 2 of the corrections tool on 36 rows (groups G1 to G5) whose stored page no longer showed the item's price in the run of 2026-12-16. `corrections.mjs fetch-page` looked for the item's own page or the clinic's price list on the clinic's own site, on a copy of the freshness state: 68 requests to 10 hosts (29 of them rendering requests), none blocked. 30 of 36 rows got a candidate page. Reader A read the item's price on 4 of the 30; reader B read those 4 separately and agreed on 4 of 4. 2 rows are applied, both dated 2026-12-18 (the UTC day the page was saved): Sky Health Wellness Clinic's "Metformin Weight Loss Treatment" and "Weight Loss Treatment Visit", $99 each and unchanged, re-dated from 2026-07-12 and now citing the clinic's pricing chart instead of its home page. No price, headline or "Price verified" mark on the site changes. 1,617 rows remain, and 1,048 of them carry a December 2026 date.
- **How it was checked.** The stores were compared with main row by row: 2 of 2 planned rows differ as planned, and none of the other 1,615 rows differ. An independent reviewer read both applied rows on the saved pricing chart by hand: 2 of 2 right, 0 withdrawn. The site was built and the Sky Health cards on /find and the Las Vegas and Nevada weight-loss pages were looked at: nothing on screen differs.
- **Not done.** 34 of 36 rows are unchanged: 25 where reader A found no price on the candidate page (Bougie 6, Cloud9 8, Better Off 3, Hall 2, Weight Loss Clinic Los Angeles 2, Quest 3, LVWellness 1), 6 with no candidate page (CornerstoneMD, Pink Beauty, Creole Contour, 2 each), 2 agreed rows only a person settles (Get Well tirzepatide, Lasting Beauty VI Peel) and 1 reading the check rejected. Yield by group and lessons for a full pass: ~/.vitalityscout/baseline-20261216/stage6/yield.md; list: for-a-person.md and next.json there.

### 2026-12-17 Price pass 5: rows two readers agreed on, applied with the v2 tool (pages saved 2026-12-16)

- **What changed.** Pass 4's two readers' judgments on 149 of the rows it left were checked with version 2 of the corrections tool, reader by reader: 64 to re-describe, 16 with a struck regular price, 69 with no unit on the page. A row was applied only when both readings passed the check, the readers agreed, and no flag needed a person. No page was read again. 42 rows are applied, all dated 2026-12-16: 17 re-dated, 6 prices changed (Boss Babes, two Lasting Beauty facials, Mochi's two floors, Viva) and 19 re-described (16 to a "from" or "starting at" floor, 2 to an intro price, 1 to a members-only price). Viva Wellness Center's typed $199 consultation is now $99 in three places. 1,617 rows remain, and 1,046 of them carry a December 2026 date.
- **How it was checked.** The stores were compared with main row by row: 42 of 42 planned rows differ as planned, and none of the other 1,575 rows differ. An independent reviewer read every applied row on its page by hand: 6 of 6 changes right, 19 of 19 re-described rows, 17 of 19 re-datings, and 0 struck prices (none applied). Both wrong re-datings were Quest Health rows whose kept display claimed a sale the page no longer shows. Both were withdrawn (2 of 19 re-datings). The other 17 had been hand-read as right, so they stay.
- **Typed copies of computed statistics.** Guides type destination statistics by hand; they now match `getDestinationStat` on this branch: All-on-4 $10,800, $6,500–$12,450, n=18 (was $10,900, $6,500–$13,500, n=22) on 8 lines of the guides index, the Mexico dental guide and the Turkey dental guide; gastric sleeve n=11 (was 12) and range high $8,000 (typed $8,900, wrong before this pass) on 11 lines of the guides index, the healthcare map, the bariatric guide and the sleeve-vs-GLP-1 guide; the bariatric guide's bypass low $4,795 (typed $5,295) and the Mexico dental lead's single-implant median $1,200 (typed $1,000), both of which disagreed with the computed box on the same page. A follow-up the same night set the six remaining typed "about $1,000" single-implant medians (the Mexico dental guide's description and FAQ, the guides index, three lines of the Turkey dental guide) to the computed $1,200, which was the computed value before this pass too. All-on-6 (n 12 to 9) has no typed copy. Mochi Health, Corp's California listing now reads "compounded semaglutide from $60, compounded tirzepatide from $90" (was "$99-199/month"); the Mochi telehealth listing is left for a person. What is left: ~/.vitalityscout/baseline-20261216/stage5/for-a-person.md.
- **Not done.** 107 of the 149 rows are unchanged: 42 with a reading the check rejected, 20 where the readers' qualifiers differ, 18 with a flag only a person settles, 15 re-datings whose quote does not name the item, 10 with a different unit on the page, and 2 withdrawn. By group: 45 to re-describe, all 16 struck-price rows, 46 with no unit. List: ~/.vitalityscout/baseline-20261216/stage5/for-a-person.md and next.json.


### 2026-12-17 Guide figures pass 1: 149 typed figures re-read against their cited pages (pages saved 2026-12-16)

- **What was read and how.** One first reader per pack of at most 12 figures read each typed guide figure on its cited saved page; a second reader read only the figures the first called changed plus a few others (49 in all); the verifier checked every change offline; an independent reviewer hand-read the changes and a sample of the other judgments. First reader: not on the cited page 79, changed 26, unclear 26, on the page 12, derived 6. The second reader agreed on 22 of the 26 changes. Reviewer: 12 of 13 changes right, 20 of 20 other judgments right; 1 change withdrawn (Superpower $349 -> $199, a different plan on the page). A final check re-read the Estepera wording, the MDsave average, the Birmingham DPC row and the Sesame provider data against the saved pages.
- **Changes.** all-on-4-los-algodones-cost: Dental Solutions final denture $3,999 -> $4,500 acrylic, $5,999 -> $7,500 zirconia. best-longevity-clinics: Human Longevity Executive Health $8,000 -> $8,500. direct-primary-care-cost: Birmingham DPC adult $75 -> $149. gastric-sleeve-cost-by-country: IndiCure India from $4,950 -> $5,000. hearing-aids-cost: Sennheiser All-Day Clear $799.95 -> $699.95 sale, $999.95 -> $899.95 regular. mammogram-cost: MDsave 3D $191-$559 -> $99-$559, average $320 -> $319, Loganville 2D $172-$262 -> $175-$275. physical-therapy-cost: Virtual Physical Therapists $89 -> $99. sesame-vs-mdlive-teladoc-cost: Sesame from $34 -> $39 (also in src/lib/providers-services.ts). turkey-hair-transplant-clinics: Estepera ~$1,800-$6,000 -> ~€2,200-€2,800, wording restated to the page (no "all-inclusive", no "up to 3,000-5,000 grafts").
- **Dates.** No page-level date moved. Seven guides gain one sentence after the sentence that dates their prices, "<What> was re-read on December 16, 2026." (sesame, all-on-4, turkey, mammogram, direct primary care, hearing aids, physical therapy); the Sesame FAQ and answer box and the mammogram FAQ now date the changed figure itself to December 16, 2026.
- **Not done.** 78 figures not on the cited page, 25 unclear, 6 where the readers disagreed, 1 agreed change not applied (Ozempic NovoCare $997.58 -> $1,027.51 needs a wording rewrite), 1 withdrawn (Superpower plan and price). 18 were confirmed as written (12 on the page, 6 derived). List: ~/.vitalityscout/baseline-20261216/guides-1/for-a-person.md and next.json.


### 2026-12-17 Price pass 4: two readers on 416 rows the baseline left (pages saved 2026-12-16)

- **What changed.** Two independent readers read, on the whole saved page, the 416 rows the baseline had left as unclear, flagged or disputed. They agreed on 369. 85 rows are applied: 73 re-dated to 2026-12-16, 9 prices changed, 3 rows removed. 1,617 rows remain and 1,004 of them carry a December 2026 date.
- **How it was checked.** An independent reviewer rebuilt the stores from the plan (85 of 85 planned rows differ as planned, no other row differs) and read rows against their pages by hand: 9 of 9 changes right, 3 of 3 removals, 48 of 50 re-datings. Both wrong re-datings were released readings whose quote did not name the item (a price for a visit covered by insurance, read as the cash price). All 31 re-datings of that kind were withdrawn, and one more the readers doubted; the 34 sampled re-datings that stay applied were all right.
- **Not done.** 331 of the 416 rows are unchanged: 64 need the row re-described (a "from", member, introductory or package price stored as the regular price), 16 show the regular price struck beside a sale price, 69 agree on the price but the page names no unit, 101 both readers left unclear, 47 they disagreed on, 32 were withdrawn, 2 other. The re-described and struck-price rows wait for version 2 of the corrections tool.


### 2026-12-17 Price baseline: every clinic price put through a checked reading (pages saved 2026-12-16)

- **What changed.** All 1,656 clinic price rows went through `scripts/freshness/corrections.mjs` against the pages saved on 2026-12-16. 724 rows are re-dated to 2026-12-16 with a quote that holds the item and its price; 62 prices changed; 36 rows are removed (26 where two readers found the item gone from its page, 10 on a recorded decision); 1,620 rows remain. 27 rows that cited only a site's home page are held for re-sourcing, not removed. The Houston Skin Treatment listing is removed: its site no longer belongs to the clinic.
- **How it was checked.** Every change and removal needed a second, independent reader: they agreed with 58 of 58 changes, 56 of 71 removals and 156 of 157 confirmations that code had flagged; in a last pass two readers agreed on 6 of 8 rows. 2 of 80 sampled plain confirmations were wrong (a two-test pack stored as a price per scan); code now flags such rows and they were left out. A final reviewer who took no part rebuilt the stores from the plan (no unexplained row) and read 57 rows against their pages by hand (57 right).
- **Not done.** 834 rows keep their older dates: 537 the readers could not settle (about 120 show a sale price beside a crossed-out price and wait on a decision about which to list), 185 on pages the check cannot read, 27 held, and 85 flagged or disputed. The lists are in pull request #79.

### 2026-12-17 Corrections tool v2: prices re-found on the clinic's own site, script-drawn pages, rows re-described (#84)

- **What changed.** `scripts/freshness/corrections.mjs` gains three abilities. (1) A reading may cite another page of the clinic's own site (`sourceUrl`). `fetch-page` fetches that page into a copy of the state with the verifier's manners (robots.txt, its delay, 12 pages per host per day by default, never across hosts, and it refuses the live state unless told otherwise), lists the site's sitemap, and with `--render` reads a script-drawn page through headless Chrome held to the clinic's host. Apply then writes the new address and the day that page was saved. (2) Outcome `restate` re-describes a row whose price is right but filed wrongly (a "from", member, introductory or package price stored as the regular price): kind, unit, amounts and display are rewritten by code and survive `merge_to_ts.py`. (3) `regularStruck` records a regular price struck beside a sale price, so the regular price stays the headline. Version 1 readings behave as before. `merge_to_ts.py` now stamps its fallback "As of" line with the UTC day, which ends a test failure between 16:00 and midnight Pacific.
- **How it was checked.** A design review (14 required changes, binding on the build), then two adversarial code reviews that tried to make the tool write a wrong price or misbehave on the network: 19 findings (8 major, 11 minor), each reproduced and fixed with a test that fails without the fix; two narrow parts were declined and are written down in `CORRECTIONS.md`. On the tree merged with main: 125 corrections tests and 113 freshness tests pass, a full offline run and a live run of six due pages behave as before. The fixes were tested, not reviewed a second time. All 832 judgments of pass 4's two readers were run through the new checks.
- **Not done.** The site cannot show a sale price beside the regular one. A row cited to a rendered page is not confirmed by the plain daily check. Two readers whose quotes differ by a word still count as disagreeing. A pass is still started by a person.

### 2026-12-17 The daily check watches every amount typed in a guide (#83)

- **What changed.** The verifier now exports every currency amount in a guide's visible text as a `guide-number` fact: 10,639, up from the 1,045 that stood beside an outside link. The other 9,594 are looked for on every page their guide already cites, and count as found only with a word of their clause nearby. Nothing new is fetched and no page is checked more often. On the pages saved 2026-12-16: found 4,794 (558 on a link of their own sentence or paragraph, 4,236 on another page the guide cites), the number alone 1,404, not found 2,668, not checkable 1,773 (529 in guides that link no outside page, 904 whose linked pages could not be read). The state now remembers the page a number was last found on, so the report lists numbers that went missing from a page (the sign that a published price changed), and a page that fails to load does not count as a number gone.
- **How it was checked.** All 5,269 facts of the old export are byte-identical in the new one (same ids, pages and verdicts); the fetch set (2,562 addresses) and every tier are unchanged. An independent review found two major faults, both fixed before the merge: one page timing out would have reported its numbers as gone, and an exact floor would have stopped the daily run on any guide edit that drops an amount (the floor is now 10,000). Two hand-read samples, one by the reviewer and one by the author of the fix: a "found on another cited page" verdict was the guide's figure for the same thing in 44 of 57 (77%); the others were the same amount for something else, mostly a neighbouring table row. 113 freshness tests pass.
- **Not done.** These verdicts are triage, not confirmation: no guide figure changes through them. 2,668 amounts are on no page their guide cites and 529 sit in guides that link no outside page: they need a source or a reader. The daily Slack update has no guides line yet. Run folders on the worker are not pruned.

### 2026-12-17 The freshness check runs every day, and its report describes the whole directory

- **Scheduled.** The verifier (`scripts/freshness`) runs daily at 11:00 UTC on the owner's worker: Hatchet workflow `vitalityscout-freshness` in the agent-os repo, state in `~/.vitalityscout` on the worker, and a clone of this repo that is reset to `origin/main` before each run. The daily `#vitalityscout` update (14:00 UTC) now starts with a "Listings" section built from that run's `report.json`, and warns when the check did not run. A watchdog outside the worker (GitHub Actions in agent-os) is merged but inactive until the owner adds a Slack permission and a repository secret.
- **Numbers that mean what they say (#80).** A live run compares a page's price fingerprint with the page saved at the last fetch, both fingerprinted by today's code: the first scheduled run had reported 82 pages with changed prices where 7 differed, because the stored fingerprints came from an older text extraction. `report.json` has a `state` block that describes every stored fact whatever the run fetched, so a daily run of a few hundred pages is no longer read as the state of the directory. A changed fingerprint is a reason to read the page, not a price change.

### 2026-12-16 Price corrections only through checked readings, written by merge_to_ts.py

- **Why.** The freshness verifier's verdicts are triage: an audit of its confirmations found members-only and international-only prices stored as standard. So a price row's price and "Price verified" date now change only through a reading (a model's) that code has checked against the saved page.
- **What changed.** `scripts/freshness/corrections.mjs` no longer re-dates rows the verifier confirmed, nor takes the verifier's item line as a quote: `apply` changes a row only through an accepted reading and counts the confirmed rows it left untouched. It writes each changed store with `scripts/ingest/pricing/merge_to_ts.py` (so `normalize()` runs), after checking that the script reproduces every store byte for byte from its own rows; a written store that differs from the plan is restored. `reading-list --all` also lists the confirmed facts (the baseline read of every readable price) and writes each pack as plain text beside the JSON; `show-page` prints one whole page; a reading that contradicts a code confirmation is flagged `disagrees-with-code` for a second reader. The reader prompt gained rules for members' sections, regional and offer pages, units, prices drawn by scripts, and a fixed first word for every unclear note.
- **Not published.** Nothing reaches the site until the owner merges a corrections pull request. See `scripts/freshness/CORRECTIONS.md`.

### 2026-12-15 Three procedure-by-country cost guides from clinic price pages; guide headings fixed

- **Guides.** `/guides/breast-augmentation-colombia-cost` (two Medellín surgeons publish US$3,800 to US$6,500), `/guides/facial-contouring-korea-cost` (cheekbone or square-jaw reduction ₩3,000,000 to ₩7,700,000, about $2,236 to $5,740, at four clinics) and `/guides/liposuction-thailand-cost` (THB 55,000 to 74,000, about $1,620 to $2,179, per area at Yanhee; Bangkok Hospital's THB 173,000 VASER package shown beside it). Every figure was read on 15 December 2026; a second pass re-opened every source and corrected the pages before publishing (see "Cost guides" in `CLAUDE.md`). Each guide carries the quote offer at the top and the end, sits in its destination journey's prices stage, and is linked from the destination price row, the country cost guide and the comparison guides.
- **Re-read in January 2027.** The top of the Thailand range is Bangkok Hospital's VASER package, valid until 31 December 2026 and for patients flying in only.
- **Found, not changed.** Older guides state other figures for the same procedures without clinic sources: `breast-augmentation-cost-by-country` gives Colombia $2,500-$5,000 and `colombia-plastic-surgery-cost` $4,000-$6,500 with a 40-70% saving; `korea-plastic-surgery-cost` gives V-line $8,000-$15,000 against a US $15,000-$25,000 and a ~40% saving; `thailand-cosmetic-surgery-cost` gives liposuction $1,800-$4,000 per area and a 50-70% saving. They need reconciling with the new guides.
- **Headings.** 34 guides wrapped their body in `prose`, but the typography plugin is not installed, so their bare `<h2>` headings rendered as body text. They now carry `text-2xl font-bold text-gray-900 mt-10 mb-4`. `/telehealth` and `/local-clinics` still have bare `<h2>`s.

### 2026-12-15 The quote offer sits inside the guides; the quote bar no longer waits on the analytics notice

- **Why.** Zach, 2026-12-15: "quote requests per week/month really is the right objective function to optimize for - it's selling leads!" No guide showed a quote button in its own content, and since the notice stopped asking a question a first-time visitor who never touched it never saw the floating quote bar.
- **Guides.** 156 of the 227 guides (those about a procedure, scan, test or treatment a clinic gives in person) end with the quote offer, prefilled with the guide's subject from `src/lib/guide-quote-subjects.ts`. The other 71 (medicine prices, telehealth brands and apps, at-home kits, wearables, insurance, tax and HSA rules) get none. The ten quotable guides with the most Bing clicks also show it after their first price summary. Clicks count in Vercel as `Quote opened` with placement `guide_top` or `guide_end`.
- **Quote bar.** The analytics notice now moves out of the way once a first-time visitor scrolls into the page, without recording a choice, and the quote bar takes its place. `/privacy` says so and is dated December 15.
- **Found, not changed.** `EmailCaptureCard` ignores its `title` and `description`, so the worksheets and checklists named in 92 guides' code are never shown; every card reads "Request price report updates", and a submission only emails the team.

### 2026-12-14 Detailed analytics run unless the visitor opts out

- **Why.** Zach, 2026-12-14: "i want to change that to track for everyone without opt-in because this isnt phi".
- **What changed.** PostHog, Google Analytics and the 30-day attribution record now run by default and stop when a visitor chooses "Opt out" on the banner or in "Privacy settings", or when the browser sends Global Privacy Control or Do Not Track (`analyticsAllowed()` in `src/lib/tracking/consent.ts`; the server applies the same rule to form attribution). The banner is now a notice with "Opt out" and "OK". Google's advertising settings stay denied. Vercel counts are unchanged.
- **Privacy notice.** `/privacy` describes analytics as running unless you opt out, and how to opt out. Dated December 14.
- **Reading the numbers.** PostHog and GA4 counts will rise from this date because they no longer wait for a click on the banner. Do not compare them across the switch.

### 2026-12-14 Visitor actions are counted in Vercel on every visit

- **Why.** Zach, 2026-12-14: "I want to know if people take action on the site even if not completed" and "I usually only review vercel myself". Actions were recorded only in PostHog and Google, and only for visitors who allowed analytics.
- **What changed.** `src/lib/tracking/vercel-events.ts` sends seven custom events to Vercel Web Analytics: `Quote opened`, `Form started`, `Form sent`, `Form failed`, `Outbound click`, `Phone click` and `Email click`, each with at most two short labels (such as placement, clinic or form type) and never a form value, phone number or email address. They run on every visit, like the page views. PostHog and Google are unchanged. The list and how to read it are in `docs/growth-measurement.md`, "Vercel custom events".
- **Privacy notice.** `/privacy` describes the action counts under "Basic counts, on every visit" and is dated December 14. The cookie banner says "traffic and action counts always run".

### 2026-12-14 Basemarks added to Atlanta DEXA; every address forwards to the main domain

- **Why.** The studio's owner emailed asking to be listed (2026-11-28, again 2026-12-14). Zach, 2026-12-14: "update the page for basemark" and "redirect all addresses to the main domain in a way that will retain all of the seo/aeo/rankings/links".
- **Basemarks** (Duluth, GA) is in `src/data/dexa-clinics-georgia.ts`, the DEXA price store (six rows read from its pricing page on 2026-12-14) and the map. The Atlanta cost guide now says $50 to $150; its "cheapest" answer names Basemarks at $50 for one scan, with the $20 membership shown as a membership.
- **Addresses.** The Vercel address already sent pages to the main domain; `next.config.mjs` now sends its files too (robots.txt, sitemap.xml, llms.txt, images). `www.vitalityscout.com` is attached to the Vercel project as a permanent (308) redirect to the main domain; before, Vercel answered it with a temporary 307.

### 2026-12-13 Form requests are sent through Google Workspace

- **Why.** Zach, 2026-12-13: "can we just setup now with google?" No email service had been set up, and Google Workspace was already in place.
- **What changed.** `src/lib/forms/delivery.ts` signs in to Gmail's mail server as one Workspace mailbox, with an app password, and sends the notification from that mailbox (`nodemailer` replaces the `resend` package). The settings are `GOOGLE_SMTP_USER`, `GOOGLE_APP_PASSWORD` and `LEAD_NOTIFICATION_EMAIL`. Forms and quote buttons stay hidden until all three are in a build. Setup steps are in `docs/growth-measurement.md`.
- **Also.** Every notification now sets reply-to to the person who wrote in (before, only quote requests did). A failed send logs its error code and never the request. Spaces pasted with an app password or around an address are ignored.
- **Privacy notice and contact address.** `/privacy` names Google Workspace in place of Resend and is dated December 13. The contact address there and on the three "Email for an intro" links (All-on-4, FUE and gastric sleeve guides) is now the team mailbox.
- **Live on 2026-12-13.** The app password is saved in Vercel and the site was redeployed, so the forms and quote buttons now render. One test request sent through the live quote form was accepted ("Request received") and arrived in the team inbox with reply-to set.
- **To keep in mind.** Changing the sending mailbox's password cancels its app password, and the forms then fail until a new one is saved in Vercel and the site is redeployed. Requests arrive in the team mailbox, which forwards them to the owner's inbox through a Gmail filter on each side (`docs/growth-measurement.md`, "What to expect from Google"). A test request sent through the live form on 2026-12-13 reached that inbox.

### 2026-12-12 The 17 DEXA city cost guides say what December's re-read found

- **Why.** The clinic cards and the map showed December prices while the text of the guides still carried June's. Zach chose "Refresh them now" on 2026-12-12.
- **What changed.** The guides for Atlanta, Austin, Chicago, Dallas, Denver, Houston, Las Vegas, Los Angeles, Miami, Nashville, Orange County, Phoenix, Raleigh, San Diego, San Francisco, Seattle and Washington DC, and their blurbs on `/guides` (Boston's blurb too). Fitnescity's single scan is now quoted at $195 in Las Vegas and Phoenix, $210 in Seattle, $225 in San Diego, $240 in Nashville, $255 in Raleigh, $260 in Dallas and Denver and $335 in Los Angeles, with pack prices, ranges and spread ratios recomputed. BodySpec is described by the stores and mobile stops its own city pages list; no city guide calls it a mobile-only service any more.
- **Larger rewrites.** Los Angeles (four BodySpec stores; Fitnescity is at 2250 Alcazar St at $335 and its Beverly Hills page is a waitlist), San Francisco (three stores in the city, one in Oakland), Orange County (a Santa Ana store; no stop listed in Irvine or South OC) and San Diego (a Waterfront Park clinic; no stop listed in Carlsbad or Oceanside).
- **Regular price first.** Two guides quoted a promotional price as the clinic's price: Blue Tree Health in Austin ($185 regular, $99 on special) and Preamble Health in Scottsdale ($149 regular, discounted to $99). They now lead with the regular price and name the offer, as the cards and the map already did. Austin's range is $59.95 to $185.
- **Dates.** Each guide names the prices re-checked in December 2026 and says the estimates date from June. `dateModified` is 2026-12-07, the day the pages were read.
- **Not done.** The topical DEXA guides were not part of this pass. The BodySpec cost guide and the cheapest-scan guide still describe BodySpec as mobile vans.

### 2026-12-12 Privacy notice and a limit on form requests

- **Privacy notice at `/privacy`.** It sets out what the three forms collect and where a request goes (one email to the team's inbox through Resend, no separate database), that a quote request reaches a clinic only if the person ticks the box, which analytics run on every visit and which need permission, the cookies and browser storage in use, how "Near me" on the map uses a location (inside the browser only), and who processes information (Vercel, Resend, PostHog, Google, OpenFreeMap). Every sentence describes what the code does. Linked from the footer, the quote form and the cookie banner.
- **Limit on repeated requests.** A form request is refused once one address has sent 10 in 10 minutes, with a message that it was not sent and the fields kept. The count is in the server's memory (`src/lib/forms/rate-limit.ts`): it stops a simple script, not a flood spread across server instances. A Vercel Firewall rule would be the hard limit and is not set up.
- **Not done.** No lawyer has reviewed the notice. The quote buttons still render only once `RESEND_API_KEY` and `LEAD_NOTIFICATION_EMAIL` are set in Vercel.

### 2026-12-12 The map is linked from every directory page; December DEXA re-read

- **Why.** Zach, 2026-12-12: "I just want all the maps discoverable and updated and seo/aeo linked now."
- **Links to the map.** The map was linked from the header and the city pages only. It is now also linked from: the footer and the sidebar on every page (the sidebar has one entry per service map, and the site search finds them under "map"); the home page hero; the four service hubs, as a button with the live count ("See 83 DEXA scan clinics on the map, in 20 cities"); every state page ("On the map:", one link per city that has a pin); the 19 DEXA city cost guides; `/local-clinics` and its Bay Area and Southern California pages. The links come from `src/components/find/MapLinks.tsx` and render nothing where the map has no pin to show.
- **For search and answer engines.** `/find` has a "Questions about the map" block: six questions, with counts computed from the data, sent as FAQPage JSON-LD from the same text. Each service heading on `/find` shows how many clinics are listed and how many are on the map. `public/llms.txt` and `public/ai.txt` have a Clinic Map entry with the address format of a city's map. `/find` was already in the sitemap (priority 0.9), with one canonical for every view.
- **Map data, read on each clinic's own page on 2026-12-07.** DEXA listings 97 → 109: twelve BodySpec stores added, including Miami (2319 N Miami Ave) and Dallas (6310 Lemmon Ave). DEXA pins 59 → 83. The DEXA price store was regenerated and all 302 rows carry the December date; Fitnescity is $195–$335 depending on the city. The map now plots 908 clinics in 75 cities (913 of 1,131 listings).
- **Prose corrected with it.** The BodySpec vs DexaFit guide is rewritten on December prices (DexaFit $119–199 at the four studios checked); also the DexaFit cost guide, the Boston and New York cost guides, the DEXA hub, the DEXA category FAQ, the DexaFit provider profiles and the two regional pages. BodySpec is described as stores plus mobile stops, no longer as mobile-only.
- **Side effects.** Dallas DEXA is now indexable and shows a typical price. A San Jose DEXA city page exists (noindex until it lists five clinics). Chicago's BodySpec listing no longer claims mobile stops (its page listed one store). On the map, a card with a street address and a mobile service reads "Also runs a mobile unit" instead of "Mobile unit".
- **Not done.** (1) The topical DEXA guides still carry "mobile" wording in their text (the 17 city cost guides were refreshed the same day: entry above). (2) Three addresses have no pin: 8555 Santa Monica Blvd (West Hollywood), 4020 Fremont Hub (Fremont) and 9500 Gilman Dr (La Jolla). (3) Every `?service=…&city=…` view shares the `/find` canonical, so search engines index one map page; a page per service with its own address would be a separate change. (4) BodySpec's Chicago price rows cite the San Francisco page, which carries the same price list.

### 2026-12-06 Guides and hub pages quote BodySpec at its real price

- **What was wrong.** About 30 pages restated BodySpec's price by hand as "$39", "$39.95", "$45" or "$45-50" a scan: 19 city DEXA guides, the BodySpec cost guide (title "From $40"), the cheapest-scan guide, four comparison guides, the guides index, the DEXA hub's chain grid, the two regional pages and the Bay Area / SoCal regional data. $39.95 is the monthly membership, not a scan price.
- **What they say now.** $59.95 for a single scan in most cities, $114.95 for two, memberships from $39.95 a month; New York is $109.95 (membership from $89.95 a month). All read on BodySpec's own city pages on 2026-12-06. Ranges, "cheapest" claims and spread ratios in each guide were recomputed from the new floor. In New York the cheapest single scan cited is now NYC Dexa Scans at $99.
- **Cities that had changed status.** BodySpec is now open in Miami (store at 2319 N Miami Ave), Dallas (store at 6310 Lemmon Ave plus stops across DFW) and the DC area (store in Bethesda, MD): those three guides said "not launched" or "waitlist" and were rewritten. Nashville, Raleigh/Durham, Atlanta, Phoenix and Las Vegas are still waitlists; guides for those cities no longer quote a local BodySpec price.
- **Fitnescity in guides.** New York ($270), Miami ($275; 4-pack $250 a scan) and DC ($230 at the Arlington, VA site) now match the prices read on 2026-12-06. Fitnescity figures for other cities are still the June ones.
- **Follow-ups.** The directory has no BodySpec listing for Miami or Dallas yet (the guides name them; the map does not). The BodySpec vs DexaFit guide still carries January 2025 DexaFit prices and a "(2025)" title. Guides restate prices by hand, so a chain price change means a grep through `src/app/guides`, `src/lib/*-clinics-data.ts` and the hub pages (noted in `CLAUDE.md`).

### 2026-12-06 A chain's price is looked up per city

- **The problem.** A chain keeps one clinic id across its cities (that is the id contract in `scripts/ingest/README.md`), and price rows are keyed by that id. So every city listing of a chain showed the same rows, and the headline took the cheapest. BodySpec New York showed the national $59.95 (New York is $109.95; its membership is $89.95 a month, not $39.95). Fitnescity showed its Arlington price in New York and Miami. BodySpec Nashville showed a verified price although Nashville is still a waitlist page.
- **The fix.** A price row can now carry `places` (a list of `state/city` slugs): the cities it applies to. A row without it applies wherever the clinic is listed. Every lookup made for a listing passes the listing's place (`getStandardDexaPrice(id, place)`, `getCityPricingStats(ids, place)`, the DEXA badge, the map). Clinic ids are unchanged, so `mint_ids.py --check` still passes.
- **Data, read on each clinic's own page on 2026-12-06.** BodySpec: the national rows now apply to Austin, Washington DC, Boston and Denver (each checked); six New York rows added; nothing applies to Nashville, which shows "Waitlist: not scanning in Nashville yet" and "Price not verified". Fitnescity: all 25 rows refreshed and tied to their city (single scan: New York $255 to $270, Miami $260 to $275, Arlington VA $215 to $230; every package rose too). Five listing headlines changed; the New York typical price is $179 (range $109.95 to $270).
- **Also corrected.** BodySpec's provider profile and the DEXA cost answers on `/dexa-scans`, the DEXA category page and the two regional pages said "$40-45 a scan"; they now say $59.95. A med-spa membership fee no longer sets the map's typical price (it has no comparison group).
- **Worth knowing.** Prices read in July are ageing: Fitnescity went up about 6% in five months. The date on each "Price verified" line is honest about that, but a re-crawl of the DEXA store is due. Fitnescity's other city pages (Boston, Denver, Nashville, Raleigh, and others quoted in guides) were not re-read.

### 2026-12-06 Regular prices as the headline; "verified" as a concept

- **The headline price is what anyone pays for one visit.** A membership, or a rate only members get, is listed under it with its label and never in its place. Before this, 20 BodySpec listings led with the $39.95 monthly membership instead of the $59.95 single scan, and 13 med spas led with a members-only rate (Botox at $6 to $12.50 a unit that needs a $95 to $295 monthly plan). Two of the 13 now lead with their regular per-unit rate; the other 11 publish only a membership, so they lead with that fee, labelled "Membership", with the member rate under it. A membership fee is never averaged into a typical price, on the city pages or on the map.
- **How it is enforced.** `scripts/ingest/pricing/merge_to_ts.py` now passes every row through `normalize()` before it writes a store: a recurring plan filed as a `dexa-scan` price becomes `serviceKey: 'membership'`, and a members-only rate becomes the new `priceType: 'member'`. 32 DEXA rows and 37 med-spa rows were refiled; no price, quote or source changed. `src/lib/pricing.ts` also refuses a per-month or per-quarter row as a scan headline. The extraction step is unchanged: it still files these rows the old way and the merge step corrects them.
- **What moved.** BodySpec shows $59.95 with "Membership from $39.95/month" under it (checked against bodyspec.com/pricing-packages on 2026-12-06; the crossed-out $139 there is BodySpec's figure for the average DEXA price, not its own). The typical DEXA price changed in 14 cities (Los Angeles $39.95 to $59.95; the national range now starts at $59.95). The national Botox median went from $11.99 over 27 clinics to $12 over 18, because members-only rates no longer count. BodySpec's 20 directory records were corrected to match.
- **Verified, as a vocabulary.** Every clinic card, on the map and on the four city templates, now says whether its price and its location are verified: "Price verified" (read on the clinic's site, with the month), "Price not verified" (the directory's estimate), "Location verified" (the street address matched US Census address data, so it has a pin) and "Location not verified" (no street address, or no match; listed under its city, off the map). The marks live in `src/components/Verified.tsx` and `src/components/LocationCheck.tsx`; `/find#verified` defines them for readers and links to `/for-clinics`.
- **Where things stand.** Of 1,119 listings, 135 have a verified price (48 of 97 DEXA, 52 of 235 med spa, 22 of 386 weight loss, 13 of 401 hormone) and 889 a verified location. 173 addresses did not match the geocoder and 57 listings have no street address (17 of them mobile DEXA units).
- **Guides.** The DEXA cost guides that described BodySpec as "from $39.95" were corrected the same day (entry above).

### 2026-12-06 Clinic map at `/find`

- **What it is.** One page that plots the DEXA, hormone-therapy, weight-loss and med-spa directories on a map beside a list: a price on the pin where we have verified one, "Quote" where we have not. Filters for service, city, "Near me" (the location stays in the browser) and verified prices only; a typical price when at least three listed clinics price the same thing; each card opens to the clinic's other verified prices with the source link. On a phone the list is a sheet over the map that drags between three heights.
- **Coverage.** 884 clinics are pinned, in 74 cities (889 of 1,119 listings). 173 addresses did not match and are listed in `scripts/geo/unmatched.csv`; 57 listings have no street address. Unpinned clinics still appear in their city's list, marked "Location not verified".
- **Where the data comes from.** Coordinates: the US Census geocoder, stored by address in `src/data/geo/clinic-coordinates.json` (`npm run geo:clinics` adds new addresses; hand corrections go in `scripts/geo/manual-pins.json`). Prices: the same verified pricing stores the city pages use (`src/data/pricing/`), built into one JSON file per service at `/find/data/<service>` by `src/lib/find/listings.ts`.
- **No map fees.** MapLibre GL draws OpenStreetMap tiles served by OpenFreeMap: no key, no per-view charge. It is a free public service with no uptime promise; if it becomes a problem the tiles can be self-hosted or the `STYLE` address in `src/components/find/ClinicMap.tsx` pointed elsewhere.
- **Search.** `/find` is indexable, in the sitemap, canonical to itself whatever the `?service=…&city=…` view, and lists every city guide as plain links under the map. The header has a "Map" link and each city page links to its own clinics on the map.
- **Quote requests.** The "Rather hand it off?" block sits under the list (inside the closed sheet on a phone) and every card has "Request a quote". Like every quote button, they render only once the two email settings exist.
- **Known gaps.** (1) Fixed the same day, see the entry above: membership prices had been filed as per-scan prices, so city pages showed "$39.95/month" for BodySpec. (2) Few clinics outside DEXA and med spa have a verified price yet (13 of 401 hormone, 22 of 386 weight-loss), so those maps are mostly "Quote" pins. (3) Medical-tourism clinics abroad are not on the map.

### 2026-12-06 Request a quote, site-wide

- One quote dialog for the whole site (`src/components/quote/`). Buttons: the header (desktop, phone, and the menu drawer), a band above the footer links, the home hero, clinic cards on the DEXA, hormone, weight-loss and med-spa city pages, the Bay Area and Southern California local-clinic cards, the Mexico and Panama stem-cell cards, a section callout and every researched record on the destination hubs, and each clinic in the verified destination price tables.
- Requests use the existing contact pipeline as a new `quote_request` type: name, email, what and where, optional phone, timing and note, the clinic whose button was pressed, and an opt-in to share with clinics (off by default). Reply-to is the requester.
- **Not live until configured.** Buttons render only when `RESEND_API_KEY` and `LEAD_NOTIFICATION_EMAIL` are set in Vercel and a deployment has run. Until then the site is unchanged. The sender must also be verified in Resend: verify vitalityscout.com there, or set `LEAD_FROM_EMAIL` to a sender that is.
- A floating bar at the bottom of every page ("Rather hand it off?") opens the same form. It can be dismissed for the visit, hides at the footer, and is off on `/for-clinics` and `/centurioncoach`. `/search` also has the offer under its results.
- City pages and `/search` tell the form what they list, so a request made from the header, footer or floating bar arrives with the service and place filled in.
- Measurement, and how to add the button to a new template: [`docs/growth-measurement.md`](docs/growth-measurement.md#quote-requests).
- Not done: there is no privacy policy page, and the form collects contact details with a health-related request; the only bot check is a hidden field, with no rate limit; `/beta` and the health-system pages have no button.

### 2026-10-18 Index cuts + 9 national cash-pay cost guides

- **Index bar raised** (`src/lib/indexability.ts`, now the single source of truth for page existence vs indexing): city grid pages index at ≥5 clinics (pages still exist at ≥3), state pages need ≥2 indexable cities, med-spa counts only independent clinics, and provider profiles are noindexed when off-mission (insurers, pharma, drug databases), not re-verified since 2025-07-01, or under 100 editorial words. Every affected page stays live as noindex,follow, so no URL 404s.
- **New guides** (`/guides/…`): `hearing-aids-cost`, `vasectomy-cost`, `physical-therapy-cost`, `std-testing-cost`, `mammogram-cost`, `birth-control-cost`, `hair-loss-treatment-cost`, `invisalign-cost`, `direct-primary-care-cost`. Each guide was researched against provider pages, then independently re-verified (anchor prices confirmed or corrected; other numbers attributed to linked sources). Each carries a visible "Prices checked October 18, 2026" stamp and has no `reviewedBy` claims.
- **Net effect on a clean build**: indexable pages 798 → 633, sitemap 480 → 394, zero noindexed URLs in the sitemap, and all 18 pages with recorded search/analytics traffic still indexable.
- **Internal links**: five new RelatedGuides clusters (womens, primary-care, dental-care, cash-procedures, local-care), with hub cluster links enabled for dental, surgery, primary_care, womens-health and /local-clinics. Previously unclustered guides (LASIK, colonoscopy, US dental, sleep study) now get hub and sibling links.
- **Consistency fixes**: STI prices in `everlywell-vs-letsgetchecked`; the Solis provider record no longer claims self-pay figures Solis has stopped publishing.
- **Follow-ups**:
  - The verifiers flagged repo prices that have drifted from what providers list today: Hims/Ro hair-loss prices in `src/lib/telehealth-dtc.ts`, plus small notes in `/guides/sesame-vs-mdlive-teladoc-cost`.
  - A web-search budget (200 calls per turn, shared by all agents) limits how many guides one session can research. Run batches of 3–4 guides per turn.

### 2026-10-18 SEO audit (partial)

- Full write-up: [`docs/seo-audit-2026-10-18.md`](docs/seo-audit-2026-10-18.md); 42 machine-readable findings in `docs/seo-audit-2026-10-18-findings.json`. Four of ten lenses completed (indexation, quality, on-page, schema); five headline claims hand-verified; no adversarial pass.
- Google's "Discovered – not indexed" is **not** a technical block: 20 live-sampled URLs are clean and the live sitemap matches the build. It is a crawl-priority / site-quality signal: about 229 of 797 indexable URLs dilute the site (thin 3–4-clinic city grids, single-city state pages, California med-spa chain stubs, 315 thin provider pages left out of the sitemap but indexable).
- Trust/accuracy fixes queued: `reviewedBy` "Editorial Team" on 144 pages contradicts `/editorial-policy`; hardcoded `dateModified`; stale 2024/2025 years; 803 of 807 pages declare the homepage as `og:url`; publisher logo 404.
- The ED guide's title lost its price/brand anchors in `b1e6e6b` (Sept 19), right after its Bing CTR breakout. Pull fresh Bing data for it before any further snippet change.
- Next: the "Now" table in the audit, then raise the index bar in `src/lib/indexability.ts`. New guides only in sprints that also cut the indexable count.

### 2026-11-02 Thailand and Colombia rebuilt on the six-question hub, with HA Thailand and REPS directories

- `/destinations/thailand` and `/destinations/colombia` now render sourced dossiers (82 research sources each, plus profile sources) from `src/lib/destinations/dossiers/{thailand,colombia}.ts`. Existing guides (two each) were not rewritten; they got the journey rail, one stale "(2024)" title was de-yeared, and both countries got sidebar groups and related-guides clusters. State Department levels were read live in a browser: Thailand Level 1 (issued 2026-07-07, Level 2 for the Cambodia border and Yala, Pattani, Narathiwat); Colombia Level 3 (issued 2026-03-31; Level 4 Arauca, Cauca except Popayán, Valle del Cauca except Cali, Norte de Santander, Venezuela border).
- Profiles: Thailand 37 (14 hospitals, 5 dental, 1 eye, 10 cosmetic and gender-affirming surgery, 3 IVF, 1 hair, 1 stem cell, with HA level and expiry taken per hospital from the HA Institute data to 2026-08-31); Colombia 36 (12 accredited hospitals, 2 dental, 2 bariatric, BioXcellerator and other regenerative clinics, and 16 SCCP-listed plastic surgeons or surgical clinics in Medellín, Cali, Bogotá, Barranquilla and Cartagena, including Plastikos Cirujanos with the 2025 Alicia Stone death and temporary closure recorded; none of the 16 publishes prices or names an anesthesiologist). The JCI directory, Thai Medical Council lookup, HSS licence database and ReTHUS all blocked or require per-ID lookups, so those statuses are recorded as claimed.
- `/destinations/thailand/directory`: 1,596 hospitals on the HA Thailand certificate-status list (primary-care centres excluded), by province and affiliation, with category by certificate class (16 Advanced HA, 947 HA, 279 developmental, 80 program-specific, 274 none) and expiry badges. Names are Thai as published; the website domain is the English identifier. The HSS licence database refuses connections from outside Thailand, so licensing itself is not shown. Builder: `scripts/registries/build-thailand.py` from the scrape in `docs/research/medical-tourism-2026-10/registries-thailand/`.
- `/destinations/colombia/directory`: 15,826 private IPS sites from REPS (datos.gov.co mirror of the Ministry register, cut 2026-03-12), by department and municipality, categorised with the November 2022 capacity report: 869 sites with operating rooms, 361 inpatient without, 6,906 outpatient, 7,690 not in the 2022 report. The services table (which site is habilitado for cirugía plástica) sits only on the Ministry portal, which blocks non-Colombian connections; the pages say so. Builder: `scripts/registries/build-colombia.py`. Also archived: SCCP member list (1,041 names and cities, contact columns stripped) and the Icontec accredited list (60 institutions).
- Limits: Thai hospital names untranslated; Colombia independent professionals (54,657 sites) excluded; Bogotá outpatient pages are long (about 1,500 rows) because REPS has no sub-city field.

### 2026-10-30 Mexico rebuilt on the six-question hub, with a CLUES registry directory

- `/destinations/mexico` now renders the sourced six-question hub from `src/lib/destinations/dossiers/mexico.ts` (76 dossier sources plus profile sources). The 21 existing Mexico guides were not rewritten; they got the journey rail, eight stale "(2024)/(2025)" titles were de-yeared, and a Mexico sidebar group and related-guides cluster were added. The Turkey-vs-Mexico guide is pinned to the Turkey journey because it now sits in two.
- 41 clinic profiles (Baja and border 21, interior and east 20) from agent JSON in `docs/research/medical-tourism-2026-10/profiles/mexico-*.json`, listed not ranked. Verification limits recorded in every record: the CMCPER plastic-surgery directory sits behind Cloudflare, the JCI directory returned 403, and the SEP cédula portal was down on October 30, 2026, so board and JCI claims are marked as claimed. US State Department levels were read live in a browser (advisory issued May 29, 2026): Level 4 Colima, Guerrero, Michoacán, Sinaloa, Tamaulipas, Zacatecas.
- Registry finding that changed the copy: the Consejo de Salubridad General list of establishments with a valid certificate, consolidated to September 1, 2026, has 15 entries nationwide and none in Baja California or Sonora (86 in May 2024). Marketplace "CSG-certified" claims for Tijuana hospitals do not match it.
- `/destinations/mexico/directory`: 5,877 private-sector establishments in operation from the federal CLUES catalogue (DGIS, September 2026 release): 3,687 inpatient hospitals, 313 clinics, 744 physician offices, 600 unspecified outpatient units, 523 laboratories, 10 regenerative units or stem-cell banks. Pharmacy consulting rooms (11,256), mobile units, blood banks and warehouses are excluded. CSG-certified rows carry a badge (4 of 15 matched by name). Built by `scripts/registries/build-mexico.py` from the SMP extract script archived in `docs/research/medical-tourism-2026-10/registries-mexico/`. Known gap stated on every page: dental offices and many cosmetic clinics are not in CLUES at all (Los Algodones has one entry).
- Also archived for a later surgeon and dentist layer: Consejo Mexicano de Cirugía General certified-surgeon directory (7,723 rows with expiry dates, scraped October 30, 2026), Asociación Dental Mexicana certified dentists (1,998), and the Baja California Health Tourism Cluster catalogue (362 cards, industry list).
- Not done: no new Mexico guides; no Reynosa or Matamoros profiles (Level 4); CLUES page is http-only so the https Excel file is the cited source.

### 2026-10-30 Official-registry directories and wider clinic profiles (Turkey, South Korea)

- Why: the hubs profiled 12 and 17 providers while the official lists hold 4,639 (Turkey Ministry of Health health-tourism authorized facilities, four PDFs dated 2026-10-27) and 4,412 (Medical Korea registered institutions, October 2026). The pages read as if the profiles were the field. They now state the registry total with a source, call the profiles a researched subset, and link to a full directory.
- `/destinations/{turkey,south-korea}/directory`: overview (search form, counts by licence type, every province or region), `/directory/[region]` grouped by district with a client-side filter, `/directory/[region]/[category]` for regions over 300 rows (İstanbul, Antalya, Ankara, İzmir, Seoul, Gyeonggi, Busan), `/directory/[region]/[category]/[district]` when a category list exceeds 400 rows (Seoul clinics, İstanbul private practices and dental), and a `force-dynamic` noindex `/directory/search?q=`. Region and category pages below the grid index bar (5 rows) are noindex and omitted from the sitemap. Each page states what being on the list legally means and does not mean, the publication date, and the official lookup.
- Data: `src/data/registries/{turkey,south-korea}.json`, generated by `scripts/registries/build-turkey.py` (pdfplumber over the four Ministry PDFs) and `scripts/registries/build-korea.py` (the portal's 736 list pages, 6 rows each). Never hand-edit; re-run when the regulator republishes (Turkey banner says lists updated 2026-10-05; Korea footer says October 2026). `tests/registries.test.mjs` checks totals, ids, categories and labels.
- Profiles: 32 new Turkey records (10 hospital groups, 3 eye, 3 dental, 10 hair, 3 rhinoplasty, 3 bariatric) and 16 new Korea records (9 from the 26-entry KAHF list, 4 hospital international centers, 3 derm/dental) merged from agent JSON in `docs/research/medical-tourism-2026-10/profiles/`. Hub profiles are now grouped by type in collapsible records with stable `#clinic-<slug>` anchors; `registryMatch` on a profile badges its rows in the directory and deep-links back.
- Known limits: the Turkish list has facility type but no specialty, no certificate numbers or dates, and uses legal names (Smile Hair, Hermest, Civas, Diamond Hair, Dr. HE, Clinic Mono not matched by brand); Korea rows carry type, region and contact but no specialty or languages. JCI directory blocked automated checks, so JCI claims are marked as claimed. Several provider sites blocked fetching (Medical Park, Medipol, Dünyagöz, Batıgöz, Civas; Chosun University Hospital) and their records say so.

### 2026-10-30 Turkey and South Korea medical-tourism journeys rebuilt

- `/destinations/turkey` and `/destinations/south-korea` now render a sourced six-question hub (what people go for, the clinics, prices, what to expect, travel, how to book) from dossiers in `src/lib/destinations/dossiers/`. Each dossier carries 12 (Turkey) and 17 (Korea) provider records stating only what the provider's own pages, the government registry and the press say: registration or licence status, named surgeons and anesthesiologists, published prices, regulator actions and exact booking channels. Nothing is ranked.
- New components: `DestinationHub`, `JourneyRail` and `JourneyNext` (rail on every Turkey/Korea guide), `src/lib/destinations/journeys.ts`. The Medical Tourism sidebar group is restructured into Start Here, Turkey, South Korea, Other Destinations and By Procedure. Other destinations keep the legacy template.
- Four new guides: Korea health screening cost (five published hospital menus), Korea dermatology cost (nine published Seoul clinic menus), how to verify a Korean clinic, how to verify a Turkish clinic's health-tourism licence. Existing guides were not rewritten; seven stale "(2024)/(2025)" titles were de-yeared, one broken link fixed, and the Turkey visa box corrected.
- `npm run test:destinations` enforces that every journey link resolves, every source is https and dated, every number-bearing row cites a source, each dossier has at least 8 clinic profiles with booking channels, and no data-vintage stamps are stale.
- Research reports with numbered sources are in `docs/research/medical-tourism-2026-10/`. Known data limits: Korea procedure prices outside published menus are agency ranges; Turkey package prices are clinic marketing; Smile Hair Clinic and Hermest could not be matched by brand to the Ministry of Health PDFs; JCI counts were not verified against the JCI directory.
- Facts to re-check before 2027: Korea K-ETA waiver (expires 2026-12-31), Turkey TÜSKA accreditation deadline (end 2026), Dentakay implant prices (valid to 2026-12-31), Ppeum event prices (expired 2026-10-31).

### 2026-09-21 Vercel Analytics coverage restored

- The consent gate introduced in `b1e6e6b` (first served by the `b7750c3` production deployment, Ready 2026-09-19T20:01:14Z) mounted Vercel Web Analytics and Speed Insights only after analytics consent. Vercel counted 1,401 visitors in the seven UTC days before September 20 and 2 across September 20-21, while Bing still recorded search clicks and Vercel usage sat near 11% of the Hobby event limit. That was a measurement-coverage change, not a traffic loss or a quota stop.
- `VercelMetrics` now mounts both SDKs for every visit again; the sanitizer moved to `src/lib/tracking/vercel-metrics.ts` and is pinned by growth tests. The consent banner now states that anonymous, cookieless traffic counts always run and the decline choice is "Basic only". PostHog and GA4 remain consent-gated. What Vercel still receives (referrer, device, coarse geo) and the coverage-gap rule are in `docs/growth-measurement.md`.
- Speed Insights stays dark until its project-level toggle (off since 2026-09-16) is re-enabled; on the Hobby plan that is free but its 10,000 data points/month may be why it went dark.
- Restore deployed as `dpl_3Qv1ULT68nfsUCV5e9g7LunfsobH` (`996713a`), Ready 2026-09-22T04:47:56Z, and verified live: a no-consent visit sent a path-only Vercel pageview and no PostHog or Google request. Evidence and boundaries: `docs/growth/vercel-analytics-restore-2026-09-21.md`.

### 2026-09-20 Google Analytics API access

- Added a reusable, fixed-property CLI using the existing service-account credential and workflow dependencies. No new keys, copied secrets, MCP server or third-party connection is required.
- Live status, aggregate report, realtime and no-write preview checks passed, along with 15 mocked CLI tests and the full 930-page site build. The CLI labels generic reports as not excluding QA activity.
- Existing inherited Viewer access is confirmed. Property-only Editor access is staged for the existing account but remains unsaved pending the required access-expansion confirmation. The current CLI write operation is limited to disabling Enhanced Measurement with explicit `--apply` and independent readback.
- Commands and verification: `docs/growth/google-analytics-api-access.md`.

### 2026-09-17 ED growth and measurement implementation

- Live baseline: ED earned 247 Bing clicks in four provider weekly buckets versus 7 previously; Google reports the ED URL discovered but not indexed. Exact source/date boundaries and a sanitized aggregate snapshot live in `docs/growth-baseline-2026-09-17.md` and `docs/growth/`.
- Preserved the ED ranking URL and H1. Added official-source offer data, all-in fill examples, limitations and provider CTAs; new distinct BlueChew cost and sildenafil cost guides; methodology page; reciprocal cluster and homepage/hub discovery links.
- Men's-health comparisons use the same offer data and remove duplicate Hims/Ro entries. MRI guide adds practical direct provider handoffs.
- Added service-scoped approved referral configuration. Direct public provider URLs remain the default; no partnership or commission is represented as approved.
- Measurement work separates consented provider clicks and received-contact events, strips contact values and whole URLs from analytics, and requires operational delivery before reporting form success. New consent handling requires a fresh post-deployment baseline.
- Partner application packet and reporting runbook are prepared. Production configuration currently lacks a contact-delivery service/recipient and approved referral URLs; those remain activation dependencies.
- Released September 19 in `b1e6e6b`, followed by PostHog transport correction `81e9494`. Live delivery verified one QA pageview and one provider click, with no checked contact fields or raw query strings. The new funnel baseline begins no earlier than September 19 at 19:54 UTC; see `docs/growth/release-2026-09-19.md`.
- Validation: 19 regression tests, TypeScript and the full 930-page production build pass. Mobile/desktop browser review verified provider destinations, correct canonicals, expandable terms, no mobile page overflow, privacy controls and unavailable-form fallbacks. Existing provider-data lint warnings remain unchanged.
- Google Analytics was re-enabled after authorized browser authentication on September 19. Enhanced Measurement is disabled; consented explicit events were verified on the live site alongside PostHog. GA4's separate conservative reporting boundary is 23:22 UTC. See `docs/growth/google-analytics-reactivation-2026-09-19.md`; the earlier paused period stays separate.
- The existing daily and weekly Hatchet schedules are enabled; their reporting prompts were migrated and synchronized to the worker. See `docs/growth/schedule-migration-2026-09-17.md` for verification and the deployment-cutover requirement.

### 2026-09-05 money-comparison Batch C (WW Med+ vs Ro Body vs Noom Med, Fountain vs Henry Meds, Ulta vs Quest vs Labcorp)
- New guides only: `/guides/weightwatchers-med-vs-ro-body-vs-noom-med`, `/guides/fountain-vs-henry-meds-trt`, `/guides/ulta-vs-quest-vs-labcorp-ondemand`
- Official cash prices as of September 5, 2026 (weightwatchers.com/us/plans, ro.co/weight-loss/pricing, noom.com/med/pricing, fountaintrt.com, henrymeds.com/treatments/trt, ultalabtests.com, questhealth.com, ondemand.labcorp.com)
- Visit CTAs mid + bottom via `BrandCtaGrid` — plain brand URLs / `/providers/*` only; no Impact/FlexOffers IDs
- Registered on `/guides` index; existing guide pages, hubs, and `related-guides.ts` left untouched (parallel batches)

### 2026-09-05 Batch B — medical-tourism money guides (All-on-4, FUE, sleeve)
- New guides only: `/guides/all-on-4-los-algodones-cost`, `/guides/fue-hair-transplant-istanbul-cost`, `/guides/gastric-sleeve-tijuana-cost`
- Official clinic / brand list prices as of September 5, 2026 (Sani, Algodones Dental Center, Dental Solutions, Aspen, Cosmedica, CareCredit, ALO Bariatrics, WeightWise; LIMARP/OCC as quote-only JCI filters)
- Mid + bottom `BrandCtaGrid` Visit CTAs — plain clinic URLs / `/providers/*` only; no Impact/FlexOffers IDs; no commission claims
- Quote/intro stub: `#quote` + a `mailto:` link to the team inbox (labeled “not an instant quote”)
- Registered on `/guides` index; light see-also on `/medical-tourism` and `/guides/cash-pay-healthcare-map`; `related-guides.ts` left to Batch A

### 2026-09-05 money-comparison guides (Hims vs Ro, Sesame vs MDLive/Teladoc, Function vs Superpower)
- New guides only: `/guides/hims-vs-ro-cost`, `/guides/sesame-vs-mdlive-teladoc-cost`, `/guides/function-vs-superpower-cost`
- Official cash prices as of September 5, 2026 (hims.com, ro.co, sesamecare.com, mdlive.com, teladochealth.com, functionhealth.com, superpower.com)
- Visit CTAs mid + bottom via `BrandCtaGrid` — plain brand URLs / `/providers/*` only; no Impact/FlexOffers IDs
- Registered on `/guides` index; existing guide pages and hub pages left untouched (parallel RelatedGuides PR)

### 2026-09-04 content batch 1 (CTA upgrades + TRT 2026 + cash telehealth)
- CTA upgrades (no full rewrites) on ranking guides that named brands without conversion UI: `/guides/online-ed-treatment` (Hims/Ro/BlueChew), `/guides/ro-body-weight-loss-cost` (Ro Body + Hims), `/guides/allergy-testing-cost` (Everlywell/Quest/Labcorp), `/guides/full-body-mri-scan-cost` (Prenuvo/Ezra/Function), `/guides/function-health-review` (membership CTA + `/labs`)
- Shared `BrandCtaGrid` matches mens-health/compare “Visit Site →” styling; `rel="nofollow sponsored noopener noreferrer"`; no Impact IDs
- TRT 2026 refresh: `/guides/best-online-trt-clinics` title/H1/schema/FAQ/dateModified → 2026; published prices for Fountain, Marek, TRT Nation, Henry Meds, Hone, Maximus with all-in monthly math and as-of hedges
- New guide: `/guides/cash-pay-telehealth-visits` — Sesame-shaped cash visit prices vs urgent care/ER ranges; registered on `/guides` and linked from `/telehealth` + cash-pay map “near you” bucket

### 2026-09-04 SEO/content batch (pending ship)
- New guides: `/guides/cash-pay-healthcare-map`, `/guides/donor-egg-ivf-abroad`, `/guides/turkey-dental-cost`
- Permanent redirect: `/destinations` → `/medical-tourism` (no thin destinations index)
- Guides index: de-orphaned existing cost/financing pages (Mexico/Costa Rica dental & bariatric prices, TRT cost, HSA/tax/paying cluster, insurance-abroad pages) plus the three new slugs
- Scope limit: no sitewide hospital-average hub rewrites; honest US cash comparators (SCO knee $17,679, US sleeve bundles ~$9,995) only on the map page

### 2026-09-04 Content batch 2 — monetization cluster (pending ship)
- Refreshed official prices as of September 4, 2026 on Quest vs Labcorp, cheapest blood-test panels, online therapy cost, BetterHelp vs Talkspace, and CGM without diabetes
- New money guide: `/guides/noom-vs-weightwatchers-cost` (WW Core/Core+/Med+ vs Noom Weight/Med; links to `/glp1` and existing GLP-1 cost guides)
- Conversion CTAs use plain brand URLs only (no Impact IDs; no active-commission claims)

---

## 🧭 Current Reality (June 2026)

The site has grown well beyond the 2024 snapshot below. Verified footprint:

- **51 long-form guides** under `/guides`
- **3 programmatic local clinic-directory verticals** — `hormone-therapy`, `weight-loss`,
  `dexa-scans` — each wired for **14 states** with city-level pages (e.g. 258 hormone
  clinics in TX alone). Pattern lives in `src/data/*-clinics-*.ts` + `*-clinics-index.ts`.
- **Medical tourism**: 147 providers across 14 destinations + deep guide/cost coverage
- **Telehealth money pages**: `labs`, `glp1`, `trt` (+18 providers)
- **Traditional healthcare**: 50 states + California regional/health-system deep dive
- **Longevity / stem cells**: hub + US regions + intl stem-cell directories
- **Healthcare resources**: insurance (13), pharma (13), drug registry (10)
- **Infra**: auto-discovering sitemap (no dead URLs), JSON-LD across pages, `llms.txt`/AEO

### Active Expansion Mandate
Broaden coverage to **all primary cash-pay services** across three pillars:
(1) in-person medical care, (2) in-person wellness & aesthetic services, (3) e-commerce
telehealth / personal products for health, wellness, longevity, and performance.

**Agreed build sequence:**
1. ✅ **Longevity & Performance e-commerce** — *shipped* (`/longevity-performance` hub +
   `/cgm`, `/longevity-rx`, `/peptides`, `/supplements`, `/recovery-tech`). Data in
   `src/lib/performance-products.ts`; rendered by the generic `CompareCategoryPage`.
2. ✅ **DTC telehealth money pages** — *shipped* (`/mens-health` (ED & hair), `/skincare`,
   `/womens-health` (menopause/HRT), `/mental-health` (therapy & psychiatry)). Data in
   `src/lib/telehealth-dtc.ts`; integrated into the `/telehealth` hub. Both pillars share
   `src/components/CompareCategoryPage.tsx` (section-aware) via thin adapters.
3. ✅ **Med-spa & aesthetics directory** — *engine shipped + seeded* (`/med-spa` hub +
   `/med-spa/[state]/[city]`, CA + TX metros). Types in `src/lib/medspa-clinic-types.ts`,
   real national-chain seed via `src/data/medspa-chains.ts` (NO fabricated local NAP), index
   with thin-content guard in `src/data/medspa-clinics-index.ts`. **Next:** add verified local
   independent listings + more states (FL, NY, AZ already stubbed) via the scraping pipeline.
4. ✅ **Fill empty clinical categories** — *shipped*. Added real providers to `vo2max`
   (PNOĒ, DexaFit, Fitnescity), `iv` (Drip Hydration, Restore, Hydreight), `orthopedic`
   (Apollo, Bumrungrad, Galenia), `cardiac` (Narayana, Fortis Escorts, Bumrungrad), and
   `vision` (Dünyagöz, Centre for Sight, CODET). No more thin "coming soon" pages.
   (`longevity` category intentionally left empty — served by the editorial `/longevity` hub.)

### Known SEO Gaps / Tech Debt
- `CONTENT_OVERVIEW.md` page/word counts are stale (still say 190 pages).
- Med-spa directory currently seeds national chains only; add verified local independents.

---

## 📊 Current State

### Site Overview
- **Total Pages:** 190 static pages (up from 175)
- **Content:** ~40,000 words of SEO-optimized content
- **Providers:** ~40 vetted providers across 15 categories
- **Geographic Coverage:** All 50 US states + 12 international destinations
- **National Health Systems:** 21 detailed Honor Roll hospital pages
- **Longevity Vertical:** Complete hub + 4 US regions + 7 international guides

### Infrastructure ✅
- [x] Next.js 14 app deployed on Vercel
- [x] Custom domain (vitalityscout.com) configured
- [x] Analytics (Vercel Analytics installed)
- [x] SEO infrastructure (robots.txt, ai.txt, sitemap.xml)
- [x] Schema.org markup on 12 top pages
- [x] Google Search Console connected
- [x] 100% mobile responsive

### Content Structure ✅

**5 Main Category Hubs:**
1. `/telehealth` - Labs, GLP-1, TRT (3 services)
2. `/local-clinics` - DEXA, VO2 Max, IV, Longevity (4 services)
3. `/medical-tourism` - Dental, Hair, Bariatric, Plastic, Fertility, Orthopedic, Cardiac, Vision (8 procedures)
4. `/traditional-healthcare` - All 50 US states with regional breakdowns
5. `/longevity` - US clinics by region + international stem cell destinations

**Educational Content:**
- 16 comprehensive guides (~25,000 words)
- 5 FAQ sections (~7,000 words)
- 12 destination guides (Mexico, Turkey, South Korea, Thailand, India, Costa Rica, Spain, Czech Republic, Panama, Colombia, Cayman Islands, Dubai)
- 50 state pages with 200+ regional breakdowns
- 4 US longevity regional pages (CA, FL, TX, NY)

**Provider Directory:**
- Labs: 7 providers (SuperPower, Rythm, Marek, Function, InsideTracker, Everlywell, LetsGetChecked)
- GLP-1: 5 providers (Hims/Hers, Ro, Noom, Calibrate, Found)
- TRT: 5 providers (Fountain, Marek, TRT Nation, Henry Meds)
- DEXA: 2 providers (BodySpec, DexaFit)
- Dental (Mexico): 4 clinics
- Hair (Turkey): 4 clinics
- Bariatric (Mexico): 3 centers
- Plastic (Korea): 5 clinics
- Fertility (Europe): 4 centers

### SEO Status ✅
- **Google Search Console:** Verified, sitemap submitted
- **Bing Webmaster:** Verified; API reporting live (see `scripts/growth/README.md`)
- **Schema Markup:** 12 top pages (hubs + guides)
- **Indexing:** In progress (expect 24-72 hours for initial indexing)

---

## 💰 Money Pages vs Supporting Pages

Understanding which pages drive revenue vs. which pages build authority is critical for prioritization.

### Money Pages (Conversion-Focused)
These pages are designed to convert visitors into revenue through affiliate clicks, lead gen, or referrals.

| Page Type | URLs | Monetization Method |
|-----------|------|---------------------|
| **Telehealth comparisons** | `/labs`, `/glp1`, `/trt` | Affiliate links to providers (Hims, Ro, Everlywell, etc.) |
| **Individual provider pages** | `/providers/[slug]` | Direct CTA → affiliate conversion |
| **Local clinic categories** | `/dexa`, `/vo2max`, `/iv`, `/longevity` | Lead gen, booking referrals |
| **Medical tourism procedures** | `/dental`, `/hair_transplant`, `/bariatric`, `/plastic_surgery`, `/fertility` | Clinic referral fees, lead gen |
| **Destination + procedure** | `/destinations/mexico`, `/destinations/turkey` | High-intent users → clinic CTAs |

**Characteristics of Money Pages:**
- Comparison tables with clear CTAs
- "Best for" recommendations
- Pricing information
- Direct links to providers/clinics
- Users have purchase/booking intent

### Supporting Pages (Authority & Traffic)
These pages build topical authority, rank for informational keywords, and funnel users to money pages.

| Page Type | URLs | Purpose |
|-----------|------|---------|
| **Guides** | `/guides/glp1-weight-loss-complete-guide`, etc. | Rank for "how to" queries → link to money pages |
| **FAQs** | `/faq`, `/faq/glp1`, `/faq/medical-tourism` | Answer questions → build trust → internal links |
| **Traditional healthcare** | `/traditional-healthcare/[state]` | Local SEO traffic, authority building |
| **Health system pages** | `/health-systems/[slug]`, `/california/health-systems/[slug]` | Informational, no direct monetization yet |
| **Hub pages** | `/telehealth`, `/local-clinics`, `/medical-tourism` | Navigation/discovery → route to money pages |

**Characteristics of Supporting Pages:**
- Educational/informational content
- Internal links to money pages
- Build E-E-A-T (Experience, Expertise, Authority, Trust)
- Target top-of-funnel keywords
- May include soft CTAs to money pages

### Current Monetization Gaps

| Section | Status | Opportunity |
|---------|--------|-------------|
| Telehealth | ✅ Ready | Apply to affiliate programs, add tracking |
| Local Clinics | 🔴 Empty | Build out providers, then monetize |
| Medical Tourism | 🟡 Partial | Add lead capture, clinic partnerships |
| Traditional Healthcare | 🔴 No monetization | Add cash-pay alternative CTAs, Centurion spotlight |

### Internal Linking Strategy
Supporting pages should always link to relevant money pages:
- Guides → Category comparison pages
- FAQs → Relevant provider pages
- Traditional healthcare → Cash-pay alternatives (telehealth, local clinics)
- All pages → Centurion spotlight where relevant

---

## 🎯 Top 6 Current Priorities

### Priority 1: Build Out Local Clinics Section
**Status:** 🟡 Longevity Complete, 3 Categories Remaining
**Sprint:** Next

**Current State:**
- DEXA Scans: 2 providers listed (BodySpec, DexaFit) but minimal detail
- VO2 Max: 0 providers
- IV Therapy: 0 providers
- Longevity Clinics: ✅ COMPLETE - Hub + 4 regional pages + 7 international guides

**What Needs to Be Done:**
1. **Research & add providers for each category:**
   - DEXA: Expand BodySpec/DexaFit profiles, add 3-5 more regional options
   - VO2 Max: Research top 5 providers (PNOE, VO2 Master, clinic chains)
   - IV Therapy: Research national chains (IV Bars, Drip Hydration, local options)
   - Longevity: Research clinics (Fountain Life, Human Longevity, Function Health clinics)

2. **Create rich provider profiles with:**
   - Service offerings & pricing
   - Locations/coverage areas
   - What to expect during visit
   - Pros/cons
   - Who it's best for

3. **Build category landing pages similar to telehealth:**
   - Comparison tables
   - "Best for" recommendations
   - Educational content about each service

**Why Important:**
- Huge gap in current offering (4 empty categories)
- Local search intent = high conversion potential
- Competitive advantage (few comprehensive local clinic directories exist)
- Revenue opportunity via lead gen/affiliate

**ETA:** 1-2 weeks for full buildout

---

### Priority 2: Expand Tier 1 & 2 States to California Depth
**Status:** 🟡 California Complete, 11 States Remaining
**Sprint:** Next

**What We Built for California:**
- ✅ State overview page with all 10 regions
- ✅ Anchor navigation to jump to any region
- ✅ Regional detail pages (`/california/bay-area-san-francisco`)
- ✅ Individual health system detail pages (`/california/health-systems/[slug]`)
- ✅ 40 health systems with full comparison data (bestFor, considerations, specialties)
- ✅ Honor Roll hospitals link to `/health-systems/[slug]` national pages

**States Needing This Treatment:**
- **Tier 1 (Highest Priority):**
  - Texas (11 regions, 45+ hospitals) - MD Anderson, Houston Methodist
  - Florida (9 regions, 40+ hospitals) - Mayo Clinic Jax, AdventHealth
  - New York (8 regions, 40+ hospitals) - NYU Langone, MSK
- **Tier 2:**
  - Pennsylvania (10 regions, 35+ hospitals) - Penn Medicine, UPMC
  - Illinois (10 regions, 40+ hospitals) - Northwestern, Rush
  - Ohio (8 regions, 35+ hospitals) - Cleveland Clinic, OSU Wexner
  - Georgia (10 regions, 35+ hospitals) - Emory, Piedmont
  - North Carolina (9 regions, 30+ hospitals) - Duke, UNC
  - Michigan (8 regions, 30+ hospitals) - Michigan Medicine, Beaumont
- **Tier 3:**
  - Arizona (7 regions, 25+ hospitals) - Mayo Clinic Phoenix, Banner
  - Colorado (10 regions, 35+ hospitals) - UCHealth, SCL Health

**For Each State, Create:**
1. Custom state page at `/traditional-healthcare/[state]/page.tsx`
2. Regional pages at `/traditional-healthcare/[state]/[region]/page.tsx`
3. Health system detail pages at `/traditional-healthcare/[state]/health-systems/[slug]/page.tsx`
4. Data file at `/lib/[state]-healthcare-data.ts`
5. Link Honor Roll hospitals to existing `/health-systems/[slug]` pages

**Why Important:**
- Creates 100+ additional rankable pages per state
- Deep local SEO opportunity ("Houston hospitals comparison")
- Differentiates from thin directory sites
- Already have the data, just need the pages

**ETA:** 1-2 days per state (11-22 days total)

---

### Priority 3: Initial Traffic & Social Sharing
**Status:** 🟡 In Progress (60% complete)

**Completed:**
- [x] Submit to Bing Webmaster Tools
- [x] Manually request indexing for top 15 URLs in Google Search Console
- [x] Google Search Console sitemap submitted

**Remaining Tasks:**
- [ ] Monitor indexing progress (check Pages report daily for 1 week)
- [ ] Share GLP-1 guide on Reddit (r/Semaglutide, r/WeightLossAdvice, r/loseit)
- [ ] Share Turkey hair guide on Reddit (r/tressless, r/HairTransplants)
- [ ] Share Mexico planner on Reddit (r/medicaltourism)
- [ ] Answer 3-5 Quora questions with guide links
- [ ] Post in relevant Facebook groups

**Why Important:** Get initial organic + referral traffic within 7-14 days

**ETA:** 3-5 days for social seeding

---

### Priority 4: Build Backlinks & Initial Traffic
**Status:** 🔴 Not Started

**Tactics:**
1. **Reddit Strategy:**
   - Answer questions in r/HealthInsurance, link to guides
   - Share trip planners in r/medicaltourism
   - GLP-1 guide in r/Semaglutide, r/Weightloss

2. **Quora:**
   - Answer "How much does X cost?" questions
   - Link to relevant comparisons

3. **YouTube Comments:**
   - Find health tourism videos, add helpful comments with links

4. **Facebook Groups:**
   - Medical tourism groups
   - Weight loss communities
   - Hormone optimization groups

**Why Important:**
- Backlinks help SEO
- Direct referral traffic
- Social proof

**ETA:** Ongoing (15-30 min/day)

---

### Priority 5: Affiliate & Referral Program Setup
**Status:** 🔴 Not Started
**Sprint:** High Priority for Monetization

**Current State:**
- Affiliate links present in provider data
- `referralType` field defined (affiliate_link, lead_form, direct_link)
- No tracking implementation yet
- No active affiliate partnerships

**Telehealth Affiliate Opportunities:**
| Provider | Program Type | Est. Commission | Status |
|----------|-------------|-----------------|--------|
| Hims/Hers | Affiliate (Impact) | $50-100/signup | Not Applied |
| Ro | Affiliate | $50-80/signup | Not Applied |
| Marek Health | Affiliate | TBD | Not Applied |
| Function Health | Referral | TBD | Not Applied |
| Everlywell | Affiliate (CJ) | 10-15% | Not Applied |
| LetsGetChecked | Affiliate | 10-20% | Not Applied |
| InsideTracker | Affiliate | 15-20% | Not Applied |

**Local Clinics Referral Strategy:**
- DEXA/VO2 Max clinics: Negotiate direct referral fees ($10-25/booking)
- IV Therapy chains: Affiliate programs or lead gen fees
- Longevity clinics: High-ticket = potential for $100+ referral fees

**Medical Tourism Referral Strategy:**
- Direct clinic partnerships (negotiate 5-10% of procedure cost)
- Facilitator partnerships (they handle logistics, we send leads)
- Lead gen model: Sell qualified leads to clinics ($25-100/lead)

**Implementation Steps:**
1. **Phase 1 - Telehealth (Easiest):**
   - [ ] Apply to Impact.com affiliate network
   - [ ] Apply to Hims/Hers, Ro, Everlywell programs
   - [ ] Replace placeholder URLs with affiliate links
   - [ ] Add click tracking (UTM parameters + event logging)

2. **Phase 2 - Local Clinics:**
   - [ ] Reach out to BodySpec, DexaFit for partnership
   - [ ] Contact IV therapy chains (Drip Hydration, IV Bars)
   - [ ] Negotiate referral terms with longevity clinics

3. **Phase 3 - Medical Tourism:**
   - [ ] Contact top clinics directly (Vera Clinic, Mercy Dental, etc.)
   - [ ] Set up lead capture forms for high-intent users
   - [ ] Explore facilitator partnerships

4. **Tracking & Compliance:**
   - [ ] Add UTM parameters to all outbound links
   - [ ] Implement click tracking in Vercel Analytics or server-side events
   - [ ] Ensure FTC-compliant affiliate disclosures on all pages
   - [ ] A/B test CTA placements and copy

**Why Important:**
- Primary revenue model for sustainability
- Telehealth has highest volume + easiest setup
- Medical tourism has highest per-conversion value

**ETA:** Phase 1 in 1 week, Phases 2-3 ongoing

---

### Priority 6: Centurion Product Spotlight
**Status:** 🔴 Not Started
**Sprint:** High Priority for Cross-Promotion

**Goal:**
Add prominent Centurion product placement throughout VitalityScout to drive:
- Page views to Centurion
- App downloads
- User sign-ups
- Brand awareness

**Placement Strategy:**
1. **Homepage Spotlight:**
   - Dedicated section introducing Centurion
   - Clear value prop and CTA

2. **Contextual Placements:**
   - In relevant guides (health optimization, longevity, etc.)
   - On local clinics pages (if Centurion relates to health tracking)
   - Sidebar widgets on high-traffic pages

3. **Navigation Integration:**
   - Add to main nav or footer
   - "Powered by" or "From the makers of" messaging

4. **Content Marketing:**
   - Create guide content that naturally leads to Centurion
   - Case studies or use cases

**Implementation Tasks:**
- [ ] Define Centurion value prop for VitalityScout audience
- [ ] Design spotlight component/section
- [ ] Identify highest-traffic pages for placement
- [ ] Create tracking links (UTM) to measure conversions
- [ ] A/B test different messaging and placements

**Metrics to Track:**
- Clicks to Centurion from VitalityScout
- Sign-up/download conversion rate
- Which placements drive most engagement

**Why Important:**
- Cross-promotion synergy
- Drive users to owned product
- Potential for higher LTV than affiliate commissions

**ETA:** 1 week for initial implementation

---

## 📈 Key Metrics to Track

### Traffic Goals (Next 30 Days)
- [ ] 100 organic visits/month (realistic first month)
- [ ] 10 pages indexed in Google
- [ ] 3 backlinks from external sources

### Traffic Goals (90 Days)
- [ ] 1,000 organic visits/month
- [ ] 50+ pages indexed
- [ ] 10+ backlinks
- [ ] Ranking in top 10 for 3-5 long-tail keywords

### Content Goals
- [ ] 50 total providers (currently ~40)
- [x] 12 states with complete health system data ✅ (CA, TX, FL, NY, PA, IL, OH, GA, NC, MI, AZ, CO)
- [ ] 12 states with California-depth regional pages (currently 1 - California)
- [ ] 15 comprehensive guides (currently 9)
- [ ] Local clinics fully populated (currently 0/4 categories complete)

### Revenue Goals (Once Traffic Exists)
- [ ] First affiliate conversion
- [ ] $100/month in affiliate revenue
- [ ] $1,000/month (sustainable operation)

---

## 🏗️ Technical Debt & Improvements

### High Priority
- [x] ~~Add remaining Tier 1 states' health systems (TX, FL, NY)~~ ✅ Complete
- [ ] Create mobile navigation menu (currently shows "Menu" text)
- [ ] Add breadcrumbs for better navigation
- [ ] Optimize images (add logos for providers)

### Medium Priority
- [ ] Add comparison tables (side-by-side provider comparisons)
- [ ] Implement lead capture forms (newsletter signup)
- [ ] Add search functionality (global site search)
- [ ] Create "Recently Updated" section on homepage

### Low Priority
- [ ] Dark mode
- [ ] Provider ratings/reviews system
- [ ] User accounts for saving favorites
- [ ] Interactive cost calculators

---

## 📝 Content Roadmap

> **See `SEO_GROWTH_PLAN.md` for the complete content strategy**, including keyword research, search volumes, and prioritized content calendar.

### Next Guides to Create (in priority order)
1. Compounded Semaglutide Guide (HIGH PRIORITY - 25K+ monthly searches)
2. Complete TRT/Testosterone Guide (MAJOR GAP - 10K+ monthly searches)
3. Hims vs Ro vs Calibrate Comparison (15K+ monthly searches)
4. All-on-4 Dental Implants Mexico (6K+ monthly searches)
5. How Many Hair Grafts Guide/Calculator (7K+ monthly searches)
6. TRT/Hormone Optimization Guide
7. Direct Primary Care (DPC) Explainer
8. VO2 Max Testing Guide

### State Pages Priority (after TX, FL, NY, AZ, CO)
1. Pennsylvania
2. Illinois
3. Ohio
4. Georgia
5. North Carolina
6. Michigan
7. Washington
8. Massachusetts
9. Virginia
10. Tennessee

(Based on population + healthcare system density)

---

## 🎨 Design Wishlist
- [ ] VitalityScout logo (currently just emoji ⚡)
- [ ] Provider logos/photos
- [ ] Destination hero images
- [ ] Infographics for guide content
- [ ] Video content (procedure explainers)

---

## 🔄 Update Log

### December 21, 2024 (Night) - Longevity Vertical Complete
- ✅ **Longevity Hub** at `/longevity` - comprehensive overview of US and international options
- ✅ **4 US Regional Pages:**
  - California: Human Longevity, Next Health, Scripps
  - Florida: Fountain Life Naples/Orlando, Miami clinics
  - Texas: Fountain Life Dallas, Humanaut Health Austin
  - New York: Fountain Life NYC, Eleven Eleven Wellness, Princeton Longevity
- ✅ **7 International Longevity/Stem Cell Guides:**
  - Mexico Stem Cell Guide (Tijuana, Los Cabos, Puerto Vallarta)
  - Panama Stem Cell Guide (Golden Cells, Stem Cell Institute)
  - Colombia Stem Cell Guide (BioXcellerator, Medellin)
  - Cayman Islands Stem Cell Guide (DVC Stem, Regenexx)
  - Dubai Longevity Guide (AEON Clinic, luxury tier)
  - US vs Mexico Stem Cells (comparison guide)
  - Panama vs Cayman Stem Cells (premium comparison)
- ✅ **4 New Destinations Added:**
  - Panama, Colombia, Cayman Islands, Dubai
- ✅ **Navigation Updated:**
  - Added "Longevity & Stem Cells" section to Guides dropdown
  - Mobile navigation updated
- ✅ **Cross-Linking Complete:**
  - Homepage: Added longevity destinations + featured hub link
  - Medical Tourism Hub: Stem cell destinations section + longevity guides
  - Guides Index: All 7 new guides added

### December 21, 2024 (Late Evening) - California Deep Dive & National Champions
- ✅ Built California regional deep-dive as prototype for other states:
  - Custom state page with 10 regions and anchor navigation
  - Regional detail pages (`/california/[region]`) with healthcare landscape & comparisons
  - Individual health system detail pages (`/california/health-systems/[slug]`)
  - 40 health systems with bestFor, considerations, specialties data
- ✅ Created National Champions section on `/traditional-healthcare`:
  - 15 Honor Roll hospitals with expandable detail cards
  - 15 specialty leaders (#1 by specialty) with top 3 hospitals each
  - Expandable specialty cards showing top hospitals inline
- ✅ Built 21 individual health system detail pages at `/health-systems/[slug]`:
  - Mayo Clinic, Cleveland Clinic, Johns Hopkins, UCLA, UCSF, etc.
  - Full profiles with specialty rankings, facts, achievements
- ✅ Added "US Healthcare" dropdown to main navigation (far right):
  - National Champions anchor link
  - State Directory anchor link
  - Featured states quick links
- ✅ Fixed Browse Services mega menu overflow issue

### December 21, 2024 (Evening)
- ✅ Completed ALL Tier 1 state data (TX, FL, NY) with full health systems
- ✅ Completed Tier 2 state data (PA, IL, OH, GA, NC, MI) with full health systems
- ✅ Completed Tier 3 state data (AZ, CO) with full health systems
- ✅ Created centralized `src/lib/us-healthcare-data.ts` with tier system
- ✅ Added 400+ health systems across 12 states with US News rankings
- ✅ Defined 50 states with 200+ healthcare regions
- ✅ Notable facilities: MD Anderson (#1 Cancer), Cleveland Clinic (#2 globally), NYU Langone, Mayo Clinic

### December 21, 2024
- ✅ Launched 50-state traditional healthcare structure
- ✅ Added SuperPower and Rythm Health to labs
- ✅ Created telehealth, local-clinics, medical-tourism hub pages
- ✅ Implemented comprehensive navigation
- ✅ Added schema.org markup to 12 top pages
- ✅ Created robots.txt, ai.txt, custom sitemap
- ✅ Connected Google Search Console
- ✅ Installed Vercel Analytics

### December 20, 2024
- ✅ Initial deployment to Vercel
- ✅ Connected vitalityscout.com domain
- ✅ Created 9 comprehensive guides
- ✅ Built 5 FAQ sections
- ✅ Added ~40 providers across categories
- ✅ Destination pages (Mexico, Turkey, South Korea)

---

## 📞 Quick Reference

**GitHub:** https://github.com/zachlittle42/cashpay-health-directory
**Vercel Dashboard:** https://vercel.com/zach-littles-projects/cashpay-health-directory
**Google Search Console:** https://search.google.com/search-console?resource_id=sc-domain:vitalityscout.com

**Tech Stack:**
- Next.js 14 (App Router)
- TypeScript
- Tailwind CSS
- Vercel (Hosting + Analytics)
- No database. Prisma schema and dependency removed 2026-10-30; it was never connected or imported.

---

## 💡 Ideas Backlog

- State-specific provider listings (not just health systems)
- Provider comparison tables (feature-by-feature)
- Cost calculator tools
- "Best for you" quiz/questionnaire
- Email newsletter with price updates
- Provider rating system (user-submitted)
- Deals/promotions section
- Seasonal content (New Year weight loss, summer cosmetic procedures)
- Video testimonials from medical tourists
- Podcast interviews with providers

---

*This document should be updated weekly or after major feature releases.*
