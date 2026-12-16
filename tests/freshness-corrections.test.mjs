// Corrections tool (scripts/freshness/corrections.mjs): the store round trip, the checks on a
// reading, the reader view, and every apply action on a throwaway copy of a store. Small
// made-up pages only; no network. Run: npm run test:corrections
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { htmlToText, preparePage, sha256 } from '../scripts/freshness/lib/text.mjs';
import { clinicPriceFacts } from '../scripts/freshness/lib/export.mjs';
import * as stores from '../scripts/freshness/lib/stores.mjs';
import * as reading from '../scripts/freshness/lib/reading.mjs';
import { checkReadings, applyPlan } from '../scripts/freshness/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/freshness/corrections.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-'));

// ---------------------------------------------------------------------------
// Fixtures: a store, a run and a state with saved pages
// ---------------------------------------------------------------------------

const HEADER = [
  '// GENERATED — DO NOT HAND-EDIT.',
  '// Regenerate with scripts/ingest/pricing/merge_to_ts.py from a reviewed batch.',
  '// Batch: pricing-batch-test',
  '// As of: 2026-07-12',
  '// Rows: 0',
  '//',
  '// Verified per-clinic prices keyed by stable entity id (never slug).',
  '// Schema: wiki/centurion/gtm/vitalityscout-pricing-pipeline.md §2.',
  '',
  "import { ClinicPrice } from '@/lib/pricing-types';",
  '',
  'export const TEST_PRICING: ClinicPrice[] = [',
  '',
].join('\n');

const row = (clinicId, label, display, low, high, url, quote, over = {}) => ({
  clinicId, serviceKey: 'svc', serviceLabel: label, display, low, high, unit: 'visit', currency: 'USD', priceType: 'standard',
  source: 'clinic-site', confidence: 0.9, asOf: '2026-07-12', citation: { url, quote }, ...over,
});

const storeText = (rows) => stores.renderStore({ prefix: HEADER.replace('// Rows: 0', `// Rows: ${rows.length}`), exportName: 'TEST_PRICING', rows });

/** A repository root with one store, a state with the pages saved, and a run whose verdicts
 *  are given per row (by index). pages: url -> html; verdicts[i]: { verdict, match, finalUrl,
 *  itemLine, ... } for row i (url: the row's citation url). */
