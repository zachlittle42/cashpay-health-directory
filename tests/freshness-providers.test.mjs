// The hand-typed provider listings (src/lib/providers-*.ts) as facts of the freshness verifier
// (scripts/freshness): one provider-link per listing, one provider-number per currency amount
// typed in its pricingDisplay or pricingNotes, checked on the listing's page, the pricing pages
// of its site (provider-pages.json) and the pages its clinic's price rows cite. No network:
// every page here is synthetic.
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
import * as pp from '../scripts/freshness/lib/provider-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'freshness-pv-'));
const OK = { class: 'ok' };
const html = (body) => txt.preparePage(txt.htmlToText(`<html><body>${body}</body></html>`));

/** A repository holding only provider stores: files { name: [listings] }. */
function providerRoot(files) {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'src/lib'), { recursive: true });
  for (const [name, list] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, 'src/lib', `providers-${name}.ts`),
      `export const a = ${JSON.stringify(list)};\nexport const all = [...a];\nexport default { a };\n`);
  }
  return root;
}
const listing = (over = {}) => ({
  id: 'c_0000000001', slug: 'acme', name: 'Acme', category: 'labs', description: 'Panels from $10.',
  pricingDisplay: '$99/month', pricingNotes: 'Billed annually at $999. Extra tests $49 each; extra tests $49 each.',
  pricingComparison: 'vs $1,000+ at a hospital', url: 'https://acme.example/', ourTake: 'At $99 a month it is fair.',
  pros: ['Only $99'], cons: ['$49 add-ons'], recoveryNotes: 'About $20 a day.', lastVerified: '2024-12-21', ...over,
});

let realCache = null;
const real = () => (realCache ??= exp.exportAll(ROOT));

