# scripts/freshness/corrections.mjs: price corrections from a freshness run

The verifier (`freshness.mjs`, see `README.md`) gives every clinic price a verdict. The
verdicts are a triage layer only: a row's price and its "Price verified" date (`asOf`)
change only through a reading (a model's) that code has checked against the saved page.
This tool is the part around the reader: it prepares what the reader sees, checks what the
reader returns against the saved pages, and writes accepted results into the price stores
(`src/data/pricing/*-pricing.ts`) through `scripts/ingest/pricing/merge_to_ts.py`, the
stores' only writer. It calls no model. Only `fetch-page` makes requests: one page of a
clinic's own site per call, for a reader (see "fetch-page"); it writes reader pages into the
state it is given. Every other command only reads the run's state directory. Nothing it
produces is published: `apply` changes files in a working tree, and
its report is the text of a pull request that the owner merges or not.

```bash
npm run corrections -- reading-list   --run <run dir> --state <state dir> --out <dir> [--all]
npm run corrections -- show-page      --run <run dir> --state <state dir> --url <address> [--snapshot <hash>]
npm run corrections -- fetch-page     --state <state copy> --fact <id> --url <address> [--render] [--max-pages N] [--live-state]
npm run corrections -- fetch-page     --state <state copy> --fact <id> --sitemap [--url <address>] [--words "w1 w2"] [--max-pages N] [--live-state]
# a reader writes one reading per fact (scripts/freshness/reader-prompt.md)
npm run corrections -- check-readings --run <run dir> --state <state dir> --readings <file or dir> [--readings <file or dir> ...] [--supersede <file or dir>] --out <accepted.json>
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
among the pages `fetch-page` saved (the latest version), then among the saved sources, and
shown with no facts; one with no saved page exits 2. `--snapshot <hash>` prints that saved
version (a `fetch-page` version, or the run's page when it is that one). For a reader who
needs more of a page than a pack's windows show.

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
| `restate` | this same item, at a price of another kind or in another unit than the row's (version 2) | `restate` |

`--readings` takes a JSON array, one JSON object, JSON lines, or a directory of `.json` /
`.jsonl` files (not its subdirectories). It may be given more than once: each reader's file
once. Every reading is tagged with the file it came from (see `readers` below).

### Version 2 fields

| Field | With | Meaning |
|---|---|---|
| `restate` | `restate` | `{ priceType, unit, low, high, qualifier, why }`: the row as the page gives it |
| `regularStruck` | `current`, `changed` | the page strikes the regular price (quoted with its `~~`) and sells below it |
| `saleLow`, `saleHigh` | `regularStruck` | the live sale price in the quote (`saleHigh` defaults to `saleLow`) |
| `sourceUrl` | `current`, `changed`, `restate` | the address of the saved page the quote comes from, when it is not the fact's stored page: a page `fetch-page` saved, or one the verifier saved |
| `sourceSnapshot` | `sourceUrl` | the version of that page (the hash `fetch-page` printed); default: its latest saved version |

`null`, `false` and `""` count as absent: the readers' judgments write `restate: null`,
`saleLow: null` and `regularStruck: false` on every line, and such a line is a version 1
reading. `lines`, `kindOnPage`, `unitOnPage`, `sameUnit` and any other field are ignored. An
`unclear` reading drops the version 2 fields.

```json
{"factId":"f_...","outcome":"restate","quote":"Chemical peels from $150","restate":{"priceType":"floor","unit":"treatment","low":150,"high":null,"qualifier":null,"why":"the page gives a starting price"}}
{"factId":"f_...","outcome":"current","quote":"Lip Filler 1 syringe ~~$700~~ $550","regularStruck":true,"saleLow":550}
{"factId":"f_...","outcome":"changed","quote":"Hydrafacial Signature $219","low":219,"high":219,"sourceUrl":"https://clinic.example/pricing","sourceSnapshot":"3fa1...c9"}
```

## check-readings: every check

Code checks each reading against the saved page and trusts the reader for nothing it can
check. The reading list is rebuilt from the run and the state, so a pack file cannot be
edited to pass.

1. The fact id is in the run's reading list, taken with `--all`'s facts (a reading of a
   fact confirmed in code is checked like any other). Two readings of one fact that
   disagree are all rejected; identical copies count once. They disagree when their
   outcome or quote differ; their `low` or `high` for a `changed` reading (not for the
   others: the judgments write the stored amounts on `current` lines); `regularStruck`,
   `saleLow` or `saleHigh` (absent `saleHigh` is `saleLow`); or their `restate` but for its
   `why` (absent `high` is `low`; the qualifier is compared as written, trimmed). `note` and
   `lines` never count. An item with version 2 fields carries `readers`: the number of
   files its identical readings came from (readings passed in code, not from a file, count
   as one file).
   `--supersede <file or dir>` (same formats as `--readings`) holds later readings, such as
   a second pass's: a reading there replaces every reading of the same fact from
   `--readings` instead of disagreeing with it, and is checked like any other. The output
   lists the facts so replaced in `superseded` (and counts them in `stats.superseded`);
   readings there that disagree among themselves are rejected as usual.
2. `outcome` is one of the five.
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
8. Version 2 fields: their shape first, then the checks below (section "Version 2
   checks"). Rules 3 to 7 apply to these readings too, with the row as the reading
   re-describes it for a restate.

Output: `{ runId, items: [ { factId, action, quote, low, high, flags, note } ], rejected:
[ { factId, why } ], superseded: [ factId ], stats }`. An item with version 2 fields also
carries `readers`, and `regularStruck`, `saleLow` and `saleHigh`, or `restate` (`high`
filled in, `why` trimmed), `display` (the display code wrote, or null) and `displayWhy`.
`stats.rejectedByReason` counts the rejections by code (or by sentence, for the version 1
ones). A rejected reading changes nothing.

## Version 2 checks

A rejection's `why` begins with its code and a colon.

**Shape.** `bad-field`: `regularStruck` not true or false; `saleLow` or `saleHigh` not a
positive number, or given without `regularStruck`; `saleLow` missing with it; `restate`
with another outcome, or missing with `restate`; `sourceUrl` not http(s);
`sourceSnapshot` not 64 hex digits. `struck-needs-current-or-changed`: `regularStruck`
with `gone`. `restate-with-regularStruck`: both (a restate re-describes a regular price).
`source-with-gone`: `sourceUrl` with `gone` (gone is read on the stored page).

**Another page of the clinic's site** (`sourceUrl`). The quote is checked against that
saved page with every rule, as if it were the fact's page.
- Any clinic-price fact of the run may be read this way, also one with no verdict (not
  found, no prices in the HTML, needs a browser, blocked): such a fact is not in the reading
  list, and a reading of it without `sourceUrl` is still refused.
- `other-site`: the host of `sourceUrl`, and the host its saved page landed on, must each
  be one of: the host of the row's stored address; the clinic's website in
  `scripts/ingest/id_map.json` (or `scripts/ingest/pricing/destination-id-map.json`); a host
  the stored address now lands on (the run's final address, the verifier's
  `sources.final_url`). www and the bare host are one host; a subdomain is another. When
  neither id map can be read, or the clinic is in neither, only the stored and final hosts
  count (the reason says so).
- `no-saved-page`: the address (or the `sourceSnapshot` given) is not saved. A page counts
  when `fetch-page` saved it: its host's ledger lists that address and hash in a row signed
  (HMAC-SHA256) with this machine's reader key, which lives outside the state (see
  "fetch-page", "The key"); its raw bytes must hash to it, and its text is rebuilt from
  them (the stored `.txt.gz` is never read). So a page, or a ledger row, written into the
  state by hand or by any other program is not a page, and neither is a page fetched on
  another machine. Else a page the verifier saved (`sources`, by address or final address)
  counts. A reader that can read the key file could still sign a page: run readers with
  the state copy only, never with the key.
- The version is pinned: a reading without `sourceSnapshot` takes the newest saved copy of
  the address (a page `fetch-page` saved or the verifier's copy, whichever was saved
  last), and the accepted item names it (`sourceSnapshot`), so apply checks that same
  version. Two readings agree when they name the same version, given or resolved.
- `stale-copy`: the reading names a copy of the address, and a newer saved copy differs
  from it. The newer copy may show another price, so an older copy never confirms or
  changes a row: read the newest copy. This holds at apply too: a page fetched again
  between check-readings and apply makes the accepted item stale.
- The item carries `sourceUrl`, `sourceSnapshot`, `sourceFinalUrl`, `sourceSavedAt`,
  `sourceRendered` and `pageDay` (the UTC day that version was saved).
- Flags: `new-address` (always, even when `sourceUrl` is the stored address: a newer save);
  `home-page` (the page or where it landed is a home page); `rendered` (a browser drew it,
  `fetch-page --render`); `off-site-host` (its host is allowed only because the stored
  address now lands there: a page that moved to another business, such as
  rosevilleweightloss.com to physiciansweightclinic.com); `shared-host` (a host several
  clinic ids cite or list, such as bodyspec.com, or any row with `places`, and a page path
  no row of the same clinic id and places cites or lands on: one city's price read for
  another). `moved-off-site` and `moved-to-home` are not raised with a `sourceUrl`: the row
  is re-addressed to the page read.

**A struck regular price** (`regularStruck`).
- The quote's `~~` pair up and each struck part holds an amount (`struck-quote-shape`,
  `struck-without-amount`). The quote without its struck parts is located as any quote is
  (rule 3), and the struck parts must be struck on the page there, word for word in their
  places beside the rest (`struck-not-on-page`).
- `current`: the struck amounts are the stored price (`struck-not-stored`). `changed`: they
  are the new `low` and `high` (`struck-not-new`); a stored amount equal to the sale price
  may stand live in the quote. The sale amounts stand live in the quote
  (`sale-not-in-quote`) and below the regular price (`sale-not-lower`).
- Flags: `on-sale` (always; it replaces `struck-price` and `sale-price`, and a `current`
  reading drops `stored-price-struck`); `sale-unproven` when no sale word (sale, special,
  promo, regular, reg., was, now, save, % off, deal, today) stands on the quote's lines, the
  three lines above or the heading line of their table; `struck-comparison` when US,
  U.S., average, national, elsewhere, retail, value, compare, hospital, typical or market
  stand there (a struck US or average price is a comparison, not the clinic's regular
  price); `several-prices` for a live amount other than the sale; `struck-not-item` when
  the struck price or the sale does not stand on the item's lines: a line that names the
  item (two of its words, or its only one), or a line up to six lines under such a line
  with no other price between them (a card's name, its description, then its prices).
  "Dysport ~~$6~~ $4/unit" under "Holiday sale on injectables", with "Botox $12/unit"
  next, is Dysport's sale, not Botox's, however the quote runs on into the next line.

**A restate.**
- `restate-field`: `priceType` one of the seven; `unit` one of the 27 store units
  (`lib/kinds.mjs`; `side` is not one); `low` and `high` positive, `high` at least `low`,
  above it for a `range`; `why` 1 to 200 characters; `qualifier` null, `""` or text of at
  most 40 characters and 6 words, with no amount, bracket or `~`, a word that says what the
  price is for (kind words alone are not), only numbers the quote holds, and no word of a
  kind other than the new one: no members' word ("members", "VIP", "membership rate"; "plus
  membership", a fee beside the price, is not one) unless the new kind is member, no intro
  or sale word unless it is intro, no "from" or "starting" unless it is a floor. A kept
  bracket (qualifier null) is held to the same rule. A qualifier
  of kind words that name the new kind only (`"from"` or `"starting at"` on a floor,
  `"special"` on an intro price, `"members"` on a member price) is taken as null and the
  item carries `qualifierKindOnly: true`: the display says the kind already. A stored
  bracket kept (qualifier null) on a new kind or unit must still be supported: its numbers
  in the quote and its words on the quote's lines or in the label. A package needs a
  qualifier unless its label or kept bracket names the bundle. In the destination store,
  and for labs `membership` rows, where the site shows the display with no kind label, an
  `intro` qualifier says intro, first visit, new patients or a sale word, and a `member`
  qualifier says members.
- `restate-changes-no-kind`: the same kind and unit (or one visit, treatment, session or
  procedure for another, or a crown for a tooth): a `current` or `changed` reading.
- `unit-outside-service`: a restate keeps the row's `serviceKey`, and the site pools rows
  by it, so the unit stays the one the service is compared in. A `-per-<unit>` service
  (`botox-per-unit`, `dysport-per-unit`, `filler-per-syringe`, `veneer-per-tooth`) keeps
  that unit for every kind; a standard `dexa-scan` row stays per scan (the site's "one
  DEXA scan" headline), or per month, quarter or year, which `merge_to_ts.py` files as a
  membership. A price per `package` is never `standard` or `per-unit`: the site shows those
  as the price of one visit. A price of another service or unit is a person's edit.
- The quote holds the new amounts and no stored amount that is not a new one (as for
  `changed`); `price-ratio` as for `changed`.
- `floor-without-word`: a floor needs "from", "starting at", "as low as" (or Spanish)
  right before the new low in the quote, or "+", "and up" or "starting" right after it
  ("$699 starting", not "$699 starting in January", "starting Monday", "starting 1/15",
  "starting 5pm" or "starting soon"); not "down from", "reduced from", "up from", "save ...
  from", "ranges from", "choose from", "results from", "from $X to $Y" (or "run from $X to
  $Y"), a
  payment plan's "from $99/mo" (for a unit that is not a month) or financing words. Else
  the heading of the price's own column, when the quote is a table row (`Dental Treatment
  | Starting Cost` over `All On 4 Implants | $11,000 USD Per Arch`), may say "starting",
  "from" or "as low as": the floor is then accepted and flagged `kind-beside`. A floor word
  over another column does not count.
- `per-unit-without-unit`: a per-unit price states its unit right after each new amount.
  `range-not-together`: a range's ends stand together as one range in the quote.
  `unit-contradicted`: a unit stated right after a new amount is not the new unit.
- `kind-word-in-quote`: for a standard, per-unit, range or package price, a floor word at
  the new amount, or a member or intro word, in the quote (a floor word at the amount is
  refused for every kind but floor). For a member, intro or floor price, another kind's
  word in the quote is flagged `kind-word-beside` instead.
- Flags: `restate` (always); `kind-beside` (member, intro or package words beside the
  quote, on its lines or the three above, but not in it) or `kind-unproven` (nowhere on the
  page; the stored label is not evidence). For an intro price, an intro word (first visit,
  new patients, intro, trial) is evidence; a sale word (sale, special, promo, holiday,
  discount) is evidence only where no word beside it says the price is regular or the word
  is about something else (regular, never, not, no, non, hours, codes, excluded, closed,
  open): "our regular price, never on sale", "Holiday hours" and "promo codes not accepted"
  are `kind-unproven`; `bundle-price` for a new standard, per-unit or range price (not per
  package) whose quote names a bundle; `kind-word-beside` for a new standard, per-unit,
  range or package price with a floor, member, intro or sale word on its lines, the three
  above, the heading line of its table or the label (M6); `unit-unproven` (a new unit the quote and its lines do not
  state; a package passes on its bundle words, one visit when no unit is stated);
  `regular-price-beside` (a new member, intro or floor price on item lines that give
  another live price: the quote's lines and the lines next to them that name the item; a
  table row next to it counts only when its first cell names nothing but the item and
  kinds of price, so "All On 4 Zirconia + Implants" beside "All On 4 Implants" does not); `qualifier-words-missing` (a qualifier word not on the quote's
  lines or in the label); `display-by-hand` (code cannot write the display).
- The v1 flags of rule 6 are computed for the row as re-described: its new kind, unit and
  display, the new quote as its words and the label without its per-words.

**The display.** `lib/display.mjs` writes it: the old amount style (symbol, code,
grouping, decimals; a new range with an en dash); a floor's page word as the prefix
(`from`, `starting at`, `as low as`) or `+`, none in the dexa store (the badge writes
"Starting at") and none for other kinds (the site writes their labels); the old suffix if
the unit stays, else the store's form for the new unit (`SUFFIX`); the qualifier in
brackets, or the old bracket (null) unless it held only kind words. With the same kind and
unit it writes what `rewriteDisplay` writes, on every real row it parses. It gives a reason
instead (`display-unparsed`, `number-style`, `floor-word`, `suffix-words`,
`paren-kind-words`, `display-check`) when it cannot; the row is then flagged
`display-by-hand`.

**Who settles a flag.**

| Flag | `--agreed` settles it for | A `release` decision |
|---|---|---|
| `on-sale` | confirm, change, with `readers` 2 | applies |
| `restate`, `kind-beside` | restate, with `readers` 2 | applies |
| `new-address`, `home-page`, `rendered` | confirm, change, restate, with `readers` 2 | applies |
| `off-site-host`, `shared-host` | never | applies |
| `item-words-missing`, `several-prices` | confirm, change, restate (with `readers` 2 on a version 2 item) | applies |
| `sale-unproven`, `struck-comparison`, `struck-not-item`, `kind-unproven`, `kind-word-beside`, `unit-unproven`, `regular-price-beside`, `qualifier-words-missing`, `bundle-price` | never | applies |
| `display-by-hand` | never | never: the row goes to a person |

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
4. Accepted readings: `confirm` sets `asOf` and `citation.quote` (a struck regular price
   keeps its `~~` there; the sale is listed under "On sale on the page (not stored)"). `change` sets `low` and
   `high` and rewrites `display` by replacing the old number(s) with the new, in the same
   style (`$199/crown` to `$300/crown`, `$11,000-13,000` to `$12,000-14,500`), only when the
   display holds exactly the old low (and high) and no other amount, and a single price stays
   single and a range a range; otherwise the row is not changed and is listed as manual. A
   number `fmt_num` cannot write exactly (`12345.67`) is manual too. `change` also sets
   `asOf` and `citation.quote`. `remove` deletes the row. For a `page-moved` fact, `confirm`
   and `change` set `citation.url` to the final address. A reading from another page
   (`sourceUrl`) sets `citation.url` to that page's final address, without its fragment
   and its `utm_*`, `gclid` and `fbclid` parameters, whatever the verdict; the report lists
   it under "Read from another page" (stored address, new address, when the page was saved,
   rendered or not) and under "Moved addresses".
   `restate` sets `priceType`, `unit`, `low`, `high`, `display`, `citation.quote` and `asOf`
   (and the final address of a `page-moved` fact); `serviceKey`, `serviceLabel`, `places`,
   `currency`, `confidence` and `source` never change. The display is written again by code
   at apply and must be the accepted file's `display`; a restate with no display
   (`display-by-hand`), or another one, goes to a person, whatever its flags or a decision
   say. Before any store is written, a restate goes to a person when its row would be alike
   another row of its store in every field a fact id is made of (`duplicate-row`), or when
   `merge_to_ts.py` (run once per store on the planned restated rows) files it as another
   `priceType` or `unit` (`normalize-would-refile`: a "member rate" label turns a restate to
   standard back into `member`, a dexa-scan standard row with period wording becomes a
   monthly membership). A restate that normalize only re-keys (a dexa-scan standard per
   month becomes `serviceKey: "membership"`) is written and listed under "Changed by
   normalize". A version 2 `confirm` or `change` (read on another page, or beside a struck
   regular price) goes to a person the same way when `merge_to_ts.py`, given the row with
   its new quote, files it under another `serviceKey`, `unit` or `priceType`
   (`normalize-would-refile`: "DEXA Scan $99, plans paid monthly" turns a scan's price into a
   monthly membership), whatever its flags or a decision say. A version 1 reading is written
   as before, and such a row is listed under "Changed by normalize".
5. Rows flagged `needs-human` or `item-words-missing` are not changed; they are listed as
   manual. With `--agreed <file>`, a JSON array of fact ids on which a second reader reached
   the same outcome, such a row is applied when its fact is listed and every other flag on
   it is one that agreement settles: `item-words-missing` and `several-prices` for `confirm`
   and `change`, `item-still-named` for `remove` (`disagrees-with-code` is a note for the
   second reader, not a reason, and does not count). On an item with version 2 fields,
   agreement also settles `on-sale` (confirm, change) and `restate` and `kind-beside`
   (restate), and settles nothing unless the item's `readers` is 2 or more: check-readings
   found the same reading, qualifier, sale and all, in two readers' files. apply takes
   `readers` from the accepted file, as it takes `--agreed`: both are the operator's. Any other flag (`bundle-price`,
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
7. The date. A row is dated by the UTC day its page was saved. For a reading from another
   page, that is the day `fetch-page` saved the version checked (or, for a verifier page,
   its `last_ok` as below). Otherwise the `sources` row of the
   page's address gives `last_ok` (the last fetch that read the page; a failed fetch does
   not set it), used only when that row's `content_hash` is the snapshot checked. Else
   (no such row, another hash, no `last_ok`) the row is dated by `--date`, which now means
   the day of this pass: the latest date any row may get. A page saved after `--date`
   refuses (exit 2), nothing written. `asOf` never moves backwards (a row dated after the
   new date keeps its date). The report counts the rows dated each way.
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
9. Writes `apply-report.md` beside the accepted file: counts by action and by date, a
   table of changed prices (clinic, service, old, new, address), re-described rows and
   sales on the page (when the accepted file has version 2 items), prose to check (the
   lines of the guides, hub and regional pages and clinic-data files that name a changed or
   re-described row's clinic and hold its old price), removed rows, moved addresses,
   readings against a code confirmation, rows applied on two readers' agreement, a person's
   decisions, rows changed by normalize, rows left for a person, accepted
   items refused at apply, rejected readings, and the code-confirmed rows left untouched.
   It is the text of the pull request. `--dry-run` runs every step, writing each changed
   store to a temporary file instead of the store, and writes the report only.

`--root` points `check-readings` and `apply` at another repository root (one holding
`src/data/pricing`), for a trial on a copy. `fetch-page` takes no `--root`.

## fetch-page

A reader's page fetcher: one page of the clinic's own site per call, saved in the state so
that `show-page` and `check-readings` can read it, and printed for the reader. It is the
only command that makes requests.

```bash
node scripts/freshness/corrections.mjs fetch-page --state <state copy> --fact <id> --url <address> [--render] [--max-pages N] [--live-state]
node scripts/freshness/corrections.mjs fetch-page --state <state copy> --fact <id> --sitemap [--url <address>] [--words "w1 w2"] [--max-pages N] [--live-state]
```

- `--fact`: a fact of this repository's stores as they are now. `fetch-page` takes no
  `--root`: the fact and its hosts come from this repository's stores and id maps only (a
  made-up store elsewhere could name any host as the clinic's). Only the fact's hosts may
  be asked, as in `other-site` above: its stored host, its clinic's website, and where its
  stored address lands. Any other host is refused before any request. An address with a
  user name or password is refused (and never written down); links and sitemap entries
  with them, or with control characters, are not printed.
- The request goes through the verifier's own `Fetcher`: its user agent
  (`VitalityScoutBot/1.0`), robots.txt (Crawl-delay up to 10 s), its address guard, size
  cap and challenge detection. A redirect is followed only within the host: a hop to
  another host is not requested and ends the call as `moved-off-host` (call `fetch-page`
  on that address; its own host's rules apply). robots.txt is read once per origin per UTC
  day, by any reader.
- Printed: the address, the answer, the pages left for the host today, the saved
  version's hash (give it as `sourceSnapshot`), whether the page was cut at the size limit
  (6 MB: `CUT at the size limit`, and its `Truncated:` line says so, in `show-page` too: an
  item past the cut is not in it), the fact, the whole page as `show-page` prints it, then `LINKS (same site)`: `K1: <link text> -> <address>`, the page's links to
  the fact's hosts (no fragments, mail, phone, images, styles, scripts or documents; each
  address once; at most 300). A page with no saved version exits 2.
- `--sitemap` lists the site's addresses: the robots.txt `Sitemap:` lines on the same
  host, else `/sitemap.xml`; an index is followed to at most 3 children (page sitemaps
  first), on the same host. Each sitemap document counts as a page. The list is kept for
  the UTC day (a second listing asks nothing) and filtered by `--words` (default: the
  item's words) in the address path. A gzipped sitemap, or one served as another type, is
  not read.
- `--render`, for a page whose prices scripts draw: the installed Chrome or Chromium
  (`VS_CHROME`, else `/Applications/Google Chrome.app`, `/Applications/Chromium.app`, the
  same under `~/Applications`, else `google-chrome`, `google-chrome-stable`, `chromium` or
  `chromium-browser` on `PATH`; none: a clear refusal) runs headless, driven over its
  DevTools pipe (`--remote-debugging-pipe`), with the verifier's user agent, a fresh profile
  under the state (`reader-fetch/render-profiles/`, removed afterwards; one a killed reader
  left behind is removed by the next render), images off, and `--host-resolver-rules` that
  let it resolve only the page's host and its www form.
  - Every request the page makes (the page itself, its scripts, styles, data, frames and
    workers) is paused by Chrome and goes out only when `fetch-page` allows it: on the
    page's host only, `http(s)` only, allowed by that origin's robots.txt, at the host's
    delay (2 s, or its Crawl-delay) after the request before, one at a time, at most 25 per
    render. Each one is written to the ledger (`requests`, `render = 1`); a refused one
    fails in the browser, and the command says how many were refused and why: a price the
    page loads from a refused address is not on the saved page. WebSocket, WebTransport
    and peer connections, which cannot be paused, are taken away before the page's scripts
    run. If the reader is killed, Chrome exits when its pipe closes, and a paused request
    never goes out.
  - The page may not move the browser: a script's `location.replace`, a redirect, or
    `history.pushState` to another address refuses the render, nothing saved (the page it
    moved to may be fetched itself). A page is saved only under the address it was read at.
  - The DOM is taken once the load event has fired and no request has been made for 2.5 s,
    or after 60 s (the call says when the page was still loading); Chrome is stopped after
    150 s at most.
  - It needs a plain fetch of the address the same day (done first when there is none; the
    render reads the address it landed on, which robots.txt must allow). It is refused when
    that plain fetch was blocked, when the plain page carries a challenge or block page
    anywhere in it (the host is then marked blocked), and when the host is blocked; a
    rendered page that is a challenge blocks the host and saves nothing; one that names its
    address (canonical link, `og:url`) on another site is not saved. The DOM is saved as
    the address's snapshot, marked rendered (`rendered`, `renderer`, `browser`).

**Limits**, kept in the state folder and shared by every process that uses it:
- one call at a time per host: a lock (`reader-fetch/hosts/<host>/lock.sqlite`, a write
  transaction held across the call; the system releases it when a process dies). A call
  waits up to 120 s, then refuses ("host busy").
- the verifier's 2 s between requests to a host (or the host's Crawl-delay), across calls
  and processes, kept per host, not per day;
- 12 pages per host per UTC day. A state may set another limit up to 25 in
  `reader-fetch/limits.json` (`{ "pagesPerHostPerDay": 20 }`); `--max-pages` may only lower
  it. A render counts as 3 pages, at most 2 renders per host per day, each with at most 25
  requests of its own. Other HTTP requests (robots.txt, retries and redirects included) are
  capped at 3 per page of the limit.
- nothing an address robots.txt disallows (that address only);
- a block: a 401, 403, 429 or 451, a challenge (`cf-mitigated`, a challenge page of any
  size: a page of any length whose title is "Just a moment", "Access Denied", "Please
  wait", "Attention Required" and the like, or that carries a captcha script, is not saved)
  or a robots.txt answering 401, 403 or 429 marks the host blocked for 24 h (past the next
  UTC day): no retry, no other identity, no render, by any reader; the command says so. A host
  the verifier's last fetch was refused by (not by robots.txt) is not asked. A 503, a
  robots.txt that cannot be read, or a Retry-After leaves the host alone until the next
  UTC day (or the Retry-After, if later).

**The state.** `fetch-page` refuses the live state (`~/.vitalityscout`, the folder of
`VS_FRESHNESS_STATE`, or a folder in them, by any spelling: the folders are compared by
device and inode, so another letter case, a firmlink or a link is the same folder) unless
`--live-state`. A copy whose `snapshots/` or `reader-fetch/` is a link into the live state
is refused too. Passes work on a copy, and `check-readings` and `apply` take the same
`--state`:

```bash
mkdir -p ~/.vitalityscout-work/pass/state
cp -c ~/.vitalityscout/freshness.sqlite ~/.vitalityscout-work/pass/state/
cp -cR ~/.vitalityscout/snapshots ~/.vitalityscout-work/pass/state/
```

Under the state, `fetch-page` writes `snapshots/` (as the verifier saves pages) and
`reader-fetch/hosts/<host>/ledger.sqlite`: each call (pages counted per UTC day), each HTTP
request (a render's own too), each saved version (address, final address, hash, rendered,
cut short, its signature), the day's robots.txt and sitemap listing, and per host the last
request, a block and a not-before time. It never writes the verifier's `sources` table. The
verifier's pruning keeps every hash a ledger lists. A ledger a killed call left with a hot
journal is rolled back by the next reader of it (check-readings, show-page, the verifier's
pruning), not only by the next `fetch-page`.

**The key.** Each saved version's ledger row is signed with a key kept outside every state
folder: `VS_READER_KEY_FILE`, else `~/.config/vitalityscout/reader-fetch.key` (32 random
bytes, made by the first `fetch-page`, mode 0600). `check-readings`, `show-page` and `apply`
read a page only when its row's signature matches, so pages fetched on another machine, or
under another key, are not pages there. Keep the key from readers.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | done |
| `1` | unknown command, or an unexpected error |
| `2` | refused, no store changed (fetch-page: nothing saved, or nothing asked): an option is missing, an input does not exist or is not JSON, a decisions file is in another shape or names a fact that is not in the stores, a store cannot be parsed or merge_to_ts.py does not reproduce it, the stores cannot be read as facts, the plan is stale, the accepted file is from another run, a page was saved after `--date`, a store as written differs from the plan (every store restored), or a fact's lines do not fit in a pack |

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
  `scripts/freshness/export-floors.json`: lower it in the same pull request, or the
  next export fails. The report says so.
- Prices restated by hand in prose (guides, hub pages; see `CLAUDE.md`, "Prices and
  verification") are not touched. The report's "Prose to check" lists the lines that name
  the clinic and hold an old price of a changed or re-described row; a price written
  another way ("1.5k", a range built on it, a "cheapest" claim) is not found: grep them
  when a chain's price changes.
- Every "Re-described row": check that the new kind, unit and display are what the page
  says. Every row "On sale on the page": the store keeps the regular price; prose may name
  the sale beside it.
- A struck regular price whose unit is also wrong (`~~$699~~ $329/mo` on a row stored per
  package) cannot be given in one reading: a restate cannot carry `regularStruck`.
- `readers`: apply trusts the accepted file's count, as it trusts `--agreed`.
- Every row flagged `off-site-host` or `shared-host`: a person checks that the page is
  this clinic's, and this city's.
- Rows cited to a rendered page: the verifier does not render, so every plain verifier run
  finds no price there until a reader reads the page again. The report lists them under
  "Read from another page".
- A page `fetch-page` could not reach (blocked, disallowed, over the limit): the reading
  stays `unclear` (`not-shown:`) until another day or a person.
- The batches under `merge_to_ts.py` are not in this repository: a corrected store is
  regenerated from its own rows, so a later regeneration from an old batch would undo the
  corrections. Regenerate from the store's rows (`CLAUDE.md`, "Prices and verification").
- Merging the pull request. Nothing is published before that.

## What the site shows after a restate

Read from `src/lib/pricing.ts`, `src/lib/destination-pricing.ts`, `src/lib/find/listings.ts`
and the price components. Check the "Re-described rows" against it before merging.

- **DEXA.** `PriceBadge` leads with the cheapest `standard` dexa-scan row; `intro` and
  `floor` rows show under it ("First visit", "Starting at"), and only beside a standard row.
  A clinic whose only standard row becomes a floor, intro, member or package row loses its
  badge (the card shows its estimate), leaves the city and national statistics, and may
  take a city below the three-clinic line. Member and package rows show only on the
  provider page and the map's "more" list. A dexa-scan standard row per month or quarter is
  filed by `normalize()` as a membership ("Membership from ...").
- **Hormones and GLP-1.** The badge and the monthly comparison read `standard` rows per
  month; other rows show beside one ("intro offer", "starting price"). A clinic whose only
  standard monthly row becomes another kind or unit (per week, say) loses its badge and
  leaves the comparison.
- **Med spa.** `standard` and `per-unit` rows are the steady prices; `member` rows show as
  "Member prices" under them. With no steady row left, `MedspaPriceBadge` renders nothing.
  On the map a row is ranked within its item and unit: a new unit moves it to another
  group.
- **Labs.** The panel comparisons read `standard` rows only. The membership list shows
  "(intro offer)" for an intro membership row, and a member membership row with no label.
- **Destinations.** `cheapestPrice` may pick a floor, intro or member row and shows its
  display with no kind label: the display carries the floor word, and an intro or member
  row its qualifier (checked above). Statistics use standard and package rows only.
- **Not shown anywhere:** a sale beside a regular price (the store has no field for it);
  package contents beyond the display; a qualified price for a clinic with no headline
  row on the DEXA, hormone, GLP-1 and med spa cards; a map unit label outside month,
  quarter, unit and syringe. The map's "more" list shows at most 5 rows per clinic.
