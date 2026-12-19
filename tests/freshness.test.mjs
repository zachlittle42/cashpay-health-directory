// Pure parts of the data-freshness verifier (scripts/freshness). No network.
// Run: npm run test:freshness
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  htmlToText, norm, preparePage, wordsOnPage, extractAmounts, parseNumCandidates,
  priceFingerprint, looksScriptRendered, fragments, wordsMatch,
} from '../scripts/freshness/lib/text.mjs';
import { parseRobots, groupFor, isAllowed } from '../scripts/freshness/lib/robots.mjs';
import { tierOf, isDue, neverCheckedUrls, DAY } from '../scripts/freshness/lib/due.mjs';
import { verdictFor, settlePage } from '../scripts/freshness/lib/verify.mjs';
import { materiallyMoved } from '../scripts/freshness/lib/fetcher.mjs';
import { guideFactsFromSource, guideFamily } from '../scripts/freshness/lib/export.mjs';
// namespaces, so a test of something not yet exported fails alone
import * as txt from '../scripts/freshness/lib/text.mjs';
import * as exp from '../scripts/freshness/lib/export.mjs';
import * as ver from '../scripts/freshness/lib/verify.mjs';
import * as rep from '../scripts/freshness/lib/report.mjs';
import * as st from '../scripts/freshness/lib/state.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-test-'));

test('htmlToText drops scripts and styles, joins inline tags, breaks blocks and cells', () => {
  const html = '<html><head><title>T</title><style>.a{}</style></head><body><script>var p="$1"</script>' +
    '<p>Scan <b>$</b>99&nbsp;each</p><table><tr><td>DEXA</td><td>$85</td></tr></table></body></html>';
  const t = htmlToText(html);
  assert.ok(!t.includes('var p'));
  assert.ok(t.includes('Scan $99 each'));
  assert.ok(t.includes('DEXA | $85'));
});

test('norm follows extract_prices._norm and also drops table pipes', () => {
  assert.equal(norm('**$110**'), '$110');
  assert.equal(norm('$75–$129  per Injection'), '$75-$129 per injection');
  assert.equal(norm('Duodenal Switch | From $7,200'), 'duodenal switch from $7,200');
  assert.equal(norm('$ 99'), '$99');
});

test('wordsOnPage: formatting-insensitive, digit-bounded', () => {
  const page = preparePage('DEXA scan\n$2990 for ten\nBasic | $299 | per scan');
  assert.ok(wordsOnPage('Basic | $299 | per scan', page));
  assert.ok(wordsOnPage('basic $299 per scan', page));
  assert.ok(!wordsOnPage('$29', page));
  assert.ok(!wordsOnPage('$299 for ten', page));
  const table = preparePage('4 x DEXA Scans\n$680\n$170/scan');
  assert.ok(wordsOnPage('4 x DEXA Scans $680 $170/scan', table));
});

test('fragments split ledger evidence only at an omission', () => {
  assert.deepEqual(fragments('a b ... c d'), ['a b', 'c d']);
  assert.deepEqual(fragments('x 1; y 2 / z 3'), ['x 1; y 2 / z 3']);
});

test('parseNumCandidates reads both separator conventions', () => {
  assert.deepEqual(parseNumCandidates('11.000.000'), [11000000]);
  assert.deepEqual(parseNumCandidates('1,200.50'), [1200.5]);
  assert.deepEqual(parseNumCandidates('12.50'), [12.5]);
  // one reading only: three digits after one separator are a thousands group
  assert.deepEqual(parseNumCandidates('1.200'), [1200]);
});

test('extractAmounts finds prefixed, suffixed and scaled amounts', () => {
  const a = extractAmounts('From $8,110; COP 11.000.000; 3,000,000원; ฿45,000; €2.5k; US$3,141');
  const vals = a.map((x) => [x.currency, x.values[0]]);
  assert.deepEqual(vals, [['USD', 8110], ['COP', 11000000], ['KRW', 3000000], ['THB', 45000], ['EUR', 2500], ['USD', 3141]]);
  assert.equal(extractAmounts('in 2026 we saw 300 patients').length, 0);
});

test('priceFingerprint ignores non-price edits and sees price edits', () => {
  const a = priceFingerprint('Header v1\nDEXA scan $85\nBook now');
  const b = priceFingerprint('Header v2, new photo\nDEXA scan $85\nBook today');
  const c = priceFingerprint('Header v1\nDEXA scan $95\nBook now');
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.hash, c.hash);
  assert.equal(priceFingerprint('no prices here').hash, null);
});

test('looksScriptRendered flags empty app shells only', () => {
  assert.ok(looksScriptRendered('<div id="root"></div><script src=a></script>', ''));
  const words = Array(200).fill('word').join(' ');
  assert.ok(!looksScriptRendered(`<div id="root">${words}</div>`, words));
});

test('robots: specific agent group wins, longest rule wins, allow wins ties', () => {
  const g = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: VitalityScoutBot\nDisallow: /private\nAllow: /private/prices$\nCrawl-delay: 5');
  const mine = groupFor(g, 'vitalityscoutbot');
  assert.equal(mine.crawlDelay, 5);
  assert.ok(isAllowed(mine, '/pricing'));
  assert.ok(!isAllowed(mine, '/private/x'));
  assert.ok(isAllowed(mine, '/private/prices'));
  const other = groupFor(parseRobots('User-agent: *\nDisallow: /*.pdf$\nDisallow:'), 'vitalityscoutbot');
  assert.ok(!isAllowed(other, '/a/file.pdf'));
  assert.ok(isAllowed(other, '/a/file.pdf?x=1'));
  assert.ok(isAllowed(groupFor([], 'vitalityscoutbot'), '/anything'));
});

test('materiallyMoved ignores scheme, www and trailing slash', () => {
  assert.ok(!materiallyMoved('http://www.a.com/x/', 'https://a.com/x'));
  assert.ok(materiallyMoved('https://a.com/prices', 'https://a.com/'));
});

test('due selection by tier', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const price = { priceFacts: 3, recentMissing: null };
  const link = { priceFacts: 0, recentMissing: null };
  assert.equal(tierOf({ lastStatus: 'ok' }, price, now), 'weekly');
  assert.equal(tierOf({ lastStatus: 'ok' }, link, now), 'monthly');
  assert.equal(tierOf({ lastStatus: 'timeout', consecutiveFailures: 1 }, link, now), 'daily');
  assert.equal(tierOf({ lastStatus: 'timeout', consecutiveFailures: 6 }, link, now), 'weekly');
  assert.equal(tierOf({ lastStatus: 'blocked' }, price, now), 'monthly');
  assert.equal(tierOf({ lastStatus: 'ok' }, { priceFacts: 1, recentMissing: now - 2 * DAY }, now), 'daily');
  assert.equal(tierOf({ lastStatus: 'ok', lastChanged: now - 20 * DAY }, link, now), 'monthly');
  assert.ok(isDue({}, link, now));
  assert.ok(!isDue({ lastStatus: 'ok', lastFetch: now - 3 * DAY }, price, now));
  assert.ok(isDue({ lastStatus: 'ok', lastFetch: now - 7 * DAY + 3600000 }, price, now));
  assert.ok(!isDue({ lastStatus: 'ok', lastFetch: now - 20 * DAY }, link, now));
});

test('a fact the state has never held makes its page due at the next run', () => {
  const now = Date.parse('2026-12-19T03:00:00Z');
  const yesterday = { lastStatus: 'ok', lastFetch: now - 1 * DAY };
  assert.ok(!isDue(yesterday, { priceFacts: 2 }, now), 'a weekly page read yesterday is not due');
  assert.ok(isDue(yesterday, { priceFacts: 2, neverChecked: true }, now), 'it is when one of its facts was never checked');
  assert.ok(isDue(yesterday, { priceFacts: 0, neverChecked: true }, now), 'a link-only page too');
  assert.ok(isDue({ lastStatus: 'not-modified', lastFetch: now - 3600000 }, { priceFacts: 0, neverChecked: true }, now), 'even an hour after its last fetch');
  assert.ok(isDue({ lastStatus: 'blocked', lastFetch: now - 1 * DAY }, { priceFacts: 2, neverChecked: true }, now), 'a page that blocks us is asked once more, so the fact gets its row');
  assert.ok(isDue({ lastStatus: 'needs-browser', lastFetch: now - 1 * DAY }, { priceFacts: 2, neverChecked: true }, now));
  assert.ok(!isDue({ lastStatus: 'blocked', lastFetch: now - 1 * DAY }, { priceFacts: 2 }, now), 'and is back on its monthly pace once every fact has a row');
  assert.ok(!isDue({ lastStatus: 'ok', lastFetch: now - 1 * DAY, notBefore: now + 1 }, { priceFacts: 2, neverChecked: true }, now), 'Retry-After still holds');
  const byUrl = new Map([['https://a.example/', [{ id: 'f_1' }, { id: 'f_2' }]], ['https://b.example/', [{ id: 'f_3' }]], ['https://c.example/', []]]);
  assert.deepEqual([...neverCheckedUrls(byUrl, new Set(['f_1', 'f_3']))], ['https://a.example/']);
  assert.deepEqual([...neverCheckedUrls(byUrl, new Set())].sort(), ['https://a.example/', 'https://b.example/']);
});

