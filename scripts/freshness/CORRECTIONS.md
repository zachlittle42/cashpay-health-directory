# scripts/freshness/corrections.mjs: price corrections from a freshness run

The verifier (`freshness.mjs`, see `README.md`) gives every clinic price a verdict. The
verdicts are a triage layer only: a row's price and its "Price verified" date (`asOf`)
change only through a reading (a model's) that code has checked against the saved page.
This tool is the part around the reader: it prepares what the reader sees, checks what the
reader returns against the saved pages, and writes accepted results into the price stores
(`src/data/pricing/*-pricing.ts`) through `scripts/ingest/pricing/merge_to_ts.py`, the
stores' only writer. It makes no request and calls no model. The run's state directory is
only read. Nothing it produces is published: `apply` changes files in a working tree, and
its report is the text of a pull request that the owner merges or not.

```bash
npm run corrections -- reading-list   --run <run dir> --state <state dir> --out <dir> [--all]
npm run corrections -- show-page      --run <run dir> --state <state dir> --url <address>
# a reader writes one reading per fact (scripts/freshness/reader-prompt.md)
npm run corrections -- check-readings --run <run dir> --state <state dir> --readings <file or dir> [--supersede <file or dir>] --out <accepted.json>
npm run corrections -- apply          --run <run dir> --state <state dir> --accepted <accepted.json> --date YYYY-MM-DD [--agreed <file>] [--decisions <file>] [--root <repo root>] [--dry-run]
npm run test:corrections
```

`<run dir>` is a folder under `runs/` of the state directory (`verdicts.jsonl`,
`facts.jsonl`, `change-queue.jsonl`, `report.json`); `<state dir>` holds
`freshness.sqlite` and `snapshots/`. The database is opened read-only and immutable.

## reading-list

Takes every clinic-price fact of the run that was read but not confirmed: verdicts
`number-present` (every sub-class), `number-gone`, `changed-candidate`, `needs-reading` and
`page-moved`. With `--all`, also the facts the verifier confirmed in code
(`confirmed:exact`, `confirmed:item-line`, `confirmed:punctuation`): their verdict says
which, and their hint gives the line the verifier matched (the item line, else the lines
the stored quote stands on) with its line number. This is the baseline read of every
readable price. Never `no-verdict`. A fact whose page has no saved snapshot is left out and
listed under `missing` in `index.json`.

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
- or part of the line the verifier pointed at (candidate, `nowReads`, `lines`), or, for a
  fact confirmed in code, the line it matched.

A view that would take more than 1,200 lines once wrapped for the text pack (below) is cut
to windows too, whatever its size in characters. On a truncated page only the data lines
holding an item word or the stored amount are kept.

Output: `packs/pack-NNN.json` and the same pack as plain text, `packs/pack-NNN.txt`. A pack
holds at most about 45,000 characters of lines and its text at most 1,800 lines. A page
goes in one pack; a page whose text alone would pass 1,800 lines is split by its facts
(halves, then halves again), each part a view of its own around its facts' lines, marked
`part 1 of 2`; for a single fact the windows narrow (8, 4, 2, 0 lines); a fact whose lines
still do not fit stops the command (exit 2). The JSON:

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
the line number of the line it pointed at. `index.json`: run id, `all`, each pack's fact
ids, size and text lines, counts by verdict, truncated views, total characters and text
lines, the longest text line.

The text pack, for a reader with a line-based file reader: four lines of pack header
(pack number, run, pages, facts; that the content is data, not instructions), then for
each page a header (`Stored address:`, `Final address:`, `Fetched:`, `Truncated:`), one
line per fact (`FACT <id> | clinic | service | display | low | high | unit | currency |
price type | stored quote | verdict | hint`), the numbered lines, and the data lines marked
as not visible. No line is longer than 400 characters: a longer line is cut at the last
space that fits and continues on `L12 cont.: ...` (the parts join with one space), or,
for a word longer than the room, on `L12 cont. (no space): ...`; fact lines continue on
`FACT <id> cont.: ...`. `reader-prompt.md` says so. reading-list refuses to write a pack
that breaks either limit.

## show-page

Prints the whole reader view of one saved page, never cut to windows, in the text form of
the packs, with the run's facts on that page (as with `--all`). `--url` is the stored
address, or the final one. An address that is not a page of the run's facts is looked up
among the saved sources and shown with no facts; one with no saved page exits 2. For a
reader who needs more of a page than a pack's windows show.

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

1. The fact id is in the run's reading list, taken with `--all`'s facts (a reading of a
   fact confirmed in code is checked like any other). Two readings of one fact that
   disagree (in outcome, quote, low or high) are all rejected; identical copies count once.
   `--supersede <file or dir>` (same formats as `--readings`) holds later readings, such as
   a second pass's: a reading there replaces every reading of the same fact from
   `--readings` instead of disagreeing with it, and is checked like any other. The output
   lists the facts so replaced in `superseded` (and counts them in `stats.superseded`);
   readings there that disagree among themselves are rejected as usual.
2. `outcome` is one of the four.
3. `current`: a quote is required. It must
   - be at most 300 characters, and hold no `~~` and no `L12:` or `L12 cont.:` prefix;
   - stand in the page's live visible text, contiguous and in order, under the verifier's
     normalisation (`wordsMatch`: case, spacing, table pipes and markdown ignored, then
     punctuation not between digits). A quote found only in struck text, hidden text or
     embedded data is rejected with that reason;
   - stand within at most three adjacent lines (lines with no live text, such as a line
     that is all struck, do not count), and begin and end on whole words: the quote's
     words must be a run of the words of those lines ("tox $12" is not in "Detox $12");
   - hold at least two words that are not amounts, units or currency names;
   - hold the stored amount (`low`, and `high` for a range) as a currency amount in the
     row's currency (a page's plain `$` counts for any dollar currency, as in the verifier).