function fixture(rows, pages, verdicts) {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  fs.mkdirSync(path.join(root, 'src/data/pricing'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/data/pricing/test-pricing.ts'), storeText(rows));
  const state = path.join(dir, 'state');
  const hashes = {};
  for (const [url, html] of Object.entries(pages)) {
    const raw = Buffer.from(html);
    const h = sha256(raw);
    hashes[url] = h;
    const d = path.join(state, 'snapshots', h.slice(0, 2));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${h}.raw.gz`), zlib.gzipSync(raw));
    fs.writeFileSync(path.join(d, `${h}.txt.gz`), zlib.gzipSync(Buffer.from(htmlToText(html))));
  }
  const facts = clinicPriceFacts(root);
  const run = path.join(dir, 'run');
  fs.mkdirSync(run);
  fs.writeFileSync(path.join(run, 'report.json'), JSON.stringify({ runId: 'TESTRUN' }));
  const vs = [];
  const queue = [];
  facts.forEach((f, i) => {
    const v = verdicts[i];
    if (!v) return;
    vs.push({ id: f.id, kind: 'clinic-price', entity: f.entity, url: f.url, class: v.finalUrl ? 'moved' : 'ok', ...v });
    const fetched = f.url;
    queue.push({ factId: f.id, url: fetched, finalUrl: v.finalUrl || fetched, snapshot: hashes[v.page || fetched] || hashes[fetched] });
  });
  const jsonl = (rs) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(run, 'verdicts.jsonl'), jsonl(vs));
  fs.writeFileSync(path.join(run, 'facts.jsonl'), jsonl(facts));
  fs.writeFileSync(path.join(run, 'change-queue.jsonl'), jsonl(queue));
  return { dir, root, state, run, facts, store: path.join(root, 'src/data/pricing/test-pricing.ts') };
}

const readStoreRows = (file) => stores.parseStore(fs.readFileSync(file, 'utf8')).rows;

// ---------------------------------------------------------------------------
// D1: the six real stores round-trip byte for byte
// ---------------------------------------------------------------------------

for (const name of ['destination', 'dexa', 'hormone', 'labs', 'medspa', 'weightloss']) {
  test(`round trip: src/data/pricing/${name}-pricing.ts parses and writes back byte-identical`, () => {
    const file = path.join(ROOT, `src/data/pricing/${name}-pricing.ts`);
    const src = fs.readFileSync(file, 'utf8');
    const parsed = stores.parseStore(src);
    assert.ok(parsed.rows.length > 50);
    assert.equal(stores.renderStore(parsed), src);
  });
}

test('the exporter and the parser map every real fact id to one row', () => {
  const all = stores.loadStores(ROOT);
  assert.ok(all.every((s) => s.roundTrip));
  const map = stores.rowsByFactId(ROOT, all);
  assert.equal(map.size, all.reduce((n, s) => n + s.store.rows.length, 0));
});

test('fmt_num: whole numbers plain, others as Python "%g"', () => {
  const cases = [[75, '75'], [75.0, '75'], [39.95, '39.95'], [182.5, '182.5'], [0.85, '0.85'], [12345.67, '12345.7'], [1234567.5, '1.23457e+06'], [0.00001234, '1.234e-05'], [1500000, '1500000']];
  for (const [n, s] of cases) assert.equal(stores.fmtNum(n), s, String(n));
  assert.equal(stores.writable(12345.67), false);
  assert.equal(stores.writable(299.99), true);
});

test('a store that is not in merge_to_ts.py format does not round-trip', () => {
  const ok = storeText([row('c_aaaaaaaaaa', 'Botox', '$12/unit', 12, 12, 'https://a.example/p', 'Botox $12/unit')]);
  const broken = ok.replace('    unit: "visit",\n', '    unit:  "visit",\n');
  assert.throws(() => stores.parseStore(broken), stores.StoreFormatError);
  const reordered = ok.replace('    low: 12,\n    high: 12,\n', '    high: 12,\n    low: 12,\n');
  assert.notEqual(stores.renderStore(stores.parseStore(reordered)), reordered);
});

// ---------------------------------------------------------------------------
// Display rewriting
// ---------------------------------------------------------------------------

test('display: the old number(s) replaced by the new, in the same style', () => {
  assert.equal(stores.rewriteDisplay('$199/crown', 199, 199, 300, 300), '$300/crown');
  assert.equal(stores.rewriteDisplay('$450 to $800/crown', 450, 800, 500, 900), '$500 to $900/crown');
  assert.equal(stores.rewriteDisplay('$11,000-13,000', 11000, 13000, 12000, 14500), '$12,000-14,500');
  assert.equal(stores.rewriteDisplay('$950', 950, 950, 1050, 1050), '$1,050');
  assert.equal(stores.rewriteDisplay('€2,890 package', 2890, 2890, 3100, 3100), '€3,100 package');
  assert.equal(stores.rewriteDisplay('$12.50/unit', 12.5, 12.5, 13, 13), '$13.00/unit');
  assert.equal(stores.rewriteDisplay('From $99', 99, null, 109, null), 'From $109');
});

test('display: left for a person when it does not hold exactly the old price', () => {
  assert.equal(stores.rewriteDisplay('$40/week ($160/month)', 40, 40, 45, 45), null); // another amount
  assert.equal(stores.rewriteDisplay('$99 (reg. $150)', 99, 99, 109, 109), null);
  assert.equal(stores.rewriteDisplay('$450 to $800/crown', 450, 800, 500, 500), null); // a range becoming one price
  assert.equal(stores.rewriteDisplay('$199/crown', 199, 199, 200, 300), null); // one price becoming a range
  assert.equal(stores.rewriteDisplay('$200/crown', 199, 199, 300, 300), null); // the display is not the old low
  assert.equal(stores.rewriteDisplay('₩1.89–2.23 million', 1890000, 2230000, 2000000, 2300000), null);
  assert.equal(stores.rewriteDisplay('~$8,900 full mouth', 8900, 8900, 9900, 9900), '~$9,900 full mouth');
});

// ---------------------------------------------------------------------------
// C: checks on a reading
// ---------------------------------------------------------------------------

const PAGE = `<html><body>
<h2>Prices</h2>
<p>Botox per unit | $12</p>
<p>Lip Filler 1 syringe <del>$700</del> $550</p>
<p>Hydrafacial Signature $199</p>
<p>Microneedling with PRP $300</p>
<div style="display:none">Chemical Peel $150</div>
<p>Laser Hair Removal small area $50 per month</p>
</body></html>`;
const pageText = htmlToText(PAGE);
const prepared = preparePage(pageText);

const fact = (id, label, low, high, quote, over = {}) => ({
  id, kind: 'clinic-price', url: 'https://spa.example/prices', words: quote,
  row: row('c_bbbbbbbbbb', label, high !== low ? `$${low}-$${high}` : `$${low}`, low, high, 'https://spa.example/prices', quote, over),
});

/** A reading list of one page, the facts given. */
const listOf = (facts) => ({ runId: 'TESTRUN', pages: [{ url: 'https://spa.example/prices', page: prepared, text: pageText, facts: facts.map((f) => ({ fact: f, v: { verdict: 'number-present' } })) }] });

const F = {
  botox: fact('f_botox', 'Botox', 12, 12, 'Botox $12 per unit (old wording)'),
  filler: fact('f_filler', 'Lip Filler', 700, 700, 'Lip Filler $700'),
  hydra: fact('f_hydra', 'Hydrafacial Signature', 175, 175, 'Hydrafacial $175'),
  micro: fact('f_micro', 'Microneedling', 300, 300, 'Microneedling with PRP $300'),
  peel: fact('f_peel', 'Chemical Peel', 150, 150, 'Peel $150'),
  gone: fact('f_gone', 'Dermaplaning', 80, 80, 'Dermaplaning $80'),
  laser: fact('f_laser', 'Laser Hair Removal small area', 50, 50, 'Laser Hair Removal small area $50 per month'),
  tiny: fact('f_tiny', 'Hydrafacial Signature', 5, 5, 'Hydrafacial $5'),
};
const check = (readings) => checkReadings(listOf(Object.values(F)), readings);
const why = (res, id) => res.rejected.filter((r) => r.factId === id).map((r) => r.why);

test('check: a quote that is not on the page is rejected', () => {
  const r = check([{ factId: 'f_micro', outcome: 'current', quote: 'Microneedling treatment $300' }]);
  assert.deepEqual(why(r, 'f_micro'), ['the quote is not on the page']);
  assert.equal(r.items.length, 0);
});

test('check: a current quote without the stored amount is rejected', () => {
  const r = check([{ factId: 'f_hydra', outcome: 'current', quote: 'Hydrafacial Signature $199' }]);
  assert.match(why(r, 'f_hydra')[0], /does not hold the stored amount USD 175/);
});

test('check: a quote in struck-through text is rejected, with or without the ~~ marks', () => {
  const a = check([{ factId: 'f_filler', outcome: 'current', quote: 'Lip Filler 1 syringe ~~$700~~' }]);
  assert.match(why(a, 'f_filler')[0], /struck-through text \(~~\)/);
  const b = check([{ factId: 'f_filler', outcome: 'current', quote: 'Lip Filler 1 syringe $700' }]);
  assert.deepEqual(why(b, 'f_filler'), ['the quote is in struck-through text']);
});

test('check: a quote only in hidden text is rejected', () => {
  const r = check([{ factId: 'f_peel', outcome: 'current', quote: 'Chemical Peel $150' }]);
  assert.deepEqual(why(r, 'f_peel'), ['the quote is only in hidden text']);
});

test('check: a changed quote that also holds the old price is rejected', () => {
  const s = check([{ factId: 'f_micro', outcome: 'changed', quote: 'Hydrafacial Signature $199 Microneedling with PRP $300', low: 199, high: 199 }]);
  assert.deepEqual(why(s, 'f_micro'), ['the quote also holds the stored amount, not struck']);
});

test('check: two readings of one fact that disagree are both rejected; identical copies count once', () => {
  const r = check([
    { factId: 'f_micro', outcome: 'current', quote: 'Microneedling with PRP $300' },
    { factId: 'f_micro', outcome: 'unclear' },
  ]);
  assert.equal(why(r, 'f_micro').length, 2);
  assert.ok(why(r, 'f_micro').every((w) => /disagree/.test(w)));
  const same = check([
    { factId: 'f_micro', outcome: 'current', quote: 'Microneedling with PRP $300' },
    { factId: 'f_micro', outcome: 'current', quote: 'Microneedling with PRP $300' },
  ]);
  assert.equal(same.items.length, 1);
});

test('check: gone is rejected while the stored quote is still on the page', () => {
  const r = check([{ factId: 'f_micro', outcome: 'gone' }]);
  assert.deepEqual(why(r, 'f_micro'), ['the stored quote is still on the page word for word']);
});

test('check: a fact that is not in the reading list is rejected', () => {
  const r = check([{ factId: 'f_unknown', outcome: 'unclear' }]);
  assert.deepEqual(why(r, 'f_unknown'), ['the fact is not in the reading list of this run']);
});

test('check: one good reading of each outcome is accepted', () => {
  const r = check([
    { factId: 'f_laser', outcome: 'current', quote: 'Laser Hair Removal small area $50 per month', note: 'same' },
    { factId: 'f_hydra', outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
    { factId: 'f_gone', outcome: 'gone' },
    { factId: 'f_filler', outcome: 'unclear', note: 'struck regular price beside a sale price' },
  ]);
  assert.deepEqual(r.rejected, []);
  const by = Object.fromEntries(r.items.map((i) => [i.factId, i]));
  assert.equal(by.f_laser.action, 'confirm');
  assert.equal(by.f_laser.quote, 'Laser Hair Removal small area $50 per month');
  assert.deepEqual([by.f_hydra.action, by.f_hydra.low, by.f_hydra.high], ['change', 199, 199]);
  assert.deepEqual(by.f_hydra.flags, []);
  assert.equal(by.f_gone.action, 'remove');
  assert.deepEqual(by.f_gone.flags, []);
  assert.equal(by.f_filler.action, 'none');
});

test('check: a quote may span adjacent lines; a quote with one word besides amounts and units is rejected', () => {
  const r = check([{ factId: 'f_hydra', outcome: 'changed', quote: 'Hydrafacial Signature $199 Microneedling with PRP', low: 199, high: 199 }]);
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0].flags, []);
  // a quote over another item's line, struck price and all, is kept for a person
  const o = check([{ factId: 'f_hydra', outcome: 'changed', quote: 'Lip Filler 1 syringe $550 Hydrafacial Signature $199', low: 199, high: 199 }]);
  assert.deepEqual(o.items[0].flags, ['struck-price', 'several-prices', 'needs-human']);
  const s = check([{ factId: 'f_micro', outcome: 'current', quote: 'PRP $300' }]);
  assert.match(why(s, 'f_micro')[0], /fewer than two words/);
});

test('check: a new price under a quarter of the stored one is kept but flagged needs-human; item words missing are flagged', () => {
  const r = check([{ factId: 'f_tiny', outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 }]);
  assert.deepEqual(r.items[0].flags, ['needs-human']);
  const s = check([{ factId: 'f_hydra', outcome: 'changed', quote: 'Microneedling with PRP $300', low: 300, high: 300 }]);
  assert.deepEqual(s.items[0].flags, ['item-words-missing', 'needs-human']);
});

test('check: gone on a page that still names the item is flagged for a person', () => {
  const r = check([{ factId: 'f_hydra', outcome: 'gone' }]);
  assert.deepEqual(r.items[0].flags, ['item-still-named', 'needs-human']);
});

// ---------------------------------------------------------------------------
// A: the reader view
// ---------------------------------------------------------------------------

test('reader view: numbered live lines, struck text as ~~text~~, hidden text left out, data-only amounts apart', () => {
  const html = `<html><head><script type="application/ld+json">{"@type":"Offer","name":"Gold Facial","price":"89.00","priceCurrency":"USD"}</script></head>
<body><p>Botox per unit $12</p><p>Lip Filler <s>$700</s> $550</p><div hidden>Secret $1</div></body></html>`;
  const p = preparePage(htmlToText(html));
  const v = reading.readerView(p, [{ fact: F.botox, v: { verdict: 'number-present' } }]);
  assert.equal(v.truncated, false);
  assert.deepEqual(v.lines, ['L1: Botox per unit $12', 'L2: Lip Filler ~~$700~~ $550']);
  assert.equal(v.dataLines.length, 1);
  assert.match(v.dataLines[0], /^D1 \(embedded data, not visible on the page\): Gold Facial \| USD 89\.00$/);
});

test('reader view: a long page is cut to windows around the item, the stored amount and the verifier line', () => {
  const filler = (n, from) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${from + i} about our clinic and its friendly team, with nothing to sell on this line at all.</p>`).join('');
  const html = `<html><body>${filler(150, 0)}<p>Botox per unit $14</p>${filler(150, 150)}<p>Other thing $12</p>${filler(150, 300)}</body></html>`;
  const p = preparePage(htmlToText(html));
  const v = reading.readerView(p, [{ fact: F.botox, v: { verdict: 'changed-candidate', candidate: { line: 'Botox per unit $14' } } }]);
  assert.equal(v.truncated, true);
  assert.ok(v.lines.includes('L151: Botox per unit $14'));
  assert.ok(v.lines.includes('L302: Other thing $12')); // the stored amount
  assert.ok(v.lines.includes('L143: Paragraph 142 about our clinic and its friendly team, with nothing to sell on this line at all.'));
  assert.ok(!v.lines.some((l) => l.startsWith('L142:')));
  assert.equal(v.lines[0], '… lines L1–L142 omitted …');
  assert.ok(v.chars < reading.WHOLE_PAGE_MAX);
});

test('packs: a page is never split, a pack holds about PACK_MAX characters', () => {
  const packs = reading.packPages([{ chars: 30000 }, { chars: 20000 }, { chars: 60000 }, { chars: 10000 }, { chars: 10000 }], 45000);
  assert.deepEqual(packs.map((p) => p.map((v) => v.chars)), [[30000], [20000], [60000], [10000, 10000]]);
});

// ---------------------------------------------------------------------------
// D: apply, on a throwaway copy of a store
// ---------------------------------------------------------------------------

const SPA = 'https://spa.example/prices';
const MOVED_FROM = 'https://spa.example/old-prices';
const MOVED_TO = 'https://spa.example/new-prices';
const SPA_PAGE = `<html><body><p>Botox per unit $12</p><p>Hydrafacial Signature $199</p><p>Microneedling with PRP $300</p>
<p>Laser Hair Removal small area $50 per month</p><p>Dysport per unit $4</p><p>Peel deluxe $90 ($120 with mask)</p></body></html>`;
const MOVED_PAGE = '<html><body><p>Vitamin Drip Classic $150</p></body></html>';

function applyFixture() {
  const rows = [
    row('c_1111111111', 'Botox', '$12/unit', 12, 12, SPA, 'Botox per unit $12'), // 0 confirmed:exact
    row('c_2222222222', 'Microneedling', '$300', 300, 300, SPA, '$300'), // 1 confirmed:item-line
    row('c_3333333333', 'Laser Hair Removal small area', '$50/month', 50, 50, SPA, '$50'), // 2 reading: confirm
    row('c_4444444444', 'Hydrafacial Signature', '$175', 175, 175, SPA, 'Hydrafacial $175'), // 3 reading: change
    row('c_5555555555', 'Dermaplaning', '$80', 80, 80, SPA, 'Dermaplaning $80'), // 4 reading: remove
    row('c_6666666666', 'Vitamin Drip Classic', '$150', 150, 150, MOVED_FROM, 'IV $150'), // 5 page-moved, reading: confirm
    row('c_7777777777', 'Dysport', '$40', 40, 40, SPA, 'Dysport $40'), // 6 reading: change, needs-human
    row('c_8888888888', 'Peel deluxe', '$75 ($100 with mask)', 75, 75, SPA, 'Peel $75'), // 7 reading: change, display not rewritable
    row('c_9999999999', 'Untouched', '$10', 10, 10, SPA, 'Untouched $10'), // 8 nothing
  ];
  const fx = fixture(rows, { [SPA]: SPA_PAGE, [MOVED_FROM]: MOVED_PAGE }, [
    { verdict: 'confirmed', match: 'exact' },
    { verdict: 'confirmed', match: 'item-line', itemLine: 'Microneedling with PRP $300' },
    { verdict: 'number-present' },
    { verdict: 'changed-candidate' },
    { verdict: 'number-gone' },
    { verdict: 'page-moved', finalUrl: MOVED_TO },
    { verdict: 'changed-candidate' },
    { verdict: 'changed-candidate' },
  ]);
  const id = (i) => fx.facts[i].id;
  const accepted = {
    runId: 'TESTRUN',
    items: [
      { factId: id(2), action: 'confirm', quote: 'Laser Hair Removal small area $50 per month', low: 50, high: 50, flags: [], note: '' },
      { factId: id(3), action: 'change', quote: 'Hydrafacial Signature $199', low: 199, high: 199, flags: [], note: '' },
      { factId: id(4), action: 'remove', quote: null, low: null, high: null, flags: [], note: 'not on the price list' },
      { factId: id(5), action: 'confirm', quote: 'Vitamin Drip Classic $150', low: 150, high: 150, flags: [], note: '' },
      { factId: id(6), action: 'change', quote: 'Dysport per unit $4', low: 4, high: 4, flags: ['needs-human'], note: '' },
      { factId: id(7), action: 'change', quote: 'Peel deluxe $90', low: 90, high: 90, flags: [], note: '' },
    ],
    rejected: [{ factId: 'f_x', why: 'the quote is not on the page' }],
  };
  return { ...fx, accepted, id };
}

test('apply: every action on a throwaway copy of a store', () => {
  const fx = applyFixture();
  const before = fs.readFileSync(fx.store, 'utf8');
  const { md } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: fx.accepted, date: '2026-12-16', root: fx.root, dryRun: false });
  const text = fs.readFileSync(fx.store, 'utf8');
  assert.notEqual(text, before);
  const rows = Object.fromEntries(stores.parseStore(text).rows.map((r) => [r.clinicId, r]));
  // confirmed in code: date only; item line: date and quote
  assert.equal(rows.c_1111111111.asOf, '2026-12-16');
  assert.equal(rows.c_1111111111.citation.quote, 'Botox per unit $12');
  assert.equal(rows.c_2222222222.asOf, '2026-12-16');
  assert.equal(rows.c_2222222222.citation.quote, 'Microneedling with PRP $300');
  // confirm: date and the reader's quote
  assert.deepEqual([rows.c_3333333333.asOf, rows.c_3333333333.citation.quote], ['2026-12-16', 'Laser Hair Removal small area $50 per month']);
  // change: low, high, display, date, quote
  assert.deepEqual([rows.c_4444444444.display, rows.c_4444444444.low, rows.c_4444444444.high, rows.c_4444444444.asOf, rows.c_4444444444.citation.quote], ['$199', 199, 199, '2026-12-16', 'Hydrafacial Signature $199']);
  // remove
  assert.equal(rows.c_5555555555, undefined);
  // page moved: the final address
  assert.equal(rows.c_6666666666.citation.url, MOVED_TO);
  // needs-human and a display that cannot be rewritten: unchanged
  assert.deepEqual(rows.c_7777777777, row('c_7777777777', 'Dysport', '$40', 40, 40, SPA, 'Dysport $40'));
  assert.deepEqual(rows.c_8888888888, row('c_8888888888', 'Peel deluxe', '$75 ($100 with mask)', 75, 75, SPA, 'Peel $75'));
  assert.deepEqual(rows.c_9999999999, row('c_9999999999', 'Untouched', '$10', 10, 10, SPA, 'Untouched $10'));
  // header: row count and the maintained-in-place line
  assert.match(text, /^\/\/ Rows: 8$/m);
  assert.match(text, /^\/\/ Rows: 8\n\/\/ Maintained in place by scripts\/freshness\/corrections\.mjs since 2026-12-16\. Regenerating from a batch would undo corrections\.$/m);
  assert.equal(stores.renderStore(stores.parseStore(text)), text);
  // the report
  assert.match(md, /\| Price changed \| 1 \|/);
  assert.match(md, /\| Row removed \| 1 \|/);
  assert.match(md, /\| Left for a person \| 2 \|/);
  assert.match(md, /\| c_4444444444 \| Hydrafacial Signature \| \$175 \(175 USD\) \| \$199 \(199 USD\) \| https:\/\/spa\.example\/prices \|/);
  assert.match(md, new RegExp(`\\| ${MOVED_FROM.replace(/[./]/g, '\\$&')} \\| ${MOVED_TO.replace(/[./]/g, '\\$&')} \\|`));
  assert.match(md, /flagged [a-z, -]*needs-human/);
  assert.match(md, /does not hold exactly the old price/);
  assert.match(md, /\| f_x \| the quote is not on the page \|/);
  assert.match(md, /lower the `clinic-price` floor/);
});