test('PV-1: the real export yields a link per listing and the typed amounts, above their floors, with unique stable ids', () => {
  const all = real();
  const links = all.filter((f) => f.kind === 'provider-link');
  const nums = all.filter((f) => f.kind === 'provider-number');
  assert.ok(links.length >= exp.FLOORS['provider-link'], `${links.length} provider links`);
  assert.ok(nums.length >= exp.FLOORS['provider-number'], `${nums.length} provider numbers`);
  // floors sit close under the counts: a store that lost most of its listings stops the export
  assert.ok(exp.FLOORS['provider-link'] >= links.length * 0.85 && exp.FLOORS['provider-number'] >= nums.length * 0.8);
  const listings = exp.providerListings(ROOT);
  assert.equal(new Set(listings.map((l) => l.listing.slug)).size, listings.length, 'a listing is counted once, whichever exports hold it');
  assert.equal(links.length + exp.providerSkipped(listings).length, listings.length);
  assert.equal(new Set(links.map((f) => f.slug)).size, links.length, 'one link per listing');
  for (const f of links) assert.match(f.url, /^https?:\/\//);
  const ids = all.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  const prov = (list) => list.filter((f) => exp.PROVIDER_KINDS.has(f.kind)).map((f) => f.id);
  assert.deepEqual(prov(exp.exportAll(ROOT)), prov(all), 'stable between two exports');
  // the facts carry what the report and a reader need
  const clinicUrls = new Map();
  for (const f of all.filter((x) => x.kind === 'clinic-price')) { if (!clinicUrls.has(f.entity)) clinicUrls.set(f.entity, new Set()); clinicUrls.get(f.entity).add(f.url); }
  const pages = exp.loadProviderPages(ROOT);
  for (const f of nums) {
    for (const k of ['entity', 'slug', 'name', 'category', 'field', 'value', 'context', 'near', 'file']) assert.ok(f[k], `${f.id} has ${k}`);
    assert.ok(exp.PROVIDER_PRICE_FIELDS.includes(f.field));
    const l = listings.find((x) => x.listing.slug === f.slug).listing;
    assert.equal(f.context, l[f.field]);
    assert.ok(f.context.includes(f.value) && f.near.includes(f.value));
    assert.equal(f.lastVerified, l.lastVerified);
    assert.equal(f.sources[0].role, 'listing');
    assert.equal(f.sources[0].url, f.url);
    const roles = f.sources.map((s) => s.role);
    assert.deepEqual(roles, [...roles].sort((a, b) => ['listing', 'pricing', 'store'].indexOf(a) - ['listing', 'pricing', 'store'].indexOf(b)), 'roles in order');
    assert.ok(roles.filter((r) => r === 'pricing').length <= exp.PROVIDER_PAGES_MAX);
    assert.equal(new Set(f.sources.map((s) => s.url)).size, f.sources.length);
    for (const s of f.sources.filter((x) => x.role === 'store')) assert.ok(clinicUrls.get(f.entity)?.has(s.url), 'a store page is cited by a price row of the same clinic id');
    for (const s of f.sources.filter((x) => x.role === 'pricing')) assert.ok(pages[f.slug].pages.includes(s.url));
  }
  // listings that share an id with price rows get their store pages
  assert.ok(nums.some((f) => f.sources.some((s) => s.role === 'store')));
  // only the two price fields
  assert.deepEqual([...new Set(nums.map((f) => f.field))].sort(), ['pricingDisplay', 'pricingNotes']);
});

test('PV-2: amounts of pricingComparison and the editorial fields are not exported; ids follow the field, the amount and its occurrence', () => {
  const root = providerRoot({ x: [listing(), listing({ slug: 'acme-two' }), listing({ id: 'c_0000000002', slug: 'ftp', url: 'ftp://acme.example/' })] });
  const listings = exp.providerListings(root);
  assert.equal(listings.length, 3, 'the same object under three exports is one listing');
  assert.deepEqual(exp.providerSkipped(listings), ['ftp'], 'a url that is not an http address is skipped and counted');
  const facts = exp.providerFacts(root, { pages: {} });
  const links = facts.filter((f) => f.kind === 'provider-link');
  const nums = facts.filter((f) => f.kind === 'provider-number');
  assert.equal(links.length, 2);
  // $99, $999, $49, $49 per listing: nothing from pricingComparison ($1,000), description, ourTake, pros, cons, recoveryNotes
  assert.deepEqual(nums.filter((f) => f.slug === 'acme').map((f) => `${f.field} ${f.value}`), ['pricingDisplay $99', 'pricingNotes $999', 'pricingNotes $49', 'pricingNotes $49']);
  assert.ok(!nums.some((f) => ['$1,000', '$10', '$20'].includes(f.value)));
  // unique: the second $49 of the field, and the same fields of another listing with the same id
  assert.equal(new Set(facts.map((f) => f.id)).size, facts.length);
  // stable, and moved only by what identifies the amount
  const again = exp.providerFacts(root, { pages: {} });
  assert.deepEqual(again.map((f) => f.id), facts.map((f) => f.id));
  const edited = exp.providerFacts(providerRoot({ x: [listing({ pricingNotes: 'Billed annually at $999. Extra tests $59 each; extra tests $49 each.' })] }), { pages: {} });
  const id = (list, field, value, i = 0) => list.filter((f) => f.slug === 'acme' && f.field === field && f.value === value)[i]?.id;
  assert.equal(id(edited, 'pricingDisplay', '$99'), id(facts, 'pricingDisplay', '$99'), 'another field changed: the display amount keeps its id');
  assert.notEqual(id(edited, 'pricingNotes', '$999'), id(facts, 'pricingNotes', '$999'), 'its own field changed: a new id');
  const comp = exp.providerFacts(providerRoot({ x: [listing({ pricingComparison: 'vs $5,000' })] }), { pages: {} });
  assert.deepEqual(comp.map((f) => f.id), facts.filter((f) => f.slug === 'acme').map((f) => f.id), 'pricingComparison is not part of any id');
  // the words around the amount: its own sentence of the field
  assert.equal(nums.find((f) => f.value === '$999').near, 'Billed annually at $999.');
});

test('PV-3: candidate pages: the listing, then at most 3 pricing pages of the watchlist, then the pages its price rows cite', () => {
  const root = providerRoot({ x: [listing()] });
  const pages = { acme: { id: 'c_0000000001', pages: ['https://acme.example/', 'https://acme.example/pricing', 'https://acme.example/plans', 'https://acme.example/fees', 'https://acme.example/costs'] }, ghost: { id: 'c_9', pages: ['https://ghost.example/pricing'] } };
  const clinicFacts = [
    { kind: 'clinic-price', entity: 'c_0000000001', url: 'https://acme.example/plans' },
    { kind: 'clinic-price', entity: 'c_0000000001', url: 'https://acme.example/locations/ny' },
    { kind: 'clinic-price', entity: 'c_0000000001', url: 'https://acme.example/locations/ny' },
    { kind: 'clinic-price', entity: 'c_other', url: 'https://other.example/' },
  ];
  const f = exp.providerFacts(root, { pages, clinicFacts }).find((x) => x.kind === 'provider-number');
  assert.deepEqual(f.sources, [
    { url: 'https://acme.example/', role: 'listing' },
    { url: 'https://acme.example/pricing', role: 'pricing' },
    { url: 'https://acme.example/plans', role: 'pricing' },
    { url: 'https://acme.example/locations/ny', role: 'store' },
  ]);
  // a listing with no entry has no pricing candidates; an entry with no listing is ignored
  const bare = exp.providerFacts(root, { pages: {}, clinicFacts: [] }).find((x) => x.kind === 'provider-number');
  assert.deepEqual(bare.sources, [{ url: 'https://acme.example/', role: 'listing' }]);
});

test('PV-4: the pricing-page picker keeps links to the same site that name prices, path before text, shorter first, at most 3', () => {
  const page = `<nav>
    <a href="/">Home</a>
    <a href="https://acme.example/">Acme</a>
    <a href="https://www.acme.example">Acme again</a>
    <a href="/about">About</a>
    <a href="/our-plans/compare-all-of-them">Compare</a>
    <a href="/membership">Join</a>
    <a href="/how-it-works">See our prices</a>
    <a href="/pricing#top">Pricing</a>
    <a href="/pricing">Pricing again</a>
    <a href="https://shop.acme.example/fees">Fees</a>
    <a href="https://other.example/pricing">Their pricing</a>
    <a href="/files/price-list.pdf">Price list (PDF)</a>
    <a href="mailto:x@acme.example">Write about prices</a>
    <a href="/blog/long">Read our long article about how the cost of care went up and what our plans for next year look like in detail</a>
  </nav><script>var a = '<a href="/secret-pricing">x</a>';</script><!-- <a href="/old-pricing">old</a> -->`;
  const picked = pp.pickPricingPages(page, 'https://acme.example/', { siteUrl: 'https://acme.example/' });
  assert.deepEqual(picked, ['https://shop.acme.example/fees', 'https://acme.example/pricing', 'https://acme.example/membership']);
  // with room for more: path matches, by length, then the text match
  const all = pp.pickPricingPages(page, 'https://acme.example/', { max: 10 });
  assert.deepEqual(all, ['https://shop.acme.example/fees', 'https://acme.example/pricing', 'https://acme.example/membership', 'https://acme.example/our-plans/compare-all-of-them', 'https://acme.example/how-it-works']);
  // never the listing's own page, also where it landed
  assert.deepEqual(pp.pickPricingPages('<a href="/pricing">Pricing</a><a href="/es/precios">Precios</a>', 'https://acme.example/pricing', { siteUrl: 'https://acme.example/pricing' }), ['https://acme.example/es/precios']);
  assert.deepEqual(pp.pickPricingPages('<a href="/en/plans">Plans</a>', 'https://acme.example/en/plans', { siteUrl: 'https://acme.example/', exclude: ['https://acme.example/en/plans/'] }), []);
  // other languages, relative links against the page read, entities
  assert.deepEqual(pp.pickPricingPages('<a href="fiyatlar">Fiyatlar</a> <a href="../tarifas/">x</a> <a href="/servicos/precos">x</a> <a href="/x?a=1&amp;b=2">Tarifas y precios</a>', 'https://clinic.example/tr/sac/', { max: 10 }),
    ['https://clinic.example/tr/tarifas/', 'https://clinic.example/servicos/precos', 'https://clinic.example/tr/sac/fiyatlar', 'https://clinic.example/x?a=1&b=2']);
  // words that hold a price word and name no prices
  assert.deepEqual(pp.pickPricingPages('<a href="/success-rates">IVF success rates</a><a href="/about">Success Rates</a><a href="/plan-your-trip">Plan your trip</a><a href="/ivf-cost">IVF</a>', 'https://ivf.example/'), ['https://ivf.example/ivf-cost']);
  // the words inside a longer segment; sign-in, cart, checkout, posts and questions; shop actions
  assert.deepEqual(pp.pickPricingPages([
    '<a href="/blog/bariatric-surgery-success-rates">Costs and success rates</a>',
    '<a href="/membership/member_login.asp">LOGIN</a>',
    '<a href="/product/test/?add-to-cart=1&amp;quantity=1">Purchase the Complete Care Package</a>',
    '<a href="/checkout?coupon=X1">Membership now $179</a>',
    '<a href="/patients/faqs/">Fees and insurance</a>',
    '<a href="/articles/what-ivf-costs">IVF costs</a>',
    '<a href="/ivf-success-rates-2025">Results</a>',
    '<a href="/membership">Membership</a>',
    '<a href="/en/prices/article/price-list/87">Price list</a>',
  ].join(''), 'https://clinic.example/', { max: 10 }), ['https://clinic.example/membership', 'https://clinic.example/en/prices/article/price-list/87']);
  // a page with no such link: none
  assert.deepEqual(pp.pickPricingPages('<a href="/about">About</a>', 'https://acme.example/'), []);
  assert.deepEqual(pp.linksOf('<a href="/x" aria-label="Plans"><img src="i.png"></a>', 'https://a.example/'), [{ url: 'https://a.example/x', text: 'Plans' }]);
});

test('PV-5: the watchlist keeps a listing whose page could not be read, drops slugs with no listing, and sorts', () => {
  const listings = [{ id: 'c_2', slug: 'b', url: 'https://b.example/' }, { id: 'c_1', slug: 'a', url: 'https://a.example/' }, { id: 'c_3', slug: 'c', url: 'https://c.example/' }];
  const previous = { a: { id: 'c_1', pages: ['https://a.example/old-pricing'] }, b: { id: 'c_2', pages: ['https://b.example/pricing'] }, gone: { id: 'c_9', pages: ['https://gone.example/pricing'] } };
  const out = pp.mergeProviderPages(listings, new Map([['b', []], ['c', ['https://c.example/plans']]]), previous);
  assert.deepEqual(Object.keys(out), ['a', 'b', 'c']);
  assert.deepEqual(out, { a: { id: 'c_1', pages: ['https://a.example/old-pricing'] }, b: { id: 'c_2', pages: [] }, c: { id: 'c_3', pages: ['https://c.example/plans'] } });
  // the committed file is the command's output: keys sorted, each listing known, at most 3 pages of its own site
  const file = exp.loadProviderPages(ROOT);
  const slugs = new Map(exp.providerListings(ROOT).map(({ listing: l }) => [l.slug, l]));
  assert.deepEqual(Object.keys(file), Object.keys(file).sort());
  for (const [slug, e] of Object.entries(file)) {
    assert.ok(slugs.has(slug), slug);
    assert.equal(e.id, slugs.get(slug).id);
    assert.ok(e.pages.length <= exp.PROVIDER_PAGES_MAX);
    for (const u of e.pages) assert.equal(ver.siteOf(new URL(u).hostname), ver.siteOf(new URL(slugs.get(slug).url).hostname));
  }
});

const num = (over = {}) => ({
  id: 'n1', kind: 'provider-number', entity: 'c_1', slug: 'acme', value: '$99', currency: 'USD', amounts: [[99]], context: '$99/month', near: '$99/month',
  url: 'https://acme.example/', sources: [{ url: 'https://acme.example/', role: 'listing' }, { url: 'https://acme.example/pricing', role: 'pricing' }, { url: 'https://acme.example/ny', role: 'store' }], ...over,
});
const checks = (f, pages) => f.sources.map((s) => ver.candidateCheck(f, s, pages[s.url]?.fetched || OK, pages[s.url]?.page ?? pages[s.url] ?? null));
const ld = (price) => `<script type="application/ld+json">{"@type":"Offer","price":"${price}","priceCurrency":"USD"}</script>`;

test('PV-6: one verdict from every role; structured data and hidden text are no support', () => {
  const f = num();
  const none = html('<p>Plans for everyone.</p><p>Basic $49 per month</p>');
  const blocked = { fetched: { class: 'blocked' }, page: null };
  // found on the pricing page: value-found, match pricing
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': none, 'https://acme.example/pricing': html('<p>Membership</p><p>$99 / month</p>'), 'https://acme.example/ny': none })),
    { verdict: 'value-found', match: 'pricing', via: 'https://acme.example/pricing' });
  // on the listing page and a store page: the first role in order
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': html('<p>$99 a month</p>'), 'https://acme.example/pricing': blocked, 'https://acme.example/ny': html('<p>$99 per month</p>') })),
    { verdict: 'value-found', match: 'listing', via: 'https://acme.example/' });
  // only on a store page
  assert.equal(ver.combineCandidates(f, checks(f, { 'https://acme.example/': none, 'https://acme.example/pricing': none, 'https://acme.example/ny': html('<p>Monthly plan $99</p>') })).match, 'store');
  // only in embedded data: number-present, never value-found (decision D)
  const data = txt.preparePage(txt.htmlToText(`<html><body><p>Plans</p><p>Basic $49 per month</p>${ld(99)}</body></html>`));
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': none, 'https://acme.example/pricing': data, 'https://acme.example/ny': none })),
    { verdict: 'number-present', match: 'structured-data', role: 'pricing', via: 'https://acme.example/pricing' });
  // only in hidden text: no verdict
  const hidden = html('<p>Plans $49 per month</p><div style="display:none">Old plan $99 per month</div>');
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': hidden, 'https://acme.example/pricing': none, 'https://acme.example/ny': none })),
    { verdict: 'no-verdict', reason: 'only-in-hidden-text', role: 'listing', via: 'https://acme.example/' });
  // in the visible text far from any word of its field: number only
  const far = html('<p>Shipping</p><p>a</p><p>b</p><p>c</p><p>d</p><p>e</p><p>Express shipping $99</p>');
  assert.deepEqual(ver.combineCandidates(num({ context: 'Annual lab panel $99', near: 'Annual lab panel $99' }), checks(f, { 'https://acme.example/': far, 'https://acme.example/pricing': none, 'https://acme.example/ny': none })),
    { verdict: 'number-present', match: 'amount-only', role: 'listing', via: 'https://acme.example/' });
});

