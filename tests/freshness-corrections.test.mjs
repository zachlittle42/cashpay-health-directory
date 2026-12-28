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
import { checkReadings, applyPlan, settledByAgreement } from '../scripts/freshness/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/freshness/corrections.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-'));

// ---------------------------------------------------------------------------
// Fixtures: a store, a run and a state with saved pages
// ---------------------------------------------------------------------------

const row = (clinicId, label, display, low, high, url, quote, over = {}) => ({
  clinicId, serviceKey: 'svc', serviceLabel: label, display, low, high, unit: 'visit', currency: 'USD', priceType: 'standard',
  source: 'clinic-site', confidence: 0.9, asOf: '2026-07-12', citation: { url, quote }, ...over,
});

/** A store's text, written by merge_to_ts.py (the only writer). */
const storeText = (rows) => stores.mergeToTs(rows, { out: path.join(tmp(), 'test-pricing.ts'), exportName: 'TEST_PRICING', batchId: 'pricing-batch-test' });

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
// D1: merge_to_ts.py reproduces the six real stores byte for byte from their parsed rows
// ---------------------------------------------------------------------------

test('merge_to_ts.py writes each real store back byte for byte from its parsed rows', () => {
  const all = stores.loadStores(ROOT);
  assert.deepEqual(all.map((s) => path.basename(s.file)), ['destination-pricing.ts', 'dexa-pricing.ts', 'hormone-pricing.ts', 'labs-pricing.ts', 'medspa-pricing.ts', 'office-pricing.ts', 'weightloss-pricing.ts']);
  for (const s of all) {
    assert.ok(s.parsed, `${s.rel}: ${s.problem}`);
    assert.ok(s.store.rows.length > 50);
    assert.ok(s.store.batchId);
    assert.deepEqual(stores.reproduces(s), { same: true, note: 'byte for byte' }, s.rel);
  }
});