test('apply: a second use keeps the date of first use in the header', () => {
  const fx = applyFixture();
  applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: { runId: 'TESTRUN', items: [fx.accepted.items[0]], rejected: [] }, date: '2026-12-16', root: fx.root, dryRun: false });
  const first = fs.readFileSync(fx.store, 'utf8');
  assert.match(first, /since 2026-12-16\./);
  // a later plan on the stores as they are now: the code-confirmed facts of the old run
  // are stale (their ids moved with the quotes), so build a fresh run on the corrected store
  const rows = stores.parseStore(first).rows;
  const fx2 = fixture(rows, { [SPA]: SPA_PAGE }, [{ verdict: 'confirmed', match: 'exact' }]);
  fs.writeFileSync(fx2.store, first);
  applyPlan({ runDir: fx2.run, stateDir: fx2.state, accepted: { runId: 'TESTRUN', items: [], rejected: [] }, date: '2027-01-20', root: fx2.root, dryRun: false });
  const second = fs.readFileSync(fx2.store, 'utf8');
  assert.match(second, /since 2026-12-16\./);
  assert.equal((second.match(/Maintained in place/g) || []).length, 1);
});

test('apply --dry-run writes the report and no store', () => {
  const fx = applyFixture();
  const before = fs.readFileSync(fx.store, 'utf8');
  const acc = path.join(fx.dir, 'accepted.json');
  fs.writeFileSync(acc, JSON.stringify(fx.accepted));
  const r = spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', acc, '--date', '2026-12-16', '--root', fx.root, '--dry-run'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(fx.store, 'utf8'), before);
  assert.match(fs.readFileSync(path.join(fx.dir, 'apply-report.md'), 'utf8'), /Dry run: no store was written/);
});