test('verdicts', () => {
  const page = preparePage('Hair transplant\nfrom $3,899 all-inclusive\nReceding hairline | $3,899 | $6,300');
  const ok = { class: 'ok' };
  const price = (words) => ({ kind: 'clinic-price', words, amounts: extractAmounts(words).map((a) => a.values) });
  // a quote with no word of an item is only an amount: it never confirms by itself
  assert.equal(verdictFor(price('from $3,899 all-inclusive'), ok, page).verdict, 'number-present');
  assert.equal(verdictFor(price('Hair transplant from $3,899'), ok, preparePage('Hair transplant from $3,899')).verdict, 'confirmed');
  assert.equal(verdictFor(price('Hairline | $3,899 | $6,300 | -40%'), ok, page).verdict, 'number-present');
  assert.equal(verdictFor(price('from $3,799'), ok, page).verdict, 'number-gone');
  assert.equal(verdictFor(price('from $3,799'), { class: 'moved' }, page).verdict, 'page-moved');
  assert.equal(verdictFor({ kind: 'guide-ledger', words: 'offices in Bogota', verbatim: true }, ok, page).verdict, 'words-gone');
  assert.deepEqual(verdictFor(price('from $3,799'), { class: 'blocked' }, null), { verdict: 'no-verdict', reason: 'blocked' });
  const num = (v) => ({ kind: 'guide-number', words: null, amounts: [extractAmounts(v)[0].values] });
  assert.equal(verdictFor(num('$6,300'), ok, page).verdict, 'value-found');
  assert.equal(verdictFor(num('$7,900'), ok, page).verdict, 'not-found');
  // one 404 is not yet a dead link (audit-guide-facts-6)
  assert.equal(verdictFor({ kind: 'guide-link' }, { class: 'not-found' }, null).verdict, 'failing-once');
  assert.equal(verdictFor({ kind: 'dossier-source' }, { class: 'needs-browser' }, null).verdict, 'alive');
  assert.equal(verdictFor({ kind: 'guide-link' }, { class: 'timeout' }, null).verdict, 'no-verdict');
});

test('guide export pairs each outside link with the amounts in its paragraph, row or object', () => {
  const src = `
    const CLINICS = [{ name: 'Sani', price: 'All-on-4 from $8,110', siteUrl: 'https://sani.example/price-list' }];
    export default function P() {
      return (<div>
        <p>US average is $19,979 <a href="https://aspen.example/cost" className="x">Aspen</a>.</p>
        <table><tbody><tr><td>Nobel</td><td>$8,950</td><td><a href="https://sani.example/price-list">src</a></td></tr></tbody></table>
        <a href="https://vitalityscout.com/find">self</a>
      </div>);
    }`;
  const facts = guideFactsFromSource('all-on-4-los-algodones-cost', 'x/page.tsx', src);
  const links = facts.filter((f) => f.kind === 'guide-link').map((f) => f.url).sort();
  assert.deepEqual(links, ['https://aspen.example/cost', 'https://sani.example/price-list']);
  const nums = facts.filter((f) => f.kind === 'guide-number').map((f) => `${new URL(f.url).hostname} ${f.value}`).sort();
  assert.deepEqual(nums, ['aspen.example $19,979', 'sani.example $8,110', 'sani.example $8,950']);
  assert.equal(guideFamily('all-on-4-los-algodones-cost'), 'guides-medical-tourism');
  assert.equal(guideFamily('dexa-scan-cost-austin'), 'guides-dexa');
});

// Calibration cases from the first baseline (2026-12-16): each was a "changed" that was not.

test('strikethrough markdown in a stored quote is ignored', () => {
  const page = preparePage('Cholesterol (Lipid) Panel\n$53.10\n$59.00');
  assert.equal(wordsMatch('Cholesterol (Lipid) Panel **$53.10** ~~$59.00~~', page), 'exact');
});

test('double-encoded entities decode', () => {
  assert.equal(htmlToText('<p>offices in Medell&amp;iacute;n and Rionegro</p>'), 'offices in Medellín and Rionegro');
});

test('a quote stitched from adjacent lines with added punctuation matches, but only adjacent', () => {
  const page = preparePage('Tiempo de cirugía: 2 a 3 horas\nAnestesia: General\nAvenida Carrera 19 # 108-45, Consultorio 402\nBogotá, Colombia');
  assert.equal(wordsMatch('Tiempo de cirugía: 2 a 3 horas. Anestesia: General.', page), 'punctuation');
  assert.equal(wordsMatch('Consultorio 402, Bogotá, Colombia', page), 'punctuation');
  assert.equal(wordsMatch('Tiempo de cirugía: 2 a 3 horas. Bogotá', page), null);
  // punctuation between digits still counts: $14.95 never matches $1495
  assert.equal(wordsMatch('$14.95', preparePage('now $1495')), null);
});

test('a multiplier needs a word boundary: "$179 MRI" is not 179 million', () => {
  assert.equal(extractAmounts('$179 MRI')[0].values[0], 179);
  assert.equal(extractAmounts('$1.2M budget')[0].values[0], 1200000);
});

test('changed-candidate: the item is still listed, at another price; number-gone: it is not', () => {
  const page = preparePage('Fees\nNew Patient Visit $350\nFollow Up Visit $250\nAnnual Visit $250');
  const f = (w) => ({ kind: 'clinic-price', words: w, amounts: extractAmounts(w).map((a) => a.values) });
  const v = verdictFor(f('Follow Up Visit $175'), { class: 'ok' }, page);
  assert.equal(v.verdict, 'changed-candidate');
  assert.equal(v.nowReads, 'Follow Up Visit $250');
  assert.deepEqual(v.candidate.amounts, [250]);
  assert.equal(verdictFor(f('Single Energy Boosting Shot - $20'), { class: 'ok' }, page).verdict, 'number-gone');
  assert.equal(verdictFor(f('$650'), { class: 'ok' }, page).verdict, 'number-gone');
});

// ---------------------------------------------------------------------------
// Export and fact ids (review findings, group export)
// ---------------------------------------------------------------------------

