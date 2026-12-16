// Data-freshness verifier: one test per finding of the second review round (and the
// first-round findings the recheck found only partly fixed). No network: the CLI runs behind
// a preload that fails every request, and servers listen on 127.0.0.1 only.
// Run: npm run test:freshness
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as txt from '../scripts/freshness/lib/text.mjs';
import * as ver from '../scripts/freshness/lib/verify.mjs';
import * as exp from '../scripts/freshness/lib/export.mjs';
import * as rep from '../scripts/freshness/lib/report.mjs';
import * as st from '../scripts/freshness/lib/state.mjs';
import * as fet from '../scripts/freshness/lib/fetcher.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-r2-'));
const OK = { class: 'ok' };
const page = (s) => txt.preparePage(s);
const html = (body) => txt.preparePage(txt.htmlToText(`<html><body>${body}</body></html>`));
/** A clinic-price fact as the export writes it: the stored quote and its row. */
const cp = (words, r) => ({ kind: 'clinic-price', words, amounts: txt.extractAmounts(txt.norm(words)).map((a) => a.values), row: { priceType: 'standard', currency: 'USD', ...r } });
const usd = (label, n, over = {}) => ({ serviceLabel: label, display: `$${n}`, low: n, high: n, ...over });
const verdict = (f, p, fetched = OK) => ver.verdictFor(f, fetched, p);
/** A guide number with its candidate pages. */
const gnum = (value, { context = '', sources = [{ url: 'https://guide.example/src', role: 'primary' }], currency = 'USD', unpaired } = {}) => ({
  kind: 'guide-number', value, currency, context, url: sources[0]?.url, sources, amounts: txt.extractAmounts(value).map((a) => a.values), ...(unpaired ? { unpaired } : {}),
});
const combine = (f, pages) => ver.combineCandidates(f, f.sources.map((s) => ver.candidateCheck(f, s, pages[s.url]?.fetched || OK, pages[s.url]?.page ?? pages[s.url])));

// ---------------------------------------------------------------------------
// Clinic prices: what confirms (decision A)
// ---------------------------------------------------------------------------

test('NEW-1: an amount with a unit-like noun ("$450 USD per Crown") does not name the item', () => {
  const emax = cp('$450 USD per Crown', usd('eMax Porcelain Crown (per crown)', 450, { display: '$450/crown', unit: 'crown' }));
  const p = page('Zirconia Crown | $450 USD per Crown\neMax Porcelain Crown | $500 USD per Crown');
  const v = verdict(emax, p);
  assert.equal(v.quote, 'amount-only');
  assert.notEqual(v.verdict, 'confirmed');
  // the same for a per-word in the display, and for "to continue"
  assert.equal(ver.quoteIdentifies(cp('$95 per Veneer', usd('Porcelain Veneer', 95, { display: '$95/veneer' }))), false);
});

test('audit-clinic-prices-1, matcher-attack-4: an amount-only quote confirms only through the item\'s own line', () => {
  const r = usd('eMax Porcelain Crown (per crown)', 450, { display: '$450/crown' });
  // the amount on another item's line: never confirmed
  assert.notEqual(verdict(cp('$450 USD per Crown', r), page('Zirconia Crown | $450 USD per Crown\nVeneer | $300')).verdict, 'confirmed');
  // on the item's own line: confirmed:item-line, and queued for a quote upgrade
  const v = verdict(cp('$450 USD per Crown', r), page('Zirconia Crown | $400\neMax Porcelain Crown | $450 USD per Crown'));
  assert.deepEqual([v.verdict, v.match], ['confirmed', 'item-line']);
});

test('CA1-1: "first", "one time", "continue" or "member" never name an item', () => {
  const r = usd('Weight Loss Quick Start', 95, { display: '$95 to start/continue' });
  assert.equal(ver.quoteIdentifies(cp('$95 to continue', r)), false);
  const v = verdict(cp('$95 to continue', r), page('Weight Loss Quick Start\n$ 85 to Start\nThen $95 to continue monthly'));
  assert.notEqual(v.verdict, 'confirmed');
  // the $95 is not on the item's card, so the card's new price is a line to read (decision O)
  assert.deepEqual([v.verdict, v.candidate?.amounts], ['changed-candidate', [85]]);
  // nor do the kind-of-price words "Introductory Price" or "Holiday Price"
  assert.equal(ver.quoteIdentifies(cp('Introductory Price -$300', usd('VI Peel Precision Plus - Introductory Price', 300))), false);
});