test('apply refuses a stale plan (exit 2, nothing written)', () => {
  const fx = applyFixture();
  // the store moved on after the run: one row's quote was edited, so its fact id is gone
  const edited = storeText(readStoreRows(fx.store).map((r) => (r.clinicId === 'c_4444444444' ? { ...r, citation: { ...r.citation, quote: 'Hydrafacial now $180' } } : r)));
  fs.writeFileSync(fx.store, edited);
  const acc = path.join(fx.dir, 'accepted.json');
  fs.writeFileSync(acc, JSON.stringify(fx.accepted));
  const r = spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', acc, '--date', '2026-12-16', '--root', fx.root], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /the plan is stale/);
  assert.equal(fs.readFileSync(fx.store, 'utf8'), edited);
});

test('apply refuses a store that does not round-trip, and an accepted file of another run (exit 2)', () => {
  const fx = applyFixture();
  const acc = path.join(fx.dir, 'accepted.json');
  fs.writeFileSync(acc, JSON.stringify(fx.accepted));
  const odd = fs.readFileSync(fx.store, 'utf8').replace('  },\n  {', '  },\n\n  {');
  fs.writeFileSync(fx.store, odd);
  const r = spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', acc, '--date', '2026-12-16', '--root', fx.root], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /do not round-trip/);
  assert.equal(fs.readFileSync(fx.store, 'utf8'), odd);

  const fy = applyFixture();
  const acc2 = path.join(fy.dir, 'accepted.json');
  fs.writeFileSync(acc2, JSON.stringify({ ...fy.accepted, runId: 'OTHER' }));
  const s = spawnSync(process.execPath, [CLI, 'apply', '--run', fy.run, '--state', fy.state, '--accepted', acc2, '--date', '2026-12-16', '--root', fy.root], { encoding: 'utf8' });
  assert.equal(s.status, 2);
  assert.match(s.stderr, /from run OTHER/);
});