test('reproduces: only the "As of" line may differ, and only when merge_to_ts.py stamped today', () => {
  const rows = [row('c_aaaaaaaaaa', 'Botox', '$12/unit', 12, 12, 'https://a.example/p', 'Botox $12/unit', { asOf: undefined })];
  const text = storeText(rows);
  const today = new Date().toISOString().slice(0, 10);
  assert.match(text, new RegExp(`^// As of: ${today}$`, 'm'));
  const older = text.replace(/^\/\/ As of: .*$/m, '// As of: 2026-01-01');
  const s = { file: '/x/test-pricing.ts', src: older, store: stores.parseStore(older) };
  const r = stores.reproduces(s);
  assert.equal(r.same, true);
  assert.match(r.note, /As of.*today's date/);
  // with a dated row the script writes that date: another As of line is a difference
  const dated = storeText([row('c_aaaaaaaaaa', 'Botox', '$12/unit', 12, 12, 'https://a.example/p', 'Botox $12/unit')]);
  const off = dated.replace('// As of: 2026-07-12', '// As of: 2026-01-01');
  assert.equal(stores.reproduces({ file: '/x/t.ts', src: off, store: stores.parseStore(off) }).same, false);
});

test('the exporter and the parser map every real fact id to one row', () => {
  const all = stores.loadStores(ROOT);
  assert.ok(all.every((s) => s.parsed));
  const map = stores.rowsByFactId(ROOT, all);
  assert.equal(map.size, all.reduce((n, s) => n + s.store.rows.length, 0));
});

test('fmt_num: whole numbers plain, others as Python "%g"', () => {
  const cases = [[75, '75'], [75.0, '75'], [39.95, '39.95'], [182.5, '182.5'], [0.85, '0.85'], [12345.67, '12345.7'], [1234567.5, '1.23457e+06'], [0.00001234, '1.234e-05'], [1500000, '1500000']];
  for (const [n, s] of cases) assert.equal(stores.fmtNum(n), s, String(n));
  assert.equal(stores.writable(12345.67), false);
  assert.equal(stores.writable(299.99), true);
});

test('a store that is not in merge_to_ts.py format is not reproduced', () => {
  const ok = storeText([row('c_aaaaaaaaaa', 'Botox', '$12/unit', 12, 12, 'https://a.example/p', 'Botox $12/unit')]);
  const broken = ok.replace('    unit: "visit",\n', '    unit:  "visit",\n');
  assert.throws(() => stores.parseStore(broken), stores.StoreFormatError);
  const reordered = ok.replace('    low: 12,\n    high: 12,\n', '    high: 12,\n    low: 12,\n');
  assert.equal(stores.reproduces({ file: '/x/t.ts', src: reordered, store: stores.parseStore(reordered) }).same, false);
});

test('compareToPlan: a planned row is expected, a row normalize() re-filed is listed, anything else is unexpected', () => {
  const a = row('c_aaaaaaaaaa', 'DEXA scan', '$99', 99, 99, 'https://a.example/p', 'DEXA scan $99 per month', { serviceKey: 'dexa-scan', unit: 'scan' });
  const b = row('c_bbbbbbbbbb', 'Botox', '$12/unit', 12, 12, 'https://b.example/p', 'Botox $12/unit');
  const text = storeText([a, b]);
  const back = stores.parseStore(text);
  const prefix = back.prefix;
  const cmp = stores.compareToPlan([a, b], back, prefix);
  assert.deepEqual(cmp.unexpected, []);
  assert.equal(cmp.refiled.length, 1);
  assert.deepEqual([cmp.refiled[0].before.serviceKey, cmp.refiled[0].after.serviceKey, cmp.refiled[0].after.unit], ['dexa-scan', 'membership', 'month']);
  // a row the plan did not ask for, a lost row, a changed header
  const other = { ...back, rows: back.rows.map((r) => (r.clinicId === 'c_bbbbbbbbbb' ? { ...r, display: '$13/unit' } : r)) };
  assert.match(stores.compareToPlan([a, b], other, prefix).unexpected.join(' '), /did not ask for.*c_bbbbbbbbbb/);
  assert.match(stores.compareToPlan([a, b], { ...back, rows: back.rows.slice(0, 1) }, prefix).unexpected.join(' '), /1 rows written, 2 planned/);
  assert.match(stores.compareToPlan([a, b], back, prefix.replace('pricing-batch-test', 'other')).unexpected.join(' '), /header changed/);
  // a member re-filing is normalize()'s; a price change is not
  assert.ok(stores.refiledByNormalize(b, { ...b, priceType: 'member' }));
  assert.ok(!stores.refiledByNormalize(b, { ...b, priceType: 'member', low: 11 }));
  assert.ok(!stores.refiledByNormalize(b, { ...b, serviceKey: 'membership', unit: 'month' }));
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
  assert.deepEqual(r.items[0].flags, ['price-ratio', 'needs-human']);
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

test('packs: a view is never split, a pack holds about PACK_MAX characters and at most its lines', () => {
  const packs = reading.packPages([{ chars: 30000 }, { chars: 20000 }, { chars: 60000 }, { chars: 10000 }, { chars: 10000 }], 45000);
  assert.deepEqual(packs.map((p) => p.map((v) => v.chars)), [[30000], [20000], [60000], [10000, 10000]]);
  const byLines = reading.packPages([{ chars: 10, lines: 900 }, { chars: 10, lines: 900 }, { chars: 10, lines: 500 }], 45000, 1796);
  assert.deepEqual(byLines.map((p) => p.map((v) => v.lines)), [[900], [900, 500]]);
});

test('text: a long line is wrapped at a space onto "cont." lines, a long word is cut and marked', () => {
  const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
  const out = reading.wrapLabel(`L7: ${words}`);
  assert.ok(out.length > 1);
  assert.ok(out.every((l) => l.length <= reading.LINE_MAX));
  assert.match(out[0], /^L7: word0 /);
  assert.match(out[1], /^L7 cont\.: word\d+/);
  assert.equal(out.map((l) => l.replace(/^L7(?: cont\.)?: /, '')).join(' '), words);
  const blob = 'x'.repeat(900);
  const cut = reading.wrapLabel(`D2 (embedded data, not visible on the page): ${blob}`);
  assert.ok(cut.every((l) => l.length <= reading.LINE_MAX));
  assert.match(cut[1], /^D2 cont\. \(no space\): x+$/);
  assert.equal(cut.map((l) => l.replace(/^D2(?: \(embedded data, not visible on the page\)| cont\. \(no space\))?: /, '')).join(''), blob);
  // a quote that carries a continuation prefix is refused like an L12: prefix
  assert.equal(reading.quotePlace('L7 cont.: word3 word4', prepared, pageText), 'the quote holds a line number prefix');
});

test('pageViews: a page whose text would pass the line limit is split by its facts, each part marked', () => {
  const block = (item) => Array.from({ length: 120 }, (_, i) => `<p>${item}, offer number ${i} for every visitor of the clinic this season</p>`).join('');
  const body = block('Botox per unit $12') + block('Lip Filler $700') + block('Hydrafacial Signature $175');
  const p = preparePage(htmlToText(`<html><body>${body}</body></html>`));
  const listPage = { url: 'https://spa.example/p', finalUrl: 'https://spa.example/p', fetchedAt: null, page: p, facts: [
    { fact: F.botox, v: { verdict: 'number-present' } }, { fact: F.filler, v: { verdict: 'number-present' } }, { fact: F.hydra, v: { verdict: 'number-present' } },
  ] };
  const whole = reading.pageViews(listPage, new Map());
  assert.equal(whole.length, 1);
  const views = reading.pageViews(listPage, new Map(), 200);
  assert.ok(views.length > 1);
  assert.ok(views.every((v) => v.lines <= 200 && v.page.part));
  assert.deepEqual(views.flatMap((v) => v.page.facts.map((f) => f.factId)).sort(), [F.botox.id, F.filler.id, F.hydra.id].sort());
  assert.throws(() => reading.pageViews(listPage, new Map(), 20), /do not fit/);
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
  // confirmed in code, with no reading: untouched (a verdict alone changes nothing)
  assert.deepEqual(rows.c_1111111111, row('c_1111111111', 'Botox', '$12/unit', 12, 12, SPA, 'Botox per unit $12'));
  assert.deepEqual(rows.c_2222222222, row('c_2222222222', 'Microneedling', '$300', 300, 300, SPA, '$300'));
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
  // the store is what merge_to_ts.py writes for these rows: header row count and date from
  // the rows, no other header line
  assert.match(text, /^\/\/ Rows: 8$/m);
  assert.match(text, /^\/\/ As of: 2026-12-16$/m);
  assert.doesNotMatch(text, /Maintained in place/);
  assert.equal(text, storeText(stores.parseStore(text).rows));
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
  assert.match(md, /\| Confirmed by the verifier in code, no accepted reading: left untouched \| 2 \|/);
  assert.match(md, /\| Changed by normalize \| 0 \|/);
  assert.doesNotMatch(md, /Date moved|item line/i);
});

test('apply: with no accepted reading nothing changes, whatever the verdicts', () => {
  const fx = applyFixture();
  const before = fs.readFileSync(fx.store, 'utf8');
  const { rep, written, md } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: { runId: 'TESTRUN', items: [], rejected: [] }, date: '2026-12-16', root: fx.root, dryRun: false });
  assert.equal(fs.readFileSync(fx.store, 'utf8'), before);
  assert.equal(written.length, 0);
  assert.equal(rep.untouchedConfirmed, 2);
  assert.match(md, /the script reproduced every store from its own rows \(byte for byte\)/);
});

test('apply: merge_to_ts.py normalize() re-files a row a reading changed, and the report lists it', () => {
  const D = 'https://dexa.example/prices';
  const rows = [row('c_1111111111', 'DEXA scan per month', '$99', 99, 99, D, 'DEXA scan $99', { serviceKey: 'dexa-scan', unit: 'scan' })];
  const fx = fixture(rows, { [D]: html('<p>DEXA scan $99 per month</p>') }, [{ verdict: 'number-present' }]);
  const list = reading.buildReadingList(fx.run, fx.state);
  const res = checkReadings(list, [{ factId: fx.facts[0].id, outcome: 'current', quote: 'DEXA scan $99 per month' }]);
  assert.deepEqual(res.items.map((i) => i.flags), [[]], JSON.stringify(res));
  const { rep, md } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: false });
  assert.equal(rep.confirmed.length, 1);
  assert.equal(rep.refiled.length, 1);
  const back = readStoreRows(fx.store);
  assert.deepEqual([back[0].serviceKey, back[0].unit, back[0].citation.quote, back[0].asOf], ['membership', 'month', 'DEXA scan $99 per month', '2026-12-16']);
  assert.match(md, /## Changed by normalize[\s\S]*dexa-scan, standard, per scan \| membership, standard, per month/);
});

