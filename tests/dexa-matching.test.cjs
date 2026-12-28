// Offline test of the actual directory, finder response and JSX produced by the route components.
// Compile the tracked TypeScript in memory using this project's existing TypeScript dependency.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const source = path.join(__dirname, '..', 'src');
const original = Module._load;
const old = { '.ts': require.extensions['.ts'], '.tsx': require.extensions['.tsx'] };
Module._load = function (request, parent, isMain) {
  return original.call(this, request.startsWith('@/') ? path.join(source, request.slice(2)) : request, parent, isMain);
};
for (const ext of Object.keys(old)) {
  require.extensions[ext] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, file);
}
after(() => {
  Module._load = original;
  for (const [ext, fn] of Object.entries(old)) {
    if (fn) require.extensions[ext] = fn;
    else delete require.extensions[ext];
  }
});

const directory = require('@/data/dexa-clinics-index');
const pricing = require('@/lib/pricing');
const hub = require('@/app/dexa-scans/page');
const state = require('@/app/dexa-scans/[state]/page');
const city = require('@/app/dexa-scans/[state]/[city]/page');
const finder = require('@/app/find/data/[service]/route');
const elements = item => Array.isArray(item) ? item.flatMap(elements)
  : React.isValidElement(item) ? [item, ...elements(item.props.children)] : [];
const section = (tree, id) => elements(tree).find(e => e.type === 'section' && e.props.id === id);
const schema = tree => JSON.parse(elements(tree).find(e => e.type === 'script' && e.props.type === 'application/ld+json').props.dangerouslySetInnerHTML.__html);
const props = (state, city) => ({ params: Promise.resolve({ state, city }) });
const rows = directory.allDexaClinics;
const matching = rows.filter(c => c.scanTypes.includes('DEXA'));
const key = c => [c.stateSlug, c.citySlug, c.id].join('/');

test('all city routes survive while DEXA actions and maps only reach matching clinics', async () => {
  const routes = await city.generateStaticParams();
  assert.equal(routes.length, 20);
  assert.equal(new Set(routes.map(r => r.state + '/' + r.city)).size, 20);
  const seen = [], other = [];
  for (const r of routes) {
    const args = props(r.state, r.city);
    const tree = await city.default(args);
    const page = section(tree, 'dexa-listings');
    const relevant = matching.filter(c => c.stateSlug === r.state && c.citySlug === r.city);
    const expected = relevant.map(c => c.id).sort();
    const actions = elements(page).filter(e => e.props.placement === 'dexa_city_card');
    assert.deepEqual(actions.map(e => e.props.clinicId).sort(), expected);
    assert.ok(actions.every(e => e.props.service === 'DEXA scan'));
    assert.deepEqual(elements(page).find(e => e.props.service === 'dexa').props.clinics.map(c => c.id).sort(), expected);
    const metadata = await city.generateMetadata(args);
    assert.equal(metadata.description, schema(tree).description);
    assert.ok(metadata.description.includes(relevant.length + ' DEXA listing'));
    seen.push(...relevant.map(key));
    const alternatives = elements(section(tree, 'other-tests'));
    assert.ok(!alternatives.some(e => e.props.clinicId || e.props.placement));
    other.push(...alternatives.filter(e => e.type === 'article').map(e => e.key));
  }
  assert.deepEqual(seen.sort(), matching.map(key).sort());
  assert.equal(other.length, 4);
  assert.deepEqual(other.sort(), rows.filter(c => !c.scanTypes.includes('DEXA')).map(c => c.slug).sort());
});

