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
| `3` | the network was unreachable: the canaries did not answer before the run, or network-class failures took over during it. The run is recorded as failed and no verdict or source changed |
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
| `guide-number` | `src/app/guides/*/*.tsx`: each currency amount typed in a paragraph, list item, table row or object literal that holds an outside link, once | none | is the number on one of its candidate pages |
| `guide-link` | every outside link in a guide | none | alive or dead |

A guide number's candidate pages (`sources`, each with a `role`): the links of its own
sentence (`primary`; a semicolon ends a clause too, and "U.S.", "e.g." and the like end
no sentence), then the other links of its paragraph (`alternative`). In a table row or
an object literal every link is primary. `url` is the first candidate.

A ledger row is matched only through verbatim spans: `quotes` (an array of spans copied
word for word from the page) or `evidence` with `evidenceVerbatim: true`. Free `evidence`
is a note (annotated, translated, a description of a search) and is kept for the reader
but never matched, and no number is guessed out of it. Rows whose `sourceUrl` is not a web
address (a site rule) are skipped.

Fact ids are a hash of the kind and the fact's identifying fields, so they are stable
between runs while the fact itself is unchanged, and unique within a run:

| Kind | Id from |
|---|---|
| `clinic-price` | clinic, service key, service label, display, price type, unit, citation address, places, quote |
| `dossier-source` | dossier, source id, address |
| `guide-ledger` | guide, source address, claim, value |
| `guide-number` | guide, file, the sentence's text, the amount as typed, its occurrence in that sentence |
| `guide-link` | guide, address (one per guide, whichever of its files links it) |

Two facts that are identical in every one of those fields (a row copied twice) get the
same hash; the export gives the second one the id with an ordinal, so no two facts ever
share an id. Self links (vitalityscout.com, schema.org) are skipped.

### Export checks

The export fails (exit code 2, nothing fetched, nothing written to state) when:

- a pricing store (`src/data/pricing/*-pricing.ts`) yields no rows, or the dossier store
  yields no sources;
- a price row lacks `clinicId`, `serviceKey`, `display`, `priceType`, `citation.url` (an
  http address) or `citation.quote`, or a dossier source lacks `id` or `url`;
