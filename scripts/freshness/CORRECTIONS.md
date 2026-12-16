# scripts/freshness/corrections.mjs: price corrections from a freshness run

The verifier (`freshness.mjs`, see `README.md`) gives every clinic price a verdict. Only
`confirmed` keeps a "Price verified" badge. Prices it could read but not confirm go to a
reader (a model). This tool is the part around the reader: it prepares what the reader
sees, checks what the reader returns against the saved pages, and writes accepted results
into the price stores (`src/data/pricing/*-pricing.ts`). It makes no request and calls no
model. The run's state directory is only read. Nothing it produces is published: `apply`
changes files in a working tree, and its report is the text of a pull request that the
owner merges or not.

```bash
npm run corrections -- reading-list   --run <run dir> --state <state dir> --out <dir>
# a reader writes one reading per fact (scripts/freshness/reader-prompt.md)
npm run corrections -- check-readings --run <run dir> --state <state dir> --readings <file or dir> --out <accepted.json>
npm run corrections -- apply          --run <run dir> --state <state dir> --accepted <accepted.json> --date YYYY-MM-DD [--root <repo root>] [--dry-run]
npm run test:corrections
```

`<run dir>` is a folder under `runs/` of the state directory (`verdicts.jsonl`,
`facts.jsonl`, `change-queue.jsonl`, `report.json`); `<state dir>` holds
`freshness.sqlite` and `snapshots/`. The database is opened read-only and immutable.

## reading-list

Takes every clinic-price fact of the run that was read but not confirmed: verdicts
`number-present` (every sub-class), `number-gone`, `changed-candidate`, `needs-reading` and
`page-moved`. Not `no-verdict`, not `confirmed`. A fact whose page has no saved snapshot is
left out and listed under `missing` in `index.json`.

Facts are grouped by the page that was fetched (for `page-moved`, the page it landed on).
Each page gets a reader view built from the saved text, with the verifier's own functions
(`preparePage`):

- `lines`: the live visible text, numbered (`L12: ...`); struck-through text kept and shown
  as `~~text~~`; hidden text left out;
- `dataLines`: lines of embedded data (JSON-LD, page data, image alt text) holding an amount
  the visible text does not, each labelled `(embedded data, not visible on the page)`.

A view of at most 14,000 characters goes in whole. A longer one is cut to windows of 8
lines either side of each line of interest, windows merged, omitted ranges marked
(`… lines L14–L39 omitted …`), `truncated: true`. A line of interest holds, for one of the
page's facts:

- two of the fact's item words (its only one, for a one-word item: the distinguishing words
  of its label, else its display), with a currency amount on the line or within three
  lines of it; when no line of the page does, every line that holds all its item words;
- the stored amount, live or struck;
- or part of the line the verifier pointed at (candidate, `nowReads`, `lines`).

On a truncated page only the data lines holding an item word or the stored amount are kept.

Output: `packs/pack-NNN.json`, each at most about 45,000 characters of lines (a page is never
split; a page larger than that is a pack of its own):

```json
{ "pack": "001", "pages": [ { "url": "...", "finalUrl": "...", "fetchedAt": "...", "truncated": false,
  "lines": ["L1: ..."], "dataLines": [],
  "facts": [ { "factId": "f_...", "clinicId": "c_...", "clinicName": "...", "serviceKey": "...", "serviceLabel": "...",
    "display": "$199/crown", "low": 199, "high": 199, "unit": "crown", "currency": "USD", "priceType": "standard",
    "asOf": "2026-07-12", "storedQuote": "...", "verdict": "changed-candidate", "reason": null, "hint": "..." } ] } ] }
```

`clinicName` is given when the repository names the clinic (`id`/`name` in `src/data/*.ts`
and `src/lib/*.ts`, or `src/data/pricing/destination-clinics.ts`). `verdict` carries the
match (`number-present:elsewhere`). `hint` is the verifier's finding in a sentence, with
the line number of the line it pointed at. `index.json`: run id, each pack's fact ids and
size, counts by verdict, truncated pages, total characters.

## The reading

One JSON object per fact, written by a reader given `reader-prompt.md` and one pack:

```json
{ "factId": "f_...", "outcome": "changed", "quote": "Crown porcelain fused to metal $300", "low": 300, "high": 300, "note": "L65-L66" }
```

| outcome | Meaning | Becomes |
|---|---|---|
| `current` | the page shows this same item at the stored regular price | `confirm` |
| `changed` | this same item at a different regular price (`low`, `high`) | `change` |
| `gone` | the item or its price is no longer on the page | `remove` |
| `unclear` | anything else: a sale price beside a struck regular price, a member or first-visit price for a standard row, another unit, several possible prices, an excerpt that does not show the item | `none` |

`--readings` takes a JSON array, one JSON object, JSON lines, or a directory of `.json` /
`.jsonl` files.

## check-readings: every check

Code checks each reading against the saved page and trusts the reader for nothing it can
check. The reading list is rebuilt from the run and the state, so a pack file cannot be
edited to pass.

1. The fact id is in the run's reading list. Two readings of one fact that disagree (in
   outcome, quote, low or high) are all rejected; identical copies count once.
