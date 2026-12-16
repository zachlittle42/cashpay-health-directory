// Pure parts of the data-freshness verifier (scripts/freshness). No network.
// Run: npm run test:freshness
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  htmlToText, norm, preparePage, wordsOnPage, extractAmounts, parseNumCandidates,
  priceFingerprint, looksScriptRendered, fragments,
} from '../scripts/freshness/lib/text.mjs';
import { parseRobots, groupFor, isAllowed } from '../scripts/freshness/lib/robots.mjs';
import { tierOf, isDue, DAY } from '../scripts/freshness/lib/due.mjs';
import { verdictFor } from '../scripts/freshness/lib/verify.mjs';
import { materiallyMoved } from '../scripts/freshness/lib/fetcher.mjs';
import { guideFactsFromSource, guideFamily } from '../scripts/freshness/lib/export.mjs';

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

test('fragments split ledger evidence on its joiners', () => {
  assert.deepEqual(fragments('a b ... c d'), ['a b', 'c d']);
  assert.deepEqual(fragments('x 1; y 2 / z 3'), ['x 1', 'y 2', 'z 3']);
});

test('parseNumCandidates reads both separator conventions', () => {
  assert.deepEqual(parseNumCandidates('11.000.000'), [11000000]);
  assert.deepEqual(parseNumCandidates('1,200.50'), [1200.5]);
  assert.deepEqual(parseNumCandidates('12.50'), [12.5]);
  assert.deepEqual(parseNumCandidates('1.200').sort(), [1.2, 1200].sort());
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

test('verdicts', () => {
  const page = preparePage('Hair transplant\nfrom $3,899 all-inclusive\nReceding hairline | $3,899 | $6,300');
  const ok = { class: 'ok' };
  const price = (words) => ({ kind: 'clinic-price', words, amounts: extractAmounts(words).map((a) => a.values) });
  assert.equal(verdictFor(price('from $3,899 all-inclusive'), ok, page).verdict, 'confirmed');
  assert.equal(verdictFor(price('Hairline | $3,899 | $6,300 | -40%'), ok, page).verdict, 'numbers-only');
  assert.equal(verdictFor(price('from $3,799'), ok, page).verdict, 'changed');
  assert.deepEqual(verdictFor(price('from $3,799'), { class: 'blocked' }, null), { verdict: 'no-verdict', reason: 'blocked' });
  const num = (v) => ({ kind: 'guide-number', words: null, amounts: [extractAmounts(v)[0].values] });
  assert.equal(verdictFor(num('$6,300'), ok, page).verdict, 'value-found');
  assert.equal(verdictFor(num('$7,900'), ok, page).verdict, 'not-found');
  assert.equal(verdictFor({ kind: 'guide-link' }, { class: 'not-found' }, null).verdict, 'dead');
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