test('apply: a store that merge_to_ts.py writes other than planned is restored, exit 2', () => {
  const fx = applyFixture();
  const before = fs.readFileSync(fx.store, 'utf8');
  // a stand-in script: the real one, then (from its second call on) one display altered
  const fake = path.join(fx.dir, 'fake_merge.py');
  fs.writeFileSync(fake, [
    'import os, subprocess, sys',
    `real = ${JSON.stringify(path.join(ROOT, 'scripts/ingest/pricing/merge_to_ts.py'))}`,
    'counter = os.path.join(os.path.dirname(os.path.abspath(__file__)), "calls")',
    'n = int(open(counter).read()) + 1 if os.path.exists(counter) else 1',
    'open(counter, "w").write(str(n))',
    'subprocess.run([sys.executable, real] + sys.argv[1:], check=True)',
    'out = sys.argv[sys.argv.index("--out") + 1]',
    'if n > 1:',
    '    t = open(out, encoding="utf-8").read().replace(\'display: "$10"\', \'display: "$11"\')',
    '    open(out, "w", encoding="utf-8").write(t)',
  ].join('\n'));
  assert.throws(
    () => applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: fx.accepted, date: '2026-12-16', root: fx.root, dryRun: false, script: fake }),
    /differs from the plan.*c_9999999999.*every store restored/,
  );
  assert.equal(fs.readFileSync(fx.store, 'utf8'), before);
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

