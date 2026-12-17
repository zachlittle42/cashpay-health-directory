// Every currency amount typed in a guide is a guide-number fact (scripts/freshness). The
// amounts of a unit with no outside link are checked on the guide's other links (role
// guide), with a stricter word rule, without fetching anything more. No network.
// Run: npm run test:freshness
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as txt from '../scripts/freshness/lib/text.mjs';
import * as ver from '../scripts/freshness/lib/verify.mjs';
import * as exp from '../scripts/freshness/lib/export.mjs';
import * as rep from '../scripts/freshness/lib/report.mjs';
import * as st from '../scripts/freshness/lib/state.mjs';
import * as due from '../scripts/freshness/lib/due.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-ga-'));
const OK = { class: 'ok' };
const page = (s) => txt.preparePage(s);
const nums = (facts) => facts.filter((f) => f.kind === 'guide-number');
const check = (f, pages) => f.sources.map((s) => ver.candidateCheck(f, s, pages[s.url]?.fetched || OK, pages[s.url]?.page ?? pages[s.url] ?? null));

const LINKED = `<p>Green Imaging lists a diagnostic mammogram at $200 on <a href="https://green.example/mammo">its price page</a>; MDsave shows $256-$385 on <a href="https://mdsave.example/md">MDsave</a>.</p>`;
const guide = (extra = '') => `export const metadata = { title: 'Mammogram cost', description: 'From $99 to $400 in 2026.' };
const jsonLd = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{ name: 'How much?', text: 'About $250.' }] };
export default function P() { return (<div>
  ${LINKED}
  ${extra}
</div>); }`;
const UNLINKED = `<p>A screening mammogram at Solis Mammography costs about $250 without insurance.</p>
  <table><tbody><tr><td>3D mammogram</td><td>$325</td></tr></tbody></table>`;

test('GA-1: every amount of the visible text is a fact; the facts of linked units keep their ids and candidates', () => {
  const before = exp.guideFactsFromSource('mammogram-cost', 'x/page.tsx', guide());
  const after = exp.guideFactsFromSource('mammogram-cost', 'x/page.tsx', guide(UNLINKED));
  // the linked unit's numbers: the same objects, the same order, whatever text is added beside them
  const linked = nums(after).filter((f) => !exp.guideRoleOnly(f));
  assert.deepEqual(linked, nums(before));
  assert.deepEqual(linked.map((f) => f.value), ['$200', '$256', '$385']);
  // the amounts of the unit with no link: one fact each, every link of the guide as role guide
  const added = nums(after).filter(exp.guideRoleOnly);
  assert.deepEqual(added.map((f) => f.value), ['$325', '$250']);
  for (const f of added) {
    assert.deepEqual(f.sources, [{ url: 'https://green.example/mammo', role: 'guide' }, { url: 'https://mdsave.example/md', role: 'guide' }]);
    assert.equal(f.url, 'https://green.example/mammo');
    assert.match(f.id, /^f_[0-9a-f]{12}$/);
  }
  assert.equal(added[1].context, 'A screening mammogram at Solis Mammography costs about $250 without insurance.');
  // metadata and JSON-LD amounts are not exported ($99, $400, the FAQ's $250)
  assert.ok(!nums(after).some((f) => ['$99', '$400'].includes(f.value)));
  assert.equal(nums(after).filter((f) => f.value === '$250').length, 1);
  // stable
  assert.deepEqual(exp.guideFactsFromSource('mammogram-cost', 'x/page.tsx', guide(UNLINKED)).map((f) => f.id), after.map((f) => f.id));
});