test('finder response preserves every matched local price and excludes alternatives', async () => {
  const response = finder.GET(undefined, { params: { service: 'dexa' } });
  const { listings } = await response.json();
  const added = require('@/data/geo/finder-locations.json').locations.filter(r => r.service === 'dexa');
  const ids = new Set(added.map(r => r.id));
  const cross = require('@/data/geo/finder-services.json').filter(r => r.service === 'dexa');
  const crossRows = listings.filter(l => l.key.startsWith('dexa-also-'));
  assert.deepEqual(crossRows.map(l=>[l.id,l.address,l.website]),cross.map(r=>[r.id,r.address,r.url]));
  assert.ok(crossRows.every(l=>!l.price && !l.more.length && l.pin));
  const directoryRows = listings.filter(l => !ids.has(l.id) && !crossRows.includes(l));
  const held = new Set(['c_a7d94a662b', 'c_76f5ba709f', 'c_5352a3a761', 'c_a008238275', 'c_a9f6748b81', 'c_1640913a49']);
  const expected = matching.filter(c => !held.has(c.id));
  const branch = r => [r.id, r.address || ''].join('/');
  assert.equal(directoryRows.length, 106 - 6);
  assert.deepEqual(directoryRows.map(branch).sort(), expected.map(branch).sort());
  assert.equal(listings.length, expected.length + added.length + cross.length);
  const moved = new Map([['555 12th', 'oakland'], ['3160 De La Cruz', 'santa-clara'],
    ['4020 Fremont Hub', 'fremont'], ['3775 El Camino Real', 'palo-alto']]);
  for (const c of expected) {
    const l = directoryRows.find(r => branch(r) === branch(c) && (r.address || r.place === c.stateSlug + '/' + c.citySlug));
    const move = [...moved].find(([prefix]) => c.address?.startsWith(prefix));
    if (move) {
      assert.equal(l.place, 'california/' + move[1]);
      assert.equal(l.pinSource, 'clinic');
      assert.equal(l.price?.amount, 59.95);
      assert.ok(l.pin && l.website.startsWith('https://www.bodyspec.com/scan-me/'));
    } else assert.equal(l.place + '/' + l.id, key(c));
  }
  const mapOnly = listings.filter(l => ids.has(l.id));
  assert.deepEqual(mapOnly.map(l => [l.id, l.place, l.pin, l.website]), added.map(r => [r.id, r.place, r.pin, r.website]));
  const rates = require('@/data/geo/finder-rates').FINDER_PRICING.filter(r => r.serviceKey === 'dexa-scan');
  // Memberships that include a scan are itemized only, never a scan price.
  const bundles = require('@/data/geo/finder-fees.json').filter(f=>f.service==='dexa');
  for (const l of mapOnly) {
    const matches = bundles.filter(f=>f.id===l.id && f.address===l.address && f.place===l.place);
    assert.equal(l.more.length, matches.length);
    for(const item of l.more) {
      assert.ok(item.source && item.asOf && item.note && !l.price);
      if (/membership including DEXA/i.test(item.label)) {
        assert.ok(/year/.test(item.price) && /standalone/i.test(item.note));
      } else {
        assert.ok(/DEXA|Flex Pack/i.test(item.label) && /\/(scan|Express scan|package)$/.test(item.price));
      }
    }
  }
  assert.deepEqual(mapOnly.filter(l => l.price).map(l => l.id).sort(), rates.map(r => r.clinicId).sort());
  for (const l of listings) {
    if (l.id==='c_2c5f709c92' && l.place==='texas/austin') {
      assert.ok(!l.price && !l.more.length && !/[0-9]/.test(l.estimate));
    } else assert.equal(l.price?.label, pricing.getStandardDexaPrice(l.id, l.place)?.display);
  }
  // 45 original matches, minus one placeholder, plus two verified offices, minus one withdrawn rate in Austin.
  assert.equal(directoryRows.filter(l => l.price).length, 45);
  assert.equal(listings.filter(l => l.price).length, 45 + rates.length);
  assert.equal(listings.filter(l => l.place === 'north-carolina/raleigh').length, 1);
  assert.equal(listings.filter(l => l.place === 'florida/miami').length, 5);
});

test('Raleigh and Miami direct visitors to clearly separate, independently priced alternatives', async () => {
  for (const [region, slug, dexas, alternatives] of [['north-carolina', 'raleigh', 1, 3], ['florida', 'miami', 5, 1]]) {
    const args = props(region, slug);
    const page = await city.default(args);
    const other = section(page, 'other-tests');
    const html = renderToStaticMarkup(other);
    assert.ok(html.includes('no DEXA service on record'));
    const clinics = rows.filter(c => c.stateSlug === region && c.citySlug === slug && !c.scanTypes.includes('DEXA'));
    assert.equal(clinics.length, alternatives);
    for (const c of clinics) {
      const card = elements(other).find(e => e.key === c.slug);
      assert.ok(elements(card).some(e => e.props.href === c.website));
      assert.ok(renderToStaticMarkup(card).includes(c.priceRange));
      assert.ok(c.scanTypes.every(scan => renderToStaticMarkup(card).includes(scan)));
    }
    const statePage = await state.default(args);
    const stateDescription = (await state.generateMetadata(args)).description;
    assert.equal(schema(statePage).description, stateDescription);
    assert.ok(stateDescription.includes(dexas + ' DEXA listing'));
    assert.ok(elements(statePage).some(e => e.props.href === '/dexa-scans/' + region + '/' + slug + '#other-tests'));
    assert.ok(!elements(statePage).some(e => clinics.some(c => c.website === e.props.href)));
  }
});