test('apply refuses a store merge_to_ts.py does not reproduce, and an accepted file of another run (exit 2)', () => {
  const fx = applyFixture();
  const acc = path.join(fx.dir, 'accepted.json');
  fs.writeFileSync(acc, JSON.stringify(fx.accepted));
  const odd = fs.readFileSync(fx.store, 'utf8').replace('  },\n  {', '  },\n\n  {');
  fs.writeFileSync(fx.store, odd);
  const r = spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', acc, '--date', '2026-12-16', '--root', fx.root], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /does not reproduce/);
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

  // the text pack beside the JSON: page header, one line per fact, numbered lines, data lines
  const txt = fs.readFileSync(path.join(out, 'packs/pack-001.txt'), 'utf8').split('\n');
  assert.equal(index.packs[0].text, 'packs/pack-001.txt');
  assert.match(txt[0], /^PACK 001 of 001, freshness run TESTRUN: 2 pages, 6 facts\.$/);
  assert.ok(txt.includes(`Stored address: ${SPA}`));
  assert.ok(txt.includes(`Final address: ${MOVED_TO}`));
  assert.ok(txt.some((l) => /^Fetched: /.test(l)));
  assert.ok(txt.includes('Truncated: no, the whole page'));
  assert.ok(txt.includes('L2: Hydrafacial Signature $199'));
  const hydraLine = txt.find((l) => l.startsWith(`FACT ${fx.id(3)} |`));
  assert.match(hydraLine, /service: Hydrafacial Signature \| display: \$175 \| low: 175 \| high: 175 \| unit: visit \| currency: USD \| price type: standard \| stored quote: "Hydrafacial \$175" \| verdict: changed-candidate \| hint: /);
  assert.ok(txt.some((l) => /^Data lines \(embedded data, NOT visible on the page/.test(l)));
  assert.ok(txt.every((l) => l.length <= reading.LINE_MAX));

  // --all: the code-confirmed facts too, with their verdict and the line the verifier matched
  const outAll = path.join(fx.dir, 'packs-all');
  const all = spawnSync(process.execPath, [CLI, 'reading-list', '--all', '--run', fx.run, '--state', fx.state, '--out', outAll], { encoding: 'utf8' });
  assert.equal(all.status, 0, all.stderr);
  const indexAll = JSON.parse(fs.readFileSync(path.join(outAll, 'index.json'), 'utf8'));
  assert.equal(indexAll.counts.facts, 8);
  assert.deepEqual([indexAll.counts.byVerdict['confirmed:exact'], indexAll.counts.byVerdict['confirmed:item-line']], [1, 1]);
  const spaAll = JSON.parse(fs.readFileSync(path.join(outAll, 'packs/pack-001.json'), 'utf8')).pages.find((p) => p.url === SPA);
  const micro = spaAll.facts.find((f) => f.factId === fx.id(1));
  assert.equal(micro.verdict, 'confirmed:item-line');
  assert.match(micro.hint, /Matched line \(L3\): "Microneedling with PRP \$300"/);
  const botox = spaAll.facts.find((f) => f.factId === fx.id(0));
  assert.match(botox.hint, /word for word.*Matched line \(L1\): "Botox per unit \$12"/);
  assert.ok(fs.readFileSync(path.join(outAll, 'packs/pack-001.txt'), 'utf8').includes(`FACT ${fx.id(1)} |`));

  const readings = path.join(fx.dir, 'readings.jsonl');
  fs.writeFileSync(readings, [
    { factId: fx.id(3), outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
    { factId: fx.id(2), outcome: 'current', quote: 'Laser Hair Removal small area $50 per month' },
    { factId: fx.id(0), outcome: 'current', quote: 'Botox per unit $12' },
    { factId: fx.id(8), outcome: 'current', quote: 'Untouched $10 a visit' },
  ].map((x) => JSON.stringify(x)).join('\n'));
  const accFile = path.join(fx.dir, 'accepted.json');
  const b = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', readings, '--out', accFile], { encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const acc = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  assert.equal(acc.runId, 'TESTRUN');
  assert.deepEqual(acc.items.map((i) => i.action).sort(), ['change', 'confirm', 'confirm']);
  assert.deepEqual(acc.items.find((i) => i.factId === fx.id(0)).flags, []);
  assert.deepEqual(acc.rejected, [{ factId: fx.id(8), why: 'the fact is not in the reading list of this run' }]);
});

test('show-page prints the whole page, never cut to windows, in the text form of the packs', () => {
  const filler = (n) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i} about our clinic and its friendly team, with nothing to sell on this line at all.</p>`).join('');
  const LONG = 'https://long.example/prices';
  const rows = [row('c_1111111111', 'Botox', '$12/unit', 12, 12, LONG, 'Botox per unit $12')];
  const fx = fixture(rows, { [LONG]: html(`${filler(200)}<p>Botox per unit $14</p>${filler(200)}`) }, [{ verdict: 'changed-candidate', candidate: { line: 'Botox per unit $14' } }]);
  const out = path.join(fx.dir, 'packs');
  assert.equal(spawnSync(process.execPath, [CLI, 'reading-list', '--run', fx.run, '--state', fx.state, '--out', out], { encoding: 'utf8' }).status, 0);
  assert.match(fs.readFileSync(path.join(out, 'packs/pack-001.txt'), 'utf8'), /Truncated: yes[\s\S]*omitted/);
  const r = spawnSync(process.execPath, [CLI, 'show-page', '--run', fx.run, '--state', fx.state, '--url', LONG], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Truncated: no, the whole page/);
  assert.doesNotMatch(r.stdout, /omitted/);
  assert.ok(r.stdout.includes('L1: Paragraph 0 about') && r.stdout.includes('L401: Paragraph 199 about'));
  assert.ok(r.stdout.includes(`FACT ${fx.facts[0].id} |`));
  const none = spawnSync(process.execPath, [CLI, 'show-page', '--run', fx.run, '--state', fx.state, '--url', 'https://nowhere.example/'], { encoding: 'utf8' });
  assert.equal(none.status, 2);
});

test('check: a changed or gone reading of a code-confirmed fact is flagged disagrees-with-code, not needs-human', () => {
  const page = html('<p>Botox per unit $14</p><p>Facial deluxe $90</p>');
  const rows = [
    row('c_1111111111', 'Botox', '$12/unit', 12, 12, U, 'Botox per unit $12', { unit: 'unit' }),
    row('c_2222222222', 'Dermaplaning', '$80', 80, 80, U, 'Dermaplaning $80'),
    row('c_3333333333', 'Facial deluxe', '$75', 75, 75, U, 'Facial deluxe $75'),
  ];
  const { res } = checked(rows, { [U]: page }, [{ verdict: 'confirmed', match: 'exact' }, { verdict: 'confirmed', match: 'item-line', itemLine: 'Dermaplaning $80' }, { verdict: 'changed-candidate' }], ([a, b, c]) => [
    { factId: a, outcome: 'changed', quote: 'Botox per unit $14', low: 14, high: 14 },
    { factId: b, outcome: 'gone' },
    { factId: c, outcome: 'changed', quote: 'Facial deluxe $90', low: 90, high: 90 },
  ]);
  assert.equal(res.items.length, 3, JSON.stringify(res.rejected));
  const [a, b, c] = res.items;
  assert.deepEqual(a.flags, ['disagrees-with-code']);
  assert.deepEqual(b.flags, ['disagrees-with-code']);
  assert.deepEqual(c.flags, []);
});

// ---------------------------------------------------------------------------
// Review findings F1 to F8: each case below was accepted (and applied) before the fix
// ---------------------------------------------------------------------------

/** A made-up run of the given rows and pages, its reading list checked against readings. */
function checked(rows, pages, verdicts, readings) {
  const fx = fixture(rows, pages, verdicts || rows.map(() => ({ verdict: 'number-present' })));
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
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
  assert.equal(fs.readFileSync(fx.store, 'utf8'), before); // and nothing else moves
});

test('reader prompt: members sections, regions and offers, units, script prices, unclear note words, confirmed facts, wrapped lines', () => {
  const prompt = fs.readFileSync(path.join(ROOT, 'scripts/freshness/reader-prompt.md'), 'utf8');
  assert.match(prompt, /"Members only" heading[^.]*members' section[^.]*member price even when its own\s+line does not say so/);
  assert.match(prompt, /another country or region[\s\S]{0,120}specials, offers[\s\S]{0,60}not the regular price: unclear/);
  assert.match(prompt, /two tests for one price is not a price per test/);
  assert.match(prompt, /no prices at all, or only placeholders[\s\S]{0,300}never gone/);
  for (const w of ['member-price', 'sale-price', 'regional', 'unit', 'not-shown', 'several-prices', 'script-prices', 'other']) {
    assert.match(prompt, new RegExp(`^- \`${w}:\``, 'm'), w);
  }
  assert.match(prompt, /note of every unclear reading begins with one of these\s+words and a colon/);
  assert.match(prompt, /begins with `confirmed`[\s\S]{0,300}You still judge from the lines alone/);
  assert.match(prompt, /`L12 cont\.: \.\.\.` continues line L12 after one space/);
  assert.match(prompt, /400 characters/);
});