test('reading-list and check-readings end to end on a made-up run', () => {
  const fx = applyFixture();
  const out = path.join(fx.dir, 'packs');
  const a = spawnSync(process.execPath, [CLI, 'reading-list', '--run', fx.run, '--state', fx.state, '--out', out], { encoding: 'utf8' });
  assert.equal(a.status, 0, a.stderr);
  const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
  // read but not confirmed: rows 2 to 7 (row 0 and 1 were confirmed in code)
  assert.equal(index.counts.facts, 6);
  assert.deepEqual(index.counts.byVerdict, { 'number-present': 1, 'changed-candidate': 3, 'number-gone': 1, 'page-moved': 1 });
  const pack = JSON.parse(fs.readFileSync(path.join(out, 'packs/pack-001.json'), 'utf8'));
  const spa = pack.pages.find((p) => p.url === SPA);
  assert.equal(spa.truncated, false);
  assert.ok(spa.lines.includes('L2: Hydrafacial Signature $199'));
  const moved = pack.pages.find((p) => p.url === MOVED_FROM);
  assert.equal(moved.finalUrl, MOVED_TO);
  const hydra = spa.facts.find((f) => f.factId === fx.id(3));
  assert.deepEqual([hydra.serviceLabel, hydra.display, hydra.low, hydra.currency, hydra.storedQuote, hydra.verdict], ['Hydrafacial Signature', '$175', 175, 'USD', 'Hydrafacial $175', 'changed-candidate']);

  const readings = path.join(fx.dir, 'readings.jsonl');
  fs.writeFileSync(readings, [
    { factId: fx.id(3), outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
    { factId: fx.id(2), outcome: 'current', quote: 'Laser Hair Removal small area $50 per month' },
    { factId: fx.id(0), outcome: 'current', quote: 'Botox per unit $12' },
  ].map((x) => JSON.stringify(x)).join('\n'));
  const accFile = path.join(fx.dir, 'accepted.json');
  const b = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', readings, '--out', accFile], { encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const acc = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  assert.equal(acc.runId, 'TESTRUN');
  assert.deepEqual(acc.items.map((i) => i.action).sort(), ['change', 'confirm']);
  assert.deepEqual(acc.rejected, [{ factId: fx.id(0), why: 'the fact is not in the reading list of this run' }]);
});

// ---------------------------------------------------------------------------
// Review findings F1 to F8: each case below was accepted (and applied) before the fix
// ---------------------------------------------------------------------------

/** A made-up run of the given rows and pages, its reading list checked against readings. */
function checked(rows, pages, verdicts, readings) {
  const fx = fixture(rows, pages, verdicts || rows.map(() => ({ verdict: 'number-present' })));
  const list = reading.buildReadingList(fx.run, fx.state);
  const res = checkReadings(list, readings(fx.facts.map((f) => f.id)));
  return { fx, res };
}
const U = 'https://clinic.example/prices';
const html = (body) => `<html><body>${body}</body></html>`;
const flagsOf = (res) => res.items[0]?.flags;

test('F1: a sale price beside a struck regular price is kept for a person, never applied', () => {
  const page = html('<p>Root Canal | $1,800 | <del>$550</del> | $450</p><p>Bone Graft | $1,200 | <del>$550</del> | $450</p><p>Limited time: Gift Function for <s>$365</s> $295</p>');
  const rows = [
    row('c_1111111111', 'Root Canal', '$550 root canal', 550, 550, U, 'Root Canal $550'),
    row('c_2222222222', 'Bone Graft', '$550 bone graft', 550, 550, U, 'Bone Graft $550'),
    row('c_3333333333', 'Root Canal', '$450 root canal', 450, 450, U, 'Root Canal special $450'),
  ];
  const { fx, res } = checked(rows, { [U]: page }, null, ([a, b, c]) => [
    { factId: a, outcome: 'changed', quote: 'Root Canal | $1,800 | | $450', low: 450, high: 450 },
    { factId: b, outcome: 'changed', quote: 'Bone Graft | $1,200', low: 1200, high: 1200 },
    { factId: c, outcome: 'current', quote: 'Root Canal | $1,800 | | $450' },
  ]);
  assert.equal(res.items.length, 3);
  for (const it of res.items) {
    assert.ok(it.flags.includes('struck-price'), it.factId);
    assert.ok(it.flags.includes('needs-human'), it.factId);
  }
  assert.ok(res.items.find((i) => i.factId === fx.facts[0].id).flags.includes('stored-price-struck'));
  const before = fs.readFileSync(fx.store, 'utf8');
  const { rep } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: false });
  assert.equal(fs.readFileSync(fx.store, 'utf8'), before);
  assert.equal(rep.manual.length, 3);
  assert.equal(rep.changed.length, 0);
});

