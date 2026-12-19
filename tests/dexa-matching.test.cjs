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
  assert.equal(listings.length, 106);
  assert.deepEqual(listings.map(l => l.place + '/' + l.id).sort(), matching.map(key).sort());
  for (const l of listings) {
    assert.equal(l.price?.label, pricing.getStandardDexaPrice(l.id, l.place)?.display);
  }
  assert.equal(listings.filter(l => l.price).length, 60);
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
