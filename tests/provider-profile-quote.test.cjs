// Offline. No analytics, contact actions, credentials, accounts or HTTP requests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..', 'src');
const source = name => fs.readFileSync(path.join(root, name), 'utf8');

function load(name, imports = {}) {
  const { outputText } = ts.transpileModule(source(name), {
    fileName: name, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, key => {
    assert.ok(Object.hasOwn(imports, key), 'Unexpected dependency ' + key);
    return imports[key];
  });
  return exports;
}

const record = {
  id: 'c_1111111111', name: 'Example practice', deliveryModel: 'in_person_destination',
  referralType: 'direct_link', category: 'dental', destinationCity: 'Example City',
  destinationCountry: 'Example Country', lastVerified: '2026-12-01',
  description: 'Example '.repeat(110), services: ['Implants', 'Crowns'],
};
const place = { name: record.name, city: record.destinationCity, country: record.destinationCountry };
const price = { source: 'clinic-site', citation: { url: 'https://example.invalid/', quote: 'Published rate' } };

function location(provider = record, meta = place, rows = [price]) {
  const { profileQuoteLocation } = load('lib/provider-quote.ts', {
    './indexability': load('lib/indexability.ts'),
    './destination-pricing': {
      getClinicMeta: id => id === record.id ? meta : undefined,
      clinicPrices: id => id === record.id ? rows : [],
    },
  });
  return profileQuoteLocation(provider);
}

test('a matching profile yields only an editable destination, even with multiple services', () => {
  assert.equal(location(), 'Example City, Example Country');
});

test('uncertain identity, location, or uncited pricing does not trigger a profile offer', () => {
  for (const change of [{ id: 'c_2222222222' }, { name: 'Different' }, { destinationCity: 'Other' },
    { destinationCountry: 'Elsewhere' }, { destinationCity: undefined }]) {
    assert.equal(location({ ...record, ...change }), undefined);
  }
  for (const city of [' ', 'Line\nBreak', 'x'.repeat(121)]) {
    assert.equal(location({ ...record, destinationCity: city }, { ...place, city }), undefined);
  }
  for (const rows of [[], [{ ...price, source: 'estimate' }], [{ ...price, citation: null }],
    [{ ...price, citation: { ...price.citation, quote: '' } }]]) {
    assert.equal(location(record, place, rows), undefined);
  }
});

test('non-destination, affiliate, stale, thin and reference pages keep their ordinary links', () => {
  for (const change of [{ deliveryModel: 'in_person_local' }, { deliveryModel: 'telehealth_national' },
    { referralType: 'affiliate_link' }, { lastVerified: '2024-01-01' }, { description: '' },
    { category: 'pharma' }]) {
    assert.equal(location({ ...record, ...change }), undefined);
  }
});

test('profile offer uses the existing quote dialog without a provider, service, or tracking payload', () => {
  const page = source('app/providers/[slug]/page.tsx');
  const button = page.match(/<RequestQuoteButton\b[^>]*>/g);
  assert.equal(button?.length, 1);
  assert.match(button[0], /placement="provider_profile"/);
  assert.match(button[0], /where=\{quoteLocation\}/);
  assert.doesNotMatch(button[0], /clinic|provider[.\[]|service=|onOpen=|\.\.\./);
  assert.ok(page.includes('<QuoteTopic where={quoteLocation} />'));
  assert.equal(page.match(/href=\{provider\.url\}/g)?.length, 2);
});