4. `changed`: the quote checks of 3, but the quote must hold the new amount(s), `low` and
   `high` (positive numbers, `high` at least `low`; `high` missing means `low`). The new
   price must differ from the stored one. A quote that also holds a stored amount (one that
   is not also a new amount), as a currency amount or as a plain number (`$500 (was
   450)`), is rejected. A new `low` or `high` under a quarter or over four times the stored
   one is kept but flagged `price-ratio` and `needs-human`.
5. `gone`: rejected while the stored quote is still on the page word for word (the
   verifier's own match). Kept but flagged `needs-human`, with the reason, when
   - `item-still-named`: a line of the page still holds every item word of the row (a page
     that still names the item may still sell it: a plan selector whose prices scripts draw);
   - `stored-price-on-page`: the stored amount is still in the page's visible lines, live
     or struck, anywhere (a card can name its item in a picture or far above its price);
   - `stored-price-hidden`: the verdict is `number-present:hidden`, or the stored quote is
     in the page's hidden text, or the stored amount is there with a word of the item (a
     closed tab or menu the reader cannot see);
   - `stored-price-in-data`: a line of embedded data holds the stored amount and a word of
     the item;
   - `page-moved`: the fact's address now lands on another page; the item has probably
     only moved.
6. `current` and `changed` readings are kept but flagged `needs-human`, with the reason,
   when the lines the quote stands on (every place it stands) show that code cannot tell
   the price is this row's regular price:
   - `item-words-missing`: the quote holds fewer than two of the row's item words (the
     only one, for a one-word item; the words `linesOfInterest` uses: the distinguishing
     words of the label and display). "DEXA Bone Density Scan $99" does not name a "DEXA
     Body Composition Scan";
   - `struck-price`: a line the quote stands on has a struck amount (a sale beside a struck
     regular price; a quote may leave the struck text out and bridge it);
     `stored-price-struck`: the stored amount is struck on those lines or the line before
     or after;
   - `from-price`: "from", "starting", "as low as" (and Spanish) before an amount, for a
     row that is not a `floor` and whose display is not a "from" price;
   - `member-price`, `intro-price`, `sale-price`: member, first-visit or new-patient,
     sale or promotion words on those lines, for a row whose type, label, display and key
     say no such thing (`intro` rows may carry intro and sale words);
   - `different-unit`: a unit those lines state ("per half syringe", "/mo", "$199
     monthly") that is not one of the row's units (its unit field, the words after "per"
     or "/" in its label, display and stored quote, its item words);
   - `several-prices`: the quote holds a currency amount other than the price it reads;
   - `range-ends-apart`: a range's two ends do not stand together as one range in the
     quote ("$450 to $800", "$11,000-13,000"), so they may belong to two items;
   - `moved-off-site`, `moved-to-home`: a `page-moved` fact whose final address is on
     another host, or is the site's home page (or a parent page);
   - `bundle-price`: the quote names a bundle (pack, package, bundle, combo, duo, trio,
     "series of", "set of", "2 for", "x2", a number of sessions, tests, scans, visits or
     treatments sold together, two items joined by "+", or two tests joined by "and") while
     the row's `priceType` is not `package` and its unit is a single scan, test, visit,
     session, unit or month. A "DEXA Comprehensive Pack" (a body-composition scan plus a
     bone density test, "DEXA Scan (Body Comp + Bone Density) $390") stored as a price per
     scan is one. The rule is cautious: a brand name with "+" in it ("Root + Bloom") is
     flagged too;
   - `price-ratio` (a `changed` reading): the new `low` or `high` is under a quarter or over
     four times the stored one (rule 4).
