# scripts/freshness: the data-freshness verifier (runbook)

Every number vitalityscout.com publishes is a fact with a source address, and usually
the words on that page that support it. Re-confirming a fact means fetching the address
and finding the words. That is plain code: no language model, no browser, no API key.
A model is needed only when the words are gone, so model cost follows how often the
world changes, not how big the directory is. This directory is the no-model part. The
facts whose words disappeared go to a **change queue**, the input for a later
extraction step (not built here).

Nothing here changes a page or a store. Fetched pages are data: they are stored gzipped
outside the repository and never executed.

## Runtime

Node 22.13 or later, nothing to install beyond the repo's own `npm ci` (it needs
`typescript`, already a dev dependency, to read the `.ts` stores the same way
`tests/destination-journeys.test.mjs` does). It uses Node's built-in `fetch`,
`node:sqlite` and `zlib`.

## Commands

```bash
npm run freshness -- export             # every checkable fact -> $STATE_DIR/facts.jsonl (add --ledgers DIR for ledgers)
npm run freshness -- due                # how many addresses are due, by tier (no fetching)
npm run freshness -- provider-pages     # rebuild provider-pages.json, the pricing pages of the provider listings (by hand, never scheduled; --offline: saved pages only)
npm run freshness -- run                # fetch every address once, verify, report (baseline)
npm run freshness -- run --due          # fetch only what is due (the scheduled job)
npm run freshness -- run --offline      # re-verify from stored snapshots, no requests
npm run test:freshness                  # tests for the pure parts
```

Options for `run`: `--limit N`, `--kinds clinic-price,guide-number`, `--host example.com`,
`--concurrency 8` (parallel requests overall), `--host-delay 2000` (ms between two requests
to one host), `--timeout 20000` (ms per request), `--retry-delay 3000` (ms before the first
retry; the second waits twice as long), `--ledgers DIR[:DIR]` (guide ledgers; see below:
without it no ledger is checked and the digest says so).

Exit codes:

| Code | Meaning |
|---|---|
| `0` | the command completed; for `run`, the run completed and its report can be trusted |
| `1` | unknown command, or an unexpected error (a run that crashes changes nothing: see "Runs") |
| `2` | the export failed (see "Export checks"), before any request or state change |
| `3` | the network was unreachable: the canaries did not answer before the run or again at its end, or network-class failures took over during it (see "Runs"). The run is recorded as failed and no verdict or source changed |
| `4` | another run holds the lock |

A full pass over 2,578 addresses on 1,310 hosts took 15.4 minutes on 2026-12-16. Schedule
`run --due` daily: it picks a few hundred addresses on an ordinary day. `--offline`
rebuilds the text from the stored bytes and re-verifies without a request.

## Where things live

| What | Where |
|---|---|
| State (SQLite) | `$VS_FRESHNESS_STATE`, default `~/.vitalityscout/freshness.sqlite` |
| Snapshot cache | `$VS_FRESHNESS_CACHE`, default `~/.vitalityscout/snapshots/<aa>/<sha256>.{raw,txt}.gz` (keyed by the hash of the bytes served) |
| Run output | `~/.vitalityscout/runs/<runId>/`: `report.json`, `digest.md`, `change-queue.jsonl`, `verdicts.jsonl`, `attempts.jsonl`, `facts.jsonl` |
| Latest run | `~/.vitalityscout/latest-run.txt` holds the path of the last completed run directory |
| Run lock | `$VS_FRESHNESS_STATE.lock` (`freshness.sqlite.lock`): process id, host and start time of the run that holds it |
| Canaries | `$VS_FRESHNESS_CANARIES` (comma-separated addresses), default `https://www.iana.org/`, `https://www.wikipedia.org/`, `https://www.cloudflare.com/` |
| Provider pricing pages | `scripts/freshness/provider-pages.json`, committed, written only by `provider-pages` (see "Provider listings") |
| Guide ledgers | only the directories passed with `--ledgers DIR[:DIR]`, each holding `<slug>/ledger.json`. There is no default location and no environment variable: a scheduled run that should check ledgers must pass the option. |

