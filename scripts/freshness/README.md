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
to one host), `--timeout 20000` (ms per request), `--ledgers DIR[:DIR]` (guide ledgers; see
below: without it no ledger is checked and the digest says so).

Exit codes: `0` done; `1` unknown command; `2` the export failed (see "Export checks"),
before any request or state change.

A full pass over 2,578 addresses on 1,310 hosts took 15.4 minutes on 2026-12-16. Schedule
`run --due` daily: it picks a few hundred addresses on an ordinary day. `--offline`
rebuilds the text from the stored bytes and re-verifies without a request.

## Where things live

| What | Where |
|---|---|
| State (SQLite) | `$VS_FRESHNESS_STATE`, default `~/.vitalityscout/freshness.sqlite` |
| Snapshot cache | `$VS_FRESHNESS_CACHE`, default `~/.vitalityscout/snapshots/<aa>/<sha256>.{raw,txt}.gz` (keyed by the hash of the bytes served) |
| Run output | `~/.vitalityscout/runs/<runId>/`: `report.json`, `digest.md`, `change-queue.jsonl`, `verdicts.jsonl`, `attempts.jsonl`, `facts.jsonl` |
| Latest run | `~/.vitalityscout/latest-run.txt` holds the path of the last run directory |
| Guide ledgers | only the directories passed with `--ledgers DIR[:DIR]`, each holding `<slug>/ledger.json`. There is no default location and no environment variable: a scheduled run that should check ledgers must pass the option. |

State tables: `sources` (address, host, last fetch, status, HTTP status, final address,
ETag and Last-Modified, content hash, price fingerprint, consecutive failures),
`facts` (id, last verdict, last confirmed, first seen missing, the exported fact, and
`retired`: when the export stopped yielding that id), `runs`, and `attempts` (one row per
request attempt). A run without `--kinds` or `--host` marks as retired every fact the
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
  `Crawl-delay` is honoured up to 10 s.
- One request at a time per host, 2 s between requests to a host, 8 in flight overall,
  20 s timeout, two retries (3 s then 6 s) on timeouts, network errors and 5xx.
- Redirects are followed by hand (up to 6, robots checked on each hop).
- On a later run the stored ETag and Last-Modified are sent; a 304 reuses the snapshot.
- HTML becomes text: scripts, styles, SVG and comments dropped, block tags become lines,
  table cells become ` | `. Bodies are capped at 6 MB.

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
| `dns-failure` | the domain does not resolve |
| `server-error` | 5xx after retries |
| `network-error` | connection refused or reset, TLS or HTTP/2 failure |
| `http-error` | other 4xx, redirect loops |
| `unsupported-type` | PDF, image or other non-text; reachable, words not checked |

## Verdicts

Facts with stored words (clinic prices, ledger entries):

| Verdict | Meaning | Change queue |
|---|---|---|
| `confirmed` | the stored words are on the page. `match: exact` ignores case, spacing, markdown (`**`, `~~`) and table pipes; `match: punctuation` also ignores punctuation not between digits, for quotes a crawler stitched from two adjacent lines. Digit-bounded: `$299` never matches `$2990`. The only verdict that confirms. | no |
| `number-present` | the words are gone but every amount they held is on the page as a currency amount. Not a confirmation: a re-priced table can keep the same numbers in other rows. | low |
| `price-changed` | the words and an amount are gone, and a line of the page still names the same item with a price; that line is kept as `nowReads`. The likely real change. | high |
| `number-gone` | the words and an amount are gone and no line names the item: the section was removed or is drawn by scripts. A browser read decides. | medium |
| `words-gone` | the words are gone and hold no amount to look for (ledger notes). | low |
| `page-moved` | the address now redirects to a different page, which lacks the words. Find the new address. | high |
| `no-verdict` | with a reason: the fetch class; `prices-not-in-html` (the page served at most a quarter of the prices stored for it and fewer distinct amounts than it has facts: prices drawn by scripts, or a redesign; browser queue); `evidence-not-verbatim` (a ledger row whose evidence is not marked as a verbatim quote); `nothing-to-check`. | `prices-not-in-html` and `needs-browser`: browser |