/** A throwaway repository root with the given pricing stores, dossiers and guides. */
function fakeRoot({ stores = {}, dossiers = { mx: { sources: [{ id: 's1', url: 'https://gov.example/a', label: 'A' }] } }, guides = {} } = {}) {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'src/data/pricing'), { recursive: true });
  for (const [name, body] of Object.entries(stores)) fs.writeFileSync(path.join(root, 'src/data/pricing', `${name}-pricing.ts`), body);
  fs.mkdirSync(path.join(root, 'src/lib/destinations/dossiers'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/lib/destinations/dossiers/index.ts'), `export const DOSSIERS = ${JSON.stringify(dossiers)};\n`);
  fs.mkdirSync(path.join(root, 'src/app/guides'), { recursive: true });
  for (const [slug, src] of Object.entries(guides)) {
    fs.mkdirSync(path.join(root, 'src/app/guides', slug), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/app/guides', slug, 'page.tsx'), src);
  }
  return root;
}
const row = (over = {}) => ({ clinicId: 'c_1', serviceKey: 'filler', display: '$699', priceType: 'standard', asOf: '2026-12-01', citation: { url: 'https://clinic.example/prices', quote: '$699' }, ...over });
const store = (rows) => `export const X_PRICING = ${JSON.stringify(rows)};\n`;

test('audit-guide-facts-1: a typed number is one fact, its own sentence\'s links primary, the paragraph\'s others alternatives', () => {
  const src = `export default function P() { return (<div>
    <p>Diagnostic, both breasts $200 at <a href="https://green.example/mammo">Green Imaging</a>; $256-$385 on
      <a href="https://mdsave.example/md">MDsave MD</a>, <a href="https://mdsave.example/ny">MDsave NY</a>.
      For comparison, the <a href="https://uchealth.example/labs">UCHealth menu</a> lists a lipid panel at $32. The U.S. average is $250.</p>
  </div>); }`;
  const facts = guideFactsFromSource('mammogram-cost', 'x/page.tsx', src);
  const nums = facts.filter((f) => f.kind === 'guide-number');
  const by = (v) => nums.filter((f) => f.value === v);
  // one fact per typed number, not one per link of the paragraph
  assert.equal(by('$200').length, 1);
  assert.equal(nums.length, 5);
  const roles = (f) => f.sources.map((s) => `${s.role[0]}:${new URL(s.url).pathname}`).join(' ');
  assert.equal(roles(by('$200')[0]), 'p:/mammo a:/md a:/ny a:/labs');
  assert.equal(roles(by('$385')[0]), 'p:/md p:/ny a:/mammo a:/labs');
  assert.equal(roles(by('$32')[0]), 'p:/labs a:/mammo a:/md a:/ny');
  // "U.S." ends no sentence; a sentence with no link of its own has only alternatives
  assert.ok(by('$250')[0].sources.every((s) => s.role === 'alternative'));
  assert.equal(by('$200')[0].url, 'https://green.example/mammo');
  assert.equal(by('$200')[0].currency, 'USD');
  assert.equal(new Set(nums.map((f) => f.id)).size, nums.length);
  // ids are stable: the same source gives the same ids
  assert.deepEqual(guideFactsFromSource('mammogram-cost', 'x/page.tsx', src).map((f) => f.id), facts.map((f) => f.id));

  // one verdict from all candidates
  const ok = { class: 'ok' };
  const green = preparePage('Diagnostic mammogram $200 self-pay');
  const md = preparePage('MDsave diagnostic 3D mammogram $256 to $385\nCareCredit: $200 minimum purchase');
  const f385 = by('$385')[0];
  const f200 = by('$200')[0];
  const chk = (f, url, fetched, page) => ver.candidateCheck(f, f.sources.find((s) => s.url === url), fetched, page);
  // $385 is not on Green Imaging's page but is on MDsave's: found, never not-found
  assert.deepEqual(ver.combineCandidates(f385, [chk(f385, 'https://green.example/mammo', ok, green), chk(f385, 'https://mdsave.example/md', ok, md)]),
    { verdict: 'value-found', match: 'primary', via: 'https://mdsave.example/md' });
  // the primary page is preferred, and an alternative's hit is recorded as such
  assert.equal(ver.combineCandidates(f200, [chk(f200, 'https://mdsave.example/md', ok, md), chk(f200, 'https://green.example/mammo', ok, green)]).via, 'https://green.example/mammo');
  // a sentence with links of its own is supported by them only: an alternative's hit may be
  // another figure (GA1-1)
  assert.deepEqual(ver.combineCandidates(f200, [chk(f200, 'https://mdsave.example/md', ok, md), chk(f200, 'https://green.example/mammo', ok, preparePage('a price $10'))]),
    { verdict: 'no-verdict', reason: 'only-on-alternative', via: 'https://mdsave.example/md' });
  // a sentence with no link of its own: an alternative's hit is support, match alternative
  const f250 = by('$250')[0];
  const alt = preparePage('U.S. average mammogram cost $250');
  assert.equal(ver.combineCandidates(f250, f250.sources.map((s) => chk(f250, s.url, ok, alt))).match, 'alternative');
  // not-found only when every candidate was read; one unread candidate means no verdict
  const none = preparePage('Gift cards from $25');
  const all = f385.sources.map((s) => chk(f385, s.url, ok, none));
  assert.equal(ver.combineCandidates(f385, all).verdict, 'not-found');
  const oneBlocked = f385.sources.map((s, i) => chk(f385, s.url, i === 2 ? { class: 'blocked' } : ok, i === 2 ? null : none));
  assert.deepEqual(ver.combineCandidates(f385, oneBlocked), { verdict: 'no-verdict', reason: 'blocked', unread: [f385.sources[2].url] });
});

test('audit-guide-facts-4: ledger evidence not marked verbatim gets no verdict; marked quotes are matched', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'lipo-thailand-cost'));
  fs.writeFileSync(path.join(dir, 'lipo-thailand-cost', 'ledger.json'), JSON.stringify([
    { claim: 'Recovery', value: '3 to 6 months', sourceUrl: 'https://clinic.example/a', evidence: 'may take 3 to 6 months', readOn: '2026-12-15' },
    { claim: 'Dated', value: 'x', sourceUrl: 'https://clinic.example/a', evidence: 'Results are final (13 July 2026)', readOn: '2026-12-15' },
    { claim: 'Register', value: 'listed', sourceUrl: 'https://gov.example/search', evidence: 'licence M-2013-01-08-2841; earlier 403s were to a non-browser reader', readOn: '2026-12-15' },
    { claim: 'Recovery', value: '3-6 months', sourceUrl: 'https://clinic.example/a', evidence: 'page says recovery might take 3-6 months', quotes: ['might take 3-6 months'], readOn: '2026-12-15' },
    { claim: 'Rule', value: 'n/a', sourceUrl: 'CLAUDE.md (site rule)', evidence: 'Required' },
  ]));
  const facts = exp.ledgerFacts([dir]);
  assert.equal(facts.length, 4); // the site-rule row has no web address
  const page = preparePage('Recovery might take 3-6 months.\nResults are final\nCall +66 2841 403');
  const ok = { class: 'ok' };
  const v = facts.map((f) => verdictFor(f, ok, page));
  assert.deepEqual(v.slice(0, 3), [0, 1, 2].map(() => ({ verdict: 'no-verdict', reason: 'evidence-not-verbatim' })));
  assert.equal(v[3].verdict, 'confirmed');
  assert.equal(facts[3].evidence, 'page says recovery might take 3-6 months');
  assert.equal(exp.ledgerQuotes({ evidence: 'a ... b', evidenceVerbatim: true })[0], 'a ... b');
  assert.equal(exp.ledgerQuotes({ evidence: 'a' }), null);
  // no home-directory path in the exported fact
  assert.equal(facts[0].ledgerFile, path.join(path.basename(dir), 'lipo-thailand-cost', 'ledger.json'));
});

test('matcher-attack-10: price rows that differ only in label or quote get different, stable ids', () => {
  const rows = [
    row({ serviceLabel: 'Revance RHA4 (1 syringe)', citation: { url: 'https://clinic.example/prices', quote: '$699' } }),
    row({ serviceLabel: 'Cheek Filler (1 syringe)', citation: { url: 'https://clinic.example/prices', quote: '1Syringe $699.' } }),
    row({ serviceKey: 'dexa', display: '$149/scan', citation: { url: 'https://clinic.example/prices', quote: 'The body composition scan ($149)' } }),
    row({ serviceKey: 'dexa', display: '$149/scan', citation: { url: 'https://clinic.example/prices', quote: 'The bone density scan ($149)' } }),
  ];
  const root = fakeRoot({ stores: { x: store(rows) } });
  const a = exp.clinicPriceFacts(root);
  assert.equal(new Set(a.map((f) => f.id)).size, 4);
  assert.deepEqual(exp.clinicPriceFacts(root).map((f) => f.id), a.map((f) => f.id));
});

test('fetch-and-run-logic-3: no two exported facts share an id, however many copies a store holds', () => {
  const root = fakeRoot({ stores: { x: store([row(), row(), row(), row({ display: '$700' })]) } });
  const facts = exp.exportAll(root, { floors: {} });
  const ids = facts.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(exp.exportAll(root, { floors: {} }).map((f) => f.id), ids);
  // and over the real stores and guides
  const real = exp.exportAll(ROOT).map((f) => f.id);
  assert.equal(new Set(real).size, real.length);
  // state keeps one row per fact: two rows saved under distinct ids keep their own verdicts
  const db = st.openState(':memory:');
  const [f1, f2] = facts;
  st.saveFact(db, f1, { verdict: 'confirmed', match: 'exact' }, 1);
  st.saveFact(db, f2, { verdict: 'number-present' }, 2);
  assert.deepEqual(st.allFacts(db).map((r) => r.last_verdict).sort(), ['confirmed:exact', 'number-present']);
});