test('GA-2: role guide spans every file of the guide; a guide with no outside link gives its amounts no candidate', () => {
  const root = tmp();
  const dir = (slug) => { const d = path.join(root, 'src/app/guides', slug); fs.mkdirSync(d, { recursive: true }); return d; };
  fs.writeFileSync(path.join(dir('mammogram-cost'), 'page.tsx'), guide(UNLINKED));
  fs.writeFileSync(path.join(dir('mammogram-cost'), 'Table.tsx'), `export function T() { return <p>Breast MRI runs $1,200 at <a href="https://mri.example/x">MRI Center</a>. A follow-up ultrasound is $180.</p>; }`);
  fs.writeFileSync(path.join(dir('no-links-cost'), 'page.tsx'), `export default function P() { return <p>A visit is $120.</p>; }`);
  const facts = exp.guideFacts(root);
  // (files in name order: Table.tsx before page.tsx)
  const want = ['https://mri.example/x', 'https://green.example/mammo', 'https://mdsave.example/md'].map((url) => ({ url, role: 'guide' }));
  // ($180 sits in a linked paragraph: its own links, as before)
  const mammo = nums(facts).filter((f) => f.entity === 'mammogram-cost' && exp.guideRoleOnly(f));
  assert.deepEqual(mammo.map((f) => f.value).sort(), ['$250', '$325']);
  for (const f of mammo) assert.deepEqual(f.sources, want);
  const none = nums(facts).filter((f) => f.entity === 'no-links-cost');
  assert.deepEqual(none.map((f) => [f.value, f.sources, f.url]), [['$120', [], '']]);
  assert.deepEqual(ver.combineCandidates(none[0], []), { verdict: 'no-verdict', reason: 'guide-links-no-page' });
});

test('GA-3: on a guide-role page the amount needs a meaningful word of its clause in the window', () => {
  const f = nums(exp.guideFactsFromSource('mammogram-cost', 'x/page.tsx', guide(UNLINKED))).find((x) => x.value === '$250');
  const G = 'https://green.example/mammo', M = 'https://mdsave.example/md';
  // the amount beside "Solis" (four lines above): value found, on that page, with that word
  const solis = page('Solis Mammography\nScreening\nNear you\nBook online\n$250 self-pay');
  const v = ver.combineCandidates(f, check(f, { [G]: page('Our prices\n$90'), [M]: solis }));
  assert.deepEqual(v, { verdict: 'value-found', match: 'guide', via: M, word: 'soli' });
  // five lines above is outside the window
  const far = page('Solis Mammography\nx\ny\nz\nw\n$250 self-pay');
  assert.equal(ver.combineCandidates(f, check(f, { [G]: page('$90'), [M]: far })).verdict, 'number-present');
  // only generic and price words beside it (cost, price, per, month, from, insurance, without): number only
  const generic = page('Cost per month from $250 without insurance, price list');
  assert.deepEqual(ver.combineCandidates(f, check(f, { [G]: generic, [M]: page('$90') })), { verdict: 'number-present', match: 'guide', via: G });
  // the amount on no page that was read: not-found, saying how many pages were read
  assert.deepEqual(ver.combineCandidates(f, check(f, { [G]: page('$90'), [M]: { fetched: { class: 'blocked' }, page: null } })), { verdict: 'not-found', pagesRead: 1, pagesUnread: 1 });
  // no page could be read (blocked, or no amount at all in its HTML): no verdict, told apart from no link
  assert.deepEqual(ver.combineCandidates(f, check(f, { [G]: page('no prices here'), [M]: { fetched: { class: 'blocked' }, page: null } })), { verdict: 'no-verdict', reason: 'no-linked-page-readable' });
  // only in a page's embedded data: number-present, structured data, never support
  const data = page(txt.htmlToText('<html><body><p>Hello $90</p><script type="application/ld+json">{"@type":"Offer","price":"250","priceCurrency":"USD"}</script></body></html>'));
  assert.deepEqual(ver.combineCandidates(f, check(f, { [G]: data, [M]: page('$90') })), { verdict: 'number-present', match: 'structured-data', role: 'guide', via: G });
  // the word list: stop words, price, unit and generic words never count
  assert.deepEqual(ver.guideWords('The cost per month, from $250: price, fees, a scan visit, Solis 3D mammograms in Dallas'), ['soli', 'mammogram', 'dalla']);
});

test('GA-3b: primary and alternative candidates keep their rules (a primary page with the amount beside "per month")', () => {
  const f = { kind: 'guide-number', value: '$250', amounts: [[250]], currency: 'USD', near: 'about $250 per month', context: 'about $250 per month', sources: [{ url: 'https://a.example/', role: 'primary' }] };
  assert.deepEqual(ver.combineCandidates(f, check(f, { 'https://a.example/': page('$250 per month') })), { verdict: 'value-found', match: 'primary', via: 'https://a.example/' });
  // the same page as a guide-role page: only a unit word beside it, so number only
  const g = { ...f, sources: [{ url: 'https://a.example/', role: 'guide' }] };
  assert.deepEqual(ver.combineCandidates(g, check(g, { 'https://a.example/': page('$250 per month') })), { verdict: 'number-present', match: 'guide', via: 'https://a.example/' });
});