Guide numbers get one verdict from all their candidate pages:

| Verdict | Meaning |
|---|---|
| `value-found` | a candidate page that was read carries the amount. `match: primary` or `alternative` says which kind of candidate (a primary one is preferred); `via` in `verdicts.jsonl` is its address, `checks` the answer of every candidate. |
| `not-found` | every candidate page was read and none carries the amount. A **number to check**: often a converted, summed or rounded figure, which code cannot tell from a missing one. |
| `no-verdict` | no page that was read carries it, and some candidate could not be read (reason: their fetch class when they share one, else `candidate-unread`; a candidate not fetched in this run, as with `--due`, `--host` or `--limit`, counts as unread). |

`run --due` fetches every candidate page of a guide number that is due on any of them.
Guide numbers do not go to the change queue; their dead links are reported as
`guide-link` facts.

Links: `alive` (reachable, including pages that need a browser and PDFs) or
`dead` (404, 410, no DNS). A price page whose address answers 404 or has no DNS goes to
the queue as `page-gone` (high).

### Calibration (first baseline, 2026-12-16)

The first pass reported 393 "changed" facts (359 clinic prices, 34 ledger entries).
Re-verified from the snapshots: 137 are pages that serve no prices in their HTML
(BodySpec's pricing and city pages draw prices with scripts: 82 of the 96 DEXA rows), 67
redirect to other pages, 22 are ledger notes with no number, 3 were matcher faults, 29
are prices that visibly changed, and 135 are sections gone from the HTML (removed or
script-drawn). Of 174 first-pass "numbers-only", 10 were matcher faults. The faults are
fixed, with tests: `~~strikethrough~~`, double-encoded entities, quotes stitched from
adjacent lines, a multiplier read from "$179 MRI", a digit glued onto a price.
`run --offline` re-applies any
matcher change to the stored snapshots without a request.

## Price fingerprint

For every readable page that carries price facts the run stores a fingerprint: the
sorted set of `few words before | CURRENCY amount` for each currency amount on it, and
its hash. If a later run sees a new content hash but the same fingerprint, the page
changed but its prices did not; a new fingerprint means prices moved. The digest counts
fingerprints that changed since the previous run.

## Due selection (`run --due`)

| Tier | Which sources | Interval |
|---|---|---|
| daily | last fetch failed (timeout, 5xx, network, DNS, 404); or a fact went missing, or the page changed, in the last 14 days | 1 day |
| weekly | carries price facts (clinic price, ledger, guide number); or failed 5 times in a row | 7 days |
| monthly | link only (dossier sources, guide links without numbers); blocked; needs a browser | 30 days |

Never-fetched addresses are always due. There is two hours of slack so a daily job that
drifts a few minutes still runs.

## Reading the report

`digest.md` (at most 30 lines): totals by fact kind and verdict, reasons for no verdict,
clinic prices past the 90-day window of the eval gate (`seo-pricing-batch` Gate P5) and
how many of those this run re-confirmed, one line per store or guide family
(supported / numbers only / changed, not found or dead / no verdict), whether guide
ledgers were checked (and how many facts state retired), the oldest supported facts, the
**numbers to check** (guide numbers on none of their candidate pages) with the guides that
have most, and the hosts that block us.

`report.json` also lists every number to check (`numbersToCheck`: guide, value, sentence,
candidate pages) and per guide (`numbersToCheckByGuide`).

`report.json` has the same with full lists. `change-queue.jsonl` has one row per fact to
re-extract: the old row, the reason, the address it landed on, the snapshot hash, and
the lines of the page that now carry a currency amount.

## What the extraction step needs from this

Read `change-queue.jsonl` from the latest run. For each row, the snapshot (by hash, in
the cache) and `priceLinesNow` are the page as read; the model's job is only to say what
the price is now and quote it word for word, which this verifier will then confirm on
the next run like any other fact. Rows go back through `merge_to_ts.py` and the
`seo-pricing-batch` eval gate.
