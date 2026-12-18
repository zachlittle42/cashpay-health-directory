// Corrections tool, version 2, part B: re-describing a row (restate), a struck regular price
// beside a sale (regularStruck), the display code writes, the page's save day, readers and
// agreement. Each rule has a test that tries to cheat it. Small made-up pages; no network.
// Run: npm run test:corrections
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { htmlToText, sha256 } from '../scripts/freshness/lib/text.mjs';
import { clinicPriceFacts } from '../scripts/freshness/lib/export.mjs';
import * as stores from '../scripts/freshness/lib/stores.mjs';
import * as reading from '../scripts/freshness/lib/reading.mjs';
import { generateDisplay, parseDisplay, storeOf, suffixFor } from '../scripts/freshness/lib/display.mjs';
import { unitOfWord, unitsAgree } from '../scripts/freshness/lib/kinds.mjs';
import { checkReadings, applyPlan, settledByAgreement, tagReadings, reasonOf, proseHits } from '../scripts/freshness/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/freshness/corrections.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-v2-'));

// ---------------------------------------------------------------------------
// Fixtures (as in freshness-corrections.test.mjs, with a store name and a sources table)
// ---------------------------------------------------------------------------

const row = (clinicId, label, display, low, high, url, quote, over = {}) => ({
  clinicId, serviceKey: 'svc', serviceLabel: label, display, low, high, unit: 'visit', currency: 'USD', priceType: 'standard',
  source: 'clinic-site', confidence: 0.9, asOf: '2026-07-12', citation: { url, quote }, ...over,
});

const storeText = (rows, name = 'test') => stores.mergeToTs(rows, { out: path.join(tmp(), `${name}-pricing.ts`), exportName: 'TEST_PRICING', batchId: 'pricing-batch-test' });

/**
 * A repository root with one store, a state with the pages saved, and a run. opts.store: the
 * store's name ("destination"); opts.sources: url -> { lastOk (ms), hash (default: the saved
 * page's) } written to a freshness.sqlite sources table; opts.files: extra repo files.
 */
function fixture(rows, pages, verdicts, opts = {}) {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  const name = opts.store || 'test';
  fs.mkdirSync(path.join(root, 'src/data/pricing'), { recursive: true });
  fs.writeFileSync(path.join(root, `src/data/pricing/${name}-pricing.ts`), storeText(rows, name));
  for (const [rel, text] of Object.entries(opts.files || {})) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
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
  if (opts.sources) {
    const db = new DatabaseSync(path.join(state, 'freshness.sqlite'));
    db.exec('PRAGMA journal_mode=DELETE; CREATE TABLE sources (url TEXT PRIMARY KEY, last_fetch INTEGER, last_ok INTEGER, final_url TEXT, content_hash TEXT, content_type TEXT)');
    const ins = db.prepare('INSERT INTO sources (url, last_fetch, last_ok, final_url, content_hash, content_type) VALUES (?, ?, ?, ?, ?, ?)');
    for (const [url, s] of Object.entries(opts.sources)) ins.run(url, s.lastFetch ?? s.lastOk ?? null, s.lastOk ?? null, url, s.hash ?? hashes[url], 'text/html');
    db.close();
  }
  const facts = clinicPriceFacts(root);
  const run = path.join(dir, 'run');
  fs.mkdirSync(run);
  fs.writeFileSync(path.join(run, 'report.json'), JSON.stringify({ runId: 'TESTRUN' }));
  const vs = [];
  const queue = [];
  facts.forEach((f, i) => {
    const v = (verdicts || rows.map(() => ({ verdict: 'number-present' })))[i];
    if (!v) return;
    vs.push({ id: f.id, kind: 'clinic-price', entity: f.entity, url: f.url, class: 'ok', ...v });
    queue.push({ factId: f.id, url: f.url, finalUrl: f.url, snapshot: hashes[f.url] });
  });
  const jsonl = (rs) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(run, 'verdicts.jsonl'), jsonl(vs));
  fs.writeFileSync(path.join(run, 'facts.jsonl'), jsonl(facts));
  fs.writeFileSync(path.join(run, 'change-queue.jsonl'), jsonl(queue));
  return { dir, root, state, run, facts, store: path.join(root, `src/data/pricing/${name}-pricing.ts`) };
}

const U = 'https://clinic.example/prices';
const html = (...ps) => `<html><body>${ps.map((p) => `<p>${p}</p>`).join('')}</body></html>`;
const readStoreRows = (file) => stores.parseStore(fs.readFileSync(file, 'utf8')).rows;

/** Check readings (made from the fact ids) on a one-page fixture: { fx, res, list }. */
function checked(rows, body, readings, opts = {}) {
  const fx = fixture(rows, { [U]: body }, opts.verdicts, opts);
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
  const res = checkReadings(list, readings(fx.facts.map((f) => f.id)), [], opts.check || {});
  return { fx, res, list };
}
/** The one reading's outcome: its flags, or its rejection. */
const one = (res) => (res.items.length ? { ok: true, flags: res.items[0].flags, item: res.items[0] } : { ok: false, why: res.rejected[0]?.why });
const codeOf = (res) => reasonOf(one(res).why);

/** apply on a fixture with accepted items: { md, rep, rows }. */
function applied(fx, items, { agreed = [], decisions = [], date = '2026-12-17', dryRun = false } = {}) {
  const accepted = { runId: 'TESTRUN', items, rejected: [] };
  const out = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted, date, root: fx.root, dryRun, agreed, decisions });
  return { ...out, rows: readStoreRows(fx.store) };
}

// ---------------------------------------------------------------------------
// The reading's fields (M12): null and false are absent; lines is ignored
// ---------------------------------------------------------------------------

test('M12: a reading with restate, saleLow and saleHigh null and regularStruck false is a version 1 reading', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199')];
  const r = (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Hydrafacial Signature $199', low: 199, high: 199, regularStruck: false, saleLow: null, saleHigh: null, restate: null, lines: 'L1', kindOnPage: 'x', unitOnPage: 'y', sameUnit: true }];
  const { res } = checked(rows, html('Hydrafacial Signature $199'), r);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].action, 'confirm');
  assert.equal('readers' in res.items[0], false);
  assert.equal('regularStruck' in res.items[0], false);
});

test('M12: two current readings that differ only in low and high agree; two changed readings that differ in low do not', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199')];
  const page = html('Hydrafacial Signature $199');
  const cur = checked(rows, page, (ids) => [
    { factId: ids[0], outcome: 'current', quote: 'Hydrafacial Signature $199', low: 199, high: 199 },
    { factId: ids[0], outcome: 'current', quote: 'Hydrafacial Signature $199', low: null, high: null },
  ]).res;
  assert.equal(cur.items.length, 1);
  const ch = checked(rows, html('Hydrafacial Signature $219'), (ids) => [
    { factId: ids[0], outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, high: 219 },
    { factId: ids[0], outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 218, high: 219 },
  ]).res;
  assert.equal(ch.items.length, 0);
  assert.equal(ch.rejected.length, 2);
});

test('shape: bad version 2 fields are rejected with their code; an unclear reading drops them', () => {
  const rows = [row('c_1111111111', 'Lip Filler', '$700', 700, 700, U, 'Lip Filler $700', { unit: 'syringe' })];
  const page = html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $550');
  const base = { outcome: 'current', quote: 'Lip Filler 1 syringe ~~$700~~ $550' };
  const cases = [
    [{ ...base, regularStruck: 'yes', saleLow: 550 }, 'bad-field', /regularStruck must be true or false/],
    [{ ...base, regularStruck: true, saleLow: -5 }, 'bad-field', /saleLow must be a positive/],
    [{ ...base, saleLow: 550 }, 'bad-field', /only with regularStruck/],
    [{ ...base, regularStruck: true }, 'bad-field', /saleLow .* is required/],
    [{ ...base, restate: { priceType: 'floor', unit: 'syringe', low: 700, why: 'x' } }, 'bad-field', /restate goes only with the outcome restate/],
    [{ outcome: 'restate', quote: 'Lip Filler 1 syringe' }, 'bad-field', /needs a restate object/],
    [{ outcome: 'gone', regularStruck: true, saleLow: 550 }, 'struck-needs-current-or-changed', /current or changed/],
    [{ outcome: 'restate', quote: base.quote, regularStruck: true, saleLow: 550, restate: { priceType: 'floor', unit: 'syringe', low: 700, why: 'x' } }, 'restate-with-regularStruck', /re-describes a regular price/],
    [{ ...base, sourceSnapshot: 'abc' }, 'bad-field', /64 hex/],
  ];
  for (const [r, code, re] of cases) {
    const { res } = checked(rows, page, (ids) => [{ factId: ids[0], ...r }]);
    assert.equal(codeOf(res), code, JSON.stringify(r));
    assert.match(one(res).why, re);
  }
  const { res } = checked(rows, page, (ids) => [{ factId: ids[0], outcome: 'unclear', regularStruck: 'yes', saleLow: -1, restate: 'x', note: 'struck price' }]);
  assert.equal(res.items[0].action, 'none');
});