test('GA-4: the addresses a run fetches and their tiers are those of the export without role guide (real export)', () => {
  const all = exp.exportAll(ROOT);
  const guideOnly = all.filter(exp.guideRoleOnly);
  assert.ok(guideOnly.length > 5000, 'most typed amounts have only guide-role candidates');
  const old = all.filter((f) => !exp.guideRoleOnly(f));
  // the rule before role guide: every candidate of a guide number, else the fact's address
  const oldUrls = (facts) => new Set(facts.flatMap((f) => (f.kind === 'guide-number' ? f.sources.map((s) => s.url) : [f.url])));
  const same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());
  same(new Set(due.groupForFetch(all).keys()), oldUrls(old));
  const gn = (facts) => facts.filter((f) => f.kind === 'guide-number');
  same(new Set(due.groupForFetch(gn(all)).keys()), oldUrls(gn(old)));
  // every guide-role page is a guide-link of the same guide, so it is fetched as that link
  const links = new Set(all.filter((f) => f.kind === 'guide-link').map((f) => `${f.entity}|${f.url}`));
  assert.ok(guideOnly.every((f) => f.sources.every((s) => links.has(`${f.entity}|${s.url}`))));
  // price facts per address (weekly against monthly) do not change
  const priceCount = (m) => new Map([...m].map(([u, fl]) => [u, fl.filter((f) => due.PRICE_KINDS.has(f.kind)).length]));
  const oldGroup = new Map();
  for (const f of old) for (const u of new Set(f.kind === 'guide-number' ? f.sources.map((s) => s.url) : [f.url])) { if (!oldGroup.has(u)) oldGroup.set(u, []); oldGroup.get(u).push(f); }
  assert.deepEqual(priceCount(due.groupForFetch(all)), priceCount(oldGroup));
});

test('GA-4b: a page that is a candidate only in the guide role keeps its tier, even when the number goes missing', () => {
  const now = 100 * due.DAY;
  const link = { id: 'l1', kind: 'guide-link', url: 'https://ref.example/a' };
  const num = { id: 'n1', kind: 'guide-number', url: 'https://ref.example/a', sources: [{ url: 'https://ref.example/a', role: 'guide' }] };
  assert.deepEqual(due.fetchUrls(num), []);
  const byUrl = due.groupForFetch([link, num]);
  assert.deepEqual([...byUrl.keys()], ['https://ref.example/a']);
  const priceFacts = byUrl.get('https://ref.example/a').filter((f) => due.PRICE_KINDS.has(f.kind)).length;
  assert.equal(priceFacts, 0);
  // the number went missing yesterday: its page stays monthly, not daily
  const rows = [{ id: 'n1', url: 'https://ref.example/a', first_seen_missing: now - due.DAY }];
  const missing = due.recentMissingByUrl(rows, new Set(['n1']));
  const src = { lastFetch: now - 2 * due.DAY, lastStatus: 'ok' };
  assert.equal(due.tierOf(src, { priceFacts, recentMissing: missing.get(src.url) ?? null }, now), 'monthly');
  assert.equal(due.isDue(src, { priceFacts, recentMissing: missing.get('https://ref.example/a') ?? null }, now), false);
  // a number of the page's own unit still makes it daily, as before
  assert.equal(due.recentMissingByUrl(rows).get('https://ref.example/a'), now - due.DAY);
});