test('fetch-and-run-logic-6: the export fails loudly instead of exporting less', () => {
  // a renamed citation field
  const renamed = fakeRoot({ stores: { x: store([row(), { ...row({ display: '$5' }), citation: undefined, source: { url: 'https://a.example', quote: '$5' } }]) } });
  assert.throws(() => exp.clinicPriceFacts(renamed), (e) => e instanceof exp.ExportError && /x-pricing\.ts X_PRICING\[1\]: missing citation\.url, citation\.quote/.test(e.message));
  // a required field missing
  assert.throws(() => exp.clinicPriceFacts(fakeRoot({ stores: { x: store([row({ clinicId: undefined })]) } })), /missing clinicId/);
  // a store that yields no rows
  assert.throws(() => exp.clinicPriceFacts(fakeRoot({ stores: { x: store([row()]), y: 'export const Y_PRICING = [];\n' } })), /y-pricing\.ts: the store yielded no price rows/);
  // a dossier source without its address
  assert.throws(() => exp.dossierSourceFacts(fakeRoot({ dossiers: { mx: { sources: [{ id: 's1' }] } } })), /dossier mx sources\[0\]: missing url/);
  // totals under the floor recorded beside the code
  assert.deepEqual(exp.FLOORS, { 'clinic-price': 1617, 'dossier-source': 972, 'guide-number': 10000, 'provider-link': 300, 'provider-number': 625 });
  assert.throws(() => exp.exportAll(fakeRoot({ stores: { x: store([row()]) } })), /clinic-price: 1 facts, below the floor of 1617/);
  // a ledger directory that is missing, or holds no ledger
  assert.throws(() => exp.ledgerFacts([path.join(tmp(), 'missing')]), /ledger directory not found/);
  assert.throws(() => exp.ledgerFacts([tmp()]), /no <slug>\/ledger\.json/);
  // the command exits non-zero, and without --ledgers the report says ledgers were not checked
  const out = path.join(tmp(), 'facts.jsonl');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/freshness/freshness.mjs'), 'export', '--out', out, '--ledgers', path.join(tmp(), 'missing')], { encoding: 'utf8', env: { ...process.env, VS_FRESHNESS_STATE: path.join(tmp(), 'state.sqlite') } });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /ledger directory not found/);
  const report = rep.buildReport({ runId: 'r', mode: 'full', started: 0, finished: 1, checked: [], sources: [], stateFacts: [], changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  assert.match(rep.digest(report), /Guide ledgers: not checked/);
});

test('retired facts leave the oldest list and the due selection', () => {
  const db = st.openState(':memory:');
  const f = (id) => ({ id, kind: 'clinic-price', url: 'https://a.example', readOn: '2026-01-01' });
  st.saveFact(db, f('old'), { verdict: 'confirmed' }, 1);
  st.saveFact(db, f('new'), { verdict: 'confirmed' }, 1);
  assert.equal(st.retireFacts(db, new Set(['new']), 2), 1);
  assert.deepEqual(st.allFacts(db).map((r) => r.id), ['new']);
  st.saveFact(db, f('old'), { verdict: 'confirmed' }, 3); // exported again
  assert.equal(st.allFacts(db).length, 2);
});

// ---------------------------------------------------------------------------
// Matching (review findings, group matching)
// ---------------------------------------------------------------------------

const OK = { class: 'ok' };
/** A clinic-price fact as the export writes it: the stored quote and the row it belongs to. */
const cp = (words, r = null) => ({ kind: 'clinic-price', words, amounts: extractAmounts(norm(words)).map((a) => a.values), ...(r ? { row: { priceType: 'standard', ...r } } : {}) });
const html = (body) => preparePage(htmlToText(`<html><body>${body}</body></html>`));
/** A guide number with one page to check, as the export writes it. */
const gnum = (value, currency = 'USD') => ({ kind: 'guide-number', value, currency, url: 'https://guide.example/src', amounts: extractAmounts(value).map((a) => a.values), sources: [{ url: 'https://guide.example/src', role: 'primary' }] });

test('audit-clinic-prices-1, matcher-attack-4: a quote that is only an amount never confirms by itself', () => {
  const filler = { serviceLabel: 'Dermal Filler', serviceKey: 'filler', display: '$699/syringe', low: 699, high: 699, currency: 'USD' };
  // the amount is on the page, on another item's line
  const elsewhere = preparePage('Lip Flip | $199\nSculptra 1 vial | $699\nBook now');
  for (const q of ['$699', '## $699', '$699 per syringe', 'Reg. $699']) {
    const v = verdictFor(cp(q, filler), OK, elsewhere);
    assert.notEqual(v.verdict, 'confirmed', q);
    assert.equal(v.quote, 'amount-only', q);
  }
  // one line carries the exact amount with the item's own words: confirmed, sub-class
  // item-line, and the line kept for a quote upgrade
  const own = verdictFor(cp('$699', filler), OK, preparePage('Lip Flip | $199\nDermal Filler | $699\nBook now'));
  assert.deepEqual([own.verdict, own.match, own.itemLine], ['confirmed', 'item-line', 'Dermal Filler | $699']);
  // the same digits in another currency are not the price
  const mxn = { serviceLabel: 'Zirconia Crown', display: '$1,500 MXN', low: 1500, high: 1500, currency: 'MXN' };
  assert.notEqual(verdictFor(cp('$1,500 MXN', mxn), OK, preparePage('Zirconia Crown | 1,500 EUR')).verdict, 'confirmed');
  // a quote that names the item still confirms word for word
  assert.deepEqual(verdictFor(cp('Dermal Filler $699', filler), OK, preparePage('Dermal Filler $699')).match, 'exact');
});

test('audit-clinic-prices-3, matcher-attack-6: the change candidate is the best whole-word item line, never prose or a part word', () => {
  const crown = { serviceLabel: 'Zirconia Crown', display: '$450/crown', low: 450, high: 450, currency: 'USD' };
  const page = preparePage('Eclipse Zirconia Implant Crown + Abutment | $700\nZirconia Crown | $500\nPorcelain Veneer | $400');
  const v = verdictFor(cp('Zirconia Crown  $450', crown), OK, page);
  assert.equal(v.verdict, 'changed-candidate');
  assert.deepEqual([v.candidate.line, v.candidate.amounts], ['Zirconia Crown | $500', [500]]);
  // a word inside another word is no match: "lip" is not in "Eclipse"
  const lip = { serviceLabel: 'Lip Filler', display: '$299/syringe', low: 299, high: 299, currency: 'USD' };
  assert.equal(verdictFor(cp('Lip Filler $299', lip), OK, preparePage('Eclipse Filler session | $350')).verdict, 'number-gone');
  // a sentence of prose that mentions the item and a price is not its price line
  const prose = preparePage('Our zirconia crown is strong and natural looking, and many patients pay as little as $500 for one.');
  assert.equal(verdictFor(cp('Zirconia Crown  $450', crown), OK, prose).verdict, 'number-gone');
});

test('audit-guide-facts-2, matcher-attack-1, matcher-attack-5: an amount is one value in one currency', () => {
  const found = (value, text, cur) => verdictFor(gnum(value, cur), OK, preparePage(text)).verdict;
  assert.equal(found('$3,999', 'US average $4,000'), 'not-found');
  assert.equal(found('$5,999', 'from $6,000'), 'not-found');
  assert.equal(found('$1,000', 'add-on $1'), 'not-found');
  assert.equal(found('$1,500', 'only $1.50 a day'), 'not-found');
  assert.equal(found('$6,000', 'all-inclusive €6,000'), 'not-found');
  assert.equal(found('$6,000', 'all-inclusive $1,800-$6,000'), 'value-found');
  assert.deepEqual(parseNumCandidates('3,999'), [3999]);
  assert.deepEqual(extractAmounts('$3,999').map((a) => a.values), [[3999]]);
  // a page's bare "$" can be any dollar; a guide's "$" is USD
  assert.equal(found('$1,500', 'Crown 1,500 EUR'), 'not-found');
});

test('matcher-attack-3: a clinic quote is not split at "/" and matched in pieces anywhere', () => {
  assert.deepEqual(fragments('$499 / Month'), ['$499 / Month']);
  const member = { serviceLabel: 'Membership', display: '$499/mo', low: 499, high: 499, currency: 'USD' };
  const page = preparePage('Membership | $549 / Month\nSetup fee | $499\nCancel any month');
  assert.notEqual(verdictFor(cp('$499 / Month', member), OK, page).verdict, 'confirmed');
});

test('audit-clinic-prices-4: a curator\'s conversion in the quote is not the price', () => {
  const r = { serviceLabel: 'DHI Lite Package', display: '€3,490 package', low: 3490, high: 3490, currency: 'EUR' };
  const f = cp('DHI Lite Package – €3,490 (~$4,050)', r);
  const v = verdictFor(f, OK, preparePage('DHI Lite Package | Standard Price €3,490 | about $4,200'));
  assert.notEqual(v.verdict, 'number-gone');
  assert.ok(['confirmed', 'number-present'].includes(v.verdict), v.verdict);
  assert.deepEqual(ver.ownAmounts(f), [{ value: 3490, currency: 'EUR' }]);
});

test('audit-clinic-prices-5, matcher-attack-7: the item\'s own line at a new price outranks the old amount elsewhere', () => {
  const r = { serviceLabel: 'Membership', display: '$35/mo', low: 35, high: 35, currency: 'USD' };
  const page = preparePage('Membership | $105 / month\nRefunds\nA returned payment costs $35.');
  const v = verdictFor(cp('Included in $35/mo Membership', r), OK, page);
  assert.equal(v.verdict, 'changed-candidate');
  assert.deepEqual(v.candidate.amounts, [105]);
  const hair = { serviceLabel: 'Hairline & front', display: '$3,899', low: 3899, high: 3899, currency: 'USD' };
  const v2 = verdictFor(cp('Hairline & front | $3,899', hair), OK, preparePage('Hairline & front | $4,200\nCrown | $3,899'));
  assert.equal(v2.verdict, 'changed-candidate');
  // the amount on a line far from any word of the item: number-present, but marked elsewhere
  const glp = { serviceLabel: 'GLP-1 Medication', display: 'Starting at $99/mo', low: 99, high: 99, currency: 'USD' };
  const far = preparePage('GLP-1 medication supports appetite management.\nAbout us\nContact\nLipotropic injection\nStarting from $99.00');
  assert.deepEqual([verdictFor(cp('Starting at $99/mo', glp), OK, far).verdict, verdictFor(cp('Starting at $99/mo', glp), OK, far).match], ['number-present', 'elsewhere']);
});

test('audit-clinic-prices-6: settlePage keeps number-gone on a page that shows other prices', () => {
  const r = (low) => ({ serviceLabel: 'Weight loss program', display: `$${low}/mo`, low, high: low, currency: 'USD' });
  const run = (page) => {
    const items = [300, 350, 400].map((low) => ({ fact: cp(`$${low}`, r(low)) })).map((i) => ({ ...i, v: verdictFor(i.fact, OK, page) }));
    return settlePage(items, page).map((i) => i.v.verdict + (i.v.reason ? `:${i.v.reason}` : ''));
  };
  // re-priced on plain HTML: a visible new price is a change to read, not a missing price
  assert.deepEqual(run(preparePage('$59 for Your First Month\nSemaglutide')), ['number-gone', 'number-gone', 'number-gone']);
  // no amount at all, in text or data: prices drawn by scripts
  assert.deepEqual(run(preparePage('Pick your city to see prices.')), Array(3).fill('no-verdict:prices-not-in-html'));
});

test('audit-clinic-prices-7, audit-guide-facts-7: embedded data and image text are a separate layer that never confirms', () => {
  const ld = '<script type="application/ld+json">{"@type":"Product","name":"DEXA Scan","offers":{"@type":"Offer","price":"59.95","priceCurrency":"USD"}}</script>';
  const page = html(`${ld}<script>window.__D={"name":"Botox","price":"$13 per Unit"}</script><h1>Book a scan</h1><img alt="Holiday facial only $89" src="a.jpg">`);
  const g = verdictFor(gnum('$59.95'), OK, page);
  // decision D: a guide number only in a page's data is number-present, never support (NEW-6)
  assert.deepEqual([g.verdict, g.match], ['number-present', 'structured-data']);
  assert.deepEqual([verdictFor(gnum('$13'), OK, page).match, verdictFor(gnum('$89'), OK, page).match], ['structured-data', 'structured-data']);
  const dexa = { serviceLabel: 'DEXA Scan', display: '$59.95/scan', low: 59.95, high: 59.95, currency: 'USD' };
  const v = verdictFor(cp('$59.95', dexa), OK, page);
  assert.deepEqual([v.verdict, v.match], ['number-present', 'structured-data']);
  // a price in the data stops prices-not-in-html
  const rmr = { serviceLabel: 'RMR Test', display: '$49.95', low: 49.95, high: 49.95, currency: 'USD' };
  const items = [{ fact: cp('$49.95', rmr) }].map((i) => ({ ...i, v: verdictFor(i.fact, OK, page) }));
  settlePage(items, page);
  assert.equal(items[0].v.verdict, 'number-gone');
  // the data can carry a candidate, never a confirmation
  const c = verdictFor(cp('$49.95', { ...dexa, display: '$49.95/scan', low: 49.95, high: 49.95 }), OK, page);
  assert.equal(c.verdict, 'changed-candidate');
  assert.ok(c.candidate.flags.includes('structured-data'));
});

test('audit-clinic-prices-8, matcher-attack-8: inline tags neither glue two numbers nor two words', () => {
  const t = htmlToText('<p><span>$175</span><span>60 min</span></p><p><b>Flex Pack</b><span>Four tests</span></p><p>$1<sup>99</sup></p><p><b>$</b>99</p>');
  assert.ok(t.includes('$175 60 min'), t);
  assert.ok(t.includes('Flex Pack Four tests'), t);
  assert.ok(!extractAmounts(t).some((a) => a.value === 199 || a.value === 17560), t);
  assert.ok(t.includes('$99'), t);
  // a number split into spans per character stays one number
  assert.ok(htmlToText('<p><span>$</span><span>1</span><span>,</span><span>599</span></p>').includes('$1,599'));
});

test('audit-guide-facts-5: ledger evidence yields currency amounts only, never ids, codes or phone numbers', () => {
  const f = { kind: 'guide-ledger', verbatim: true, words: 'licence M-2013-01-08-2841; earlier 403s; call +66 76 361 888' };
  assert.deepEqual(ver.fallbackAmounts(f), []);
  assert.equal(verdictFor(f, OK, preparePage('Register search')).verdict, 'words-gone');
  // a span that is only an amount confirms nothing; its amount can be number-present
  const g = { kind: 'guide-ledger', verbatim: true, words: '฿45,000' };
  assert.equal(verdictFor(g, OK, preparePage('Liposuction ฿45,000')).verdict, 'number-present');
});

test('matcher-attack-2: a struck-through price never supports a fact', () => {
  const r = { serviceLabel: 'Crown', display: '$600/crown', low: 600, high: 600, currency: 'USD' };
  for (const body of ['<p>Crown <del>$600</del> $450</p>', '<p>Crown <s>$600</s> $450</p>', '<p>Crown <strike>$600</strike> $450</p>', '<p>Crown <span style="text-decoration: line-through">$600</span> $450</p>']) {
    const v = verdictFor(cp('Crown $600', r), OK, html(body));
    assert.notEqual(v.verdict, 'confirmed', body);
    assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'stored-price-struck'], body);
    assert.equal(verdictFor(gnum('$600'), OK, html(body)).verdict, 'not-found', body);
  }
});