test('part A seam: a reading from another page (sourceUrl) is rejected until a source hook is given', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199')];
  const r = (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Hydrafacial Signature $199', sourceUrl: 'https://clinic.example/other' }];
  assert.equal(codeOf(checked(rows, html('Hydrafacial Signature $199'), r).res), 'no-saved-page');
  const gone = checked(rows, html('Hydrafacial Signature $199'), (ids) => [{ factId: ids[0], outcome: 'gone', sourceUrl: 'https://clinic.example/other' }]).res;
  assert.equal(codeOf(gone), 'source-with-gone');
  const hooked = checked(rows, html('Hydrafacial Signature $199'), r, { check: { sourcePage: () => ({ why: 'other-site: not the clinic\'s site' }) } }).res;
  assert.equal(codeOf(hooked), 'other-site');
});

// ---------------------------------------------------------------------------
// A struck regular price beside a sale (regularStruck)
// ---------------------------------------------------------------------------

const FILLER = [row('c_1111111111', 'Lip Filler', '$700/syringe', 700, 700, U, 'Lip Filler $700', { unit: 'syringe' })];
const struck = (over = {}) => (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Lip Filler 1 syringe ~~$700~~ $550', regularStruck: true, saleLow: 550, saleHigh: null, ...over }];

test('regularStruck current: the struck price is the stored regular price, the sale is live beside it; flagged on-sale', () => {
  const { res } = checked(FILLER, html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $550'), struck());
  const o = one(res);
  assert.ok(o.ok, o.why);
  assert.deepEqual(o.flags, ['on-sale', 'needs-human']);
  assert.equal(o.item.action, 'confirm');
  assert.equal(o.item.quote, 'Lip Filler 1 syringe ~~$700~~ $550');
  assert.deepEqual([o.item.low, o.item.regularStruck, o.item.saleLow, o.item.saleHigh, o.item.readers], [700, true, 550, 550, 1]);
});

test('regularStruck cheats: a struck price that is not stored, not struck on the page, ~~ unpaired, no amount struck, a sale not in the quote or not lower', () => {
  const page = html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $550', 'Lip Filler 2 syringes $1,300');
  // the stored price is $650: the page's struck $700 is not it
  const r650 = [row('c_1111111111', 'Lip Filler', '$650/syringe', 650, 650, U, 'Lip Filler $650', { unit: 'syringe' })];
  assert.equal(codeOf(checked(r650, page, struck()).res), 'struck-not-stored');
  // ~~ around a price the page does not strike
  assert.equal(codeOf(checked(FILLER, html('Holiday special', 'Lip Filler 1 syringe <del>$800</del> $550', 'Lip Filler 2 syringes <del>$700</del> $650'), struck()).res), 'struck-not-on-page');
  assert.equal(codeOf(checked(FILLER, page, struck({ quote: 'Lip Filler 1 syringe ~~$700 $550' })).res), 'struck-quote-shape');
  assert.equal(codeOf(checked(FILLER, page, struck({ quote: 'Lip Filler 1 syringe ~~~~$700 $550' })).res), 'struck-quote-shape');
  assert.equal(codeOf(checked(FILLER, page, struck({ quote: '~~Lip~~ Filler 1 syringe $550' })).res), 'struck-without-amount');
  assert.equal(codeOf(checked(FILLER, page, struck({ saleLow: 450 })).res), 'sale-not-in-quote');
  // the "sale" is the struck price itself, or above the regular price
  assert.equal(codeOf(checked(FILLER, page, struck({ saleLow: 700 })).res), 'sale-not-in-quote');
  const up = html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $750');
  assert.equal(codeOf(checked(FILLER, up, struck({ quote: 'Lip Filler 1 syringe ~~$700~~ $750', saleLow: 750 })).res), 'sale-not-lower');
  // without regularStruck, the quote with ~~ is a quote in struck text (version 1)
  assert.match(one(checked(FILLER, page, (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Lip Filler 1 syringe ~~$700~~ $550' }]).res).why, /struck-through text/);
});

test('M5: a struck price with no sale word near is sale-unproven; a struck US or average price is struck-comparison', () => {
  const plain = checked(FILLER, html('Lip Filler 1 syringe <del>$700</del> $550'), struck()).res;
  assert.deepEqual(one(plain).flags, ['sale-unproven', 'on-sale', 'needs-human']);
  // a table whose header names the average US price: the struck column is a comparison
  const rows = [row('c_1111111111', 'Zirconia Crown', '$450/crown', 450, 450, U, 'Zirconia Crown $450', { unit: 'crown' })];
  const table = html('Treatment | Average USD price | Our Regular Price | Special Promo', 'Zirconia Crown | <del>$1,500</del> | $450 | $399');
  const cheat = checked(rows, table, (ids) => [{ factId: ids[0], outcome: 'changed', quote: 'Zirconia Crown | ~~$1,500~~ | $450', low: 1500, high: 1500, regularStruck: true, saleLow: 450 }]).res;
  const o = one(cheat);
  assert.ok(o.ok, o.why);
  assert.ok(o.flags.includes('struck-comparison'), o.flags.join());
  // agreement never settles it, even from two readers
  assert.equal(settledByAgreement({ ...o.item, readers: 2 }, new Set([o.item.factId])), false);
  // a sale word on the table's header line counts as one
  const promo = html('Item | Regular | Sale', 'Lip Filler 1 syringe | <del>$700</del> | $550');
  assert.deepEqual(one(checked(FILLER, promo, struck({ quote: 'Lip Filler 1 syringe | ~~$700~~ | $550' })).res).flags, ['on-sale', 'needs-human']);
});

test('regularStruck changed: the struck price is the new regular price; the stored price may be the sale', () => {
  const rows = [row('c_1111111111', 'Lip Filler', '$550/syringe', 550, 550, U, 'Lip Filler $550', { unit: 'syringe' })];
  const page = html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $550');
  const ok = one(checked(rows, page, (ids) => [{ factId: ids[0], outcome: 'changed', quote: 'Lip Filler 1 syringe ~~$700~~ $550', low: 700, high: 700, regularStruck: true, saleLow: 550 }]).res);
  assert.ok(ok.ok, ok.why);
  assert.deepEqual([ok.item.action, ok.item.low, ok.item.saleLow], ['change', 700, 550]);
  assert.ok(ok.flags.includes('stored-price-struck') === false);
  // cheat: the struck amount is not the new price given
  const cheat = checked(rows, html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $550 or $800'), (ids) => [{ factId: ids[0], outcome: 'changed', quote: 'Lip Filler 1 syringe ~~$700~~ $550 or $800', low: 800, high: 800, regularStruck: true, saleLow: 550 }]).res;
  assert.equal(codeOf(cheat), 'struck-not-new');
});

test('M13: --agreed settles on-sale only on an item two readers\' files gave alike', () => {
  const it = { factId: 'f', action: 'confirm', regularStruck: true, flags: ['on-sale', 'needs-human'] };
  const agreed = new Set(['f']);
  assert.equal(settledByAgreement({ ...it, readers: 1 }, agreed), false);
  assert.equal(settledByAgreement({ ...it }, agreed), false);
  assert.equal(settledByAgreement({ ...it, readers: 2 }, agreed), true);
  assert.equal(settledByAgreement({ ...it, readers: 2, flags: ['on-sale', 'sale-unproven', 'needs-human'] }, agreed), false);
  // version 1 items are as before
  assert.equal(settledByAgreement({ factId: 'f', action: 'change', flags: ['several-prices', 'needs-human'] }, agreed), true);
});

test('readers: identical readings from two files count 2, from one file 1; a qualifier that differs is a disagreement', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199')];
  const fx = fixture(rows, { [U]: html('Hydrafacial Signature from $199') });
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
  const id = fx.facts[0].id;
  const r = (q = null) => ({ factId: id, outcome: 'restate', quote: 'Hydrafacial Signature from $199', restate: { priceType: 'floor', unit: 'visit', low: 199, high: null, qualifier: q, why: 'the page says from' } });
  const two = checkReadings(list, [...tagReadings([r()], 'a.jsonl'), ...tagReadings([{ ...r(), restate: { ...r().restate, why: 'other words', high: 199 } }], 'b.jsonl')]);
  assert.equal(two.items.length, 1);
  assert.equal(two.items[0].readers, 2);
  const same = checkReadings(list, tagReadings([r(), r()], 'a.jsonl'));
  assert.equal(same.items[0].readers, 1);
  const differ = checkReadings(list, [...tagReadings([r()], 'a.jsonl'), ...tagReadings([r('facial')], 'b.jsonl')]);
  assert.equal(differ.items.length, 0);
  assert.match(differ.rejected[0].why, /disagree/);
  // the sale amounts count too
  const s1 = { factId: id, outcome: 'current', quote: 'x', regularStruck: true, saleLow: 1 };
  assert.notEqual(reading.readingKey(s1), reading.readingKey({ ...s1, saleLow: 2 }));
  assert.equal(reading.readingKey(s1), reading.readingKey({ ...s1, saleHigh: 1 }));
});

// ---------------------------------------------------------------------------
// Restate: the checks
// ---------------------------------------------------------------------------

const FACIAL = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199')];
const restate = (quote, rs, over = {}) => (ids) => [{ factId: ids[0], outcome: 'restate', quote, restate: { why: 'the page gives another kind of price', qualifier: null, high: null, ...rs }, ...over }];

test('restate to floor: needs the page\'s floor word at the price; code writes the display', () => {
  const o = one(checked(FACIAL, html('Hydrafacial Signature starting at $199'), restate('Hydrafacial Signature starting at $199', { priceType: 'floor', unit: 'visit', low: 199 })).res);
  assert.ok(o.ok, o.why);
  assert.deepEqual(o.flags, ['restate', 'needs-human']);
  assert.equal(o.item.action, 'restate');
  assert.equal(o.item.display, 'starting at $199');
  assert.deepEqual(o.item.restate, { priceType: 'floor', unit: 'visit', low: 199, high: 199, qualifier: null, why: 'the page gives another kind of price' });
  const plus = one(checked(FACIAL, html('Hydrafacial Signature $199+'), restate('Hydrafacial Signature $199+', { priceType: 'floor', unit: 'visit', low: 199 })).res);
  assert.equal(plus.item.display, '$199+');
  // cheats: no floor word; "down from", "save ... from", a payment plan
  for (const q of ['Hydrafacial Signature $199', 'Hydrafacial Signature down from $199', 'Hydrafacial Signature save $50 from $199', 'Hydrafacial Signature financing from $199/mo', 'Hydrafacial Signature from $199 to $299']) {
    const res = checked(FACIAL, html(q), restate(q, { priceType: 'floor', unit: 'visit', low: 199 })).res;
    assert.equal(codeOf(res), 'floor-without-word', q);
  }
});

test('restate to floor: "and up" or "starting" after the price, "run from" with no range, a "Starting Cost" column heading (kind-beside)', () => {
  for (const [q, display] of [['Hydrafacial Signature $199 and up', '$199+'], ['Hydrafacial Signature $199 starting, per visit', 'starting at $199'], ['Hydrafacial Signature sessions run FROM $199', 'from $199']]) {
    const o = one(checked(FACIAL, html(q), restate(q, { priceType: 'floor', unit: 'visit', low: 199 })).res);
    assert.ok(o.ok, `${q}: ${o.why}`);
    assert.equal(o.item.display, display, q);
  }
  // a table: the heading of the price's own column says "Starting Cost"
  const table = '<table><tr><th>Treatment</th><th>Starting Cost</th></tr><tr><td>Hydrafacial Signature</td><td>$199</td></tr></table>';
  const t = one(checked(FACIAL, `<html><body>${table}</body></html>`, restate('Hydrafacial Signature | $199', { priceType: 'floor', unit: 'visit', low: 199 })).res);
  assert.ok(t.ok, t.why);
  assert.deepEqual(t.flags, ['kind-beside', 'restate', 'needs-human']);
  assert.equal(t.item.display, 'starting at $199');
  // cheats: the floor heading is over another column; "starting" is a date; the range's "run from"
  const other = '<table><tr><th>Starting Cost</th><th>Treatment</th><th>Price</th></tr><tr><td>$99</td><td>Hydrafacial Signature</td><td>$199</td></tr></table>';
  assert.equal(codeOf(checked(FACIAL, `<html><body>${other}</body></html>`, restate('Hydrafacial Signature | $199', { priceType: 'floor', unit: 'visit', low: 199 })).res), 'floor-without-word');
  for (const q of ['Hydrafacial Signature $199 starting in January', 'Hydrafacial Signature prices run from $199 to $299']) {
    assert.equal(codeOf(checked(FACIAL, html(q), restate(q, { priceType: 'floor', unit: 'visit', low: 199 })).res), 'floor-without-word', q);
  }
  // a qualifier that only names the new kind is taken as null; another kind's word is not
  const kq = one(checked(FACIAL, html('Hydrafacial Signature from $199'), restate('Hydrafacial Signature from $199', { priceType: 'floor', unit: 'visit', low: 199, qualifier: 'starting at' })).res);
  assert.ok(kq.ok, kq.why);
  assert.equal(kq.item.restate.qualifier, null);
  assert.equal(kq.item.qualifierKindOnly, true);
  assert.equal(kq.item.display, 'from $199');
  // (a floor whose bracket says members: the display would say two kinds; review finding)
  const mq = one(checked(FACIAL, html('Hydrafacial Signature from $199'), restate('Hydrafacial Signature from $199', { priceType: 'floor', unit: 'visit', low: 199, qualifier: 'members' })).res);
  assert.match(mq.why, /^restate-field: qualifier: it names another kind of price than floor \(member\)/);
  // M6: a restate to standard under a "Starting Cost" heading is kind-word-beside
  const std = one(checked([row('c_1111111111', 'Hydrafacial Signature', 'from $199', 199, 199, U, 'Hydrafacial Signature $199', { priceType: 'floor' })], `<html><body>${table}</body></html>`, restate('Hydrafacial Signature | $199', { priceType: 'standard', unit: 'visit', low: 199 })).res);
  assert.ok(std.ok, std.why);
  assert.ok(std.flags.includes('kind-word-beside'), std.flags.join());
});

test('restate-changes-no-kind: the same kind and unit, or one visit for another, is a current or changed reading', () => {
  const page = html('Hydrafacial Signature $219');
  assert.equal(codeOf(checked(FACIAL, page, restate('Hydrafacial Signature $219', { priceType: 'standard', unit: 'visit', low: 219 })).res), 'restate-changes-no-kind');
  // the hidden price change: standard per visit to standard per treatment, a new amount
  assert.equal(codeOf(checked(FACIAL, page, restate('Hydrafacial Signature $219', { priceType: 'standard', unit: 'treatment', low: 219 })).res), 'restate-changes-no-kind');
});

test('restate-field: kind, unit, amounts, why and the qualifier are checked', () => {
  const page = html('Hydrafacial Signature 3-pack $499');
  const q = 'Hydrafacial Signature 3-pack $499';
  const cases = [
    [{ priceType: 'bundle', unit: 'package', low: 499 }, /priceType must be one of/],
    [{ priceType: 'package', unit: 'side', low: 499 }, /unit must be one of/],
    [{ priceType: 'package', unit: 'package', low: -1 }, /positive numbers/],
    [{ priceType: 'package', unit: 'package', low: 499, high: 450 }, /high at least low/],
    [{ priceType: 'range', unit: 'visit', low: 499, high: 499 }, /range needs high above low/],
    [{ priceType: 'package', unit: 'package', low: 499, why: '' }, /why: one sentence/],
    [{ priceType: 'package', unit: 'package', low: 499, qualifier: 'a very long qualifier that has far more than forty characters' }, /at most 40 characters/],
    [{ priceType: 'package', unit: 'package', low: 499, qualifier: 'pack (3)' }, /no parenthesis/],
    [{ priceType: 'package', unit: 'package', low: 499, qualifier: '3 for $499' }, /no amount/],
    // M7(a): a number the quote does not hold; a qualifier with no checkable word
    [{ priceType: 'package', unit: 'package', low: 499, qualifier: '2-session pack' }, /each number in it must be in the quote/],
    [{ priceType: 'package', unit: 'package', low: 499, qualifier: '3 for' }, /needs a word/],
    // a regular kind's qualifier naming another kind
    [{ priceType: 'package', unit: 'package', low: 499, qualifier: '3-pack, members' }, /names another kind/],
  ];
  for (const [rs, re] of cases) {
    const res = checked(FACIAL, page, restate(q, rs)).res;
    assert.equal(codeOf(res), 'restate-field', JSON.stringify(rs));
    assert.match(one(res).why, re, JSON.stringify(rs));
  }
  const ok = one(checked(FACIAL, page, restate(q, { priceType: 'package', unit: 'package', low: 499, qualifier: '3-pack' })).res);
  assert.ok(ok.ok, ok.why);
  assert.equal(ok.item.display, '$499 (3-pack)');
});

test('M7(b): a stored parenthetical kept on a new kind must be on the page; "" drops it', () => {
  const rows = [row('c_1111111111', 'DEXA scan', '$299 (3-scan package)', 299, 299, U, 'DEXA 3-scan package $299', { priceType: 'package', unit: 'package' })];
  const page = html('DEXA scan $99 per scan');
  const cheat = checked(rows, page, restate('DEXA scan $99 per scan', { priceType: 'standard', unit: 'scan', low: 99 })).res;
  assert.equal(codeOf(cheat), 'restate-field');
  assert.match(one(cheat).why, /stored "\(3-scan package\)" is not in the quote/);
  const ok = one(checked(rows, page, restate('DEXA scan $99 per scan', { priceType: 'standard', unit: 'scan', low: 99, qualifier: '' })).res);
  assert.ok(ok.ok, ok.why);
  assert.equal(ok.item.display, '$99/scan');
});

test('M7(c): a destination intro or member price says so in its qualifier', () => {
  const rows = [row('c_1111111111', 'Dental Implant', '$1,200/implant', 1200, 1200, U, 'Dental Implant $1,200', { unit: 'implant' })];
  const page = html('New patients: Dental Implant $990 per implant');
  const q = 'New patients: Dental Implant $990 per implant';
  const cheat = checked(rows, page, restate(q, { priceType: 'intro', unit: 'implant', low: 990, qualifier: 'implant only' }), { store: 'destination' }).res;
  assert.equal(codeOf(cheat), 'restate-field');
  assert.match(one(cheat).why, /a destination price shows with no kind label/);
  const ok = one(checked(rows, page, restate(q, { priceType: 'intro', unit: 'implant', low: 990, qualifier: 'new patients' }), { store: 'destination' }).res);
  assert.ok(ok.ok, ok.why);
  assert.equal(ok.item.display, '$990/implant (new patients)');
  // outside the destination store the site writes the label: no qualifier needed
  assert.ok(one(checked(rows, page, restate(q, { priceType: 'intro', unit: 'implant', low: 990 })).res).ok);
});

test('M8: a unit stated at the new amount that is not the new unit is unit-contradicted', () => {
  const rows = [row('c_1111111111', 'DEXA scan', '$125/scan', 125, 125, U, 'DEXA scan $125/scan', { unit: 'scan' })];
  const page = html('DEXA scan $125/scan, 2 for $230');
  const cheat = checked(rows, page, restate('DEXA scan $125/scan, 2 for $230', { priceType: 'package', unit: 'package', low: 125, qualifier: '2 scans' })).res;
  assert.equal(codeOf(cheat), 'unit-contradicted');
  // the bundle's own line, read as a package, passes; beside the stored price it would not
  const ok = one(checked(rows, html('DEXA scan $125/scan', 'DEXA scan 2-pack $230'), restate('DEXA scan 2-pack $230', { priceType: 'package', unit: 'package', low: 230, qualifier: '2-pack' })).res);
  assert.ok(ok.ok, ok.why);
  assert.equal(ok.item.display, '$230 (2-pack)');
  assert.match(one(checked(rows, page, restate('DEXA scan $125/scan, 2 for $230', { priceType: 'package', unit: 'package', low: 230, qualifier: '2 scans' })).res).why, /also holds the stored amount/);
});

test('should-change 1: per-unit needs the unit after the amount; a range\'s ends must stand together', () => {
  const rows = [row('c_1111111111', 'Botox Cosmetic', '$12', 12, 12, U, 'Botox Cosmetic $12')];
  assert.equal(codeOf(checked(rows, html('Botox Cosmetic $12'), restate('Botox Cosmetic $12', { priceType: 'per-unit', unit: 'unit', low: 12 })).res), 'per-unit-without-unit');
  const ok = one(checked(rows, html('Botox Cosmetic $12 per unit'), restate('Botox Cosmetic $12 per unit', { priceType: 'per-unit', unit: 'unit', low: 12 })).res);
  assert.ok(ok.ok, ok.why);
  assert.equal(ok.item.display, '$12/unit');
  const range = checked(FACIAL, html('Hydrafacial Signature $199 express, deluxe $299'), restate('Hydrafacial Signature $199 express, deluxe $299', { priceType: 'range', unit: 'visit', low: 199, high: 299 })).res;
  assert.equal(codeOf(range), 'range-not-together');
  const together = one(checked(FACIAL, html('Hydrafacial Signature $199-$299'), restate('Hydrafacial Signature $199-$299', { priceType: 'range', unit: 'visit', low: 199, high: 299 })).res);
  assert.ok(together.ok, together.why);
  assert.equal(together.item.display, '$199–$299');
  // "ranges from $199 to $299" is a range's wording, not a floor's
  const ranges = one(checked(FACIAL, html('Hydrafacial Signature ranges from $199 to $299'), restate('Hydrafacial Signature ranges from $199 to $299', { priceType: 'range', unit: 'visit', low: 199, high: 299 })).res);
  assert.ok(ranges.ok, ranges.why);
});

test('kind evidence: a member price named in the quote, beside it, or nowhere (the label is not evidence)', () => {
  const rows = [row('c_1111111111', 'Botox Cosmetic', '$10/unit', 10, 10, U, 'Botox Cosmetic $10/unit', { unit: 'unit', priceType: 'per-unit' })];
  const inQuote = one(checked(rows, html('Botox Cosmetic members $10/unit'), restate('Botox Cosmetic members $10/unit', { priceType: 'member', unit: 'unit', low: 10 })).res);
  assert.ok(inQuote.ok, inQuote.why);
  assert.ok(!inQuote.flags.includes('kind-beside') && !inQuote.flags.includes('kind-unproven'), inQuote.flags.join());
  const beside = one(checked(rows, html('Membership pricing', 'Botox Cosmetic $10/unit'), restate('Botox Cosmetic $10/unit', { priceType: 'member', unit: 'unit', low: 10 })).res);
  assert.ok(beside.flags.includes('kind-beside'), beside.flags.join());
  const nowhere = one(checked(rows, html('Botox Cosmetic $10/unit'), restate('Botox Cosmetic $10/unit', { priceType: 'member', unit: 'unit', low: 10 })).res);
  assert.ok(nowhere.flags.includes('kind-unproven'), nowhere.flags.join());
  assert.equal(settledByAgreement({ ...nowhere.item, readers: 2 }, new Set([nowhere.item.factId])), false);
  assert.equal(settledByAgreement({ ...beside.item, readers: 2 }, new Set([beside.item.factId])), true);
});

test('M6: a restate to a regular price with a floor, member, intro or sale word beside it is kind-word-beside; in the quote it is rejected', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$99', 99, 99, U, 'Hydrafacial Signature $99', { priceType: 'intro' })];
  const beside = one(checked(rows, html('New patients only', 'Hydrafacial Signature $99'), restate('Hydrafacial Signature $99', { priceType: 'standard', unit: 'treatment', low: 99 })).res);
  assert.ok(beside.ok, beside.why);
  assert.ok(beside.flags.includes('kind-word-beside'), beside.flags.join());
  assert.equal(settledByAgreement({ ...beside.item, readers: 2 }, new Set([beside.item.factId])), false);
  const heading = one(checked(rows, html('Starting at', 'Hydrafacial Signature $99'), restate('Hydrafacial Signature $99', { priceType: 'standard', unit: 'treatment', low: 99 })).res);
  assert.ok(heading.flags.includes('kind-word-beside'), heading.flags.join());
  for (const q of ['Hydrafacial Signature new patients $99', 'Hydrafacial Signature members $99', 'Hydrafacial Signature from $99']) {
    assert.equal(codeOf(checked(rows, html(q), restate(q, { priceType: 'standard', unit: 'treatment', low: 99 })).res), 'kind-word-in-quote', q);
  }
  // with no such word: only the restate flag
  const plain = one(checked(rows, html('Hydrafacial Signature $99'), restate('Hydrafacial Signature $99', { priceType: 'standard', unit: 'treatment', low: 99 })).res);
  assert.deepEqual(plain.flags, ['restate', 'needs-human']);
  assert.equal(plain.item.display, '$99');
});

test('a restate\'s quote must hold the new amounts and not the stored one; a new unit must be stated', () => {
  const cheat = checked(FACIAL, html('Hydrafacial Signature $199 or 3 for $499'), restate('Hydrafacial Signature $199 or 3 for $499', { priceType: 'package', unit: 'package', low: 499, qualifier: '3 sessions' })).res;
  assert.match(one(cheat).why, /also holds the stored amount/);
  assert.match(one(checked(FACIAL, html('Hydrafacial Signature $219 from'), restate('Hydrafacial Signature $219 from', { priceType: 'package', unit: 'package', low: 249, qualifier: 'pack' })).res).why, /does not hold the new amount/);
  const month = one(checked(FACIAL, html('Hydrafacial Signature club $199'), restate('Hydrafacial Signature club $199', { priceType: 'member', unit: 'month', low: 199 })).res);
  assert.ok(month.flags.includes('unit-unproven'), month.flags.join());
  const stated = one(checked(FACIAL, html('Hydrafacial Signature club $199/month'), restate('Hydrafacial Signature club $199/month', { priceType: 'member', unit: 'month', low: 199 })).res);
  assert.ok(!stated.flags.includes('unit-unproven'), stated.flags.join());
  assert.equal(stated.item.display, '$199/month');
});

test('should-change 4: a member, intro or floor price on an item line that gives another price is regular-price-beside', () => {
  const o = one(checked(FACIAL, html('Hydrafacial Signature $249, members $199'), restate('Hydrafacial Signature $249, members $199', { priceType: 'member', unit: 'visit', low: 199 })).res);
  assert.ok(o.ok, o.why);
  assert.deepEqual(o.flags, ['several-prices', 'regular-price-beside', 'restate', 'needs-human']);
  // a qualifier whose words are not on the page's lines is flagged
  const q = one(checked(FACIAL, html('Hydrafacial Signature members $199'), restate('Hydrafacial Signature members $199', { priceType: 'member', unit: 'visit', low: 199, qualifier: 'gold tier' })).res);
  assert.ok(q.flags.includes('qualifier-words-missing'), q.flags.join());
  assert.equal(q.item.display, '$199 (gold tier)');
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$249', 249, 249, U, 'Hydrafacial Signature $249')];
  const r = one(checked(rows, html('Hydrafacial Signature $249', 'Hydrafacial Signature members $199'), restate('Hydrafacial Signature members $199', { priceType: 'member', unit: 'visit', low: 199 })).res);
  assert.ok(r.ok, r.why);
  assert.ok(r.flags.includes('regular-price-beside'), r.flags.join());
  // in a table: the same item's regular row beside counts; another item's row does not
  const tbl = (...trs) => `<html><body><table><tr><th>Treatment</th><th>Starting Cost</th></tr>${trs.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table></body></html>`;
  const same = one(checked(rows, tbl(['Hydrafacial Signature', '$249'], ['Hydrafacial Signature members', '$199']), restate('Hydrafacial Signature members | $199', { priceType: 'member', unit: 'visit', low: 199 })).res);
  assert.ok(same.flags.includes('regular-price-beside'), same.flags.join());
  const otherItem = one(checked(FACIAL, tbl(['Hydrafacial Signature', '$199'], ['Hydrafacial Signature Platinum', '$299']), restate('Hydrafacial Signature | $199', { priceType: 'floor', unit: 'visit', low: 199 })).res);
  assert.ok(otherItem.ok, otherItem.why);
  assert.ok(!otherItem.flags.includes('regular-price-beside'), otherItem.flags.join());
});

test('a package needs a qualifier unless its label names the bundle; a display code cannot write is display-by-hand', () => {
  assert.match(one(checked(FACIAL, html('Hydrafacial Signature 3 for $499'), restate('Hydrafacial Signature 3 for $499', { priceType: 'package', unit: 'package', low: 499 })).res).why, /a package says what it holds/);
  const rows = [row('c_1111111111', 'DEXA', '2 DXAs for $130', 130, 130, U, '2 DXAs for $130', { priceType: 'package', unit: 'package' })];
  const o = one(checked(rows, html('DEXA $65 per scan'), restate('DEXA $65 per scan', { priceType: 'standard', unit: 'scan', low: 65 })).res);
  assert.ok(o.ok, o.why);
  assert.equal(o.item.display, null);
  assert.equal(o.item.displayWhy, 'display-unparsed');
  assert.ok(o.flags.includes('display-by-hand'));
});

// ---------------------------------------------------------------------------
// The display code writes
// ---------------------------------------------------------------------------

test('parseDisplay: prefix, amount, "+", suffix and parenthetical; null outside the grammar', () => {
  assert.deepEqual(parseDisplay('From $5,900 USD (Tijuana)', 5900, 5900), { prefix: 'From', amount: '$5,900 USD', plus: false, suffix: '', paren: 'Tijuana' });
  assert.deepEqual(parseDisplay('$20+/unit', 20, 20), { prefix: null, amount: '$20', plus: true, suffix: '/unit', paren: null });
  assert.deepEqual(parseDisplay('$450-$800/syringe', 450, 800), { prefix: null, amount: '$450-$800', plus: false, suffix: '/syringe', paren: null });
  assert.equal(parseDisplay('2 DXAs for $130', 130, 130), null);
  assert.equal(parseDisplay('$999/scan (members: $899)', 999, 999), null);
  assert.equal(parseDisplay('$100', 99, 99), null);
});

test('generateDisplay: amounts, markers, suffixes and parentheticals; a why when it cannot', () => {
  const r = (display, low, high, priceType = 'standard', unit = 'visit') => ({ display, low, high, priceType, unit });
  const g = (row, x, store = 'medspa') => generateDisplay({ store, row, ...x });
  assert.deepEqual(g(r('$1,200', 1200, 1200), { priceType: 'range', unit: 'visit', low: 1200, high: 1500 }), { display: '$1,200–$1,500' });
  assert.deepEqual(g(r('$450-$800', 450, 800, 'range'), { priceType: 'standard', unit: 'syringe', low: 450, high: 450 }), { display: '$450/syringe' });
  assert.deepEqual(g(r('$199', 199, 199), { priceType: 'floor', unit: 'visit', low: 199, high: 199, floorWord: 'starting at' }), { display: 'starting at $199' });
  assert.deepEqual(g(r('From $199', 199, 199, 'package'), { priceType: 'floor', unit: 'package', low: 199, high: 199, floorWord: 'from' }), { display: 'From $199' });
  // dexa: no marker (the badge writes "Starting at")
  assert.deepEqual(g(r('$199/scan', 199, 199, 'standard', 'scan'), { priceType: 'floor', unit: 'scan', low: 199, high: 199, floorWord: 'from' }, 'dexa'), { display: '$199/scan' });
  // a floor leaves its marker and its kind-only parenthetical behind
  assert.deepEqual(g(r('$1,400/implant (starting)', 1400, 1400, 'floor', 'implant'), { priceType: 'standard', unit: 'implant', low: 1400, high: 1400 }, 'destination'), { display: '$1,400/implant' });
  assert.deepEqual(g(r('$20+/unit', 20, 20, 'floor', 'unit'), { priceType: 'per-unit', unit: 'unit', low: 20, high: 20 }), { display: '$20/unit' });
  // the store's suffix for a new unit
  assert.deepEqual(g(r('$99/scan', 99, 99, 'standard', 'scan'), { priceType: 'member', unit: 'month', low: 99, high: 99 }, 'weightloss'), { display: '$99/mo' });
  assert.equal(suffixFor('destination', 'package'), ' package');
  assert.equal(suffixFor('nowhere', 'graft'), '/graft');
  // whys
  assert.deepEqual(g(r('2 DXAs for $130', 130, 130), { priceType: 'standard', unit: 'scan', low: 65, high: 65 }), { why: 'display-unparsed' });
  assert.deepEqual(g(r('$99 with consult', 99, 99), { priceType: 'member', unit: 'month', low: 99, high: 99 }), { why: 'suffix-words' });
  assert.deepEqual(g(r('$99 (first visit, includes labs)', 99, 99, 'intro'), { priceType: 'standard', unit: 'visit', low: 99, high: 99 }), { why: 'paren-kind-words' });
  assert.deepEqual(g(r('$199', 199, 199), { priceType: 'floor', unit: 'visit', low: 199, high: 199 }), { why: 'floor-word' });
  assert.deepEqual(g(r('$199', 199, 199), { priceType: 'floor', unit: 'visit', low: 199, high: 299, floorWord: '+' }), { why: 'display-check' });
  assert.deepEqual(g(r('$12.50', 12.5, 12.5), { priceType: 'per-unit', unit: 'unit', low: 12.555, high: 12.555 }), { why: 'number-style' });
  assert.equal(storeOf('src/data/pricing/medspa-pricing.ts'), 'medspa');
  assert.equal(unitOfWord('Injections'), 'dose');
  assert.ok(unitsAgree('crown', 'tooth') && !unitsAgree('scan', 'test'));
});

test('generateDisplay with the same kind and unit writes what rewriteDisplay writes, on every real row it can parse', () => {
  let n = 0;
  for (const s of stores.loadStores(ROOT)) {
    const store = storeOf(s.rel);
    for (const r of s.store.rows) {
      const want = stores.rewriteDisplay(r.display, r.low, r.high, r.low + 1, (r.high ?? r.low) + 1);
      if (want === null || !parseDisplay(r.display, r.low, r.high)) continue;
      const got = generateDisplay({ store, row: r, priceType: r.priceType, unit: r.unit, low: r.low + 1, high: (r.high ?? r.low) + 1 });
      assert.equal(got.display, want, `${s.rel}: ${r.display}`);
      n++;
    }
  }
  assert.ok(n > 1400, String(n));
});

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

const restateFixture = (rows, body, opts = {}) => fixture(rows, { [U]: body }, null, opts);
const acceptedFor = (fx, readings) => {
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
  return checkReadings(list, readings(fx.facts.map((f) => f.id)));
};

test('apply: a restate on two readers\' agreement writes kind, unit, amounts, display, quote and date; one reader is not enough', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199'), row('c_2222222222', 'Botox Cosmetic', '$12/unit', 12, 12, 'https://other.example/p', 'Botox Cosmetic $12/unit', { unit: 'unit', priceType: 'per-unit' })];
  const fx = restateFixture(rows, html('Hydrafacial Signature starting at $199'));
  const res = acceptedFor(fx, restate('Hydrafacial Signature starting at $199', { priceType: 'floor', unit: 'visit', low: 199 }));
  assert.equal(res.items.length, 1);
  const one1 = applied(fx, res.items, { agreed: [res.items[0].factId], dryRun: true });
  assert.equal(one1.rep.restated.length, 0);
  assert.match(one1.rep.manual[0].why, /restate: flagged restate, needs-human \(as floor per visit, 199, display "starting at \$199"/);
  const two = applied(fx, res.items.map((it) => ({ ...it, readers: 2 })), { agreed: [res.items[0].factId] });
  assert.equal(two.rep.restated.length, 1);
  const r = two.rows.find((x) => x.clinicId === 'c_1111111111');
  assert.deepEqual([r.priceType, r.unit, r.display, r.low, r.high, r.citation.quote, r.serviceKey, r.serviceLabel, r.asOf], ['floor', 'visit', 'starting at $199', 199, 199, 'Hydrafacial Signature starting at $199', 'svc', 'Hydrafacial Signature', '2026-12-17']);
  assert.match(two.md, /\| Re-described \(kind or unit, restate\) \| 1 \|/);
  assert.match(two.md, /## Re-described rows[\s\S]*\| c_1111111111 \| Hydrafacial Signature \| \$199 \(199 USD\), standard per visit \| starting at \$199 \(199 USD\), floor per visit \| the page gives another kind of price \|/);
  // the other row is as it was
  assert.deepEqual(two.rows.find((x) => x.clinicId === 'c_2222222222'), readStoreRows(fx.store).find((x) => x.clinicId === 'c_2222222222'));
});

test('apply: a release decision applies a restate, never one whose display code cannot write; an edited display goes to a person', () => {
  const rows = [row('c_1111111111', 'DEXA', '2 DXAs for $130', 130, 130, U, '2 DXAs for $130', { priceType: 'package', unit: 'package' })];
  const fx = restateFixture(rows, html('DEXA $65 per scan'));
  const res = acceptedFor(fx, restate('DEXA $65 per scan', { priceType: 'standard', unit: 'scan', low: 65 }));
  const id = res.items[0].factId;
  const out = applied(fx, res.items, { decisions: [{ factId: id, decision: 'release', by: 'test', reason: 'checked' }], dryRun: true });
  assert.equal(out.rep.restated.length, 0);
  assert.match(out.rep.manual[0].why, /display-by-hand \(display-unparsed\)/);
  const fx2 = restateFixture(FACIAL, html('Hydrafacial Signature starting at $199'));
  const res2 = acceptedFor(fx2, restate('Hydrafacial Signature starting at $199', { priceType: 'floor', unit: 'visit', low: 199 }));
  const edited = applied(fx2, res2.items.map((it) => ({ ...it, display: 'starting at $1' })), { decisions: [{ factId: res2.items[0].factId, decision: 'release', by: 'test', reason: 'checked' }], dryRun: true });
  assert.equal(edited.rep.restated.length, 0);
  assert.match(edited.rep.manual[0].why, /is not the one code writes/);
  const released = applied(fx2, res2.items, { decisions: [{ factId: res2.items[0].factId, decision: 'release', by: 'test', reason: 'checked' }] });
  assert.equal(released.rep.restated.length, 1);
  assert.match(released.md, /\| release \|[^\n]*\| applied: restate as floor per visit, 199 \|/);
});

test('apply: a restate normalize() would file as another kind goes to a person (a member rate\'s label); a duplicate row too', () => {
  const rows = [row('c_1111111111', 'Botox Cosmetic (member rate)', '$10/unit', 10, 10, U, 'Botox Cosmetic $10/unit', { unit: 'unit', priceType: 'member' })];
  const fx = restateFixture(rows, html('Botox Cosmetic $10 per unit'));
  const res = acceptedFor(fx, restate('Botox Cosmetic $10 per unit', { priceType: 'per-unit', unit: 'unit', low: 10 }));
  assert.equal(res.items.length, 1, JSON.stringify(res.rejected));
  const out = applied(fx, res.items, { decisions: [{ factId: res.items[0].factId, decision: 'release', by: 'test', reason: 'checked' }] });
  assert.equal(out.rep.restated.length, 0);
  assert.match(out.rep.manual[0].why, /normalize-would-refile: merge_to_ts.py files this row as member per unit/);
  assert.deepEqual(out.rows, readStoreRows(fx.store));
  // two rows of one store would be the same row
  const dup = [
    row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature starting at $199', { priceType: 'floor', display: 'starting at $199' }),
    row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199'),
  ];
  const fx2 = restateFixture(dup, html('Hydrafacial Signature starting at $199'));
  const res2 = checkReadings(reading.buildReadingList(fx2.run, fx2.state, { all: true }), fx2.facts.filter((f) => f.row.priceType === 'standard').map((f) => ({ factId: f.id, outcome: 'restate', quote: 'Hydrafacial Signature starting at $199', restate: { priceType: 'floor', unit: 'visit', low: 199, high: null, qualifier: null, why: 'from' } })));
  assert.equal(res2.items.length, 1, JSON.stringify(res2.rejected));
  const out2 = applied(fx2, res2.items, { decisions: [{ factId: res2.items[0].factId, decision: 'release', by: 'test', reason: 'checked' }], dryRun: true });
  assert.match(out2.rep.manual[0].why, /duplicate-row/);
});

test('apply: a struck regular price keeps its ~~ in the quote; the sale is listed, not stored', () => {
  const fx = restateFixture(FILLER, html('Holiday special', 'Lip Filler 1 syringe <del>$700</del> $550'));
  const res = acceptedFor(fx, struck());
  const out = applied(fx, res.items.map((it) => ({ ...it, readers: 2 })), { agreed: [res.items[0].factId] });
  assert.equal(out.rep.confirmed.length, 1);
  const r = out.rows[0];
  assert.deepEqual([r.low, r.display, r.citation.quote], [700, '$700/syringe', 'Lip Filler 1 syringe ~~$700~~ $550']);
  assert.match(out.md, /## On sale on the page \(not stored\)[\s\S]*\| c_1111111111 \| Lip Filler \| \$700\/syringe \(700 USD\) \| 550 \|/);
});

test('M9: a row is dated by its page\'s last readable save of the copy checked, else by --date; a save after --date refuses', () => {
  const day = (s) => Date.parse(`${s}T08:00:00Z`);
  const r = (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Hydrafacial Signature $199' }];
  const run = (sources, date = '2026-12-17') => {
    const fx = fixture(FACIAL, { [U]: html('Hydrafacial Signature $199') }, null, { sources: sources && { [U]: sources } });
    const res = acceptedFor(fx, r);
    return applied(fx, res.items, { date });
  };
  const saved = run({ lastOk: day('2026-12-16') });
  assert.equal(saved.rows[0].asOf, '2026-12-16');
  assert.match(saved.md, /\| Dated by the page's save day \(counted above too\) \| 1 \|/);
  // a later failed fetch kept the old copy's hash elsewhere: the copy checked is not the one saved then
  const other = run({ lastOk: day('2026-12-16'), hash: 'f'.repeat(64) });
  assert.equal(other.rows[0].asOf, '2026-12-17');
  assert.match(other.md, /\| Dated by --date, the page's save day unknown \(counted above too\) \| 1 \|/);
  assert.equal(run({ lastFetch: day('2026-12-16') }).rows[0].asOf, '2026-12-17');
  assert.equal(run(null).rows[0].asOf, '2026-12-17');
  assert.throws(() => run({ lastOk: day('2026-12-18') }), /--date 2026-12-17 is before the day a page was saved \(2026-12-18/);
  // never backwards
  const fx = fixture([row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199', { asOf: '2026-12-17' })], { [U]: html('Hydrafacial Signature $199') }, null, { sources: { [U]: { lastOk: day('2026-12-16') } } });
  assert.equal(applied(fx, acceptedFor(fx, r).items).rows[0].asOf, '2026-12-17');
});

test('report: prose that names the clinic and holds its old price is listed under "Prose to check"', () => {
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, 199, U, 'Hydrafacial Signature $199')];
  const files = {
    'src/data/clinics.ts': 'export const C = [{ id: "c_1111111111", name: "Glow Spa" }];\n',
    'src/app/guides/facials/page.tsx': 'intro\nGlow Spa charges $199 for a Hydrafacial Signature.\nOthers charge $1,990.\n',
    'src/app/guides/other/page.tsx': 'Another spa charges $199.\n',
  };
  const fx = fixture(rows, { [U]: html('Hydrafacial Signature $219') }, null, { files });
  const res = acceptedFor(fx, (ids) => [{ factId: ids[0], outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, high: 219 }]);
  const out = applied(fx, res.items, { dryRun: true });
  assert.match(out.md, /## Prose to check[\s\S]*\| Glow Spa \| 199 \| `src\/app\/guides\/facials\/page.tsx` \| 2 \|/);
  assert.doesNotMatch(out.md, /guides\/other/);
  assert.deepEqual(proseHits(fx.root, 'Glow Spa', [1990]), [{ file: 'src/app/guides/facials/page.tsx', lines: [3] }]);
});

test('CLI: --readings may be given more than once; two files that agree make readers 2', () => {
  const fx = fixture(FACIAL, { [U]: html('Hydrafacial Signature starting at $199') });
  const id = fx.facts[0].id;
  const r = { factId: id, outcome: 'restate', quote: 'Hydrafacial Signature starting at $199', restate: { priceType: 'floor', unit: 'visit', low: 199, high: null, qualifier: null, why: 'from' }, regularStruck: false, saleLow: null, saleHigh: null, lines: 'L1' };
  const a = path.join(fx.dir, 'a.jsonl');
  const b = path.join(fx.dir, 'b.jsonl');
  fs.writeFileSync(a, JSON.stringify(r) + '\n');
  fs.writeFileSync(b, JSON.stringify({ ...r, restate: { ...r.restate, why: 'starting at' } }) + '\n');
  const out = path.join(fx.dir, 'accepted.json');
  const p = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', a, '--readings', b, '--out', out], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  const acc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual([acc.items.length, acc.items[0].readers, acc.stats.readings], [1, 2, 2]);
  const p1 = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--readings', a, '--out', out], { encoding: 'utf8' });
  assert.equal(p1.status, 0, p1.stderr);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).items[0].readers, 1);
  const p2 = spawnSync(process.execPath, [CLI, 'check-readings', '--run', fx.run, '--state', fx.state, '--out', out], { encoding: 'utf8' });
  assert.equal(p2.status, 2);
  assert.match(p2.stderr, /missing --readings/);
});

test('apply: a restate to each of the 7 kinds round-trips through merge_to_ts.py; a dexa monthly restate is filed as a membership', () => {
  const r = (label, display, low, over = {}) => row(`c_${String(label.length).padStart(2, '0')}${'1'.repeat(8)}`, label, display, low, low, U, `${label} ${display}`, over);
  const rows = [
    r('Glow Peel Classic', '$100', 100),
    r('Laser Hair Removal', '$150', 150),
    r('Microneedling Pen Session', '$300', 300),
    r('Botox Cosmetic', '$12', 12),
    r('Lip Filler Syringe', '$600', 600),
    r('Kybella Treatment', '$500', 500),
    r('Facial Deluxe', '$99', 99, { priceType: 'intro' }),
    r('DEXA Body Scan', '$49/scan', 49, { serviceKey: 'dexa-scan', unit: 'scan' }),
  ];
  const page = html('Glow Peel Classic new patients $80', 'Laser Hair Removal starting at $150', 'Microneedling Pen Session 3 sessions $800', 'Botox Cosmetic $12 per unit',
    'Lip Filler Syringe $600-$800 per syringe', 'Kybella Treatment members $500', 'Facial Deluxe $99', 'DEXA Body Scan $49 per month');
  const fx = restateFixture(rows, page);
  const by = Object.fromEntries(fx.facts.map((f) => [f.row.serviceLabel, f.id]));
  const rs = (label, quote, x) => ({ factId: by[label], outcome: 'restate', quote, restate: { why: 'test', qualifier: null, high: null, ...x } });
  const res = checkReadings(reading.buildReadingList(fx.run, fx.state, { all: true }), [
    rs('Glow Peel Classic', 'Glow Peel Classic new patients $80', { priceType: 'intro', unit: 'visit', low: 80 }),
    rs('Laser Hair Removal', 'Laser Hair Removal starting at $150', { priceType: 'floor', unit: 'visit', low: 150 }),
    rs('Microneedling Pen Session', 'Microneedling Pen Session 3 sessions $800', { priceType: 'package', unit: 'package', low: 800, qualifier: '3 sessions' }),
    rs('Botox Cosmetic', 'Botox Cosmetic $12 per unit', { priceType: 'per-unit', unit: 'unit', low: 12 }),
    rs('Lip Filler Syringe', 'Lip Filler Syringe $600-$800 per syringe', { priceType: 'range', unit: 'syringe', low: 600, high: 800 }),
    rs('Kybella Treatment', 'Kybella Treatment members $500', { priceType: 'member', unit: 'visit', low: 500 }),
    rs('Facial Deluxe', 'Facial Deluxe $99', { priceType: 'standard', unit: 'treatment', low: 99 }),
    rs('DEXA Body Scan', 'DEXA Body Scan $49 per month', { priceType: 'standard', unit: 'month', low: 49 }),
  ]);
  assert.deepEqual(res.rejected, []);
  assert.equal(res.items.length, 8);
  const decisions = res.items.map((it) => ({ factId: it.factId, decision: 'release', by: 'test', reason: 'round trip' }));
  const out = applied(fx, res.items, { decisions });
  assert.deepEqual(out.rep.manual, []);
  assert.equal(out.rep.restated.length, 8);
  const got = Object.fromEntries(out.rows.map((x) => [x.serviceLabel, [x.serviceKey, x.priceType, x.unit, x.display, x.low, x.high]]));
  assert.deepEqual(got, {
    'Glow Peel Classic': ['svc', 'intro', 'visit', '$80', 80, 80],
    'Laser Hair Removal': ['svc', 'floor', 'visit', 'starting at $150', 150, 150],
    'Microneedling Pen Session': ['svc', 'package', 'package', '$800 (3 sessions)', 800, 800],
    'Botox Cosmetic': ['svc', 'per-unit', 'unit', '$12/unit', 12, 12],
    'Lip Filler Syringe': ['svc', 'range', 'syringe', '$600–$800/syringe', 600, 800],
    'Kybella Treatment': ['svc', 'member', 'visit', '$500', 500, 500],
    'Facial Deluxe': ['svc', 'standard', 'treatment', '$99', 99, 99],
    'DEXA Body Scan': ['membership', 'standard', 'month', '$49/month', 49, 49],
  });
  assert.equal(out.rep.refiled.length, 1);
  assert.match(out.md, /## Changed by normalize[\s\S]*dexa-scan, standard, per month \| membership, standard, per month/);
});

// ---------------------------------------------------------------------------
// Review of version 2 (wrong prices): each finding, its cheat, and what now stops it
// ---------------------------------------------------------------------------

test('review: a struck price and sale on another item\'s line is struck-not-item, which agreement does not settle', () => {
  const BOTOX = [row('c_1111111111', 'Botox Cosmetic', '$6/unit', 6, 6, U, 'Botox Cosmetic $6/unit', { unit: 'unit', priceType: 'per-unit' })];
  const page = html('Holiday sale on injectables', 'Dysport Cosmetic <s>$6</s> $4/unit', 'Botox Cosmetic $12/unit');
  const cheat = (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Dysport Cosmetic ~~$6~~ $4/unit Botox Cosmetic', regularStruck: true, saleLow: 4 }];
  const { fx, res } = checked(BOTOX, page, cheat);
  const o = one(res);
  assert.ok(o.ok, o.why);
  assert.ok(o.flags.includes('struck-not-item'), o.flags.join());
  assert.equal(settledByAgreement({ ...o.item, readers: 2 }, new Set([o.item.factId])), false);
  const out = applied(fx, res.items.map((it) => ({ ...it, readers: 2 })), { agreed: [o.item.factId] });
  assert.equal(out.rep.confirmed.length, 0);
  assert.equal(out.rows[0].citation.quote, 'Botox Cosmetic $6/unit');
  // the item's own line, or the line under its name before another price, is the item's
  const own = one(checked(BOTOX, html('Holiday sale on injectables', 'Botox Cosmetic <s>$6</s> $4/unit'), (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Botox Cosmetic ~~$6~~ $4/unit', regularStruck: true, saleLow: 4 }]).res);
  assert.deepEqual(own.flags, ['on-sale', 'needs-human'], own.why);
  const under = one(checked(BOTOX, html('Holiday sale', 'Botox Cosmetic', '<s>$6</s> $4/unit'), (ids) => [{ factId: ids[0], outcome: 'current', quote: 'Botox Cosmetic ~~$6~~ $4/unit', regularStruck: true, saleLow: 4 }]).res);
  assert.deepEqual(under.flags, ['on-sale', 'needs-human'], under.why);
});

test('review: a pack restated as standard per package is refused; a pack restated per scan is bundle-price', () => {
  const DEXA = [row('c_1111111111', 'DEXA Scan', '$99/scan', 99, 99, U, 'DEXA Scan $99', { serviceKey: 'dexa-scan', unit: 'scan' })];
  const page = html('DEXA 2-Scan Pack $199');
  const std = checked(DEXA, page, restate('DEXA 2-Scan Pack $199', { priceType: 'standard', unit: 'package', low: 199, qualifier: '2-scan pack' })).res;
  assert.equal(codeOf(std), 'unit-outside-service');
  const pk = one(checked(DEXA, page, restate('DEXA 2-Scan Pack $199', { priceType: 'package', unit: 'package', low: 199, qualifier: '2-scan pack' })).res);
  assert.ok(pk.ok, pk.why);
  const MED = [row('c_1111111111', 'Hydrafacial Signature', '$99', 99, 99, U, 'Hydrafacial Signature $99', { priceType: 'intro' })];
  const per = one(checked(MED, html('Hydrafacial Signature 3-session pack $450'), restate('Hydrafacial Signature 3-session pack $450', { priceType: 'standard', unit: 'treatment', low: 450 })).res);
  assert.ok(per.ok && per.flags.includes('bundle-price'), per.why ?? per.flags.join());
  assert.equal(settledByAgreement({ ...per.item, readers: 2 }, new Set([per.item.factId])), false);
});

test('review: a restate keeps a service\'s unit: botox-per-unit per unit, filler-per-syringe per syringe, a standard DEXA row per scan', () => {
  const B = [row('c_1111111111', 'Botox', '$12/unit', 12, 12, U, 'Botox $12/unit', { serviceKey: 'botox-per-unit', unit: 'unit', priceType: 'per-unit' })];
  assert.equal(codeOf(checked(B, html('Botox Lip Flip treatment $45'), restate('Botox Lip Flip treatment $45', { priceType: 'standard', unit: 'treatment', low: 45, qualifier: 'lip flip' })).res), 'unit-outside-service');
  const F = [row('c_1111111111', 'Juvederm', '$650/syringe', 650, 650, U, 'Juvederm $650', { serviceKey: 'filler-per-syringe', unit: 'syringe', priceType: 'per-unit' })];
  assert.equal(codeOf(checked(F, html('Juvederm Lip Enhancement treatment $900'), restate('Juvederm Lip Enhancement treatment $900', { priceType: 'standard', unit: 'treatment', low: 900, qualifier: 'lip enhancement' })).res), 'unit-outside-service');
  const fl = one(checked(F, html('Juvederm from $600 per syringe'), restate('Juvederm from $600 per syringe', { priceType: 'floor', unit: 'syringe', low: 600 })).res);
  assert.ok(fl.ok, fl.why);
  const D = [row('c_1111111111', 'DEXA Scan', '$99/scan', 99, 99, U, 'DEXA Scan $99', { serviceKey: 'dexa-scan', unit: 'scan' })];
  assert.equal(codeOf(checked(D, html('DEXA Scan $99 per visit'), restate('DEXA Scan $99 per visit', { priceType: 'standard', unit: 'visit', low: 99 }, {})).res), 'unit-outside-service');
  assert.deepEqual(reading.serviceUnitsOf('veneer-per-tooth', 'floor'), ['tooth']);
  assert.equal(reading.serviceUnitsOf('hydrafacial', 'standard'), null);
});

test('review: "starting" with a day, a date, a time or "soon" is no floor word; nor "choose from"', () => {
  for (const q of ['Hydrafacial $199 starting Monday', 'Hydrafacial $199 starting 1/15', 'Hydrafacial $199 starting soon', 'Hydrafacial $199 starting 5pm', 'Hydrafacial choose from: $199', 'Hydrafacial results from $199 facials']) {
    assert.equal(reading.floorWordOf(q, 199, 'USD', 'visit'), null, q);
  }
  assert.equal(reading.floorWordOf('Hydrafacial $199 starting, per visit', 199, 'USD', 'visit'), 'starting at');
  assert.equal(codeOf(checked(FACIAL, html('Hydrafacial Signature $219 starting Monday'), restate('Hydrafacial Signature $219 starting Monday', { priceType: 'floor', unit: 'visit', low: 219 })).res), 'floor-without-word');
});

test('review: a qualifier, given or kept, never names another kind than the new one', () => {
  const page = html('Members save more every month', 'Hydrafacial Signature first visit $99');
  const INTRO = [row('c_1111111111', 'Hydrafacial Signature', '$99', 99, 99, U, 'Hydrafacial Signature $99', { priceType: 'intro' })];
  const sale = html('Holiday special', 'Hydrafacial Signature $99');
  for (const [pt, q, base, p, quote] of [['intro', 'members', FACIAL, page, 'Hydrafacial Signature first visit $99'], ['member', 'first visit', FACIAL, page, 'Hydrafacial Signature first visit $99'], ['standard', 'holiday special', INTRO, sale, 'Hydrafacial Signature $99']]) {
    const res = checked(base, p, restate(quote, { priceType: pt, unit: 'visit', low: 99, qualifier: q })).res;
    assert.match(one(res).why ?? '', /^restate-field: qualifier: it names another kind of price/, `${pt} (${q})`);
  }
  const kept = [row('c_1111111111', 'Hydrafacial Signature', '$99 (members)', 99, 99, U, 'Hydrafacial Signature members $99')];
  const res = checked(kept, html('Hydrafacial Signature members first visit $99'), restate('Hydrafacial Signature members first visit $99', { priceType: 'intro', unit: 'visit', low: 99 })).res;
  // (the display code drops a stored bracket that only names a kind)
  assert.equal(one(res).item.display, '$99');
  // a membership named as a fee beside the price is not a members' price (stage4: GLP-1 floors)
  const glp = [row('c_1111111111', 'Wegovy Semaglutide', '$199/mo', 199, 199, U, 'Wegovy Semaglutide $199/mo', { unit: 'month' })];
  const g = one(checked(glp, html('Wegovy Semaglutide From $199/mo + membership Medication only'), restate('Wegovy Semaglutide From $199/mo + membership Medication only', { priceType: 'floor', unit: 'month', low: 199, qualifier: 'medication only, plus membership' })).res);
  assert.ok(g.ok, g.why);
});

test('review: a sale word the quote denies is no evidence of an intro price (kind-unproven)', () => {
  for (const q of ['Hydrafacial Signature $199, our regular price, never on sale', 'Holiday hours: Hydrafacial Signature $199', 'Hydrafacial Signature $199 (promo codes not accepted)']) {
    const o = one(checked(FACIAL, html(q), restate(q, { priceType: 'intro', unit: 'visit', low: 199 })).res);
    assert.ok(o.flags.includes('kind-unproven'), `${q}: ${o.flags}`);
  }
  const o = one(checked(FACIAL, html('Holiday special: Hydrafacial Signature $149'), restate('Holiday special: Hydrafacial Signature $149', { priceType: 'intro', unit: 'visit', low: 149 })).res);
  assert.deepEqual(o.flags, ['restate', 'needs-human']);
});

test('review: a version 2 confirmation that normalize() would re-file as a membership goes to a person; a version 1 one is written as before', () => {
  const D = [row('c_1111111111', 'DEXA Scan', '$99/scan', 99, 99, U, 'DEXA Scan $99', { serviceKey: 'dexa-scan', unit: 'scan' })];
  const page = html('DEXA Scan <s>$99</s> $79, plans paid monthly, holiday sale');
  const fx = restateFixture(D, page);
  const res = acceptedFor(fx, (ids) => [{ factId: ids[0], outcome: 'current', quote: 'DEXA Scan ~~$99~~ $79, plans paid monthly', regularStruck: true, saleLow: 79 }]);
  assert.equal(res.items.length, 1, JSON.stringify(res.rejected));
  const out = applied(fx, res.items.map((it) => ({ ...it, readers: 2 })), { agreed: [res.items[0].factId] });
  assert.equal(out.rep.confirmed.length, 0);
  assert.match(out.rep.manual[0].why, /normalize-would-refile: .* as membership, standard per month/);
  assert.equal(out.rows[0].serviceKey, 'dexa-scan');
});