test('CA1-7: "All-on-4", "All on 6" and "B-12" are one word each', () => {
  assert.ok(txt.termList('All-on-4 | $25,000').includes('allon4'));
  assert.ok(txt.termList('All on 6 dental implants').includes('allon6'));
  assert.ok(txt.termList('B-12 shot').includes('b12'));
  const r = usd('All-on-4 (per arch)', 8500, { high: 13900, display: '$8,500-$13,900' });
  const v = verdict(cp('All-on-4 | $25,000-$50,000 | $8,500-$13,900', r), page('Procedure | US | Mexico\nAll-on-4 | $25,000-$50,000 | $8,500-$13,900\nAll-on-6 | $30,000-$55,000 | $9,500-$14,500'));
  assert.deepEqual([v.quote, v.verdict, v.match], ['item', 'confirmed', 'exact']);
});

test('CA1-8: a card whose name sits on a line of its own, or in a sentence over a bare price, ties the price to the item', () => {
  // name / "Starting at" / price
  const lean = verdict(cp('$65+', usd('Weight Loss', 65, { display: '$65+' })), page('Weight Loss\nStarting at\n$65+\nSemaglutide\n$250'));
  assert.deepEqual([lean.verdict, lean.match], ['confirmed', 'item-line']);
  // a sentence naming the item, then a line that is only the price
  const bio = verdict(cp('$384.95', usd('Advanced Baseline Biomarkers panel', 384.95)), page('Panels\nThis is our Advanced Baseline Biomarkers panel, which measures over fifty markers of health and longevity.\n$384.95\nBasic panel\n$99'));
  assert.deepEqual([bio.verdict, bio.match], ['confirmed', 'item-line']);
});

test('CA1-5, NEW-4: a price page that redirected to the site\'s home page is page-moved, never confirmed', () => {
  const r = usd('Botox Membership', 45, { display: '$45/mo' });
  const moved = { class: 'moved', url: 'https://medspa.example/valley-ranch-tx', finalUrl: 'https://medspa.example/' };
  const v = verdict({ ...cp('Botox Membership $45/mo', r), url: moved.url }, page('Botox Membership $45/mo'), moved);
  assert.deepEqual([v.verdict, v.reason, v.finalUrl], ['page-moved', 'moved-to-home', 'https://medspa.example/']);
  // and a guide number's candidate page that did the same is not read
  const g = gnum('$45', { sources: [{ url: moved.url, role: 'primary' }] });
  const c = ver.candidateCheck(g, g.sources[0], moved, page('Botox Membership $45/mo'));
  assert.deepEqual([c.read, c.found, c.reason], [false, false, 'moved-to-home']);
});

// ---------------------------------------------------------------------------
// Clinic prices: what is a change (decision C)
// ---------------------------------------------------------------------------

test('NEW-2, CA1-4: no candidate from another quantity\'s or another service\'s line', () => {
  // "Cheek Filler $1399" is the two-syringe headline; a count of 1 is a count
  const cheek = verdict(cp('1Syringe $699.', usd('Cheek Filler (1 syringe)', 699)), page('Cheek Filler $1399\n1Syringe $650. 2 Syringes $1299.00\n$650+'));
  assert.ok(!(cheek.verdict === 'changed-candidate' && cheek.candidate.amounts.includes(1399)), JSON.stringify(cheek));
  assert.deepEqual(txt.termList('1 syringe').length >= 1, true);
  // another service whose name holds the row's name
  for (const [label, n, line] of [['Lip Filler', 299, 'Lip Filler Dissolve $175'], ['HydraFacial', 199, 'HydraFacial Deluxe $299']]) {
    const v = verdict(cp(`${label} $${n}`, usd(label, n)), page(`${line}\nBotox $12/unit`));
    assert.notEqual(v.verdict, 'changed-candidate', label);
  }
});