test('PV-7: not found on the pages that could be read; no page read is no verdict; a page of an earlier find unread holds it', () => {
  const f = num();
  const none = html('<p>Basic $49 per month</p>');
  const blocked = { fetched: { class: 'blocked' }, page: null };
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': none, 'https://acme.example/pricing': blocked, 'https://acme.example/ny': none })),
    { verdict: 'not-found', pagesRead: 2, pagesUnread: 1 });
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': blocked, 'https://acme.example/pricing': blocked, 'https://acme.example/ny': blocked })),
    { verdict: 'no-verdict', reason: 'blocked' });
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': blocked, 'https://acme.example/pricing': { fetched: { class: 'timeout' }, page: null }, 'https://acme.example/ny': blocked })),
    { verdict: 'no-verdict', reason: 'no-page-readable' });
  // a page with no amount at all in its HTML is not read for prices
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': html('<p>Book now</p>'), 'https://acme.example/pricing': blocked, 'https://acme.example/ny': blocked })),
    { verdict: 'no-verdict', reason: 'no-page-readable' });
  assert.deepEqual(ver.combineCandidates(f, checks(f, { 'https://acme.example/': none, 'https://acme.example/pricing': blocked, 'https://acme.example/ny': none }), { foundOn: 'https://acme.example/pricing', confirmed: true }),
    { verdict: 'no-verdict', reason: 'found-page-unread', via: 'https://acme.example/pricing' });
  assert.deepEqual(ver.combineCandidates(f, []), { verdict: 'no-verdict', reason: 'not-fetched' });
  // a guide number keeps its own rule: an alternative's hit is no support while its primary lacks it
  const g = { ...f, kind: 'guide-number', sources: [{ url: 'https://acme.example/', role: 'primary' }, { url: 'https://acme.example/pricing', role: 'alternative' }] };
  assert.equal(ver.combineCandidates(g, checks(g, { 'https://acme.example/': none, 'https://acme.example/pricing': html('<p>$99 per month</p>') })).reason, 'only-on-alternative');
});