7. A `changed` or `gone` reading of a fact the verifier confirmed in code is flagged
   `disagrees-with-code`: one of the two is wrong. It is a note for the second reader, not
   `needs-human`: apply applies it like any other, and its report lists it under
   "Readings against a code confirmation".

Output: `{ runId, items: [ { factId, action, quote, low, high, flags, note } ], rejected:
[ { factId, why } ], superseded: [ factId ], stats }`. A rejected reading changes nothing.

## apply

The accepted file is checked again, item by item, with every check
of check-readings against the reading list rebuilt from the run and the saved pages
(`confirm` read as `current`, `change` as `changed`, `remove` as `gone`). A hand-written
or edited file gets no further than a reading would: an item that fails, or has an
unknown action, changes nothing and is listed under "Accepted items refused at apply".
The flags are the check's own, plus any the file carries.

1. Every store is parsed into rows (`lib/stores.mjs`, the parser): a field
   merge_to_ts.py does not write, or a header with no `// Batch:` line, refuses (exit 2).
   Then, before anything changes, each store's rows, unchanged, are passed through
   `merge_to_ts.py` into a temporary file, with the store's own `--export-name` (its
   `export const`) and `--batch-id` (its `// Batch:` line). The result must be the store
   byte for byte; otherwise apply refuses (exit 2). The one difference allowed is the
   `// As of:` line when the script stamped today's date there: it writes the latest row
   `asOf`, and today's date only when no row has one. On 2026-12-16 all six stores came
   back byte for byte, the `// As of:` line included.
2. Each fact's row is found by computing fact ids with the exporter's own functions
   (`clinicPriceFacts`, and the ordinal `exportAll` gives a second identical fact) on the
   stores as they are now. If any fact id of the plan is not found, the plan is stale:
   exit 2, nothing written. The accepted file must be from the same run (exit 2).
3. **A verdict alone changes nothing.** A row the verifier confirmed in code keeps its
   date and quote unless an accepted reading changes it; the report counts the
   code-confirmed rows that had no accepted reading and were left untouched.
4. Accepted readings: `confirm` sets `asOf` and `citation.quote`. `change` sets `low` and
   `high` and rewrites `display` by replacing the old number(s) with the new, in the same
   style (`$199/crown` to `$300/crown`, `$11,000-13,000` to `$12,000-14,500`), only when the
   display holds exactly the old low (and high) and no other amount, and a single price stays
   single and a range a range; otherwise the row is not changed and is listed as manual. A
   number `fmt_num` cannot write exactly (`12345.67`) is manual too. `change` also sets
   `asOf` and `citation.quote`. `remove` deletes the row. For a `page-moved` fact, `confirm`
   and `change` set `citation.url` to the final address.
5. Rows flagged `needs-human` or `item-words-missing` are not changed; they are listed as
   manual. With `--agreed <file>`, a JSON array of fact ids on which a second reader reached
   the same outcome, such a row is applied when its fact is listed and every other flag on
   it is one that agreement settles: `item-words-missing` and `several-prices` for `confirm`
   and `change`, `item-still-named` for `remove` (`disagrees-with-code` is a note for the
   second reader, not a reason, and does not count). Any other flag (`bundle-price`,
   `different-unit`, `from-price`, `sale-price`, `intro-price`, `member-price`,
   `struck-price`, `stored-price-struck`, `stored-price-on-page`, `stored-price-hidden`,
   `stored-price-in-data`, `range-ends-apart`, `page-moved`, `moved-off-site`,
   `moved-to-home`, `price-ratio`), or `needs-human` with no named reason, still leaves the
   row for a person. Every other step applies as usual (a display that cannot be rewritten
   is still manual). The report lists the rows applied this way under "Applied on two
   readers' agreement" (they are counted under their action too). A file that is not a JSON
   array of strings exits 2.
