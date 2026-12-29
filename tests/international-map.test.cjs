const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const areas = require('../src/data/international/areas.json');
const offices = require('../src/data/international/offices.json');
const points = require('../src/data/international/clues-points.json');
const source = file => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const lib = {};
new Function('exports', ts.transpileModule(source('lib/find/international.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(lib);

test('international office and service provenance is separate from city navigation', () => {
  const pins = new Set(), countries = new Set(), ids = new Set();
  const https = url => assert.equal(new URL(url).protocol, 'https:');
  for (const o of offices) {
    assert.ok(o.name && o.address && o.services.length);
    assert.ok(!ids.has(o.id)); ids.add(o.id);
    assert.match(o.checked, /^\d{4}-\d\d-\d\d$/);
    const a = areas.find(x => x.key === o.area);
    assert.ok(a);
    https(o.website);
    if (o.pin) {
      https(o.pinSource);
      assert.notDeepEqual(o.pin, a.center);
      assert.ok(!pins.has(o.pin.join(','))); pins.add(o.pin.join(','));
      assert.ok(o.pin.every((n, i) => Number.isFinite(n) && Math.abs(n - a.center[i]) < 1));
      countries.add(a.country);
    }
    for (const s of o.services) {
      assert.ok(s.label && Object.hasOwn(lib.treatments, s.key));
      https(s.url);
      assert.equal(!!s.price, !!s.priceUrl);
      if (s.price) {
        assert.ok(s.note); https(s.priceUrl);
        assert.match(s.price, /\b[A-Z]{3} [\d,]+/);
      }
    }
  }
  assert.equal(new Set(areas.map(a => a.key)).size, areas.length);
  assert.deepEqual(countries, new Set(areas.map(a => a.country)));
});

test('fee filters cannot borrow a fee from another procedure or city', () => {
  const both = [{ area: 'seoul', services: [{ key: 'hair' }, { key: 'dental', price: 'KRW 1', priceUrl: 'https://example.org' }] }];
  assert.equal(lib.matching(both, '', '', 'hair', true, areas).length, 0);
  assert.equal(lib.matching(both, 'mexico', '', 'dental', true, areas).length, 0);
  assert.equal(lib.matching(both, 'south-korea', 'busan', 'dental', true, areas).length, 0);
  assert.equal(lib.matching(both, 'south-korea', 'seoul', 'dental', true, areas).length, 1);
  assert.equal(lib.normalize('Bogotá'), 'bogota');
  assert.ok(lib.matching(offices, '', '', '', false, areas).some(o => !o.pin));
});

test('registry pin IDs are traceable, distinct, nonhistorical and separate from offices', () => {
  const mx = require('../src/data/registries/mexico.json').rows;
  const co = require('../src/data/registries/colombia.json').rows;
  const ids = new Set(mx.filter(r => !r.historical).map(r => r.id));
  assert.ok(Object.keys(points).length > 0);
  for (const [id, [lat, lon]] of Object.entries(points)) {
    assert.ok(ids.has(id) && lat > 14 && lat < 33 && lon > -119 && lon < -86);
    assert.ok(!areas.some(a => a.center[0] === lat && a.center[1] === lon));
  }
  assert.equal(new Set(Object.values(points).map(String)).size, Object.keys(points).length);
  for (const o of offices.filter(o => o.registryId)) {
    assert.ok(co.some(r => r.id === o.registryId && !r.historical));
  }
});