test('audit-clinic-prices-3, matcher-attack-6: only an exact same-item line proposes a new price; a weaker one asks for a reading', () => {
  const r = usd('Lip Filler', 299);
  const v = verdict(cp('Lip Filler $299', r), page('Lip Filler Dissolve $175\nBotox $12/unit'));
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'item-line-differs']);
  const exact = verdict(cp('Lip Filler $299', r), page('Lip Filler | $325\nBotox $12/unit'));
  assert.deepEqual([exact.verdict, exact.candidate.amounts], ['changed-candidate', [325]]);
});

test('CA1-2: a card\'s price line and its unit line belong together; a weekly price is not a monthly one', () => {
  const r = usd('Semaglutide', 160, { display: '$160 first month', unit: 'month' });
  const v = verdict(cp('$160 first month', r), page('Semaglutide\n$40.00\nPer Week\nTirzepatide\n$60.00\nPer Week'));
  assert.notEqual(v.verdict, 'changed-candidate');
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'different-unit']);
});

test('CA1-3: a stored quote still on the page beside the item is to read, not a change', () => {
  const r = usd('Annual membership', 365, { display: '$365/yr' });
  // decision O: an amount-only quote on a line that is not the item's does not hold the
  // item's new price back; the candidate is a line to read, never a price to apply
  const w = verdict(cp('Charged annually at $365', r), page('Annual membership | $29/mo\nCharged annually at $365'));
  assert.deepEqual([w.verdict, w.candidate?.amounts], ['changed-candidate', [29]]);
});

test('CA1-6: an abbreviated table row is a row, and curator words in a label do not hide a same-item line', () => {
  const t = verdict(cp('Titanium Implant $850', usd('Titanium Implant', 850)), page('Std. Titanium Implant | $950 | $2,500 | 62%'));
  assert.notEqual(t.verdict, 'number-gone');
  const skin = verdict(cp('$399', usd('Microneedling (SkinPen, current price)', 399)), page('Microneedling | SkinPen® | $350.00\nFacial | $99'));
  assert.deepEqual([skin.verdict, skin.candidate?.amounts], ['changed-candidate', [350]]);
  const bypass = verdict(cp('$5,500', usd('Gastric Bypass in Tijuana all-inclusive', 5500)), page('Gastric Bypass From $6,299\nGastric Sleeve From $4,299'));
  assert.notEqual(bypass.verdict, 'number-gone');
});

test('audit-clinic-prices-5, matcher-attack-7: the words of a stored quote still on the page, at a new price, propose it', () => {
  const r = usd('Comprehensive Health Test', 169, { display: '$169/panel' });
  const p = page('Lab tests\nStart feeling your best with a comprehensive health blood test.\n$189\nOther test\n$99');
  const v = verdict(cp('Start feeling your best with a comprehensive health blood test. $169', r), p);
  assert.deepEqual([v.verdict, v.candidate?.amounts], ['changed-candidate', [189]]);
});

test('audit-clinic-prices-6: a page that says it lists no price keeps number-gone, with that line', () => {
  const p = page('Testosterone therapy\nThere is no list price for testosterone therapy: it is quoted at your consultation.');
  const items = [{ fact: cp('$199', usd('TRT Monthly', 199, { display: 'from $199/mo' })) }].map((i) => ({ ...i, v: verdict(i.fact, p) }));
  ver.settlePage(items, p);
  assert.deepEqual([items[0].v.verdict, items[0].v.reason], ['number-gone', 'page-states-no-price']);
  assert.match(items[0].v.nowReads, /no list price/);
});

test('B: a range with the currency after it keeps both ends', () => {
  const [a] = txt.extractAmounts('1,500-2,000 USD');
  assert.deepEqual([a.currency, a.value, a.rangeEnd], ['USD', 1500, 2000]);
  const [k] = txt.extractAmounts('3,000,000-5,000,000원');
  assert.deepEqual([k.value, k.rangeEnd], [3000000, 5000000]);
});