test('PV-8: provider links are links: verdicts, dead and failing lists, counted in their own block; provider numbers never in the oldest list', () => {
  const link = { id: 'l1', kind: 'provider-link', entity: 'c_1', slug: 'acme', url: 'https://acme.example/', family: 'providers' };
  assert.ok(ver.LINK_KINDS.has('provider-link') && ver.MULTI_SOURCE_KINDS.has('provider-number'));
  assert.deepEqual(ver.verdictFor(link, { class: 'ok' }, null), { verdict: 'alive', reason: 'ok' });
  assert.equal(ver.verdictFor(link, { class: 'not-found', failingSince: 0, checkedAt: 21 * 3600000 }, null).verdict, 'dead');
  const db = st.openState(':memory:');
  st.saveFact(db, link, { verdict: 'failing-once', reason: 'not-found' }, 1);
  st.saveFact(db, num(), { verdict: 'not-found' }, 1);
  const r = rep.buildReport({ runId: 'r', mode: 'full', started: 0, finished: 2, checked: [{ fact: link, v: { verdict: 'failing-once', reason: 'not-found' } }, { fact: { ...num(), family: 'providers' }, v: { verdict: 'not-found' } }],
    sources: [], stateFacts: st.allFacts(db), changeQueue: [], priceFp: { pages: 0, changed: 0 } });
  assert.deepEqual(r.failingLinks, [{ kind: 'provider-link', entity: 'c_1', url: 'https://acme.example/', reason: 'not-found' }]);
  // state.links stays the links of guides and destination pages; a provider link is counted
  // under the provider block (PV-9)
  assert.equal(r.state.links.total, 0);
  assert.equal(r.state.links.failingOnce, 0);
  assert.deepEqual(r.state.otherFacts['provider-number'].links, { total: 1, listings: 1, byVerdict: { 'failing-once': 1 } });
  assert.deepEqual(r.oldest, []);
  assert.deepEqual(r.numbersToCheck, [], 'numbers to check are the guides\' only');
  assert.deepEqual(r.facts.byFamily.providers, { 'failing-once': 1, 'not-found': 1 });
});