test('hub campus links resolve to the named lab cards, independently of the national chains', async () => {
  const page = hub.default();
  const cards = elements(page);
  assert.equal(directory.getDexaStatesWithClinics().reduce((sum, s) => sum + s.count, 0), matching.length);
  assert.ok(cards.some(e => e.type === 'span' && e.props.children?.[0] === matching.length));
  const labs = elements(cards.find(e => e.key === 'University labs')).filter(e => e.props.href);
  assert.equal(labs.length, 2);
  for (const link of labs) {
    const match = /^\/dexa-scans\/([^/]+)\/([^#]+)#(.+)$/.exec(link.props.href);
    assert.ok(match);
    const [, region, slug, anchor] = match;
    const row = directory.getDexaClinicBySlug(anchor);
    assert.match(row.name, /^(UCLA|UCSF) /);
    assert.ok(renderToStaticMarkup(link).includes(row.name));
    assert.ok(elements(await city.default(props(region, slug))).some(e => e.props.id === anchor && e.key === row.slug));
  }
  assert.equal(cards.filter(e => e.props.href === 'https://www.dexafit.com').length, 1);
  assert.deepEqual(cards.find(e => e.props.placeLabel === 'the US').props.stats, pricing.getNationalDexaStats());
});

test('Denver keeps quote access but excludes the San Francisco price, packages and membership', async () => {
  const { listings } = await finder.GET(undefined, { params: { service: 'dexa' } }).json();
  const place = 'colorado/denver';
  const denver = listings.filter(l => l.place === place);
  const bodySpec = denver.find(l => l.name === 'BodySpec');
  assert.equal(denver.length, 5);
  assert.deepEqual(denver.filter(l => l.price).map(l => l.price.amount).sort((a, b) => a - b), [75, 85, 260]);
  assert.deepEqual(pricing.getCityPricingStats(denver.map(l => l.id), place), { n: 3, low: 75, median: 85, high: 260 });
  assert.equal(bodySpec.price, undefined);
  assert.deepEqual(bodySpec.more, []);
  assert.doesNotMatch(bodySpec.estimate, /\d/);
  assert.equal(pricing.getDexaMembershipPrice(bodySpec.id, place), undefined);
  assert.equal(pricing.getStandardDexaAsOf([bodySpec.id], place), undefined);
  const page = await city.default(props('colorado', 'denver'));
  const cards = elements(section(page, 'dexa-listings'));
  assert.ok(cards.some(e => e.props.placement === 'dexa_city_card' && e.props.clinicId === bodySpec.id));
  const guide = fs.readFileSync(path.join(source, 'app/guides/dexa-scan-cost-denver/page.tsx'), 'utf8');
  assert.doesNotMatch(guide, /\$(59|39|114)\.95/);
  assert.match(guide, /Request a local quote/);
});

test('city-specific price citations stay local while national pages and other local evidence remain usable', async () => {
  const { listings } = await finder.GET(undefined, { params: { service: 'dexa' } }).json();
  const sf = listings.filter(l => pricing.getStandardDexaPrice(l.id, l.place)?.citation.url.endsWith('/dexa-scan-san-francisco'));
  assert.ok(sf.every(l => l.price.source === l.website && l.website.includes('/scan-me/')));
  const specific = listings.filter(l => l.website.includes('bodyspec.com/scan-me/bodyspec_') && l.pinSource === 'clinic');
  assert.equal(specific.length,7);
  assert.equal(new Set(specific.map(l => l.price.source)).size,7);
  assert.ok(specific.every(l => l.website === l.price.source && l.price.amount === 59.95));
  assert.equal(sf.length, 2);
  assert.ok(sf.every(l => l.place === 'california/san-francisco' && l.price.amount === 59.95));
  const chain = sf[0].id;
  assert.equal(pricing.getStandardDexaPrice(chain, 'new-york/new-york-city').low, 109.95);
  assert.ok(listings.some(l => l.price?.source.endsWith('/pricing-packages') && l.place !== 'california/san-francisco'));
  assert.equal(pricing.getClinicPricing(listings.find(l => l.name === 'BodySpec Chicago').id).length, 0);
  for (const listing of listings.filter(l => l.price)) {
    const rate = pricing.getStandardDexaPrice(listing.id, listing.place);
    assert.equal(rate.unit, 'scan');
    assert.equal(rate.priceType, 'standard');
    assert.equal(rate.source, 'clinic-site');
    assert.ok(rate.citation.quote);
  }
});