- a kind falls below its floor in `scripts/freshness/export-floors.json` (today 1,656
  clinic prices and 972 dossier sources). When rows are removed on purpose, lower the floor
  in the same commit;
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
    that holds an amount (`[image] ...`);
  - **hidden text**: elements with an inline `display:none` or `visibility:hidden`, the
    `hidden` attribute, and `textarea` (a stylesheet that hides an element is not read). Never support; a stored price found
    only there is not a change either.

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
| `confirmed` | the only verdict that confirms, and only from the visible, live text. `match: exact`: the stored quote is on the page (case, spacing, markdown `**` / `~~` and table pipes ignored), it names the item and it carries the row's own price. `match: punctuation`: the same, also ignoring punctuation not between digits (quotes a crawler stitched from two adjacent lines). `match: item-line`: the quote is only an amount, and one line (or table row) of the page carries the row's exact price in the same currency together with the item's distinguishing words from the row's own fields; the line is kept as `itemLine`. Edges are clean: `$299` never matches `$2990`, `$30.` never matches `$30.99`. | `item-line`: `quote-upgrade`, low (replace the amount-only quote with that line) |
| `number-present` | the stored price is on the page but is not tied to the item. No match: on or next to a line with a word of the item. `match: elsewhere`: only far from any word of the item, most likely another item's price. `quote`: the stored quote, which names no item, is still there word for word. `item-line`: the quote is gone, but the item's line still carries the price (`nowReads`). `hidden`: the quote or the item's line is only in hidden text. `structured-data`: only in the page's embedded data. Not a confirmation. | `elsewhere`: medium; others low |
| `changed-candidate` | a line names the same item (every word of the row's label, whole words, the same item count, a price line rather than prose, few other words) and carries a live price in the same currency that differs from the stored one. `candidate: { line, amounts, flags }`; flags: `struck-price-beside`, `sale-or-intro-wording`, `different-unit`, `line-states-no-unit`, `package-or-member-price`, `several-prices`, `structured-data` (the line is from embedded data), `page-moved`. A line to read, never a price to apply. | high |
| `needs-reading` | reason `item-lines-disagree`: equally good item lines carry different prices (`lines`), or the item's line carries part of the stored price beside a new one; reason `stored-price-struck`: the item's line still shows the stored price, struck through. `nowReads` is the line. | medium |
| `number-gone` | the stored price is not on the page and no line names the item: the section was removed or is drawn by scripts, or the page re-priced without naming the item. | medium |
| `words-gone` | the words are gone and hold no amount to look for (ledger notes). | low |
| `page-moved` | the address now redirects to a different page that shows neither the price nor the item. Find the new address. | high |
| `no-verdict` | with a reason: the fetch class; `prices-not-in-html` (the page carries no currency amount at all, in its text or its embedded data: prices drawn by scripts; a browser read decides); `evidence-not-verbatim` (a ledger row whose evidence is not marked as a verbatim quote); `nothing-to-check`. | `prices-not-in-html` and `needs-browser`: browser |

What a clinic price is compared with: the row's own amounts (`low`, `high`) in the row's
currency (`currency`, else the currency its display or quote is written in; a plain `$`
is USD). Other amounts in the quote (a curator's `~$4,050` conversion, a US comparison
price) are context, not the price. An amount has one reading: `$3,999` is 3,999 and never
4; `1.500.000` is one and a half million; `50만원` is 500,000; a multiplier after a range
applies to both ends (`₩1.89–2.23 million`); `$1,500 MXN` is pesos. A page's bare `$` can
be any dollar currency; the same digits in another currency are not the price.

Each clinic verdict carries `quote`: `item` (the quote names the item and carries its
price), `amount-only` (it names no item: only an amount, with or without unit words; it
never confirms by itself), or `price-not-in-quote`.

Ledger rows: `confirmed` when a marked verbatim span that names something (not only an
amount) is on the page; `number-present` (or `number-present:structured-data`) when every
currency amount of the spans is; never plain numbers (a licence number, a status code or
a phone number is not a price).

Guide numbers get one verdict from all their candidate pages:

| Verdict | Meaning |
|---|---|
| `value-found` | a candidate page that was read carries the exact amount in the same currency. `match: primary` or `alternative` says which kind of candidate carries it in its visible text (a primary one is preferred); `match: structured-data`: only in a page's embedded data (`role` says which kind of candidate). `via` in `verdicts.jsonl` is its address, `checks` the answer of every candidate. Struck-through and hidden text do not count. |
| `not-found` | every candidate page was read and none carries the amount. A **number to check**: often a converted, summed or rounded figure, which code cannot tell from a missing one. |
| `no-verdict` | no page that was read carries it, and some candidate could not be read (reason: their fetch class when they share one, else `candidate-unread`; a candidate not fetched in this run, as with `--due`, `--host` or `--limit`, counts as unread); or a page carries it only in hidden text (reason `only-in-hidden-text`). |

`run --due` fetches every candidate page of a guide number that is due on any of them.
Guide numbers do not go to the change queue; their dead links are reported as
`guide-link` facts.

Links (dossier sources, guide links):

| Verdict | Meaning |
|---|---|
| `alive` | reachable (pages that need a browser and PDFs included), and a redirect did not land on a home page. Counted as supported. A redirect to another page is still `alive`: `movedPages` in the report lists where each landed |
| `moved-to-home` | a deep link redirected to a site's home page (`/`, `/en`, `/index.html`) or to the index of a section above it (`/news` for `/news/prp-therapy`): the page asked for is gone. Not support. `finalUrl` is where it landed |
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

## Price fingerprint

For every readable page that carries price facts the run stores a fingerprint: the
sorted set of `few words before | CURRENCY amount` for each currency amount on it, and
its hash. If a later run sees a new content hash but the same fingerprint, the page
changed but its prices did not; a new fingerprint means prices moved. The digest counts
fingerprints that changed since the previous run.

## Due selection (`run --due`)

| Tier | Which sources | Interval |
|---|---|---|
| daily | last fetch failed (timeout, 5xx, network, DNS, 404, robots-unavailable, deferred); or a fact went missing, or the page's text changed, in the last 14 days | 1 day |
| weekly | carries price facts (clinic price, ledger, guide number); or failed 5 times in a row | 7 days |
| monthly | link only (dossier sources, guide links without numbers); blocked; needs a browser; refused address | 30 days |

Never-fetched addresses are always due. There is two hours of slack so a daily job that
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
- During the run the share of network-class failures (no such domain, network errors,
  temporary DNS failures, timeouts, robots.txt timeouts) over the last 50 addresses is
  watched. At 60% the run stops making requests and aborts (exit 3). A normal run has about
  3% (68 of 2,578 on 2026-12-16).
- All of a run's changes to state (sources, verdicts, attempts, retired facts) are one
  transaction, committed when the run completes. An aborted run rolls it back; a run that
  crashes never commits. Either way no verdict changes.
- After a completed live run, snapshots that no source points to and no change queue of the
  last 30 days names are deleted once they are a week old (`snapshotsPruned` in the report).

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
have most, and the hosts that block us.

`report.json` also lists every number to check (`numbersToCheck`: guide, value, sentence,
candidate pages) and per guide (`numbersToCheckByGuide`); `deadLinks`, `failingLinks`
(failing once) and `movedToHome` (with the landing address); `network` (canary answers,
addresses fetched, network-class failures, also on the digest's second line).

`report.json` has the same with full lists (`clinicPriceConfirmed`, `clinicPriceQuotes`).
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

- The address check resolves the host name before each request, and `fetch` resolves it
  again to connect. A host whose DNS answers differently between the two (DNS rebinding)
  could still reach a private address. Closing that needs a connection-level hook that
  Node's built-in `fetch` does not expose without a dependency.
- Politeness is keyed by host name with `www.` removed, not by registrable domain or IP:
  `a.example.com` and `b.example.com` get separate queues.
- `moved-to-home` is a pattern on the landing address. A redirect to an unrelated deep page
  (a blog post, another city) is still `alive`; check `movedPages`.
- A link is dead after two failing runs 20 hours apart, so a removed page is reported a day
  later than before; a page that is down for a day and back is never reported.
- A network outage shorter than the watch window can still leave a few dozen addresses with
  `failing-once` (no-such-domain answers from a failing resolver); they need a second
  failure a day later to become dead.