test('matcher-attack-9: hidden elements never support a fact', () => {
  const r = { serviceLabel: 'Botox', display: '$10/unit', low: 10, high: 10, currency: 'USD' };
  for (const hidden of ['<div style="display:none">Botox $10/unit</div>', '<div hidden>Botox $10/unit</div>', '<textarea>Botox $10/unit</textarea>', '<div style="visibility: hidden">Botox $10/unit</div>']) {
    const page = html(`${hidden}<p>Facials $90</p>`);
    const v = verdictFor(cp('Botox $10/unit', r), OK, page);
    assert.notEqual(v.verdict, 'confirmed', hidden);
    assert.deepEqual([v.verdict, v.match], ['number-present', 'hidden'], hidden);
    assert.deepEqual(verdictFor(gnum('$10'), OK, page), { verdict: 'no-verdict', reason: 'only-in-hidden-text', via: 'https://guide.example/src' });
  }
});

test('matcher-attack-11: a quote ending "$30." does not match "$30.99"', () => {
  assert.equal(wordsMatch('**Starting at Only $30.**', preparePage('starting at only $30.99')), null);
  assert.equal(wordsMatch('1Syringe $699.', preparePage('1Syringe $699.99')), null);
  assert.equal(wordsMatch('**Starting at Only $30.**', preparePage('Starting at only $30. Book now')), 'exact');
});

test('matcher-attack-12: 만원 multiplies by ten thousand', () => {
  assert.deepEqual(['50만원', '350만원', '1,200만원', '50만 원', '₩50만'].map((s) => extractAmounts(s)[0]?.value), [500000, 3500000, 12000000, 500000, 500000]);
  assert.ok(extractAmounts('50만원').every((a) => a.currency === 'KRW'));
});

test('audit-clinic-prices-9: a moved page that still lists the item shows what it now reads', () => {
  const r = { serviceLabel: 'Compounded GLP-1 medication program', display: '$249-$499/month', low: 249, high: 499, currency: 'USD' };
  const page = preparePage('Weight loss Seattle\n$224 - $499/month for compounded GLP-1 medication program');
  const v = verdictFor(cp('$249 - $499/month for compounded GLP-1 medication program', r), { class: 'moved' }, page);
  assert.notEqual(v.verdict, 'page-moved');
  assert.match(v.nowReads, /\$224 - \$499\/month/);
  // a moved page whose item line carries one new price proposes it, flagged
  const one = { serviceLabel: 'Zirconia Crown', display: '$450', low: 450, high: 450, currency: 'USD' };
  const c = verdictFor(cp('$450', one), { class: 'moved' }, preparePage('Zirconia Crown | $500'));
  assert.equal(c.verdict, 'changed-candidate');
  assert.ok(c.candidate.flags.includes('page-moved'));
});

test('audit-clinic-prices-10: markdown inside a word is removed, and a quote with no item words falls back to the row\'s label', () => {
  const r = { serviceLabel: 'Established Patient Visit', display: '$125/visit', low: 125, high: 125, currency: 'USD' };
  const v = verdictFor(cp('$125', r), OK, preparePage('New Patient Visit | $200\nEstablished Patient Visit | $150'));
  assert.equal(v.verdict, 'changed-candidate');
  assert.equal(v.candidate.line, 'Established Patient Visit | $150');
  assert.equal(norm(txt.unstruck('f****irst month')), 'first month');
});

test('audit-guide-facts-8: a multiplier after a range applies to both ends', () => {
  const [a] = extractAmounts('lifting packages ₩1.89–2.23 million');
  assert.deepEqual([a.currency, a.value, a.rangeEnd], ['KRW', 1890000, 2230000]);
  assert.equal(extractAmounts('$5-10k')[0].value, 5000);
  // a range of minutes is not a price range
  assert.equal(extractAmounts('$40-60 min')[0].rangeEnd, null);
});