test('PV-9: the state roll-up by listing, category and month, the roles found on, and the digest sentence', () => {
  const db = st.openState(':memory:');
  const L = (slug, category, lastVerified) => ({ entity: `c_${slug}`, slug, category, lastVerified });
  let n = 0;
  const save = (l, v, extra = {}) => st.saveFact(db, { ...num(), ...l, id: `n${++n}` }, { ...v, ...extra }, 1);
  const a = L('a', 'labs', '2024-12-21'), b = L('b', 'labs', '2026-06-25'), c = L('c', 'dental', '2026-06-25'), d = L('d', 'dental', '2024-12-21'), e = L('e', 'iv', '2026-06-25');
  save(a, { verdict: 'value-found', match: 'listing', via: 'x' }); save(a, { verdict: 'value-found', match: 'pricing', via: 'y' });
  save(b, { verdict: 'value-found', match: 'store', via: 'z' }); save(b, { verdict: 'not-found' }); save(b, { verdict: 'not-found' });
  save(c, { verdict: 'not-found' }); save(c, { verdict: 'no-verdict', reason: 'blocked' });
  save(d, { verdict: 'no-verdict', reason: 'blocked' }); save(d, { verdict: 'no-verdict', reason: 'needs-browser' });
  save(e, { verdict: 'value-found', match: 'listing', via: 'x' }); save(e, { verdict: 'number-present', match: 'structured-data', role: 'pricing', via: 'y' });
  for (const [l, v] of [[a, 'alive'], [b, 'alive'], [c, 'dead'], [d, 'no-verdict'], [e, 'alive'], [L('f', 'iv', '2026-06-25'), 'alive']]) {
    st.saveFact(db, { id: `l_${l.slug}`, kind: 'provider-link', url: `https://${l.slug}.example/`, ...l }, { verdict: v }, 1);
  }
  const s = rep.stateBlock(st.allFacts(db), [], 5);
  const p = s.otherFacts['provider-number'];
  assert.equal(p.rows, 11);
  assert.deepEqual(p.foundOn, { listing: 2, pricing: 1, store: 1 });
  assert.deepEqual(p.numberPresent, { 'structured-data': 1 });
  assert.deepEqual(p.noVerdictByReason, { blocked: 2, 'needs-browser': 1 });
  assert.deepEqual(p.listings, { total: 5, allFound: 1, someNotFound: 2, notReadable: 1, other: 1 });
  assert.deepEqual(p.byCategory, {
    dental: { total: 2, allFound: 0, someNotFound: 1, notReadable: 1, other: 0 },
    iv: { total: 1, allFound: 0, someNotFound: 0, notReadable: 0, other: 1 },
    labs: { total: 2, allFound: 1, someNotFound: 1, notReadable: 0, other: 0 },
  });
  assert.deepEqual(p.byLastVerifiedMonth, {
    '2024-12': { total: 2, allFound: 1, someNotFound: 0, notReadable: 1, other: 0 },
    '2026-06': { total: 3, allFound: 0, someNotFound: 2, notReadable: 0, other: 1 },
  });
  assert.deepEqual(p.toCheck, [{ slug: 'b', notFound: 2, total: 3 }, { slug: 'c', notFound: 1, total: 2 }]);
  assert.deepEqual(p.links, { total: 6, listings: 6, byVerdict: { alive: 4, dead: 1, 'no-verdict': 1 } });
  // provider links are counted here only, not with the links of guides and destination pages
  assert.equal(s.links.total, 0);
  assert.equal(s.links.dead, 0);
  const r = { runId: 'r', mode: 'full', finished: new Date(5).toISOString(), durationMin: 0, sources: { total: 0, hosts: 0, byClass: {} }, ledgers: { checked: false },
    facts: { byKind: {}, noVerdictReasons: {}, byFamily: {} }, clinicPriceQuotes: {}, clinicPriceWindow: {}, clinicPriceConfirmed: {}, changeQueueBy: {}, oldest: [], numbersToCheckByGuide: [], numbersToCheck: [], blockingDomains: [], state: s };
  const line = rep.digest(r).split('\n').find((x) => x.startsWith('**Provider listings (state):**'));
  assert.ok(line);
  assert.match(line, /6 listings; their links: alive 4, failing once 0, dead 1/);
  assert.match(line, /11 amounts typed in the prices of 5 listings: appear on the provider's site 4 \(on the listing's page 2, on a pricing page of its site 1, on a page a price row cites 1\); number only 1/);
  assert.match(line, /on none of the pages that could be read 3; no verdict 3 \(blocked 2, needs-browser 1\)/);
  assert.match(line, /By listing: every amount appears 1, at least one on none of the pages read 2, no page readable 1, other 1\. Most not found: b 2\/3, c 1\/2/);
  // the wording rule: an amount appears on the provider's site; nothing here is verified or confirmed
  assert.doesNotMatch(line, /verif|confirm/i);
  // a state without provider facts has no provider block
  const plain = st.openState(':memory:');
  st.saveFact(plain, { id: 'g', kind: 'guide-number', url: 'https://g.example/', sources: [] }, { verdict: 'value-found', match: 'guide' }, 1);
  assert.deepEqual(Object.keys(rep.stateBlock(st.allFacts(plain), [], 5).otherFacts), ['guide-number']);
});