test('F2: a quote that does not name the item is kept for a person, and apply leaves the row', () => {
  const page = html('<p>Botox $14 per unit</p><p>Dysport $12 per unit</p><div><h3>DEXA Body Composition Scan</h3><p>$129</p></div><div><h3>DEXA Bone Density Scan</h3><p>$99</p></div>');
  const rows = [
    row('c_1111111111', 'Botox', '$12/unit', 12, 12, U, 'Botox $12 per unit (old)', { unit: 'unit' }),
    row('c_2222222222', 'DEXA Body Composition Scan', '$99', 99, 99, U, 'DEXA Body Composition Scan $99'),
  ];
  const { fx, res } = checked(rows, { [U]: page }, null, ([a, b]) => [
    { factId: a, outcome: 'current', quote: 'Dysport $12 per unit' },
    { factId: b, outcome: 'current', quote: 'DEXA Bone Density Scan $99' },
  ]);
  assert.equal(res.items.length, 2);
  for (const it of res.items) assert.deepEqual(it.flags, ['item-words-missing', 'needs-human'], it.factId);
  const before = fs.readFileSync(fx.store, 'utf8');
  const { rep } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: false });
  assert.equal(fs.readFileSync(fx.store, 'utf8'), before);
  assert.equal(rep.confirmed.length, 0);
  assert.equal(rep.manual.length, 2);
  // apply lists an item-words-missing item as manual even when the file drops needs-human
  const hand = { runId: 'TESTRUN', items: res.items.map((i) => ({ ...i, flags: ['item-words-missing'] })), rejected: [] };
  assert.equal(applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: hand, date: '2026-12-16', root: fx.root, dryRun: true }).rep.confirmed.length, 0);
});