test('J: the report splits confirmed by sub-class and counts amount-only quotes not tied to their item', () => {
  const c = (verdict, match, quote) => ({ fact: { kind: 'clinic-price', family: 'x', entity: 'e' }, v: { verdict, match, quote } });
  const checked = [c('confirmed', 'exact', 'item'), c('confirmed', 'item-line', 'amount-only'), c('number-present', 'quote', 'amount-only'), c('confirmed', 'punctuation', 'item')];
  const r = rep.buildReport({ runId: 'r', mode: 'full', started: 0, finished: 1, checked, sources: [], stateFacts: [], changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  assert.deepEqual(r.clinicPriceConfirmed, { exact: 1, 'item-line': 1, punctuation: 1 });
  assert.deepEqual([r.clinicPriceQuotes.amountOnly, r.clinicPriceQuotes.amountOnlyNotTied, r.clinicPriceQuotes.amountOnlyTiedToItem], [2, 1, 1]);
  assert.match(rep.digest(r), /Clinic prices confirmed: .*item-line 1.*Amount-only quotes: 2 on pages read, 1 not tied to their item/);
});

// ---------------------------------------------------------------------------
// Fetching, robots, state, runs and link verdicts (review findings, group fetch).
// Every request goes to a server on 127.0.0.1 started here; nothing leaves the machine.
// ---------------------------------------------------------------------------

import http from 'node:http';
import * as fet from '../scripts/freshness/lib/fetcher.mjs';
import * as rob from '../scripts/freshness/lib/robots.mjs';
import * as due from '../scripts/freshness/lib/due.mjs';

// any fetch from this test process to a host other than 127.0.0.1 fails at once
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => (new URL(url).hostname === '127.0.0.1' ? realFetch(url, init)
  : Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(`test guard: no request to ${url}`), { code: 'ECONNREFUSED' }) })));

/** A local server. routes: path -> (req, res) => void. Returns { base, hits, close }. */
async function localServer(routes = {}) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url);
    const r = routes[req.url] || (req.url === '/robots.txt' ? (q, s) => { s.writeHead(404); s.end(); } : null);
    if (!r) { res.writeHead(404); res.end(); return; }
    r(req, res);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return { base, hits, close: () => new Promise((ok) => { srv.closeAllConnections?.(); srv.close(ok); }) };
}
const htmlPage = (body, extra = {}) => (q, s) => { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...extra }); s.end(`<html><body><p>${body}</p><p>${'Plenty of readable words here. '.repeat(30)}</p></body></html>`); };
const fetcher = (over = {}) => new fet.Fetcher({ cache: new fet.SnapshotCache(tmp()), hostDelayMs: 0, retryDelayMs: 1, timeoutMs: 1500, allowLoopback: true, ...over });
const dnsError = (code) => async (host) => { throw Object.assign(new Error(`getaddrinfo ${code} ${host}`), { code }); };
const pageHits = (hits) => hits.filter((h) => h !== '/robots.txt');

test('fetch-and-run-logic-1: a temporary DNS failure is a retried network error, and a run watches the share of network failures', async () => {
  // EAI_AGAIN (no network, a busy resolver) is not "no such domain": retried, never dns-failure
  const f = fetcher({ lookup: dnsError('EAI_AGAIN'), allowLoopback: false });
  const { result, attempts } = await f.fetch('https://clinic.example/prices');
  assert.equal(result.class, 'network-error');
  assert.equal(attempts.filter((a) => a.error?.includes('EAI_AGAIN')).length, 3);
  assert.equal(verdictFor({ kind: 'guide-link', url: 'https://clinic.example/prices' }, result, null).verdict, 'no-verdict');
  const nx = await fetcher({ lookup: dnsError('ENOTFOUND'), allowLoopback: false }).fetch('https://gone.example/');
  assert.equal(nx.result.class, 'dns-failure');
  // the watch: a normal share of failures passes, a network outage aborts
  const w = new fet.NetWatch({ window: 10, maxShare: 0.6 });
  for (let i = 0; i < 20; i++) assert.equal(w.record({ class: i % 5 ? 'ok' : 'timeout' }), null);
  const w2 = new fet.NetWatch({ window: 10, maxShare: 0.6 });
  let why = null;
  for (let i = 0; i < 10 && !why; i++) why = w2.record(i < 3 ? { class: 'ok' } : { class: 'robots-unavailable', cause: 'timeout' });
  assert.match(why, /network-class/);
  // canaries that do not answer: the machine is offline
  assert.equal((await fet.checkCanaries(['http://127.0.0.1:1/', 'http://127.0.0.1:2/'], 1000)).ok, false);
});

/** A preload for every CLI run in these tests: no request can leave the machine. Every
 *  host name fails with EAI_AGAIN (a temporary DNS failure) and every fetch fails the same
 *  way, except the stub canaries https://canary.test/ when TEST_CANARIES_UP is set. */
const NET_GUARD = path.join(tmp(), 'net-guard.mjs');
fs.writeFileSync(NET_GUARD, `import dns from 'node:dns';
const eai = (what) => Object.assign(new Error('getaddrinfo EAI_AGAIN ' + what), { code: 'EAI_AGAIN' });
globalThis.fetch = async (url) => {
  if (process.env.TEST_CANARIES_UP && String(url).startsWith('https://canary.test/')) return new Response('ok');
  throw Object.assign(new TypeError('fetch failed'), { cause: eai(String(url)) });
};
dns.promises.lookup = async (h) => { throw eai(h); };
`);

/** Run the CLI with its own state folder, behind the network guard. */
function runCli(args, env) {
  return spawnSync(process.execPath, ['--import', NET_GUARD, path.join(ROOT, 'scripts/freshness/freshness.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120000 });
}

test('fetch-and-run-logic-1, fetch-and-run-logic-9: an unreachable network fails the run with exit 3 and changes nothing', () => {
  const dir = tmp();
  const state = path.join(dir, 'freshness.sqlite');
  const db = st.openState(state);
  st.saveFact(db, { id: 'kept', kind: 'guide-link', url: 'https://a.example/x' }, { verdict: 'alive', reason: 'ok' }, 1);
  db.close();
  const env = { VS_FRESHNESS_STATE: state, VS_FRESHNESS_CACHE: path.join(dir, 'snapshots'), VS_FRESHNESS_CANARIES: 'https://canary.test/a,https://canary.test/b' };
  // canaries down: not started
  const a = runCli(['run'], env);
  assert.equal(a.status, 3, a.stderr);
  assert.match(a.stderr, /canary/);
  // the same second again: a distinct run id, not a primary-key crash
  const b = runCli(['run'], env);
  assert.equal(b.status, 3, b.stderr);
  // network failing during the run: the canaries answer, every host name fails with
  // EAI_AGAIN; the run aborts and rolls back
  const c = runCli(['run', '--retry-delay', '1', '--host-delay', '0', '--timeout', '2000'], { ...env, TEST_CANARIES_UP: '1' });
  assert.equal(c.status, 3, c.stderr);
  assert.match(c.stderr, /aborted: (?:\d+% of the last 50 addresses failed with a network-class error|the last 10 addresses, on \d+ hosts, all failed to connect)/);
  const after = st.openState(state);
  const runs = after.prepare('SELECT id, status FROM runs ORDER BY id').all();
  assert.equal(runs.length, 3);
  assert.equal(new Set(runs.map((r) => r.id)).size, 3);
  assert.ok(runs.every((r) => r.status === 'failed'));
  // nothing changed: no source, no verdict, the fact not retired
  assert.equal(after.prepare('SELECT count(*) n FROM sources').get().n, 0);
  assert.deepEqual(st.allFacts(after).map((r) => [r.id, r.last_verdict]), [['kept', 'alive']]);
  assert.ok(!fs.existsSync(path.join(dir, 'latest-run.txt')));
  assert.ok(fs.existsSync(path.join(dir, 'runs', runs[2].id, 'failed.json')));
  assert.ok(!fs.existsSync(`${state}.lock`), 'the lock is released');
});

test('fetch-and-run-logic-9: one run at a time, with a lock a crashed run cannot hold forever', () => {
  const dir = tmp();
  const lock = path.join(dir, 'freshness.sqlite.lock');
  const release = st.acquireLock(lock);
  assert.throws(() => st.acquireLock(lock), st.LockHeld);
  const r = runCli(['run', '--offline'], { VS_FRESHNESS_STATE: path.join(dir, 'freshness.sqlite'), VS_FRESHNESS_CACHE: path.join(dir, 'snapshots') });
  assert.equal(r.status, 4, r.stderr);
  release();
  assert.ok(!fs.existsSync(lock));
  // a lock left by a process that is gone is taken over
  fs.writeFileSync(lock, JSON.stringify({ pid: 2 ** 22 + 17, host: os.hostname(), started: Date.now() }));
  st.acquireLock(lock)();
  // and so is one older than the limit, whatever its process id
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), started: Date.now() - st.LOCK_MAX_AGE_MS - 1 }));
  st.acquireLock(lock)();
  // a writer waits for another instead of failing with "database is locked"
  assert.equal(Object.values(st.openState(':memory:').prepare('PRAGMA busy_timeout').get())[0], 10000);
});