2. `outcome` is one of the four.
3. `current`: a quote is required. It must
   - be at most 300 characters, and hold no `~~` and no `L12:` prefix;
   - stand in the page's live visible text, contiguous and in order, under the verifier's
     normalisation (`wordsMatch`: case, spacing, table pipes and markdown ignored, then
     punctuation not between digits); it may span adjacent lines. A quote found only in
     struck text, hidden text or embedded data is rejected with that reason;
   - hold at least two words that are not amounts, units or currency names;
   - hold the stored amount (`low`, and `high` for a range) as a currency amount in the
     row's currency (a page's plain `$` counts for any dollar currency, as in the verifier).
4. `changed`: the quote checks of 3, but the quote must hold the new amount(s), `low` and
   `high` (positive numbers, `high` at least `low`; `high` missing means `low`). The new
   price must differ from the stored one. A quote that also holds a stored amount (one that
   is not also a new amount) is rejected. A new `low` or `high` under a quarter or over four
   times the stored one is kept but flagged `needs-human`.
5. `gone`: rejected while the stored quote is still on the page word for word (the
   verifier's own match). Kept but flagged `item-still-named` and `needs-human` when a
   line of the page still holds every item word of the row: a page that still names the
   item may still sell it (a plan selector whose prices scripts draw), and removing the row
   is a person's call.
6. Any reading whose quote holds no item word of the service label (else the display) is
   kept but flagged `item-words-missing`.

Output: `{ runId, items: [ { factId, action, quote, low, high, flags, note } ], rejected:
[ { factId, why } ], stats }`. A rejected reading changes nothing.

## apply

1. Every store is parsed into rows (`lib/stores.mjs`) and written back in the exact format
   of `scripts/ingest/pricing/merge_to_ts.py`: its field order, `fmt_num` (whole numbers
   plain, others as Python `"%g"`), `json.dumps` strings, `places` with ASCII escapes, the
   citation as `{ url, quote }`, rows sorted by (clinicId, serviceKey, low). Before anything
   changes, writing back each parsed store must give the same bytes as the file on disk;
   otherwise apply refuses (exit 2). A field merge_to_ts.py does not write also refuses.
2. Each fact's row is found by computing fact ids with the exporter's own functions
   (`clinicPriceFacts`, and the ordinal `exportAll` gives a second identical fact) on the
   stores as they are now. If any fact id of the plan is not found, the plan is stale:
   exit 2, nothing written. The accepted file must be from the same run (exit 2).
3. Facts the run confirmed in code (`confirmed:exact`, `confirmed:punctuation`,
   `confirmed:item-line`): `asOf` becomes the date. For `confirmed:item-line`, the item line
   becomes `citation.quote` only if it passes check 3 against the saved page; otherwise the
   quote stays and the report lists it.
4. Accepted readings: `confirm` sets `asOf` and `citation.quote`. `change` sets `low` and
   `high` and rewrites `display` by replacing the old number(s) with the new, in the same
   style (`$199/crown` to `$300/crown`, `$11,000-13,000` to `$12,000-14,500`), only when the
   display holds exactly the old low (and high) and no other amount, and a single price stays
   single and a range a range; otherwise the row is not changed and is listed as manual. A
   number `fmt_num` cannot write exactly (`12345.67`) is manual too. `change` also sets
   `asOf` and `citation.quote`. `remove` deletes the row. For a `page-moved` fact, `confirm`
   and `change` set `citation.url` to the final address.
5. Rows flagged `needs-human` are not changed; they are listed as manual.
6. `asOf` never moves backwards (a row dated after `--date` keeps its date).
7. In each store that changed, the header's `// Rows:` count is corrected and one line is
   added after it, once: `// Maintained in place by scripts/freshness/corrections.mjs since
   <date>. Regenerating from a batch would undo corrections.` (the date of first use is
   kept). The `// As of:` line is left as it was.
8. Writes `apply-report.md` beside the accepted file: counts by action, a table of changed
   prices (clinic, service, old, new, address), removed rows, moved addresses, rows left for
   a person, item lines not used as quotes, rejected readings. It is the text of the pull
   request. `--dry-run` writes the report and no store.

`--root` points at another repository root (one holding `src/data/pricing`), for a trial on
a copy.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | done |
| `1` | unknown command, or an unexpected error |
| `2` | refused, nothing written to a store: an option is missing, an input does not exist or is not JSON, a store does not round-trip, the stores cannot be read as facts, the plan is stale, or the accepted file is from another run |

## Left to a person

- Every row in "Left for a person": a new price under a quarter or over four times the
  stored one, a `gone` on a page that still names the item, a display that does not hold
  exactly the old price.
- Every `unclear` reading and every rejected reading: the verifier's verdict stands, and
  the row keeps no "Price verified" badge.
- Removing rows lowers the clinic-price count below the floor in
  `scripts/freshness/export-floors.json` (1,656): lower it in the same pull request, or the
  next export fails. The report says so.
- Prices restated by hand in prose (guides, hub pages; see `CLAUDE.md`, "Prices and
  verification") are not touched: grep them when a chain's price changes.
- A store once corrected in place is no longer what its batch generates: regenerating it
  with `merge_to_ts.py` undoes the corrections (the header line says so).
- Merging the pull request. Nothing is published before that.