test('F3: gone is kept for a person while the stored quote is hidden or the stored price is still on the page', () => {
  const H1 = 'https://one.example/p';
  const H2 = 'https://two.example/p';
  const rows = [
    row('c_1111111111', 'Botox', '$12/unit', 12, 12, H1, 'Botox $12 per unit'),
    row('c_2222222222', 'Testosterone Replacement Therapy', '$199/month', 199, 199, H2, 'TRT program $199 monthly all-inclusive'),
  ];
  const { fx, res } = checked(rows, {
    [H1]: html('<p>Our services</p><p>Facials and peels</p><div hidden>Botox $12 per unit</div>'),
    [H2]: html('<h3>Testosterone</h3><p>Replacement therapy, monthly</p><p>$199</p>'),
  }, [{ verdict: 'number-present', match: 'hidden' }, { verdict: 'number-present', match: 'elsewhere' }], ([a, b]) => [
    { factId: a, outcome: 'gone' },
    { factId: b, outcome: 'gone' },
  ]);
  const by = Object.fromEntries(res.items.map((i) => [i.factId, i.flags]));
  assert.deepEqual(by[fx.facts.find((f) => f.row.clinicId === 'c_1111111111').id], ['stored-price-hidden', 'needs-human']);
  assert.deepEqual(by[fx.facts.find((f) => f.row.clinicId === 'c_2222222222').id], ['stored-price-on-page', 'needs-human']);
  const { rep } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: true });
  assert.equal(rep.removed.length, 0);
  assert.equal(rep.manual.length, 2);
});

test('F4: gone on a moved page, and a move to another host or the home page, are kept for a person', () => {
  const FROM = 'https://eterna.example.com/botox';
  const OFF = 'https://other.example.org/botox';
  const FROM2 = 'https://spa.example/services/filler';
  const HOME = 'https://spa.example/';
  const FROM3 = 'https://spa.example/services/peel';
  const rows = [
    row('c_1111111111', 'Botox', '$12/unit', 12, 12, FROM, 'Botox $12 per unit', { unit: 'unit' }),
    row('c_2222222222', 'Lip Filler', '$650', 650, 650, FROM2, 'Lip Filler $650'),
    row('c_3333333333', 'Chemical Peel', '$150', 150, 150, FROM3, 'Chemical Peel $150'),
  ];
  const { fx, res } = checked(rows, {
    [OFF]: html('<p>Botox injections $12 per unit</p>'),
    [HOME]: html('<h1>Welcome</h1><p>Lip Filler $650 per syringe</p>'),
  }, [
    { verdict: 'page-moved', finalUrl: OFF, page: OFF },
    { verdict: 'page-moved', reason: 'moved-to-home', finalUrl: HOME, page: HOME },
    { verdict: 'page-moved', reason: 'moved-to-home', finalUrl: HOME, page: HOME },
  ], ([a, b, c]) => [
    { factId: a, outcome: 'current', quote: 'Botox injections $12 per unit' },
    { factId: b, outcome: 'current', quote: 'Lip Filler $650' },
    { factId: c, outcome: 'gone' },
  ]);
  const by = Object.fromEntries(res.items.map((i) => [i.factId, i.flags]));
  assert.deepEqual(by[fx.facts.find((f) => f.row.clinicId === 'c_1111111111').id], ['moved-off-site', 'needs-human']);
  assert.ok(by[fx.facts.find((f) => f.row.clinicId === 'c_2222222222').id].includes('moved-to-home'));
  assert.deepEqual(by[fx.facts.find((f) => f.row.clinicId === 'c_3333333333').id], ['page-moved', 'needs-human']);
  const { rep } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: true });
  assert.equal(rep.moved.length, 0);
  assert.equal(rep.removed.length, 0);
  assert.equal(rep.manual.length, 3);
});