test('fetch-and-run-logic-2: no request to loopback, link-local, private or CGNAT addresses, also after a redirect', async () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.3.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.127.255.254', '0.0.0.0', '::1', 'fe80::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) assert.ok(fet.isNonPublicAddress(ip), ip);
  for (const ip of ['8.8.8.8', '100.128.0.1', '172.32.0.1', '2606:4700::1111']) assert.ok(!fet.isNonPublicAddress(ip), ip);
  const other = await localServer({ '/secret': htmlPage('INTERNAL ADMIN token-123') });
  const srv = await localServer({
    '/to-meta': (q, s) => { s.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }); s.end(); },
    '/to-private': (q, s) => { s.writeHead(301, { location: 'http://10.0.0.5/admin' }); s.end(); },
    '/to-file': (q, s) => { s.writeHead(302, { location: 'file:///etc/passwd' }); s.end(); },
  });
  try {
    // without the test-only loopback allowance, a loopback address is refused before any request
    const strict = await fetcher({ allowLoopback: false }).fetch(`${other.base}/secret`);
    assert.equal(strict.result.class, 'refused-address');
    assert.deepEqual(other.hits, []);
    for (const p of ['/to-meta', '/to-private', '/to-file']) {
      const { result } = await fetcher().fetch(`${srv.base}${p}`);
      assert.equal(result.class, 'refused-address', p);
      assert.equal(result.hash, undefined, p);
    }
    // a host name that resolves to a private address
    const named = await fetcher({ allowLoopback: false, lookup: async () => [{ address: '10.1.2.3', family: 4 }] }).fetch('https://clinic.example/prices');
    assert.equal(named.result.class, 'refused-address');
    assert.equal(verdictFor({ kind: 'guide-link', url: 'https://clinic.example/prices' }, named.result, null).verdict, 'no-verdict');
  } finally { await other.close(); await srv.close(); }
});

test('fetch-and-run-logic-4: robots.txt that answers 5xx or times out means no fetch of that host; percent-encoding is normalised', async () => {
  const disallowAll = 'User-agent: *\nDisallow: /';
  let robots = (q, s) => { s.writeHead(503, { 'content-type': 'text/plain' }); s.end(disallowAll); };
  const srv = await localServer({ '/robots.txt': (q, s) => robots(q, s), '/a': htmlPage('Price $100'), '/caf%C3%A9': htmlPage('x'), '/b': htmlPage('Price $100') });
  try {
    for (const status of [500, 503]) {
      robots = (q, s) => { s.writeHead(status, { 'content-type': 'text/plain' }); s.end(disallowAll); };
      srv.hits.length = 0;
      const { result, attempts } = await fetcher().fetch(`${srv.base}/a`);
      assert.equal(result.class, 'robots-unavailable', String(status));
      assert.deepEqual(pageHits(srv.hits), [], String(status));
      assert.ok(attempts.some((a) => a.robots && a.url.endsWith('/robots.txt')), 'robots requests are logged');
      assert.equal(verdictFor({ kind: 'guide-link', url: `${srv.base}/a` }, result, null).reason, 'robots-unavailable');
    }
    robots = () => { /* never answers */ };
    srv.hits.length = 0;
    const hang = await fetcher({ timeoutMs: 300, retries: 0 }).fetch(`${srv.base}/a`);
    assert.equal(hang.result.class, 'robots-unavailable');
    assert.deepEqual(pageHits(srv.hits), []);
    // a 4xx means no rules
    robots = (q, s) => { s.writeHead(403); s.end(); };
    assert.equal((await fetcher().fetch(`${srv.base}/b`)).result.class, 'ok');
    // a non-ASCII rule blocks the percent-encoded path, however either is spelled
    robots = (q, s) => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end('User-agent: *\nDisallow: /café\n'); };
    srv.hits.length = 0;
    const cafe = await fetcher().fetch(`${srv.base}/café`);
    assert.deepEqual([cafe.result.class, cafe.result.detail], ['blocked', 'robots']);
    assert.deepEqual(pageHits(srv.hits), []);
  } finally { await srv.close(); }
  const g = (rule) => groupFor(parseRobots(`User-agent: *\n${rule}`), 'vitalityscoutbot');
  assert.ok(!isAllowed(g('Disallow: /prix-%c3%a9'), '/prix-%C3%A9'));
  assert.ok(!isAllowed(g('Disallow: /prix-é'), '/prix-%C3%A9'));
  assert.ok(!isAllowed(g('Disallow: /~joe'), '/%7Ejoe'));
  assert.ok(isAllowed(g('Disallow: /prix-é'), '/prix-e'));
  assert.equal(rob.normalizePath('/caf%c3%a9?q=%41'), '/caf%C3%A9?q=A');
});

test('fetch-and-run-logic-5: Retry-After is honoured, and after a 429 or 503 the host is left alone for the run', async () => {
  const srv = await localServer({
    '/busy': (q, s) => { s.writeHead(503, { 'retry-after': '120' }); s.end('busy'); },
    '/limited': (q, s) => { s.writeHead(429, { 'retry-after': '3600' }); s.end(); },
    '/p2': htmlPage('ok'), '/p3': htmlPage('ok'),
  });
  try {
    const t0 = Date.now();
    const f = fetcher();
    const busy = await f.fetch(`${srv.base}/busy`);
    assert.equal(busy.result.class, 'server-error');
    assert.equal(pageHits(srv.hits).filter((h) => h === '/busy').length, 1, 'a 503 is not retried');
    assert.ok(Math.abs(busy.result.notBefore - (t0 + 120000)) < 5000);
    const sib = await f.fetch(`${srv.base}/p2`);
    assert.equal(sib.result.class, 'deferred');
    assert.ok(!srv.hits.includes('/p2'));
    // 429: blocked, and the host's other pages are not requested in this run
    srv.hits.length = 0;
    const g = fetcher();
    const results = await Promise.all(['/limited', '/p2', '/p3'].map((p) => g.fetch(`${srv.base}${p}`)));
    assert.deepEqual(results.map((r) => r.result.class), ['blocked', 'deferred', 'deferred']);
    assert.deepEqual(pageHits(srv.hits), ['/limited']);
    assert.equal(verdictFor({ kind: 'guide-link', url: `${srv.base}/p2` }, results[1].result, null).verdict, 'no-verdict');
  } finally { await srv.close(); }
  // Retry-After as an HTTP date; the source is not due before it; www. and the bare name are one host
  assert.equal(fet.retryAfterMs(new Date(Date.parse('2026-12-16T12:00:00Z')).toUTCString(), Date.parse('2026-12-16T11:00:00Z')), 3600000);
  const now = Date.parse('2026-12-16T12:00:00Z');
  assert.ok(!due.isDue({ lastStatus: 'blocked', lastFetch: now - 40 * DAY, notBefore: now + 3600000 }, { priceFacts: 1 }, now));
  assert.ok(!due.isDue({ notBefore: now + 1 }, { priceFacts: 1 }, now));
  assert.equal(fet.hostKey('www.Clinic.com'), fet.hostKey('clinic.com'));
});

test('fetch-and-run-logic-7: stored bytes are decoded with the charset they were served with, and a late meta charset is found', async () => {
  const body = Buffer.concat([Buffer.from('<html><body><p>'), Buffer.from([0xb0, 0xa1, 0xb0, 0xdd]), Buffer.from(' 50,000 won</p></body></html>')]);
  const srv = await localServer({ '/kr': (q, s) => { s.writeHead(200, { 'content-type': 'text/html; charset=euc-kr' }); s.end(body); } });
  try {
    const f = fetcher();
    const { result } = await f.fetch(`${srv.base}/kr`);
    assert.equal(result.contentType, 'text/html; charset=euc-kr');
    assert.match(f.cache.text(result.hash), /가격 50,000 won/);
    // offline, with the Content-Type recorded: the same text
    assert.match(fet.textFromRaw(f.cache.raw(result.hash), result.contentType), /가격 50,000 won/);
    // offline without it (a row stored before it was recorded): no guess, keep the stored text
    assert.equal(fet.textFromRaw(f.cache.raw(result.hash), null), null);
    // the state keeps it, and a 304 keeps the one recorded before
    const db = st.openState(':memory:');
    st.saveSource(db, `${srv.base}/kr`, '127.0.0.1', result, null, 1);
    st.saveSource(db, `${srv.base}/kr`, '127.0.0.1', { class: 'not-modified', hash: result.hash }, null, 2);
    assert.equal(st.getSource(db, `${srv.base}/kr`).content_type, 'text/html; charset=euc-kr');
  } finally { await srv.close(); }
  // a meta charset after 4 KB of inline style
  const thai = Buffer.concat([Buffer.from(`<html><head><style>${'a{color:red}'.repeat(500)}</style><meta charset="windows-874"></head><body><p>`), Buffer.from([0xc3, 0xd2, 0xa4, 0xd2]), Buffer.from(' 1,500 THB</p></body></html>')]);
  assert.match(fet.textFromRaw(thai, ''), /ราคา 1,500 THB/);
  assert.equal(fet.declaredCharset('', Buffer.from('<html><head><!-- <meta charset="x-bogus"> --><meta charset="utf-8">')), 'utf-8');
});