// ---------------------------------------------------------------------------
// Second pass: a bundle read as a single item, superseding readings, two readers' agreement
// ---------------------------------------------------------------------------

test('bundle-price: a bundle read for a row priced per single scan, test, visit, session, unit or month is kept for a person', () => {
  const page = html([
    '<p>DEXA Scan (Body Comp + Bone Density*)</p><p>$390</p><p>DEXA Comprehensive Pack</p>',
    '<p>Lab Test Pricing: 1 test $30, Package of 6 tests $145</p>',
    '<p>Laser Facial series of 3 $900</p>',
    '<p>Botox injections 2 for $500</p>',
    '<p>Deep tissue massage 4 sessions $320</p>',
    '<p>Vitamin B12 shot x2 $40</p>',
    '<p>Body composition scan and bone density test $250</p>',
    '<p>Hydrafacial Signature $199</p>',
    '<p>Glow Facial package $450</p>',
  ].join(''));
  const rows = [
    row('c_1111111111', 'DEXA Scan', '$390/scan', 390, 390, U, 'DEXA Scan $390', { unit: 'scan' }),
    row('c_2222222222', 'Lab Test', '$145', 145, 145, U, 'Lab Test $145', { unit: 'test' }),
    row('c_3333333333', 'Laser Facial', '$900', 900, 900, U, 'Laser Facial $900', { unit: 'session' }),
    row('c_4444444444', 'Botox', '$500', 500, 500, U, 'Botox $500', { unit: 'unit' }),
    row('c_5555555555', 'Massage', '$320', 320, 320, U, 'Massage $320', { unit: 'visit' }),
    row('c_6666666666', 'Vitamin B12 shot', '$40/month', 40, 40, U, 'Vitamin B12 shot $40', { unit: 'month' }),
    row('c_7777777777', 'Body composition scan', '$250', 250, 250, U, 'Body composition scan $250', { unit: 'scan' }),
    row('c_8888888888', 'Hydrafacial Signature', '$175', 175, 175, U, 'Hydrafacial Signature $175'),
    // a package row, and a row per treatment: a bundle is not their problem here
    row('c_9999999999', 'Glow Facial package', '$450', 450, 450, U, 'Glow Facial package $450', { priceType: 'package', unit: 'package' }),
    row('c_aaaaaaaaaa', 'Glow Facial', '$450', 450, 450, U, 'Glow Facial $450', { unit: 'treatment' }),
  ];
  const { fx, res } = checked(rows, { [U]: page }, null, (ids) => [
    { factId: ids[0], outcome: 'current', quote: 'DEXA Scan (Body Comp + Bone Density*) $390' },
    { factId: ids[1], outcome: 'current', quote: 'Lab Test Pricing: 1 test $30, Package of 6 tests $145' },
    { factId: ids[2], outcome: 'current', quote: 'Laser Facial series of 3 $900' },
    { factId: ids[3], outcome: 'current', quote: 'Botox injections 2 for $500' },
    { factId: ids[4], outcome: 'current', quote: 'Deep tissue massage 4 sessions $320' },
    { factId: ids[5], outcome: 'current', quote: 'Vitamin B12 shot x2 $40' },
    { factId: ids[6], outcome: 'current', quote: 'Body composition scan and bone density test $250' },
    { factId: ids[7], outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
    { factId: ids[8], outcome: 'current', quote: 'Glow Facial package $450' },
    { factId: ids[9], outcome: 'current', quote: 'Glow Facial package $450' },
  ]);
  assert.equal(res.items.length, 10, JSON.stringify(res.rejected));
  const fl = (clinicId) => res.items.find((i) => i.factId === fx.facts.find((f) => f.row.clinicId === clinicId).id).flags;
  for (const c of ['c_1111111111', 'c_2222222222', 'c_3333333333', 'c_4444444444', 'c_5555555555', 'c_6666666666', 'c_7777777777']) {
    assert.ok(fl(c).includes('bundle-price'), c);
    assert.ok(fl(c).includes('needs-human'), c);
  }
  assert.deepEqual(fl('c_1111111111'), ['bundle-price', 'needs-human']);
  for (const c of ['c_8888888888', 'c_9999999999', 'c_aaaaaaaaaa']) assert.ok(!fl(c).includes('bundle-price'), c);
  // an amount followed by "for" is no "2 for"; a single "1 test" is no bundle
  assert.equal(reading.namesBundle('Consultation $60 for 30 minutes'), false);
  assert.equal(reading.namesBundle('DEXA scan 1 test $99'), false);
  // apply leaves the row, even on two readers' agreement
  const before = fs.readFileSync(fx.store, 'utf8');
  const { rep } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: false, agreed: fx.facts.map((f) => f.id) });
  assert.ok(rep.manual.some((m) => m.row.clinicId === 'c_1111111111' && /bundle-price/.test(m.why)));
  assert.ok(!rep.confirmed.some((c) => c.row.clinicId === 'c_1111111111'));
  assert.equal(readStoreRows(fx.store).find((r) => r.clinicId === 'c_1111111111').asOf, '2026-07-12');
  assert.notEqual(fs.readFileSync(fx.store, 'utf8'), before); // the clean rows were applied
});