test('PV-10: a provider number is a price fact: every candidate page is fetched and weekly', () => {
  assert.ok(due.PRICE_KINDS.has('provider-number'));
  const f = num();
  assert.deepEqual(due.fetchUrls(f), ['https://acme.example/', 'https://acme.example/pricing', 'https://acme.example/ny']);
  const link = { id: 'l1', kind: 'provider-link', url: 'https://acme.example/' };
  const byUrl = due.groupForFetch([link, f]);
  assert.deepEqual([...byUrl.keys()], ['https://acme.example/', 'https://acme.example/pricing', 'https://acme.example/ny']);
  const now = 100 * due.DAY;
  const src = { lastFetch: now - 8 * due.DAY, lastStatus: 'ok' };
  const priceFacts = (u) => byUrl.get(u).filter((x) => due.PRICE_KINDS.has(x.kind)).length;
  assert.equal(due.tierOf(src, { priceFacts: priceFacts('https://acme.example/pricing') }, now), 'weekly');
  assert.equal(due.tierOf(src, { priceFacts: priceFacts('https://acme.example/') }, now), 'weekly', 'the listing page carries its amounts');
  assert.equal(due.tierOf(src, { priceFacts: due.groupForFetch([link]).get('https://acme.example/').filter((x) => due.PRICE_KINDS.has(x.kind)).length }, now), 'monthly', 'a link alone stays monthly');
  assert.equal(due.isDue(src, { priceFacts: 1 }, now), true);
});

test('PV-11: an empty or broken watchlist file is no watchlist, with a warning; the export goes on', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv11-'));
  const file = path.join(root, exp.PROVIDER_PAGES_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const warn = console.warn;
  const warnings = [];
  console.warn = (m) => warnings.push(String(m));
  try {
    assert.deepEqual(exp.loadProviderPages(root), {}); // missing: no warning
    assert.equal(warnings.length, 0);
    for (const body of ['', '{"a": {"id": "x", "pages": [', '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> b\n']) {
      fs.writeFileSync(file, body);
      assert.deepEqual(exp.loadProviderPages(root), {});
    }
    assert.equal(warnings.length, 3);
    assert.match(warnings[0], /provider-pages/);
    fs.writeFileSync(file, '{"a-slug": {"id": "x", "pages": ["https://a.example/pricing"]}}');
    assert.deepEqual(exp.loadProviderPages(root), { 'a-slug': { id: 'x', pages: ['https://a.example/pricing'] } });
  } finally {
    console.warn = warn;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