// ---------------------------------------------------------------------------
// Text layers
// ---------------------------------------------------------------------------

test('GA1-3: a React streaming container (<div hidden id="S:0">) is the visible page', () => {
  const p = html('<p>Skip to main content</p><div hidden id="S:0"><h2>WeightWatchers Med+</h2><p>Med+ $74 a month</p></div>');
  assert.ok(p.lines.some((L) => L.amounts.some((a) => a.value === 74)));
  assert.equal(ver.verdictFor(gnum('$74', { context: 'WeightWatchers Med+ costs $74 a month.' }), OK, p).verdict, 'value-found');
  // a hidden element that is not one stays hidden
  const h = html('<div hidden><p>Med+ $74 a month</p></div><p>Plans $10</p>');
  assert.ok(!h.lines.some((L) => L.amounts.some((a) => a.value === 74)));
});

test('NEW-5, audit-guide-facts-7: a long image alt text is kept whole, in the data layer', () => {
  const alt = `${'Gangnam skin clinic promotion: toning, laser, filler and many more treatments at a special price this month only. '.repeat(3)}Lifting Package ₩1,890,000`;
  const p = html(`<img alt="${alt}" src="a.jpg"><p>Promotions</p><p>Facial $10</p>`);
  const v = ver.verdictFor(gnum('₩1,890,000', { currency: 'KRW' }), OK, p);
  assert.deepEqual([v.verdict, v.match], ['number-present', 'structured-data']);
});

// ---------------------------------------------------------------------------
// Guide numbers (decisions D and E)
// ---------------------------------------------------------------------------