test('GA-5: the state block counts where values were found, the two no-source reasons, and numbers that went missing', () => {
  const db = st.openState(':memory:');
  const D = Date.UTC(2026, 11, 10);
  const g = (id, over = {}) => ({ id, kind: 'guide-number', entity: 'mammogram-cost', url: 'https://a.example/', value: '$250', context: `Clause ${id}.`, sources: [], ...over });
  st.saveFact(db, g('p'), { verdict: 'value-found', match: 'primary' }, D);
  st.saveFact(db, g('a'), { verdict: 'value-found', match: 'alternative' }, D);
  st.saveFact(db, g('g1'), { verdict: 'value-found', match: 'guide' }, D);
  st.saveFact(db, g('g2'), { verdict: 'value-found', match: 'guide' }, D);
  st.saveFact(db, g('n'), { verdict: 'no-verdict', reason: 'guide-links-no-page' }, D);
  st.saveFact(db, g('u'), { verdict: 'no-verdict', reason: 'no-linked-page-readable' }, D);
  // found on the 10th, missing on the 12th, still missing on the 14th: since the 12th
  st.saveFact(db, g('g2'), { verdict: 'not-found' }, D + 2 * 86400000);
  st.saveFact(db, g('g2'), { verdict: 'not-found' }, D + 4 * 86400000);
  // never found: not "went missing"
  st.saveFact(db, g('x'), { verdict: 'not-found' }, D + 4 * 86400000);
  const s = rep.stateBlock(st.allFacts(db), [], D + 5 * 86400000).otherFacts['guide-number'];
  assert.equal(s.rows, 7);
  assert.deepEqual(s.byVerdict, { 'value-found': 3, 'no-verdict': 2, 'not-found': 2 });
  assert.deepEqual(s.foundOn, { primary: 1, alternative: 1, guide: 1 });
  assert.deepEqual(s.noSource, { guideLinksNoPage: 1, noLinkedPageReadable: 1 });
  assert.deepEqual(s.wentMissing, { count: 1, examples: [{ guide: 'mammogram-cost', amount: '$250', clause: 'Clause g2.', since: '2026-12-12' }] });
  // at most 50 examples, the most recent first
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `m${i}`, kind: 'guide-number', entity: 'e', last_verdict: 'not-found', last_confirmed: 1, first_seen_missing: D + i * 1000, fact_json: JSON.stringify({ value: `$${i}`, context: 'c' }) }));
  const w = rep.guideNumberState(many).wentMissing;
  assert.equal(w.count, 60);
  assert.equal(w.examples.length, rep.WENT_MISSING_MAX);
  assert.equal(w.examples[0].amount, '$59');
  // the digest says the same in one paragraph, and stays within 30 lines
  const report = rep.buildReport({ runId: 'r', mode: 'offline', started: 0, finished: D + 5 * 86400000, checked: [], sources: [], stateFacts: st.allFacts(db), changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  const md = rep.digest(report);
  assert.match(md, /\*\*Guide amounts \(state\):\*\* 7 amounts typed in the guides: value found 3 \(on a link of its own sentence 1, of its paragraph 1, on another link of the guide 1\); number only 0; on none of its pages 2; no verdict 2, of them 1 in guides that link no outside page and 1 whose linked pages could not be read\. Went missing since an earlier run: 1 \(mammogram-cost \$250 \(since 2026-12-12\)\)\./);
  assert.ok(md.trim().split('\n').length <= 30);
  // what exists in the report keeps its name
  for (const k of ['facts', 'sources', 'network', 'priceFingerprint', 'failingLinks', 'deadLinks', 'blockingDomains', 'numbersToCheck', 'numbersToCheckByGuide', 'state']) assert.ok(k in report, k);
  assert.ok('byVerdict' in report.state.otherFacts['guide-number'] && 'rows' in report.state.otherFacts['guide-number']);
});

test('GA-5b: the run report counts a number alone on a guide-role page apart from one only in embedded data', () => {
  const f = { id: 'n', kind: 'guide-number', entity: 'g', family: 'guides-other', value: '$5', context: 'c', sources: [] };
  const checked = [{ fact: f, v: { verdict: 'number-present', match: 'guide' } }, { fact: { ...f, id: 'm' }, v: { verdict: 'number-present', match: 'structured-data' } }];
  const r = rep.buildReport({ runId: 'r', mode: 'offline', started: 0, finished: 1, checked, sources: [], stateFacts: [], changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  assert.deepEqual(r.numbersToCheckByGuide[0], { slug: 'g', found: 0, onlyInData: 1, notFound: 0, noVerdict: 0, numberOnly: 1 });
});