State tables: `sources` (address, host, last fetch, status, HTTP status, final address,
ETag and Last-Modified, content hash, Content-Type, text hash, price fingerprint,
consecutive failures, `failing_since`: the first run of the current 404/410/no-such-domain
streak, `not_before`: the host's Retry-After),
`facts` (id, last verdict, last confirmed, first seen missing, the exported fact, and
`retired`: when the export stopped yielding that id), `runs` (with `status`: `running`,
`done`, `failed`, or `crashed` for a run that died without finishing), and `attempts` (one
row per request attempt, robots.txt requests included). Columns added later are added to an
existing database when it is opened. A run without `--kinds` or `--host` marks as retired every fact the
export no longer yields (a removed row, or an id that changed); retired facts leave the
oldest list and the due selection, and come back if the export yields them again.

## What counts as a fact

| Kind | From | Supporting words | What can be checked |
|---|---|---|---|
| `clinic-price` | `src/data/pricing/*-pricing.ts` | `citation.quote` | words, then amounts |
| `dossier-source` | `src/lib/destinations/dossiers/*.ts`, `sources[]` | none | reachability only |
| `guide-ledger` | guide ledgers (`claim`, `value`, `sourceUrl`, `evidence`, and `quotes` or `evidenceVerbatim`) | verbatim spans only | words, then numbers |
| `guide-number` | `src/app/guides/*/*.tsx`: each currency amount typed in the guide's visible text, once (metadata and JSON-LD left out, unless their object holds an outside link) | none | is the number on one of its candidate pages |
| `guide-link` | every outside link in a guide | none | alive or dead |
| `provider-link` | `src/lib/providers-*.ts`: each listing's `url` | none | alive or dead |
| `provider-number` | `src/lib/providers-*.ts`: each currency amount typed in a listing's `pricingDisplay` or `pricingNotes` | none | does the amount appear on one of the provider's own pages |

A guide number's candidate pages (`sources`, each with a `role`): the links of its own
sentence (`primary`; a semicolon ends a clause too, and "U.S.", "e.g." and the like end
no sentence), then the other links of its paragraph (`alternative`). In a table row or
an object literal the number's clause (its sentence, or the part between semicolons)
picks its primary links: those whose address path or anchor text it shares most words
with (`$172-$262 in Loganville, Georgia` takes `.../georgia/...`, `$187-$358 across
Florida` takes `.../florida`); when no link shares a word, every link of the row is
primary. A clause that credits another publisher the guide links elsewhere ("MDsave lists
one Solis center at $254 to $296", on Solis's card) takes that publisher's links as
primary. A clause that points at a page of the card's site the guide does not link ("Its
NuvaRing page shows a separate $26") is `unpaired: true`: the card's links are only
alternatives. `url` is the first candidate. Each number also carries `context` (its
sentence) and `near` (the words around it in that sentence).

An amount in a unit with no outside link of its own (most of them: 9,594 of 10,639 on
2026-12-17) has only candidates of role `guide`: every outside link of the guide, in any of
its files. A guide that links no outside page gives its amounts no candidate (529). The
amounts of units that hold a link (1,045) keep their own candidates, as above, and get no
`guide` ones. A `guide`-role number also carries `at`: where the amount starts in `near`. Amounts in `metadata`, in a variable named like `jsonLd` or `faqSchema`, and in
an object with an `@context` are not exported, unless that object holds an outside link
(44 such, as before).

A ledger row is matched only through verbatim spans: `quotes` (an array of spans copied
word for word from the page) or `evidence` with `evidenceVerbatim: true`. Free `evidence`
is a note (annotated, translated, a description of a search) and is kept for the reader
but never matched, and no number is guessed out of it. Rows whose `sourceUrl` is not a web
address (a site rule) are skipped.

### Provider listings

The provider listings (`src/lib/providers-*.ts`, interface `Provider` in `src/lib/types.ts`)
are typed by hand and render a "Last verified" date. A listing is one object, whichever
exports of its file hold it (an array, a combined array, the default object): 315 listings
on 2026-12-18, under 311 ids (one id can cover two listings of the same provider, so the slug
names a listing). Each gives one `provider-link` (its `url`, a link like `guide-link`) and one
`provider-number` per currency amount typed in its `pricingDisplay` or `pricingNotes` (695
amounts on 263 listings). A provider number's candidate pages (`sources`), in order:

- role `listing`: the listing's `url`;
- role `pricing`: at most 3 pages of the same site from `provider-pages.json` (below);
- role `store`: the pages cited by clinic-price rows whose `clinicId` is the listing's `id`
  (28 listings share an id with price rows).

Every role is fetched. A provider number carries the listing's `id` (`entity`), `slug`,
`name`, `category`, `field`, the amount as typed (`value`), `context` (the whole field),
`near` (the words around the amount in its sentence of the field), `lastVerified` and
`file`. A listing whose `url` is not an http address is skipped and counted (`export` prints
it), not a failure.

Not exported, on purpose: the amounts of `pricingComparison` (232: a U.S. comparison
estimate, not the provider's price) and of `description`, `ourTake`, `pros`, `cons` and
`recoveryNotes` (143: editorial repeats of the price fields). A range (`$250-850/panel`) is
one amount, its first, as in the guides.

**Pricing pages.** `npm run freshness -- provider-pages` writes
`scripts/freshness/provider-pages.json`: an object keyed by listing slug (sorted), each
`{ id, pages: [addresses] }`. Never edit it by hand; commit what the command writes. For each
listing it reads the saved page of its `url` (the state's last snapshot; a page that needed a
browser still gives the links of its HTML) and, when the state has none, fetches it through
the run's fetcher: same robots rules, host delay, canaries, lock and exit codes, and the fetch
is recorded in the state as a run's would be. From the page's links it keeps those to the
same site (registrable domain of the listing's `url`) whose path or link text names prices
(`pricing`, `prices`, `price list`, `cost`, `fees`, `rates`, `plans`, `membership`,
`packages`, and `precios`, `tarifas`, `fiyat`, `precos`), never the listing's own page nor
a file (PDF, image), and ranks them: a match in the path before one only in the link text
(text over 80 characters is a card, not a link name), then the shorter path. `plan` alone and
`success-rates` (and the like, also inside a longer segment such as
`bariatric-surgery-success-rates`) do not count. Nor do sign-in, account, cart, basket and
checkout pages, blog, news, post, board and FAQ pages (a whole path segment), a path that
starts with `article` or `articles`, or a link whose query acts on a shop (`add-to-cart`,
`coupon`, `quantity`, `checkout`): a weekly GET must never put an item in a clinic's cart. It
keeps at most 3. On 2026-12-18 it found pricing pages for 127 of the 315 listings (219
pages). `--offline` reads saved pages only and requests nothing. A listing whose page cannot
be read now keeps its previous entry; a slug with no listing is dropped; a listing with no
entry has no `pricing` candidates. The export only reads the file and never fetches; no
sitemap is read; the scheduled job never runs the command. A missing file is no watchlist; an
empty or unreadable one (an interrupted write, conflict markers) is no watchlist too, with a
warning, so the daily run still checks every kind.

Fact ids are a hash of the kind and the fact's identifying fields, so they are stable
between runs while the fact itself is unchanged, and unique within a run:

| Kind | Id from |
|---|---|
| `clinic-price` | clinic, service key, service label, display, price type, unit, citation address, places, quote |
| `dossier-source` | dossier, source id, address |
| `guide-ledger` | guide, source address, claim, value |
| `guide-number` | guide, file, the sentence's text, the amount as typed, its occurrence in that sentence |
| `guide-link` | guide, address (one per guide, whichever of its files links it) |
| `provider-link` | listing id, listing slug, address |
| `provider-number` | listing id, listing slug, field, the field's text, the amount as typed, its occurrence in that field |

Two facts that are identical in every one of those fields (a row copied twice) get the
same hash; the export gives the second one the id with an ordinal, so no two facts ever
share an id. Self links (vitalityscout.com, schema.org) are skipped.

### Export checks

The export fails (exit code 2, nothing fetched, nothing written to state) when:

- a pricing store (`src/data/pricing/*-pricing.ts`) yields no rows, or the dossier store
  yields no sources;
- a price row lacks `clinicId`, `serviceKey`, `display`, `priceType`, `citation.url` (an
  http address) or `citation.quote`, or a dossier source lacks `id` or `url`;
- a kind falls below its floor in `scripts/freshness/export-floors.json` (today 1,617
  clinic prices, 972 dossier sources, 10,000 guide numbers, 300 provider links and 625
  provider numbers). When rows are removed on
  purpose, lower the floor in the same commit. The guide-number floor sits below the count
  (10,639 on 2026-12-17) on purpose: guides are prose that other pull requests edit, and an
  edit that drops a few typed amounts must not stop the daily run. It still stops an export
  that lost the amounts of units with no link (1,045 left) or most of a file. When guides
  lose more than 639 amounts on purpose, lower it in the same commit. The provider floors
  sit under the counts of 2026-12-18 (315 links, 695 amounts) for the same reason: a
  listing edit that drops a few typed amounts must not stop the daily run, a store that lost
  most of its listings must;
- a `--ledgers` directory is missing or holds no `<slug>/ledger.json`, a ledger is not
  JSON or has no rows, or a ledger row has no `sourceUrl`.

## Fetching

- User agent: `Mozilla/5.0 (compatible; VitalityScoutBot/1.0; +https://vitalityscout.com)`.
- robots.txt is read once per origin per run; the `VitalityScoutBot` group wins over `*`;
  `Crawl-delay` is honoured up to 10 s. A robots.txt that answers 5xx or times out means the
  host is not fetched in this run (`robots-unavailable`, no verdict); a 4xx (429 included)
  means no rules. Paths and patterns are compared in one spelling: non-ASCII characters
  percent-encoded as UTF-8, escapes upper-cased, unreserved characters decoded
  (`Disallow: /café` blocks `/caf%C3%A9`). robots.txt requests are logged in `attempts`.
- One request at a time per host (`www.` and the bare name count as one host), 2 s between
  requests to a host, 8 in flight overall, 20 s timeout, two retries (3 s then 6 s) on
  timeouts, network errors (a temporary DNS failure, `EAI_AGAIN`, included) and 5xx other
  than 503.
- After a 429 or a 503 the host is left alone for the rest of the run: its other addresses
  are `deferred`, without a request. A `Retry-After` (seconds or a date, at most 7 days) is
  stored as `not_before`, and `--due` does not pick the host's addresses before then.
- Before every request (robots.txt, the page, each redirect hop) the host name is resolved
  and the request is refused (`refused-address`) when the scheme is not http or https or
  any address is loopback, unspecified, private (10/8, 172.16/12, 192.168/16, fc00::/7),
  link-local (169.254/16, fe80::/10), carrier-grade NAT (100.64.0.0/10), benchmarking,
  multicast or reserved.
- Redirects are followed by hand (up to 6, robots and the address checked on each hop).
- A body whose Content-Type is not HTML, XML or plain text (a PDF, an image) is not
  downloaded: the address is reachable (`unsupported-type`) and that is all it can show.
- On a later run the stored ETag and Last-Modified are sent; a 304 reuses the snapshot
  (its text is rebuilt from the stored bytes, so text written by an older version is not
  reused). A 304 on a page that needed a browser, or was not text, keeps that class.
- Bytes are decoded with the charset of the Content-Type header, else a `<meta charset>` in
  the head (comments, scripts and styles skipped, so a long inline style does not hide it),
  else UTF-8 when the bytes are valid UTF-8, else windows-1252. The Content-Type is stored,
  so an offline rebuild decodes the same way. Bytes stored before the Content-Type was
  recorded that declare nothing and are not UTF-8 are not rebuilt: the text stored at fetch
  time is kept.
- HTML becomes text: scripts, styles, SVG and comments dropped, block tags become lines,
  table cells become ` | ` and a table row stays one line. Inline tags join without a
  space (`<b>$</b>99` reads `$99`) except between two digits (`$1<sup>99</sup>` reads
  `$1 99`, never `$199`) and between two letters or numbers where one element ends and the
  next begins (`<span>$175</span><span>60 min</span>` reads `$175 60 min`). Bodies are
  capped at 6 MB.
- The text has three layers, which only the matcher reads apart:
  - **visible text**, where struck-through content (`del`, `s`, `strike`, inline
    `text-decoration: line-through`) is kept but marked (shown as `~~$600~~`) and never
    supports a fact;
  - **structured data**: JSON-LD offers (`name | USD 59.95`), page data in other scripts
    whose price carries a currency (a symbol, a currency key beside it, or the page's one
    JSON-LD currency; a bare integer may be cents and is skipped), and image alt text
    that holds an amount (`[image] ...`, the whole alt text);
  - **hidden text**: elements with an inline `display:none` or `visibility:hidden`, the
    boolean `hidden` attribute, `aria-hidden="true"`, and `textarea` (a stylesheet that
    hides an element is not read). Attributes are read one by one, so the word "hidden"
    inside another attribute's value (`class="x hidden"`, a `props="…"` JSON blob) hides
    nothing. Never support; a stored price found only there is not a change either. One
    exception: `<div hidden id="S:0">` (`S:` and a number) is how React and Next.js stream a
    page's body, moved into place as soon as it loads; it is read as visible text.

### Failure classes (one per attempt, in `attempts`)

| Class | Meaning |
|---|---|
| `ok` | page read |
| `not-modified` | 304; the cached snapshot was used |
| `moved` | redirected to a different page (scheme, `www.` and trailing slash do not count); the landing page was read |
| `not-found` | 404 or 410 |
| `blocked` | robots.txt disallows us, or 401/403/429/451, or a bot challenge page |
| `needs-browser` | answered, but no readable text without scripts |
| `timeout` | no complete answer in time |
| `dns-failure` | the domain does not exist (`ENOTFOUND`) |
| `server-error` | 5xx after retries (a 503 is not retried) |
| `network-error` | connection refused or reset, TLS or HTTP/2 failure, or a temporary DNS failure (`EAI_AGAIN`) |
| `http-error` | other 4xx, redirect loops |
| `unsupported-type` | PDF, image or other non-text; reachable, words not checked, body not downloaded |
| `robots-unavailable` | robots.txt answered 5xx or timed out: the host is not fetched in this run |
| `deferred` | not requested: the host answered 429 or 503 earlier in this run |
| `refused-address` | not http(s), or the host resolves to a non-public address |

## Verdicts

Facts with stored words (clinic prices, ledger entries):

| Verdict | Meaning | Change queue |
|---|---|---|
| `confirmed` | the only verdict that confirms, and only from the visible, live text. `match: exact`: the stored quote is on the page (case, spacing, markdown `**` / `~~` and table pipes ignored), it names the item and it carries the row's own price. A quote names the item when it shares a word with the row's label (or, with no label, its display or service key) that is not a unit (`per Crown`, `/SIDE`, `per arch`), a purchase-order or membership word (`first`, `one time`, `to continue`, `member`) or a kind-of-price word (`Introductory Price`, `Holiday Price`, `add-on`); names such as `All-on-4`, `All on 6`, `3-on-6`, `10x10` and `B-12` are one word, and so is a dose with its decimals (`0.50mg` and `0.5 mg` are one word, never the same as `1.50mg`). Those words must also tell the item apart from its siblings: a quote found on the page is treated as amount-only when (a) every one of them is in the label of another stored row of the same address (a row with the same label and price does not count), or (b) every one of them is on another priced line or card of the page (not where the quote itself stands) that carries a different amount in the same currency. `TOX: $6 PER UNIT` cannot tell the Radiance tier from the Luminous one. The verdict then says which (`quoteShared: ['siblings', 'page']`). Siblings are the rows of the same page under any variant of its address (`www.` or not, a query string such as `?utm_source=` or `?page_id=`, a trailing slash). A quote that runs across two blocks of the page confirms only when they read as one card: every block after the first that it reaches, up to the one with the price, names nothing but the row's and the quote's own words (`Semaglutide` closing a menu, then `$299/month Membership`, is not the item's price). `match: punctuation`: the same, also ignoring punctuation not between digits (quotes a crawler stitched from two adjacent lines). `match: item-line`: the quote is only an amount, and one line (or table row) of the page carries the row's exact price in the same currency together with the item's distinguishing words from the row's own fields; the line is kept as `itemLine`. Exact lines (every word of the label, see `changed-candidate`) come first: when any exact line carries a price (in any currency), only exact lines decide, and a close line (`Botox (Luminous members) $6/unit` for a Radiance row whose own line says `$5/unit`) never confirms. The lines of that rank must agree: when another one carries a different price (the member line beside the regular one, the other provider when the page names providers only in headings, another dose) the verdict is `needs-reading` (`item-lines-disagree`). The confirming line must carry the stored price alone (`HydraFacial | $199 | $249` is `several-prices`; a pack's price per item beside its total, `2 x DEXA Scans $370 $185/scan`, is not another price) and in the row's unit (`Botox $12 per area` is `different-unit` for a per-unit row). Words that name no item (`member`, `membership`, `first`, `intro`) are not needed on a close line: `Gold` over `$249/mo` is the `Gold Membership` card. A card counts as one line: the item's name on a line of its own, joined to the lines under it up to its first live price (a `Starting at` line, a struck regular price and a unit line such as `Per Week` right after the price belong to it; one sentence describing the item may sit between), or a sentence that names the item followed by a line that is only its price. A line whose item count differs (`1 syringe` against `2 Syringes`, a count of one included) is another item. Edges are clean: `$299` never matches `$2990`, `$30.` never matches `$30.99`. A regular price (any price type but `intro` and `member`, with no sale word in its label or display) found on a page of offers (an address such as `/specials`), or with a struck price or sale words beside it (`32% off`, `Usually $195`, `was $1,400`), is not confirmed: `needs-reading`, reason `sale-page` or `sale-price-beside`, with `confirmedBy` the match it would have had. | `item-line`: `quote-upgrade`, low (replace the amount-only quote with that line) |
| `number-present` | the stored price is on the page but is not tied to the item. No match: on or next to a line with a word of the item. `match: elsewhere`: only far from any word of the item, most likely another item's price. `quote`: the stored quote, which names no item, is still there word for word, and the stored amount is on a line of this item (its exact lines, when one carries a price). `item-line`: the quote is gone, but the item's line still carries the price (`nowReads`). `hidden`: the quote or the item's line is only in hidden text, and the price is nowhere in the visible text (visible evidence is tried first). `structured-data`: only in the page's embedded data. Not a confirmation. | `elsewhere`: medium; others low |
| `changed-candidate` | the item's exact line (every word of the row's label, whole words, the same item count, a price line rather than prose, no other naming words) carries one live price in the same currency that differs from the stored one, and the stored quote is not still on the page (for a quote that names no item: the stored amount on a line of this item; the amount on another item's line does not count); or the words of a stored quote that names the item are still on a line, now beside one other price (flag `quote-words-on-line`). `candidate: { line, amounts, flags }`; flags: `struck-price-beside`, `sale-or-intro-wording`, `line-states-no-unit`, `package-or-member-price`, `structured-data` (the line is from embedded data), `page-moved`, `quote-words-on-line`. A line to read, never a price to apply. | high |
| `needs-reading` | anything weaker than a clean same-item new price. reason `item-line-differs`: a line close to the item's (a longer name such as `Lip Filler Dissolve`, a label word missing) carries another price; `different-unit`: the item's line states another unit (`$40 Per Week` against a monthly row, `$12 per area` against a per-unit row), at the stored number or another; `several-prices`: the item's line carries more prices than the row, the stored one among them or not; `stored-quote-still-on-page`: the item's line has another price but the stored quote is still on the page word for word, on a line of this item when the quote names none (the page says both); `item-lines-disagree`: equally good item lines carry different prices (`lines`; also when one of them carries the stored price), or the item's line carries part of the stored price beside a new one; `stored-price-struck`: the item's line still shows the stored price, struck through; `sale-page` and `sale-price-beside`: the stored regular price is on the page, but as a sale price (see `confirmed`). `nowReads` is the line; `candidate` is kept where there was one. | medium |
| `number-gone` | the stored price is not on the page and no line names the item: the section was removed or is drawn by scripts, or the page re-priced without naming the item. reason `page-states-no-price`: the page carries no amount and says in words that it lists none ("has no list price", "priced at consultation", "call for pricing"); `nowReads` is that line. | medium |
| `words-gone` | the words are gone and hold no amount to look for (ledger notes). | low |
| `page-moved` | the address now redirects to a different page that shows neither the price nor the item. Find the new address. reason `moved-to-home`: the address redirected to the site's home page (a closed location often does); nothing on the home page supports the row, even its price. | high |
| `no-verdict` | with a reason: the fetch class; `prices-not-in-html` (the page carries no currency amount at all, in its text or its embedded data: prices drawn by scripts; a browser read decides); `evidence-not-verbatim` (a ledger row whose evidence is not marked as a verbatim quote); `nothing-to-check`. | `prices-not-in-html` and `needs-browser`: browser |

What a clinic price is compared with: the row's own amounts (`low`, `high`) in the row's
currency (`currency`, else the currency its display or quote is written in; a plain `$`
is USD). Other amounts in the quote (a curator's `~$4,050` conversion, a US comparison
price) are context, not the price. An amount has one reading: `$3,999` is 3,999 and never
4; `1.500.000` is one and a half million; `50만원` is 500,000; a multiplier after a range
applies to both ends (`₩1.89–2.23 million`), and so does a currency after a range
(`1,500-2,000 USD`); `$1,500 MXN` is pesos. A page's bare `$` can
be any dollar currency; the same digits in another currency are not the price.

Each clinic verdict carries `quote`: `item` (the quote names the item and carries its
price), `amount-only` (it names no item: only an amount, with or without unit words, or
its item words are shared by a sibling, see `quoteShared`; it never confirms by itself),
or `price-not-in-quote`.

Ledger rows: `confirmed` when a marked verbatim span that names something (not only an
amount) is on the page; `number-present` (or `number-present:structured-data`) when every
currency amount of the spans is; never plain numbers (a licence number, a status code or
a phone number is not a price).

Guide numbers get one verdict from all their candidate pages:

| Verdict | Meaning |
|---|---|
| `value-found` | a candidate page that was read carries the exact amount in the same currency in its visible text, on a line within four lines above or two below one that shares a word with the number's clause (units count: `$10.99/mo` and `per month`). `match: primary`; or `alternative`, only for a number whose sentence has no link of its own. `via` in `verdicts.jsonl` is its address, `checks` the answer of every candidate. Struck-through and hidden text do not count. Supported. |
| `number-present` | `match: structured-data`: a page carries the amount only in its embedded data (JSON-LD, page data, image alt text). Not support (decision D): BodySpec's New York page carries the national $59.95 in its data and shows $109.95. `role` and `via` say which page. |
| `not-found` | every candidate page was read and none carries the amount. A **number to check**: often a converted, summed or rounded figure, which code cannot tell from a missing one. |
| `no-verdict` | reason `only-on-alternative`: the number's own links lack it (or could not be read) and another link of its paragraph or row carries it (`via`), which may be another figure; `amount-out-of-context`: a page carries the exact amount only far from any word of the clause (a $50 film-copy fee is not a $50 add-on; `via`); `only-in-hidden-text`; `source-not-linked`: an `unpaired` number its card's pages do not carry; `prices-not-in-html`: a candidate page carries no currency amount at all in its text or data (prices drawn by scripts), so it was not read for prices; `moved-to-home`: the link landed on the site's home page; else some candidate could not be read (reason: their fetch class when they share one, else `candidate-unread`). `not-fetched`: the number's candidate page was not fetched in this run (`--due`, `--host` or `--limit` left it out, or, offline, it has never been fetched): no answer, not a number to check. |

Guide numbers with candidates of role `guide` (a unit with no outside link) are judged on
stricter terms, because a number alone on a page the guide cites for something else can be
a coincidence:

| Verdict | Meaning |
|---|---|
| `value-found` | `match: guide`: a page that was read carries the exact amount in the same currency in its visible text, and a line in the same window (four above, two below) holds a **meaningful word** of the number's clause: the 80 characters either side of the amount in its sentence (`near` from `at`, where the amount starts in it). `via` is the page, `word` the word. |
| `number-present` | `match: guide`: the amount is in a page's visible text with no meaningful word of the clause in the window (`via`). `match: structured-data`, `role: guide`: only in a page's embedded data. |
| `not-found` | at least one page was read and none carries the amount (`pagesRead`, `pagesUnread`). A number to check. |
| `no-verdict` | reason `guide-links-no-page`: the guide links no outside page; `no-linked-page-readable`: none of the guide's linked pages could be read (blocked, failing, never fetched, moved to a home page, or no amount at all in their HTML); `found-page-unread`: the page the number was last found on (`last_found_on` in the state) is still one of its pages and could not be read in this run (a timeout, a block, a server error), so its absence from the others says nothing (`via`: that page); `only-in-hidden-text`. |

A `not-found` needs every page of the guide read for a number of a linked unit, but only one
for a `guide`-role number, since a guide can link dozens of pages and some never read. What
keeps a failed fetch from reporting a number as gone is the memory of where it was found: a
number that was never found anywhere can be `not-found` while some of its pages are unread,
and the digest says "on none of its pages that could be read". A number confirmed before
the state remembered the page counts as found on any page not read now.

A meaningful word is a word of three letters or more (plural `s` dropped) that is none
of: the stop words of the primary rule (`the`, `and`, `from`,
`about`…), `FILLER` (price, cost, fee, total, per, from, save, sale, cash, pay, range…),
`UNIT_WORDS` (month, year, week, day, session, dose, unit, vial…), `GENERIC` (scan, test,
visit, treatment, procedure, consultation, care, health, medical, clinic…), and
`GUIDE_STOP` in `lib/verify.mjs`: money and comparison words (cheap, cheapest, expensive,
affordable, budget, savings, charge, bill, insurance, uninsured, coverage, estimate, list,
quote, usually, typical, common, without, patient, people, option, free, full, extra,
additional, minimum, maximum, high, lower, national, online, member, membership), page
words (page, site, website, click, read), counts (one, two, three, first) and the names of
the months, and `intro` and `introductory` (`special`, `promo`, `offer` and `discount` are in
`FILLER`). What is left names what the number is about: an item, a drug, a body part, a
place, a publisher (`Solis`, `toric`, `Wegovy`, `vasectomy`). `month`, which counts on a
number's own link (`$10.99/mo` and `per month`), does not count here.

`run --due` fetches every candidate page of role primary or alternative of a guide number
that is due on any of them; a `guide` page is never added for a guide number. A number
with only `guide` candidates is checked in every run (in a `--host` or `--limit` run, only
when one of its pages is in the run), against the page read in this run, else the page as
last saved (an offline read of the snapshot; `stored: true` in its check). Guide numbers do
not go to the change queue; their dead links are reported as `guide-link` facts.
`verdicts.jsonl` lists, for a `guide` number, the checks of the pages that were read and
`unreadPages`.

Provider numbers get one verdict from all their candidate pages, on the rule of a guide
number's own link (`candidateCheck`): the exact amount in the same currency in the visible
text, on a line within four above or two below one that shares a word with the amount's
sentence of its field. All roles are the provider's own pages, so a hit on any of them counts.
An amount that appears is not tied to its item: this check says the amount **appears on the
provider's site**, nothing more.

| Verdict | Meaning |
|---|---|
| `value-found` | `match`: the role of the first page (listing, pricing, store, in that order) whose visible text carries the amount near a word of its field; `via` that page |
| `number-present` | `match: amount-only`: the amount is in a page's visible text with no word of its field near it; `match: structured-data`: only in a page's embedded data (decision D: never support). `role` and `via` say which page |
| `not-found` | at least one page was read and none carries the amount (`pagesRead`, `pagesUnread`): on none of the pages that could be read |
| `no-verdict` | `only-in-hidden-text`; `found-page-unread`: the page it was found on before (`last_found_on`) could not be read in this run; no page could be read (reason: their fetch class when they share one, such as `blocked`, else `no-page-readable`; a page with no amount at all in its HTML counts as unread, as for guides); `not-fetched` |

Provider facts never go to the change queue (it is the price stores' input).

Links (dossier sources, guide links, provider links):

| Verdict | Meaning |
|---|---|
| `alive` | reachable (pages that need a browser and PDFs included), and a redirect did not land on a home page. Counted as supported. A redirect to another page is still `alive`: `movedPages` in the report lists where each landed |
| `moved-to-home` | a deep link redirected to a site's home page (`/`, `/en`, `/index.html`) or to the index of a section above it (`/news` for `/news/prp-therapy`): the page asked for is gone. Not support. `finalUrl` is where it landed |
| `moved-off-site` | the link redirected to another registrable domain (`memorialistanbul.com` to a gambling-spam blog, a domain sold or parked, a clinic bought or rebranded). Not support until someone reads where it lands and updates the link. Redirects from resolvers (`doi.org`, `hdl.handle.net`, link shorteners) are expected and stay `alive`. `finalUrl` is where it landed |
| `failing-once` | 404, 410 or no such domain, but not yet on two runs 20 hours apart. Not support, not dead |
| `dead` | 404, 410 or no such domain on two runs at least 20 hours apart (`failingSince`: the first). A read in between starts the count again; other failures in between neither count nor reset it |
| `no-verdict` | the fetch class: timeouts, temporary DNS failures, 5xx, 429, blocks, `robots-unavailable`, `deferred`, `refused-address`. These never count toward dead |

A price page goes to the queue as `page-gone` (high) on the same rule as a dead link: after
404, 410 or no such domain on two runs at least 20 hours apart. On the first, its facts get
no verdict (reason: the class) and nothing is queued; the address is due again the next day.

### Calibration (first baseline, 2026-12-16)

The first pass reported 393 "changed" facts (359 clinic prices, 34 ledger entries).
Re-verified from the snapshots: 137 are pages that serve no prices in their HTML
(BodySpec's pricing and city pages draw prices with scripts: 82 of the 96 DEXA rows), 67
redirect to other pages, 22 are ledger notes with no number, 3 were matcher faults, 29
are prices that visibly changed, and 135 are sections gone from the HTML (removed or
script-drawn). Of 174 first-pass "numbers-only", 10 were matcher faults. The faults are
fixed, with tests: `~~strikethrough~~`, double-encoded entities, quotes stitched from
adjacent lines, a multiplier read from "$179 MRI". `run --offline` re-applies any
matcher change to the stored snapshots without a request.

The review of that baseline (2026-12-16) found that a quote that was only an amount
("$699", "## $5,899") confirmed wherever the amount appeared, that "$3,999" also read as
4, and that the item line behind a "price-changed" was the first line sharing part words.
After the fixes (offline, same snapshots), of 1,656 clinic prices: 553 confirmed exact, 101
confirmed by an item line, 5 by punctuation; 29 changed candidates; 136 number-present
only far from the item. The tests named after the review findings hold the cases.

The second review found quotes such as "$450 USD per Crown" and "$95 to continue" still
confirming as if they named the item, candidates taken from another quantity's or another
service's line (a two-syringe headline for a one-syringe row, `Lip Filler Dissolve` for
`Lip Filler`), card layouts the item-line finder missed, guide numbers supported by any
page-wide occurrence of the amount or by embedded data, a hijacked link counted alive, and
small runs that no network watch judged. After those fixes (offline, same snapshots, with
`--ledgers`), of 1,656 clinic prices: 536 confirmed exact, 192
by an item line, 5 by punctuation; 21 changed candidates; 49 needs reading (22 of them
`item-line-differs`); 124 number-present only far from the item. Of 1,045 guide numbers:
528 found on their own links, 30 on an alternative of a sentence with none, 36 only in
embedded data, 155 to check, 296 no verdict (111 of them on pages that draw their prices
with scripts). Links: 11 `moved-off-site`. `tests/freshness-round2.test.mjs` holds one test per finding.

The third review found that a quote word shared by sibling items (a membership tier, a
provider, a crown type) could confirm another item's price, that a close line could confirm
over the item's exact line at another price, that the word "hidden" inside any attribute
value hid a whole page, that an amount-only quote found on another item's line held back
a same-item new price, that hidden text was tried before the visible price, and that a run
of timeouts did not count as an outage. After those fixes (offline, same snapshots, with
`--ledgers`), of 1,656 clinic prices: 232 confirmed exact, 395 by an item line, 1 by
punctuation (628 in all, against 733); 27 changed candidates; 55 needs reading (33 of them
`item-line-differs`); 127 number-present only far from the item; 13 only in hidden text.
The sibling rule made 308 quotes amount-only (197 through another row's label, 273
through another priced line of the page, 162 through both): 202 of them still confirm
through the item's own line, 106 lost their confirmation. Of 1,045 guide numbers: 527
found on their own links, 29 on an alternative, 36 only in embedded data, 151 to check,
302 no verdict (115 of them on pages with no price in their HTML).
`tests/freshness-round3.test.mjs` holds one test per finding.

A second pass over the third review found confirmations that could still be wrong: a close
line at the stored price beside another close line at another price (tiers or providers
named only in headings), exact lines that disagree, doses that read as one word (`0.50mg`,
`1.50mg` and `2.50mg` were all `50mg`), names that start with a digit (`3-on-6`) that the
sibling rule never saw, a line with a second price (member and non-member columns) or
another unit, a quote read across two blocks, siblings stored under another variant of the
address, and sale prices stored as regular ones. After those fixes (offline, same
snapshots, with `--ledgers`), of 1,656 clinic prices: 232 confirmed exact, 374 by an item
line, 1 by punctuation (607 in all, against 628 after the first pass and 733 after the
second round); 27 changed candidates; 109 needs reading (37 `item-line-differs`, 30
`item-lines-disagree`, 14 `several-prices`, 11 `stored-price-struck`, 7
`sale-price-beside`, 5 `different-unit`, 5 `sale-page`); 503 number-present (123 only far
from the item, 40 `quote`, 16 `item-line`, 13 only in hidden text, 42 only in embedded
data); 158 number-gone. Undoing each rule alone on the same snapshots: agreeing lines moved
28 rows (23 confirmations lost), a single price on the line 9 (7), sale prices 12 (12),
another unit 1 (none); doses as one word gave 8 exact confirmations of quotes that name the
dose (`Semaglutide 0.50mg $75.00`, `.50ml Shot: $125.00 each`); not requiring words such as
`Membership` on a close line gave 21 confirmations of membership tiers whose card names the
tier alone. The sibling rule now makes 306 quotes amount-only (193 through another row's
label, 270 through another priced line, 157 through both): 183 still confirm through the
item's own line, 116 lost their confirmation. Guide numbers, links and dossier sources did
not change.

The amounts of units with no outside link (2026-12-17, offline, same snapshots, new code,
clause of 80 characters either side): of 10,639 guide numbers, 4,794 value-found (529 on a
link of their own sentence, 29 on another link of their paragraph, 4,236 on another link of
the guide), 1,404 number-present (1,165 the amount alone on a `guide` page, 239 only in
embedded data), 2,668 not-found, 1,773 no verdict (529 `guide-links-no-page`, 904
`no-linked-page-readable`). The 1,045 amounts of units with a link, and every other fact, got
the same verdicts as the code before. The run took 28 s against 25 s. A second run on that
state with three pages marked as timed out (MDsave vasectomy, Noom Med pricing, HealthCare.gov
preventive care) held 56 numbers as `found-page-unread` and reported none as went missing;
before the fix the same test reported 62.

## Price fingerprint

For every readable page that carries price facts the run stores a fingerprint: the
sorted set of `few words before | CURRENCY amount` for each currency amount on it, and
its hash.

A live run compares a page's prices with the page saved at its last read, both read by the
code running now. When the new content hash equals the stored one, or the server answers
304, the prices are unchanged. Otherwise the saved page (`content_hash` of the source row
before this run) is fingerprinted again: its bytes decoded with the Content-Type they were
served with, as an offline run does, else the text stored at fetch time. That fingerprint is
compared with the new one. The stored `price_fp_hash` is never compared: it was computed by
whatever extraction ran at that fetch (the first worker run on 2026-12-17 counted 79 changed
pages; 72 of them were only an older extraction, such as `scanbody` for `scan body` or glued
amounts). A page whose saved page cannot be loaded is "not comparable", never changed. A
page read for the first time is not compared. Offline runs compare nothing.

`report.json` `priceFingerprint`: `pages` (readable pages with price facts), `compared`,
`changed` (price lines differ: an amount, or the three words before one), `amountsChanged`
(of those, pages where an amount is gone or new; the rest show the same amounts with other
words beside them, such as a rotating product name), `notComparable`, and `changedPages` (at
most 100: `url`, `facts` = price facts stored for the page, `amountsGone` and `amountsAdded`
as `USD 123`, at most 12 each; both empty when only the words before an amount changed).
The digest says the same in words.

## Due selection (`run --due`)

| Tier | Which sources | Interval |
|---|---|---|
| daily | last fetch failed (timeout, 5xx, network, DNS, 404, robots-unavailable, deferred); or a fact went missing, or the page's text changed, in the last 14 days | 1 day |
| weekly | carries price facts (clinic price, ledger, guide number, provider number); or failed 5 times in a row | 7 days |
| monthly | link only (dossier sources, guide links without numbers, provider links); blocked; needs a browser; refused address | 30 days |

A provider number counts on every one of its pages (listing, pricing, store), and a run that
fetches one of them for it fetches all of them. A guide number counts here only on its pages of role primary or alternative. A page that is
a guide number's candidate only in the role `guide` keeps the tier it has as a link: the
number neither makes it weekly nor, when it goes missing, daily.

Never-fetched addresses are always due. So is an address with a fact the state holds no
live row for (a new row or listing, a row whose id changed after a correction, a retired
fact that came back): a new fact gets its first check at the next run, not when its
page's tier comes round. That holds for a page that blocks us or needs a browser too: it
is asked once more, the fact gets its row (no verdict, and why), and the page is back on
its monthly pace. There is two hours of slack so a daily job that
drifts a few minutes still runs (and a 404 checked again the next day is 22 hours or more
after the first, past the 20 hours a dead link needs). An address whose host sent a
`Retry-After` is not due before it.

A page "changed" when the hash of its extracted text changed, not its bytes: WordPress
nonces, CSRF tokens and Cloudflare email obfuscation rotate on every reply without a word
changing. The text hash carries a version (`TEXT_VERSION` in `freshness.mjs`): bump it when
the text extraction changes, so a new extraction is not counted as every page changing.

## Runs

- One run at a time. `run` takes a lock file beside the state; a second run exits with
  code 4. A lock whose process is gone (same machine), or older than 6 hours, was left by a
  crashed run and is taken over; that run's row is marked `crashed`.
- Before a live run the canaries are requested; if fewer than half answer, the run is not
  started (exit 3, run recorded as `failed`, `failed.json` in its folder).
- During the run network-class failures (no such domain, network errors, temporary DNS
  failures, timeouts, robots.txt timeouts) are watched. The run stops making requests and
  aborts (exit 3) when they reach 60% of the last 50 addresses, or when the last 10
  addresses, on at least 3 hosts, all failed to connect or timed out (one slow host timing
  out ten times is not enough: it is one host). A normal run has about 3% (68 of 2,578 on
  2026-12-16).
- At the end, a run too small for that window (a `--limit` or `--host` run, a quiet `--due`
  day) is judged as a whole: 60% or more failures from at least 3 hosts (or from every
  host of a run on fewer) abort it. A `--host` run against a host that cannot be reached is
  therefore recorded as failed and changes nothing; full and due runs judge that host's
  links. Then, if anything failed, the canaries are asked again: the network can go away
  after they first answered. If fewer than half answer, the run aborts.
- All of a run's changes to state (sources, verdicts, attempts, retired facts) are one
  transaction, committed when the run completes. An aborted run rolls it back; a run that
  crashes never commits. Either way no verdict changes.
- After a completed live run, snapshots that no source points to and no change queue of the
  last 30 days names are deleted once they are a week old (`snapshotsPruned` in the report).
  Pages a reader fetched (`reader-fetch/hosts/*/ledger.sqlite`) are kept.

## Reading the report

`digest.md` (at most 30 lines): totals by fact kind and verdict, reasons for no verdict,
clinic prices confirmed by sub-class (exact, item-line, punctuation), how many
amount-only quotes were on pages read and how many of those no item line tied to their
item, clinic prices past the 90-day window of the eval gate (`seo-pricing-batch` Gate P5)
and how many of those this run re-confirmed, one line per store or guide family
(supported / number present / changed candidate, needs reading, gone, moved or dead / no
verdict), whether guide
ledgers were checked (and how many facts state retired), the oldest supported facts, the
**numbers to check** (guide numbers on none of their candidate pages) with the guides that
have most, the hosts that block us, a paragraph on the guide amounts in the state (the
numbers of `state.otherFacts["guide-number"]` below) and one on the provider listings in the
state (`**Provider listings (state):**`, the numbers of `state.otherFacts["provider-number"]`). Per guide, `numbersToCheckByGuide`
counts numbers found, only in embedded data (`onlyInData`), not found, with no verdict, and
`numberOnly` (only on guides that have one: the amount alone on a `guide` page).

`report.json` also lists every number to check (`numbersToCheck`: guide, value, sentence,
candidate pages) and per guide (`numbersToCheckByGuide`); `deadLinks`, `failingLinks`
(failing once), `movedToHome` and `movedOffSite` (with the landing address); `network` (canary answers,
addresses fetched, network-class failures, also on the digest's second line).

`report.json` has the same with full lists (`clinicPriceConfirmed`, `clinicPriceQuotes`).

Everything above describes the facts this run checked. A `--due` run checks only the
addresses due that day, so its counts do not describe the directory. `report.json` `state`
does: the condition of every fact in the state that is not retired, after this run,
whatever this run fetched (written by online and offline runs alike; the digest's last
line says it in words):

- `asOf`: when the run finished.
- `prices` (clinic-price rows): `rows`; `byVerdict` (the stored verdict without its
  sub-class: `confirmed:item-line` counts as `confirmed`); `noVerdictByReason`; and
  `{ pages, rows }` (pages: distinct addresses) for `movedPages` (`page-moved` to another
  page), `movedToHomePages` (`page-moved`, reason `moved-to-home`: the address now lands on
  the site's home page, so the page asked for is most likely gone), `notFoundPages` (no verdict because the address answered 404/410 or its domain does not
  exist), `goneForGoodPages` (of those, the addresses that failed that way on two checks at
  least 20 hours apart: the change queue's `page-gone`), `blocked` (the site refuses
  automated reading or its robots file disallows it; also `hosts`, with `www.` and the bare
  name counted as one site, as the fetcher's politeness does), `needsBrowser`
  (`needs-browser`: the page answered with no readable text without scripts),
  `noPricesInHtml` (`prices-not-in-html`: the page was read but its HTML carries no amount
  at all; prices drawn by scripts, or removed: a person or a browser decides),
  `failingToLoad` (network errors, timeouts, 5xx,
  robots.txt unavailable, `deferred` after a 429 or 503), and `otherNoVerdict` (any other
  reason, with `reasons` by name: `http-error`, `unsupported-type`, `refused-address`,
  `nothing-to-check`, `not-fetched`, or a name added later).
- `links` (guide-link and dossier-source rows; provider links are counted under
  `otherFacts["provider-number"].links` only, so this stays the links of guides and destination
  pages): `total`, `alive`, `failingOnce`, `dead`,
  `movedToHome` (lands on the site's home page), `movedOffSite` (lands on another site),
  `noVerdict` (with `noVerdictByReason`: blocked, timeouts and the like never count toward
  dead), `other` (a verdict not known here).
- `otherFacts`: every other kind (guide numbers; ledger rows when ledgers are checked):
  `rows` and `byVerdict`. `guide-number` also has `foundOn` (`value-found` by where:
  `primary`, `alternative`, `guide`), `noSource` (`guideLinksNoPage`,
  `noLinkedPageReadable`: the two no-verdict reasons for want of a page; `foundPageUnread`:
  held because the page it was found on could not be read) and `wentMissing`:
  the numbers that were `value-found` on an earlier run and are `not-found` now, `count` and
  at most 50 `examples` (`guide`, `amount`, `clause`, `since`: the date first seen missing),
  the most recent first.
  `provider-number` also has `foundOn` (`value-found` by role: `listing`, `pricing`, `store`),
  `numberPresent` (by match: `amount-only`, `structured-data`), `noVerdictByReason`, `links`
  (the listings' links: `total`, `listings`, `byVerdict`), `listings` (the roll-up over
  listings with at least one exported amount: `total`; `allFound`, every amount
  `value-found`; `someNotFound`, at least one `not-found`; `notReadable`, no amount has a
  verdict other than `no-verdict`; `other`), the same roll-up `byCategory` and
  `byLastVerifiedMonth` (the month of the listing's `lastVerified`), and `toCheck`: the
  listings with amounts not found, most first (`slug`, `notFound`, `total`). Provider links
  are also in `links`, `deadLinks`, `failingLinks`, `movedToHome` and `movedOffSite`; their
  facts are in `facts.byKind` and in the `providers` family.
- `sources`: the addresses those facts are checked against (a guide or provider number's
  candidate pages too): `total`, `byStatus` (last fetch class), `neverFetched`.

The counts of `number-gone`, `changed-candidate` and `needs-reading` are triage verdicts:
they do not know that a person or a model has since read the row. They say where to look,
not how many prices are wrong.
`change-queue.jsonl` has one row per fact to re-extract: the old row, the reason, the
address it landed on, the snapshot hash, `nowReads` (the item's line, or for
`quote-upgrade` the line to quote), `candidate` (for `changed-candidate`) and the lines of
the page that now carry a currency amount (embedded data marked `[data]`).

## What the extraction step needs from this

Read `change-queue.jsonl` from the latest run. For each row, the snapshot (by hash, in
the cache) and `priceLinesNow` are the page as read. A `candidate` is a pointer, never a
price: nothing may apply it without that read. The model's job is only to say what
the price is now and quote it word for word, which this verifier will then confirm on
the next run like any other fact. Rows go back through `merge_to_ts.py` and the
`seo-pricing-batch` eval gate.

## Known limits

**A `confirmed` verdict does not refresh a "Price verified" date by itself.** After three
fix rounds an independent audit read 55 fresh confirmations against their pages and found
2 wrong. Both were the right item at the stated amount, but not the kind of price the row
says (a members-only price and an international-only price stored as standard). Code
cannot judge that, and the routes below can still confirm a sibling's price. So the
verdicts are a triage layer: they say what has not moved and where to look. A row's date
and price change only through a reading that code has checked against the saved page
(the corrections tool, `corrections.mjs`).

Matching and verdicts (rates measured in the audits of 2026-12-16 and the offline run
above):

1. A `changed-candidate` is a hint for a reader and is never applied unread. In the last
   audit 2 of 5 sampled candidates proposed a sale price with no flag, and filler words in
   product names (`Plus`, `Core+`, `Total`, `New`, `Select`) can pull in another item's
   line (`Lip Filler Plus $799` for a `Lip Filler` row).
2. A guide number's `value-found` means the number is on a linked page near related words,
   not that the page confirms the sentence: 4 of 45 sampled were coincidences. About half
   of the "numbers to check" are real problems; the rest are converted, summed or rounded
   figures.
   A `value-found` on a `guide` page says less: the figure is still published on a page
   the guide cites, near a word of its clause, not that this page is where the figure came
   from. A review on 2026-12-17 (30 drawn with a fixed seed, when the clause was the whole
   ±120 characters of `near`) found 19 of 30 real (63%): the guide's figure for the same
   thing on that page. The 11 others were the same amount for something else: a neighbouring
   row of a price table inside the window (6), another country named in the same
   multi-country sentence (2), a brand matched by prefix (`Alpha-Dent` for `dental`), another
   tier of the same publisher, a generic range bound. The clause is now the 80 characters
   either side of the amount, and `intro` no longer counts: of the same 30, 27 stay
   `value-found` and all 19 real ones are among them (19 of 27, 70%). A fresh sample of 30
   from the run with the new rule (seed 20261218, the 30 above left out) found 25 real (83%);
   the 5 others were another row or item at the same amount. Together 44 of 57 (77%).
   Neighbouring table rows remain the main cause: the window is the verifier's own and is
   not narrowed for `guide` pages. `number-present:guide` is weaker still, and a number of a unit with
   a link is never looked for on the guide's other links: when its own links lack it, it
   stays a number to check.
3. `number-present:elsewhere` and `number-present:hidden` err on the cautious side: 3 of 10
   and 5 of 10 sampled were really the item's own visible price (measured before this
   round's attribute fix, which moved the hidden ones it could).
4. Pages that draw prices with scripts, such as BodySpec's city pages, can show as
   `number-gone` when some other amount is in their HTML.
5. Card layouts with metadata lines between the name and the price (`Last Updated…`), or
   side-by-side tables, can lose the item line; the fact then gets a `number-present`
   rather than a confirmation.
6. The sibling rule cannot catch this case: the item is removed from the page, and a
   sibling that is not a stored row carries the same words at the same price. The stored
   quote is then still on the page and still confirms.
7. When an exact line (every word of the label) carries the stored price, close lines are
   not looked at (decision K). In the last run 35 of the 374 item-line confirmations rest
   on an exact line while a close line names the item at another price. A close line
   confirms only when no other close line names the item at another price.
8. `aria-hidden="true"` counts as hidden, but some sites show the price that way and give
   screen readers a copy in words (Wix Bookings: `$150` aria-hidden beside "150 US
   dollars"). In the last run 4 clinic prices and 6 guide numbers lost their visible
   price that way. No clinic price among them was confirmed before; 2 of the guide numbers
   had been `value-found` and are now `only-in-hidden-text`.
9. Sale prices are recognised by words and addresses only. A regular price shown as a sale
   only by a stylesheet (a class that strikes the old price, with no `% off`, `was` or
   `Usually` beside it) still confirms. Sale words that are about something else (a
   membership card's `10% off retail products`) cost a confirmation: 1 of the 12 rows the
   rule moved in the last run.
10. Siblings are found by host and path, query string left out: two pages that differ only
    in their query string count as one, which can only make more quotes amount-only.
11. A quote read across two blocks is checked only for other naming words on the blocks it
    reaches. A menu item followed directly by a block that holds nothing but another item's
    price still confirms.
12. A close line can confirm a sibling's price when the item's own line has no price
    ("call for pricing"), is gone, or is lost by the card join. In the last run 83 of the
    112 close-line confirmations lack every bracketed word of the label (provider, tier,
    area), 18 carry an extra naming word, and 14 have a stored sibling that differs only
    inside the brackets.
13. On cards that put the price above the name (`$14 / Botox / $12 / Dysport`), the name
    is joined to the next card's price, which can confirm the wrong price.
14. Code does not check the kind of price. A members-only, regional or sale price stored
    as a standard price still confirms while its text is on the page: 2 of 55 sampled
    confirmations in the final audit (both on one store page).
15. A non-void self-closing tag (`<div/>`) inside a hidden element ends the hidden region
    early, so the text after it reads as visible. Found on none of the 344 clinic
    snapshots checked.

The lasting fix for weak quotes is a stored quote that holds the item and the price
together (`Radiance TOX: $6 PER UNIT`, not `TOX: $6 PER UNIT` or `$6`): such a quote
confirms by itself and needs none of the rules above.

Provider listings:

16. A provider number's `value-found` says the amount appears on the provider's site near a
    word of its field, not that the site charges it for the listing's item: no check ties an
    amount to its item (a $99 on the page can be another plan's). It never moves the
    listing's "Last verified" date; nothing in this directory edits `src/lib`.
17. `not-found` needs one page read, so a listing whose pricing page is blocked can show
    amounts as not found from its home page alone (`pagesUnread` says how many were not read).
    Most not-found amounts are worth reading: a converted figure, a price behind a booking
    widget or a quiz, a retired plan.
18. Pricing pages are picked by words in the link, from the listing's page only (no sitemap,
    no second level): a site that names its price page otherwise (`/get-started`, `/shop`)
    has none, and a link to `/plans` can be a page of insurance plans. Some picks are still
    not price lists (a policy page, a disclaimer, a blog post outside `/blog/`), and a
    pricing page can carry U.S. comparison costs or another procedure at the same amount: in
    the reviewer's hand sample, 4 of 40 amounts that appear were such a figure, all on
    pricing pages. Pages drawn by scripts give `needs-browser` or `prices-not-in-html`, as
    everywhere. `prices-not-in-html` (215 of the 695 amounts on 2026-12-18) also covers
    pages that do list prices in a form the shared amount reader does not read: koruna
    (`Kč`), or a currency in a table header or on another line than the figure (Prague,
    Bangkok and Barcelona clinics in the sample).
19. The amounts of a range after the first (`$250-850`) and the editorial fields are not
    checked.

Fetching and links:

- The address check resolves the host name before each request, and `fetch` resolves it
  again to connect. A host whose DNS answers differently between the two (DNS rebinding)
  could still reach a private address. Closing that needs a connection-level hook that
  Node's built-in `fetch` does not expose without a dependency.
- Politeness is keyed by host name with `www.` removed, not by registrable domain or IP:
  `a.example.com` and `b.example.com` get separate queues.
- `moved-to-home` is a pattern on the landing address, and `moved-off-site` compares
  registrable domains with a short list of two-part suffixes (`co.uk`, `com.mx`…). A
  redirect to an unrelated page on the same site (a blog post, another city) is still
  `alive`; check `movedPages`. A rebrand to a new domain is `moved-off-site` until the link
  is updated.
- Item lines, clause pairing and the guide-number context check are word heuristics. A
  page that names the item only in a heading far above its price, or a guide sentence and
  a page that describe the same thing in different words (`breasts` and `mammogram`),
  give `number-present` or `amount-out-of-context` rather than support: a reading, not a
  wrong confirmation. A row whose clause shares no word with any of its links keeps every
  link primary.
- A link is dead after two failing runs 20 hours apart, so a removed page is reported a day
  later than before; a page that is down for a day and back is never reported.
- Price fingerprints flag rotating content: featured products on a home page, a sale that
  ends, a specials page, an aggregator's listings. Measured on 2026-12-17: 7 of 199 pages
  differed after one day (one of them, a membership page, only in the words beside the same
  amounts), so a changed fingerprint is a reason to read the page, not a price change.
- A link that redirects to its site's home page is `moved-to-home`, never `dead`: a removed
  page that redirects home is not counted as dead.
- Every typed amount is a fact, so a run writes more: on the frozen state of 2026-12-16,
  `facts.jsonl` 17.5 MB (2.9 MB before), `verdicts.jsonl` 11.5 MB (1.3 MB), `report.json`
  4.5 MB (0.16 MB; `numbersToCheck` lists every candidate page of 2,668 numbers) and the
  state 31 MB (10 MB). Run folders are not pruned.
- A network outage shorter than the watch window can still leave a few dozen addresses with
  `failing-once` (no-such-domain answers from a failing resolver); they need a second
  failure a day later to become dead.

Pages a reader fetched (`corrections.mjs fetch-page`, see `CORRECTIONS.md`):

- The limits (one call per host at a time, 2 s between requests, 12 pages per host per UTC
  day, a block for 24 h) are kept in the state folder. Every process that uses the same
  folder shares them; two copies of the state, or two machines, do not. A host's limit is
  keyed by host name with `www.` removed, as above.
- `--render` resolves only the page's own host (with and without `www.`). A page that
  draws its prices from another host (a booking platform, a CDN, an API on a subdomain)
  renders without them, and a page whose scripts live on another host renders almost
  empty.
- `--render` lets each request the browser makes go out only after the same checks as a
  plain fetch: robots.txt of its origin, 2 s (or the Crawl-delay) after the request
  before, one at a time, at most 25 per render. A page that needs more, or loads its prices
  from a disallowed address, renders without them; a page that moves the browser to
  another address (a script, a redirect, `history.pushState`) is not saved. WebSockets are
  taken away. A render of a page with 25 requests takes about a minute.
- Reader pages are signed with a key outside the state (`~/.config/vitalityscout/
  reader-fetch.key`, or `VS_READER_KEY_FILE`). A state copied to another machine carries
  its reader pages, but they count there only with the same key.
- The verifier does not render. A plain run finds no price on a page a reader rendered,
  so the rows cited to it are not confirmed until a reader reads the page again.
- Pruning keeps every snapshot a reader's ledger lists, however old. Reader pages are
  never pruned until their ledger is removed.
- Sitemaps: a gzipped sitemap, or one served with another content type, is not read; an
  index is followed to 3 child sitemaps, so on a large site the item's address may not be
  listed. The reader then works from the pages' links.
- A redirect to another host ends the call (`moved-off-host`): the reader must ask for
  that address itself, and it is fetched only if that host is one of the clinic's.