test('fetch-and-run-logic-8: a page changes when its text changes, not its bytes; unreferenced snapshots are pruned', () => {
  const db = st.openState(':memory:');
  const u = 'https://clinic.example/prices';
  const save = (hash, textHash, now) => st.saveSource(db, u, 'clinic.example', { class: 'ok', hash, contentType: 'text/html' }, null, now, { textHash });
  save('a'.repeat(64), 't2:x', 1);
  save('b'.repeat(64), 't2:x', 2); // a rotated nonce: new bytes, same text
  assert.equal(st.getSource(db, u).last_changed, null);
  save('c'.repeat(64), 't3:y', 3); // a new text version: not a page change
  assert.equal(st.getSource(db, u).last_changed, null);
  save('d'.repeat(64), 't3:z', 4); // the words changed
  assert.equal(st.getSource(db, u).last_changed, 4);
  // pruning: keep referenced and recent snapshots, delete the rest
  const cache = new fet.SnapshotCache(tmp());
  const [keep, recent, old] = ['1', '2', '3'].map((c) => c.repeat(64));
  for (const h of [keep, recent, old]) cache.put(h, Buffer.from('<p>x</p>'), 'x');
  const past = (Date.now() - 30 * DAY) / 1000;
  for (const h of [keep, old]) for (const ext of ['raw', 'txt']) fs.utimesSync(cache._p(h, ext), past, past);
  assert.equal(cache.prune(new Set([keep]), 7 * DAY), 1);
  assert.deepEqual([cache.has(keep), cache.has(recent), cache.has(old)], [true, true, false]);
});

test('fetch-and-run-logic-10: a 304 on a page that needed a browser keeps that class', async () => {
  const spa = `<html><head><script src="/app.js"></script></head><body><div id="root"></div><script>${'y'.repeat(5000)}</script></body></html>`;
  const srv = await localServer({ '/spa': (q, s) => { if (q.headers['if-none-match'] === '"e1"') { s.writeHead(304); s.end(); return; } s.writeHead(200, { 'content-type': 'text/html', etag: '"e1"' }); s.end(spa); } });
  try {
    const f = fetcher();
    const a = await f.fetch(`${srv.base}/spa`);
    assert.equal(a.result.class, 'needs-browser');
    const b = await fetcher({ cache: f.cache }).fetch(`${srv.base}/spa`, { etag: a.result.etag, contentHash: a.result.hash, lastStatus: 'needs-browser' });
    assert.equal(b.attempts.at(-1).status, 304);
    assert.equal(b.result.class, 'needs-browser');
    assert.equal(verdictFor({ kind: 'clinic-price', words: 'DEXA $99' }, b.result, null).reason, 'needs-browser');
  } finally { await srv.close(); }
});

test('fetch-and-run-logic-11: the body of a PDF or an image is not downloaded', async () => {
  const pdf = Buffer.alloc(9e6, 0x41);
  const srv = await localServer({ '/x.pdf': (q, s) => { s.writeHead(200, { 'content-type': 'application/pdf', 'content-length': pdf.length }); s.end(pdf); } });
  try {
    const { result, attempts } = await fetcher().fetch(`${srv.base}/x.pdf`);
    assert.equal(result.class, 'unsupported-type');
    assert.equal(attempts.at(-1).bytes, 0);
    assert.equal(result.hash, null);
    assert.equal(verdictFor({ kind: 'dossier-source', url: `${srv.base}/x.pdf` }, result, null).verdict, 'alive');
  } finally { await srv.close(); }
});

test('audit-guide-facts-3: a deep link that lands on a site\'s home page is moved-to-home, not alive', () => {
  const link = (url) => ({ kind: 'guide-link', url });
  const cases = [
    ['https://news.bd.com/2025-03-06-Studies-Confirm-x', 'https://news.bd.com/'],
    ['https://www.airfarewatchdog.com/blog/?p=50036087', 'https://www.airfarewatchdog.com/'],
    ['https://www.idealimage.com/treatments/pricing', 'https://idealimage.com/'],
    ['https://tallyhealth.com/products/test-kit', 'https://tallyhealth.com/en-us'],
    // the index of the section the page was in
    ['https://www.aad.org/news/prp-therapy-for-hair-loss', 'https://www.aad.org/news'],
  ];
  for (const [from, to] of cases) {
    const v = verdictFor(link(from), { url: from, class: 'moved', finalUrl: to }, null);
    assert.deepEqual([v.verdict, v.finalUrl], ['moved-to-home', to], from);
    assert.ok(!ver.SUPPORTED.has(v.verdict));
  }
  // a move to another real page, or a home page linked as such, stays alive
  assert.equal(verdictFor(link('https://noom.com/med/pricing'), { url: 'https://noom.com/med/pricing', class: 'moved', finalUrl: 'https://noom.com/blog/glp1-cost' }, null).verdict, 'alive');
  assert.equal(verdictFor(link('https://clinic.example/'), { url: 'https://clinic.example/', class: 'moved', finalUrl: 'https://www.clinic.example/en' }, null).verdict, 'alive');
  assert.equal(verdictFor(link('https://a.example/x'), { url: 'https://a.example/x', class: 'ok', finalUrl: 'https://a.example/x' }, null).verdict, 'alive');
  assert.equal(verdictFor(link('https://h.example/gb/language/english/main/index.do'), { url: 'https://h.example/gb/language/english/main/index.do', class: 'moved', finalUrl: 'https://h.example/en/' }, null).verdict, 'alive');
  assert.equal(verdictFor(link('https://n.example/2017/07/13/story/amp/'), { url: 'https://n.example/2017/07/13/story/amp/', class: 'moved', finalUrl: 'https://n.example/2017/07/13/story/' }, null).verdict, 'alive');
  assert.equal(verdictFor(link('https://k.example/dental-implants/guide-2025'), { url: 'https://k.example/dental-implants/guide-2025', class: 'moved', finalUrl: 'https://k.example/guide-2025' }, null).verdict, 'alive');
});

test('audit-guide-facts-6: a link is dead only after failing on two runs at least 20 hours apart', () => {
  const link = { id: 'd1', kind: 'dossier-source', url: 'https://gov.example/a' };
  const H = 3600000;
  const t0 = Date.parse('2026-12-16T06:00:00Z');
  // the failure streak in state: kept through other failures, cleared by a read
  let row = {};
  const step = (cls, now) => { row = { failing_since: st.nextFailingSince(row, cls, now) }; return { class: cls, failingSince: row.failing_since, checkedAt: now }; };
  assert.equal(verdictFor(link, step('not-found', t0), null).verdict, 'failing-once');
  assert.equal(verdictFor(link, step('not-found', t0 + 6 * H), null).verdict, 'failing-once'); // same day
  assert.equal(verdictFor(link, step('timeout', t0 + 12 * H), null).verdict, 'no-verdict'); // never counts
  const v = verdictFor(link, step('dns-failure', t0 + 21 * H), null);
  assert.equal(v.verdict, 'dead');
  assert.equal(v.failingSince, new Date(t0).toISOString());
  assert.equal(verdictFor(link, step('ok', t0 + 30 * H), null).verdict, 'alive');
  assert.equal(verdictFor(link, step('not-found', t0 + 50 * H), null).verdict, 'failing-once'); // a new streak
  // network-class failures, 5xx, 429 and blocks never start a streak
  for (const cls of ['network-error', 'timeout', 'server-error', 'blocked', 'robots-unavailable', 'deferred']) assert.equal(st.nextFailingSince({}, cls, t0), null, cls);
  // a price page is gone (queued page-gone) only on the same rule
  assert.ok(!ver.goneConfirmed({ class: 'not-found', failingSince: t0, checkedAt: t0 }));
  assert.ok(ver.goneConfirmed({ class: 'not-found', failingSince: t0, checkedAt: t0 + 20 * H }));
  // state: the streak is saved with the source
  const db = st.openState(':memory:');
  st.saveSource(db, link.url, 'gov.example', { class: 'not-found', status: 404 }, null, t0);
  st.saveSource(db, link.url, 'gov.example', { class: 'timeout' }, null, t0 + 3 * H);
  assert.equal(st.getSource(db, link.url).failing_since, t0);
  st.saveFact(db, link, { verdict: 'failing-once', reason: 'not-found' }, t0);
  assert.equal(st.allFacts(db)[0].first_seen_missing, null);
});