test('NEW-6: a guide number found only in a page\'s embedded data is number-present, never support', () => {
  const ld = '<script type="application/ld+json">{"@type":"Offer","price":"59.95","priceCurrency":"USD"}</script>';
  const p = html(`${ld}<h1>DEXA in New York</h1><p>Book a scan, $109.95</p>`);
  const g = gnum('$59.95', { context: 'BodySpec charges $59.95 per scan.' });
  const v = ver.verdictFor(g, OK, p);
  assert.deepEqual([v.verdict, v.match], ['number-present', 'structured-data']);
  assert.ok(!ver.SUPPORTED.has(v.verdict));
  // state does not count it as confirmed; the report counts it apart
  const db = st.openState(':memory:');
  st.saveFact(db, { id: 'g1', kind: 'guide-number', url: g.url }, v, 5);
  assert.equal(st.allFacts(db)[0].last_confirmed, null);
  const r = rep.buildReport({ runId: 'r', mode: 'offline', started: 0, finished: 1, checked: [{ fact: { ...g, id: 'g1', entity: 'dexa', family: 'guides-dexa' }, v }], sources: [], stateFacts: [], changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  assert.deepEqual(r.numbersToCheckByGuide[0], { slug: 'dexa', found: 0, onlyInData: 1, notFound: 0, noVerdict: 0 });
});

test('GA1-1: support comes from the number\'s own links, beside a word of its sentence', () => {
  const ctx = 'Screening, 2D $172-$262 in Loganville, Georgia; $187-$358 across Florida listings.';
  const f = gnum('$172', { context: ctx, sources: [{ url: 'https://md.example/georgia', role: 'primary' }, { url: 'https://md.example/florida', role: 'alternative' }] });
  // the Georgia page was read and moved on; Florida's page shows $172 as a saving
  const pages = { 'https://md.example/georgia': page('2D mammogram screening in Loganville, Georgia\n$175 to $275'), 'https://md.example/florida': page('2D mammogram screening, Florida\nRegional Average 217 Save $172') };
  assert.deepEqual(combine(f, pages), { verdict: 'no-verdict', reason: 'only-on-alternative', via: 'https://md.example/florida' });
  // the exact amount on the primary page, far from any word of the sentence: not support
  const far = gnum('$49', { context: 'Quest charges $49 for a CMP.' });
  const q = page('Thyroid TSH Function Test\nMeasure the level of TSH in your blood.\nAge eligibility: 10-100\n$49.00\nSpend $300+, Save 20%');
  assert.deepEqual(ver.verdictFor(far, OK, q), { verdict: 'no-verdict', reason: 'amount-out-of-context', via: 'https://guide.example/src' });
  // beside a word of the sentence it is
  assert.equal(ver.verdictFor(far, OK, page('Comprehensive Metabolic Panel (CMP)\n$49.00')).verdict, 'value-found');
});

test('GA1-4: a guide number\'s page with no amount in its text or data was not read for prices', () => {
  const f = gnum('$214.95', { context: 'BodySpec sells a three-scan package at $214.95.' });
  const v = ver.verdictFor(f, OK, page('Choose your city to see packages.\nBook now'));
  assert.deepEqual([v.verdict, v.reason], ['no-verdict', 'prices-not-in-html']);
});

test('GA1-5: a blurb that credits another publisher, or a page the guide does not link, is not checked against the card\'s site', () => {
  const src = `
    const CARDS = [
      { name: 'Solis', blurb: 'Solis asks you to call for the cost. MDsave lists one Solis center at $254 to $296 for a 3D screening.', siteUrl: 'https://www.solismammo.com/services/screening-mammogram' },
      { name: 'Twentyeight', blurb: 'Pills from $16 a pack. Its NuvaRing page shows a separate $26.', siteUrl: 'https://www.twentyeighthealth.com/birth-control' },
    ];
    export default function P() { return (<div><p>See <a href="https://www.mdsave.com/procedures/3d-mammogram">MDsave</a>.</p></div>); }`;
  const nums = exp.guideFactsFromSource('mammogram-cost', 'x/page.tsx', src).filter((f) => f.kind === 'guide-number');
  const by = (v) => nums.find((f) => f.value === v);
  assert.equal(by('$296').sources.find((s) => s.role === 'primary').url, 'https://www.mdsave.com/procedures/3d-mammogram');
  assert.equal(by('$26').unpaired, true);
  assert.ok(by('$26').sources.every((s) => s.role === 'alternative'));
  // an unpaired number its card's page does not carry: no verdict, not a number to check
  const f = gnum('$26', { context: 'Its NuvaRing page shows a separate $26.', sources: by('$26').sources, unpaired: true });
  assert.deepEqual(combine(f, { 'https://www.twentyeighthealth.com/birth-control': page('Birth control pills from $16 a pack') }), { verdict: 'no-verdict', reason: 'source-not-linked' });
});

test('audit-guide-facts-1: in a table row, the number\'s clause picks its links by their words', () => {
  const src = `export default function P() { return (<table><tbody><tr>
    <td>Screening, 2D</td><td>$172-$262 in Loganville, Georgia; $187-$358 across Florida listings</td>
    <td><a href="https://www.mdsave.com/procedures/2d-mammogram/georgia/loganville">MDsave GA</a>, <a href="https://www.mdsave.com/procedures/2d-mammogram/florida">MDsave FL</a></td>
  </tr></tbody></table>); }`;
  const nums = exp.guideFactsFromSource('mammogram-cost', 'x/page.tsx', src).filter((f) => f.kind === 'guide-number');
  const prim = (v) => nums.find((f) => f.value === v).sources.filter((s) => s.role === 'primary').map((s) => new URL(s.url).pathname.split('/').at(-1));
  assert.deepEqual(prim('$172'), ['loganville']);
  assert.deepEqual(prim('$358'), ['florida']);
});

// ---------------------------------------------------------------------------
// Links (decision F)
// ---------------------------------------------------------------------------

test('GA1-2: a link that redirects to another site is moved-off-site, not alive', () => {
  const link = { kind: 'guide-link', url: 'https://www.memorialistanbul.com/about/jci-accreditation' };
  const v = ver.verdictFor(link, { url: link.url, class: 'moved', finalUrl: 'https://www.dbishopendo.com/blog' }, null);
  assert.deepEqual([v.verdict, v.finalUrl], ['moved-off-site', 'https://www.dbishopendo.com/blog']);
  assert.ok(!ver.SUPPORTED.has(v.verdict));
  // a resolver, or a move within the same site, is expected
  assert.equal(ver.verdictFor({ kind: 'guide-link', url: 'https://doi.org/10.1/x' }, { url: 'https://doi.org/10.1/x', class: 'moved', finalUrl: 'https://journal.example/a' }, null).verdict, 'alive');
  assert.equal(ver.verdictFor({ kind: 'guide-link', url: 'https://www.nhs.uk/a' }, { url: 'https://www.nhs.uk/a', class: 'moved', finalUrl: 'https://digital.nhs.uk/a' }, null).verdict, 'alive');
  const r = rep.buildReport({ runId: 'r', mode: 'full', started: 0, finished: 1, checked: [{ fact: { ...link, entity: 'g', family: 'f' }, v }], sources: [], stateFacts: [], changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  assert.equal(r.movedOffSite.length, 1);
});

// ---------------------------------------------------------------------------
// Network (decision G)
// ---------------------------------------------------------------------------

const NET_GUARD = path.join(tmp(), 'net-guard.mjs');
fs.writeFileSync(NET_GUARD, `import dns from 'node:dns';
const eai = (what) => Object.assign(new Error('getaddrinfo EAI_AGAIN ' + what), { code: 'EAI_AGAIN' });
globalThis.fetch = async (url) => {
  if (process.env.TEST_CANARIES_UP && String(url).startsWith('https://canary.test/')) return new Response('ok');
  throw Object.assign(new TypeError('fetch failed'), { cause: eai(String(url)) });
};
dns.promises.lookup = async (h) => { throw eai(h); };
`);

test('NEW-3, fetch-and-run-logic-1: a run too small for the watch window, or one the network leaves part way, changes nothing', () => {
  // the watch: a small run judged at the end; a streak of connection failures on several hosts
  const w = new fet.NetWatch();
  for (let i = 0; i < 5; i++) assert.equal(w.record({ class: 'network-error' }, `h${i}.example`), null);
  assert.match(w.finish(), /5 of the 5 addresses/);
  const one = new fet.NetWatch();
  for (let i = 0; i < 15; i++) one.record(i < 5 ? { class: 'timeout' } : { class: 'ok' }, i < 5 ? 'slow.example' : `h${i}.example`);
  assert.equal(one.finish(), null, 'one slow host is not an outage');
  const s = new fet.NetWatch();
  let why = null;
  for (let i = 0; i < 30 && !why; i++) why = s.record(i < 15 ? { class: 'ok' } : { class: 'network-error' }, `h${i}.example`);
  assert.match(why, /the last 10 addresses, on 10 hosts, all failed to connect/);
  // the CLI: --limit 5, canaries up, every address failing: exit 3, nothing recorded
  const dir = tmp();
  const state = path.join(dir, 'freshness.sqlite');
  const db = st.openState(state);
  st.saveFact(db, { id: 'kept', kind: 'guide-link', url: 'https://a.example/x' }, { verdict: 'alive', reason: 'ok' }, 1);
  db.close();
  const env = { ...process.env, VS_FRESHNESS_STATE: state, VS_FRESHNESS_CACHE: path.join(dir, 'snapshots'), VS_FRESHNESS_CANARIES: 'https://canary.test/a,https://canary.test/b', TEST_CANARIES_UP: '1' };
  const r = spawnSync(process.execPath, ['--import', NET_GUARD, path.join(ROOT, 'scripts/freshness/freshness.mjs'), 'run', '--limit', '5', '--retry-delay', '1', '--host-delay', '0', '--timeout', '2000'], { encoding: 'utf8', env, timeout: 120000 });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /aborted: .*network-class error/);
  const after = st.openState(state);
  assert.equal(after.prepare('SELECT count(*) n FROM sources').get().n, 0);
  assert.deepEqual(st.allFacts(after).map((x) => [x.id, x.last_verdict]), [['kept', 'alive']]);
  assert.equal(after.prepare("SELECT status FROM runs").get().status, 'failed');
});