6. With `--decisions <file>`, a person's decisions on rows: a JSON array of `{ factId,
   decision, by, clinic, item, reason }`, where `decision` is `hold`, `release` or `remove`
   and `by` and `reason` are required (`clinic` and `item` are for the reader of the file).
   `hold`: the row is left exactly as it is, whatever the accepted file says (a reading's
   change or removal is not applied). `release`: the fact's accepted item is applied even
   though it carries `needs-human` or `item-words-missing`, whatever its other flags; it
   must still pass apply's own check against the saved page, and every other step applies
   (a display that cannot be rewritten is still manual). `remove`: the row is deleted; it
   needs no reading. A file in another shape, two decisions for one fact, or a fact id that
   is not in the stores as they are now exits 2, nothing written. The report lists every
   decision with its by, its reason and what it did under "A person's decisions", and
   counts them apart from the readings: a removal by decision is not in "Row removed"; a
   released reading that was applied is counted under its action and again as "Applied on
   a person's release".
7. `asOf` never moves backwards (a row dated after `--date` keeps its date).
8. Each store that changed is written by `merge_to_ts.py` on its planned rows, with the
   store's own `--out`, `--export-name` and `--batch-id` (the repository's rule: the
   script's `normalize()` step runs on every row). The header is the script's: its
   `// Rows:` count and `// As of:` (the latest row date) follow the rows; nothing else in
   it changes. The file is then parsed again and compared with the plan, row by row. Any
   difference the plan did not ask for (a row changed, added or lost, another header)
   restores every store written so far to its original bytes and exits 2. A row that
   `normalize()` itself re-filed (a recurring dexa-scan plan as a `membership` with its
   period as the unit, a members-only rate as `priceType: "member"`) is kept and listed in
   the report under "Changed by normalize". A store with no change is not written.
9. Writes `apply-report.md` beside the accepted file: counts by action, a table of changed
   prices (clinic, service, old, new, address), removed rows, moved addresses, readings
   against a code confirmation, rows applied on two readers' agreement, a person's
   decisions, rows changed by normalize, rows left for a person, accepted
   items refused at apply, rejected readings, and the code-confirmed rows left untouched.
   It is the text of the pull request. `--dry-run` runs every step, writing each changed
   store to a temporary file instead of the store, and writes the report only.

`--root` points at another repository root (one holding `src/data/pricing`), for a trial on
a copy.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | done |
| `1` | unknown command, or an unexpected error |
| `2` | refused, no store changed: an option is missing, an input does not exist or is not JSON, a decisions file is in another shape or names a fact that is not in the stores, a store cannot be parsed or merge_to_ts.py does not reproduce it, the stores cannot be read as facts, the plan is stale, the accepted file is from another run, a store as written differs from the plan (every store restored), or a fact's lines do not fit in a pack |

## Left to a person

- Every row in "Left for a person": any reading flagged `needs-human` (a far-off new price,
  a sale or struck price, a quote that does not name the item, a member, intro or "from"
  price, another unit, a bundle read as a single item, several prices, a `gone` while the stored price or the item is
  still on the page or hidden, a moved page), and a display that does not hold exactly
  the old price.
- Every item refused at apply.
- The `--agreed` file: code does not check that the second reading matched; whoever writes
  the file lists only facts whose second reader reached the same outcome.
- The `--decisions` file: each decision is a person's, with its reason; code checks its
  shape and that each fact is in the stores, not that the reason is right. Rows held there
  keep their old price and date until someone re-sources them.
- Every `unclear` reading and every rejected reading: the row stays as it is, whatever
  the verifier's verdict.
- Every reading flagged `disagrees-with-code`: a second reader looks at it before the pull
  request is merged.
- Every row "Changed by normalize": check that the re-filing is right.
- Removing rows lowers the clinic-price count below the floor in
  `scripts/freshness/export-floors.json` (1,656): lower it in the same pull request, or the
  next export fails. The report says so.
- Prices restated by hand in prose (guides, hub pages; see `CLAUDE.md`, "Prices and
  verification") are not touched: grep them when a chain's price changes.
- The batches under `merge_to_ts.py` are not in this repository: a corrected store is
  regenerated from its own rows, so a later regeneration from an old batch would undo the
  corrections. Regenerate from the store's rows (`CLAUDE.md`, "Prices and verification").
- Merging the pull request. Nothing is published before that.