test('check-readings --supersede: a second reading replaces the first instead of disagreeing, and is recorded', () => {
  const fx = applyFixture();
  const readings = path.join(fx.dir, 'readings.jsonl');
  fs.writeFileSync(readings, [
    { factId: fx.id(3), outcome: 'unclear', note: 'not-shown: excerpt' },
    { factId: fx.id(2), outcome: 'current', quote: 'Laser Hair Removal small area $50 per month' },
  ].map((x) => JSON.stringify(x)).join('\n'));
  const supDir = path.join(fx.dir, 'second');
  fs.mkdirSync(supDir);
  fs.writeFileSync(path.join(supDir, 'deep-01.json'), JSON.stringify([
    { factId: fx.id(3), outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
    { factId: fx.id(4), outcome: 'gone' },
  ]));
  // without --supersede the two readings of fact 3 disagree and are both rejected
  const both = checkReadings(reading.buildReadingList(fx.run, fx.state, { all: true }), [
    { factId: fx.id(3), outcome: 'unclear', note: 'not-shown: excerpt' },
    { factId: fx.id(3), outcome: 'changed', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
  ]);
  assert.equal(both.rejected.filter((r) => /disagree/.test(r.why)).length, 2);
  const accFile = path.join(fx.dir, 'accepted.json');
  const b = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', readings, '--supersede', supDir, '--out', accFile], { encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const acc = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  assert.deepEqual(acc.rejected, []);
  assert.deepEqual(acc.superseded, [fx.id(3)]);
  assert.equal(acc.stats.superseded, 1);
  const by = Object.fromEntries(acc.items.map((i) => [i.factId, i]));
  assert.deepEqual([by[fx.id(3)].action, by[fx.id(3)].low], ['change', 199]);
  assert.equal(by[fx.id(2)].action, 'confirm');
  assert.equal(by[fx.id(4)].action, 'remove');
  // a superseding reading is checked like any other
  const bad = path.join(fx.dir, 'bad.json');
  fs.writeFileSync(bad, JSON.stringify({ factId: fx.id(2), outcome: 'current', quote: 'Laser Hair Removal small area $55 per month' }));
  const c = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', readings, '--supersede', bad, '--out', accFile], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  const acc2 = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  assert.deepEqual(acc2.superseded, [fx.id(2)]);
  assert.ok(!acc2.items.some((i) => i.factId === fx.id(2)));
  assert.equal(acc2.rejected.length, 1);
  // a missing --supersede path refuses
  const d = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', readings, '--supersede', path.join(fx.dir, 'nope'), '--out', accFile], { encoding: 'utf8' });
  assert.equal(d.status, 2);
});

test('apply --agreed: a second reader\'s same outcome settles item-words-missing and several-prices (confirm, change) and item-still-named (remove), nothing else', () => {
  const page = html([
    '<p>Botox $14 per unit</p><p>Dysport $12 per unit</p>',
    '<p>Hydrafacial Signature $199 or Deluxe $249</p>',
    '<p>Lip Filler $700</p>',
    '<p>Dermaplaning facial</p>',
    '<p>Chemical Peel from $150</p>',
    '<p>Glow Facial $10</p>',
    '<p>Microneedling $300 or $350 with PRP</p>',
  ].join(''));
  const rows = [
    row('c_1111111111', 'Botox', '$12/unit', 12, 12, U, 'Botox $12 per unit (old)', { unit: 'unit' }), // confirm, item-words-missing
    row('c_2222222222', 'Hydrafacial Signature', '$175', 175, 175, U, 'Hydrafacial Signature $175'), // change, several-prices
    row('c_3333333333', 'Lip Filler', '$650', 650, 650, U, 'Lip Filler $650'), // change, clean, not listed
    row('c_4444444444', 'Dermaplaning', '$80', 80, 80, U, 'Dermaplaning $80'), // remove, item-still-named
    row('c_5555555555', 'Chemical Peel', '$150', 150, 150, U, 'Chemical Peel $150'), // confirm, from-price: held
    row('c_6666666666', 'Glow Facial', '$100', 100, 100, U, 'Glow Facial $100'), // change $10, price-ratio: held
    row('c_7777777777', 'Microneedling', '$300', 300, 300, U, 'Microneedling $300 (old)'), // confirm, several-prices, not agreed: held
  ];
  const { fx, res } = checked(rows, { [U]: page }, null, (ids) => [
    { factId: ids[0], outcome: 'current', quote: 'Dysport $12 per unit' },
    { factId: ids[1], outcome: 'changed', quote: 'Hydrafacial Signature $199 or Deluxe $249', low: 199, high: 199 },
    { factId: ids[2], outcome: 'changed', quote: 'Lip Filler $700', low: 700, high: 700 },
    { factId: ids[3], outcome: 'gone' },
    { factId: ids[4], outcome: 'current', quote: 'Chemical Peel from $150' },
    { factId: ids[5], outcome: 'changed', quote: 'Glow Facial $10', low: 10, high: 10 },
    { factId: ids[6], outcome: 'current', quote: 'Microneedling $300 or $350 with PRP' },
  ]);
  assert.equal(res.items.length, 7, JSON.stringify(res.rejected));
  const of = (clinicId) => fx.facts.find((f) => f.row.clinicId === clinicId).id;
  const fl = (clinicId) => res.items.find((i) => i.factId === of(clinicId)).flags;
  assert.deepEqual(fl('c_1111111111'), ['item-words-missing', 'needs-human']);
  assert.deepEqual(fl('c_2222222222'), ['several-prices', 'needs-human']);
  assert.deepEqual(fl('c_4444444444'), ['item-still-named', 'needs-human']);
  assert.ok(fl('c_5555555555').includes('from-price'));
  assert.deepEqual(fl('c_6666666666'), ['price-ratio', 'needs-human']);
  assert.ok(fl('c_7777777777').includes('several-prices'));

  // without --agreed: every flagged row is left for a person
  const plain = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: res, date: '2026-12-16', root: fx.root, dryRun: true });
  assert.equal(plain.rep.manual.length, 6);
  assert.equal(plain.rep.agreed.length, 0);

  // with --agreed (every fact but the last): the settled ones are applied, the rest held
  const agreedFile = path.join(fx.dir, 'agreed.json');
  fs.writeFileSync(agreedFile, JSON.stringify(fx.facts.slice(0, 6).map((f) => f.id)));
  const accFile = path.join(fx.dir, 'accepted.json');
  fs.writeFileSync(accFile, JSON.stringify(res));
  const r = spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', accFile, '--date', '2026-12-16', '--root', fx.root, '--agreed', agreedFile], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const rows2 = Object.fromEntries(readStoreRows(fx.store).map((x) => [x.clinicId, x]));
  assert.deepEqual([rows2.c_1111111111.asOf, rows2.c_1111111111.citation.quote], ['2026-12-16', 'Dysport $12 per unit']);
  assert.deepEqual([rows2.c_2222222222.low, rows2.c_2222222222.display], [199, '$199']);
  assert.equal(rows2.c_3333333333.low, 700);
  assert.equal(rows2.c_4444444444, undefined);
  assert.equal(rows2.c_5555555555.asOf, '2026-07-12');
  assert.equal(rows2.c_6666666666.low, 100);
  assert.equal(rows2.c_7777777777.asOf, '2026-07-12');
  const md = fs.readFileSync(path.join(fx.dir, 'apply-report.md'), 'utf8');
  assert.match(md, /\| Applied on two readers' agreement \(counted above too\) \| 3 \|/);
  assert.match(md, /\| Left for a person \| 3 \|/);
  const section = md.split("## Applied on two readers' agreement")[1].split('\n## ')[0];
  for (const c of ['c_1111111111', 'c_2222222222', 'c_4444444444']) assert.ok(section.includes(of(c)), c);
  for (const c of ['c_3333333333', 'c_5555555555', 'c_6666666666', 'c_7777777777']) assert.ok(!section.includes(of(c)), c);

  // needs-human with no named reason is never released; a bad --agreed file refuses
  const bare = { runId: 'TESTRUN', items: [{ factId: 'f_x', action: 'confirm', flags: ['needs-human'] }] };
  assert.equal(bare.items.filter((it) => settledByAgreement(it, new Set(['f_x']))).length, 0);
  fs.writeFileSync(agreedFile, JSON.stringify({ ids: [] }));
  const bad = spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', accFile, '--date', '2026-12-16', '--root', fx.root, '--agreed', agreedFile, '--dry-run'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /JSON array of fact ids/);
});

test('apply --decisions: hold leaves a row as it is, release applies a flagged reading that passes the check, remove deletes a row with no reading', () => {
  const fx = applyFixture();
  const id = fx.id;
  const accepted = { ...fx.accepted, items: [...fx.accepted.items, { factId: id(1), action: 'confirm', quote: 'Microneedling $999', low: 300, high: 300, flags: ['needs-human'], note: '' }] };
  const by = 'operator';
  const decisions = [
    { factId: id(3), decision: 'hold', by, clinic: 'c_4444444444', item: 'Hydrafacial Signature', reason: 'hold the change for a re-read' },
    { factId: id(4), decision: 'hold', by, reason: 'removal cited only to the home page' },
    { factId: id(6), decision: 'release', by, reason: 'two readers read $4' },
    { factId: id(7), decision: 'release', by, reason: 'display test' },
    { factId: id(1), decision: 'release', by, reason: 'a reading that fails the check' },
    { factId: id(8), decision: 'remove', by, reason: 'the site is no longer the clinic\'s' },
  ];
  const before = readStoreRows(fx.store);
  const { rep, md } = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted, date: '2026-12-16', root: fx.root, dryRun: false, decisions });
  const rows = Object.fromEntries(readStoreRows(fx.store).map((r) => [r.clinicId, r]));
  const was = Object.fromEntries(before.map((r) => [r.clinicId, r]));
  // hold: exactly as before, whatever the reading (a change, a removal)
  assert.deepEqual(rows.c_4444444444, was.c_4444444444);
  assert.deepEqual(rows.c_5555555555, was.c_5555555555);
  // release: the needs-human change applied
  assert.deepEqual([rows.c_7777777777.low, rows.c_7777777777.display, rows.c_7777777777.asOf], [4, '$4', '2026-12-16']);
  // release does not bypass apply's own steps: a display that cannot be rewritten, a reading that fails the check
  assert.deepEqual(rows.c_8888888888, was.c_8888888888);
  assert.deepEqual(rows.c_2222222222, was.c_2222222222);
  // remove: no reading needed
  assert.equal(rows.c_9999999999, undefined);
  // untouched by decisions: as without them
  assert.equal(rows.c_3333333333.asOf, '2026-12-16');
  // counted apart from readings
  assert.equal(rep.removed.length, 0);
  assert.equal(rep.changed.length, 1);
  assert.equal(rep.released.length, 1);
  assert.equal(rep.decided.length, 6);
  assert.match(md, /\| Row removed \| 0 \|/);
  assert.match(md, /\| A person's decision: held as it is \| 2 \|/);
  assert.match(md, /\| A person's decision: release \| 3 \|/);
  assert.match(md, /\| A person's decision: row removed \(no reading; not counted above\) \| 1 \|/);
  assert.match(md, /\| Applied on a person's release \(counted above too\) \| 1 \|/);
  const section = md.split("## A person's decisions")[1].split('\n## ')[0];
  for (const d of decisions) assert.ok(section.includes(d.reason.replace(/\|/g, '\\|')), d.reason);
  assert.match(section, /hold \|[^\n]*hold the change for a re-read \| left as it is; the accepted reading \(change to 199–199\) was not applied \|/);
  assert.match(section, /two readers read \$4 \| applied: change to 4–4 \|/);
  assert.match(section, /display test \| not applied: change to 90: the display/);
  assert.match(section, /a reading that fails the check \| not applied: the reading failed apply's check/);
  assert.match(section, /no longer the clinic's \| row removed \|/);
  assert.match(md, /lower the `clinic-price` floor/);
  assert.doesNotMatch(md.split('## Left for a person')[1].split('\n## ')[0], /c_4444444444|c_7777777777/);
});

test('apply --decisions: a file in another shape, or a fact id that is not in the stores, exits 2 and writes nothing', () => {
  const fx = applyFixture();
  const before = fs.readFileSync(fx.store, 'utf8');
  const acc = path.join(fx.dir, 'accepted.json');
  fs.writeFileSync(acc, JSON.stringify(fx.accepted));
  const dec = path.join(fx.dir, 'decisions.json');
  const run = () => spawnSync(process.execPath, [CLI, 'apply', '--run', fx.run, '--state', fx.state, '--accepted', acc, '--date', '2026-12-16', '--root', fx.root, '--decisions', dec], { encoding: 'utf8' });
  const good = { factId: fx.id(8), decision: 'remove', by: 'operator', reason: 'gone' };
  const cases = [
    [{ decisions: [good] }, /JSON array/],
    [[{ ...good, decision: 'drop' }], /decision must be one of hold, release, remove/],
    [[{ ...good, reason: '' }], /needs a reason/],
    [[{ factId: good.factId, decision: 'hold', reason: 'x' }], /needs a by/],
    [[good, { ...good, decision: 'hold' }], /a second decision/],
    [[{ ...good, factId: 'f_notastore0' }], /not in the stores/],
  ];
  for (const [data, msg] of cases) {
    fs.writeFileSync(dec, JSON.stringify(data));
    const r = run();
    assert.equal(r.status, 2, JSON.stringify(data));
    assert.match(r.stderr, msg);
    assert.equal(fs.readFileSync(fx.store, 'utf8'), before);
  }
  fs.writeFileSync(dec, 'not json');
  assert.equal(run().status, 2);
  // a good file: done, the report has the section
  fs.writeFileSync(dec, JSON.stringify([good]));
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(fx.dir, 'apply-report.md'), 'utf8'), /## A person's decisions[\s\S]*\| remove \|[^\n]*\| gone \| row removed \|/);
});