test('F5: an old price as a plain number, a "from" floor, another unit, a sibling price, range ends of two items, a member price, more than three lines', () => {
  const page = html([
    '<p>Dental crown $500 (was 450)</p>',
    '<p>Dental crowns starting from $399</p>',
    '<p>Juvederm $700 per half syringe</p>',
    '<p>Dysport $12 per unit</p><p>Botox $14 per unit</p>',
    '<p>Dental bridge $450</p><p>Dental implant $800</p>',
    '<p>Facial $15 per visit</p><p>Facial $12 per visit for VIP members</p>',
    '<h3>Microneedling</h3><p>Collagen</p><p>Induction</p><p>Therapy</p><p>$300</p>',
  ].join(''));
  const rows = [
    row('c_1111111111', 'Dental crown', '$450', 450, 450, U, 'Dental crown $450'),
    row('c_2222222222', 'Dental crown', '$450', 450, 450, U, 'Crown $450', { serviceKey: 'svc2' }),
    row('c_3333333333', 'Juvederm', '$650/syringe', 650, 650, U, 'Juvederm $650 per syringe', { unit: 'syringe' }),
    row('c_4444444444', 'Botox', '$10/unit', 10, 10, U, 'Botox $10 per unit', { unit: 'unit' }),
    row('c_5555555555', 'Dental bridge', '$450 to $800', 450, 800, U, 'Dental bridge $450 to $800', { priceType: 'range' }),
    row('c_6666666666', 'Facial', '$12', 12, 12, U, 'Facial $12'),
    row('c_7777777777', 'Microneedling', '$250', 250, 250, U, 'Microneedling $250'),
  ];
  const { fx, res } = checked(rows, { [U]: page }, null, (ids) => [
    { factId: ids[0], outcome: 'changed', quote: 'Dental crown $500 (was 450)', low: 500 },
    { factId: ids[1], outcome: 'changed', quote: 'Dental crowns starting from $399', low: 399 },
    { factId: ids[2], outcome: 'changed', quote: 'Juvederm $700 per half syringe', low: 700 },
    { factId: ids[3], outcome: 'changed', quote: 'Dysport $12 per unit Botox $14 per unit', low: 12, high: 12 },
    { factId: ids[4], outcome: 'current', quote: 'Dental bridge $450 Dental implant $800' },
    { factId: ids[5], outcome: 'current', quote: 'Facial $12 per visit' },
    { factId: ids[6], outcome: 'changed', quote: 'Microneedling Collagen Induction Therapy $300', low: 300 },
  ]);
  const of = (clinicId) => fx.facts.find((f) => f.row.clinicId === clinicId).id;
  const why = (id) => res.rejected.find((r) => r.factId === id)?.why;
  const fl = (id) => res.items.find((i) => i.factId === id)?.flags || [];
  assert.match(why(of('c_1111111111')), /stored amount as a plain number/);
  assert.ok(fl(of('c_2222222222')).includes('from-price'));
  assert.ok(fl(of('c_3333333333')).includes('different-unit'));
  assert.ok(fl(of('c_4444444444')).includes('several-prices'));
  assert.ok(fl(of('c_5555555555')).includes('range-ends-apart'));
  assert.ok(fl(of('c_6666666666')).includes('member-price'));
  assert.match(why(of('c_7777777777')), /spans more than 3 adjacent lines/);
  for (const it of res.items) assert.ok(it.flags.includes('needs-human'), it.factId);
});

test('F6: a quote must begin and end on whole words of the page', () => {
  const page = html('<p>Botox $15 per unit</p><p>Juice Detox $12 per bottle</p>');
  const rows = [row('c_1111111111', 'Botox', '$12/unit', 12, 12, U, 'Botox $12 per unit')];
  const { res } = checked(rows, { [U]: page }, null, ([a]) => [{ factId: a, outcome: 'current', quote: 'tox $12 per bottle' }]);
  assert.equal(res.items.length, 0);
  assert.deepEqual(res.rejected.map((r) => r.why), ['the quote does not begin and end on whole words of the page']);
});

test('F7: the reader prompt has a rule for hidden-only, moved pages, intro, floor and member rows, and sale prices', () => {
  const prompt = fs.readFileSync(path.join(ROOT, 'scripts/freshness/reader-prompt.md'), 'utf8');
  assert.match(prompt, /number-present:hidden/);
  assert.match(prompt, /page-moved/);
  assert.match(prompt, /`intro`/);
  assert.match(prompt, /`floor` row/);
  assert.match(prompt, /`member` row/);
  assert.match(prompt, /struck regular price[^\n]*\n?[^\n]*unclear/);
});

test('F8: apply checks the accepted file again and refuses items that fail', () => {
  const fx = applyFixture();
  const before = fs.readFileSync(fx.store, 'utf8');
  const hand = {
    runId: 'TESTRUN',
    items: [
      { factId: fx.id(3), action: 'change', quote: 'Crown $300', low: 300, high: 300, flags: [], note: '' },
      { factId: fx.id(2), action: 'confirm', quote: 'Laser Hair Removal small area $55 per month', low: 50, high: 50, flags: [], note: '' },
      { factId: fx.id(4), action: 'explode', quote: null, low: null, high: null, flags: [], note: '' },
    ],
    rejected: [],
  };
  const { rep, md } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: hand, date: '2026-12-16', root: fx.root, dryRun: false });
  assert.equal(rep.changed.length, 0);
  assert.equal(rep.confirmed.length, 0);
  assert.equal(rep.refused.length, 3);
  assert.match(md, /Accepted items refused at apply/);
  assert.match(md, /the quote is not on the page/);
  const rows = Object.fromEntries(readStoreRows(fx.store).map((r) => [r.clinicId, r]));
  assert.deepEqual([rows.c_4444444444.low, rows.c_4444444444.asOf], [175, '2026-07-12']);
  assert.equal(rows.c_3333333333.asOf, '2026-07-12');
  assert.notEqual(fs.readFileSync(fx.store, 'utf8'), before); // the code-confirmed dates still move
});
