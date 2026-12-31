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
  const pins = new Map(), countries = new Set(), ids = new Set();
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
      const at = o.pin.join(',');
      const tenants = pins.get(at) || [];
      tenants.push(o);
      pins.set(at, tenants);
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
  // Both clinics independently identify this building and distinct suites.
  // An unreviewed neighbor, substitution or additional tenant is a regression.
  const reviewed = new Map([
    ['4.712186746,-74.032082756', ['04a18043442a', '173a051efb40']],
    ['4.649220882,-74.062971166', ['95dde16f63f5', 'a7510cd3b573']],
    ['4.694993523,-74.036280832', ['072516d3cab0', '81d29197dbf0']],
    ['37.5076446,127.0224917', ['9dd621b375f8', 'dd48b26a583e']],
    ['37.498646,127.0285428', ['4394cee03242', 'c25189cdc7e6']],
    ['37.4998132,127.02624', ['3c2070554b7b', '8adcb7579dfe']],
    ['37.5090965,127.0218693', ['7a3a168d02dc', 'a23d1c6ba63e']],
    ['37.5173225,127.0214762', ['5c96e55170b3', 'e344c2fbdc91']],
    ['37.5174754,127.0238282', ['d813f9c67eb2', 'ef193eeaa937']],
    ['37.5204994,127.0321606', ['46db9b6bd19c', '606ab9e4a4df']],
    ['37.5240509,127.0287459', ['3fb1e1eda904', 'f9a54d009eba']],
    ['37.5609568,126.9838808', ['1fe1d2f26881', '89ba66f75716']],
  ]);
  for (const [point, tenants] of pins) {
    if (tenants.length === 1) continue;
    assert.deepEqual(tenants.map(o => o.id).sort(), reviewed.get(point), point);
    // Wonjin's directions identify Pagoda Tower separately from the
    // ninth-floor practice. Its original profile has no registry ID.
    for (const o of tenants) {
      if (o.id === '3c2070554b7b') {
        assert.equal(o.website, 'https://www.k-wonjin.co.kr/hospitalinfo/location');
        assert.match(o.address, /^Pagoda Tower, 419 Gangnam-daero/);
      } else if (o.id === '9dd621b375f8') {
        assert.equal(o.website, 'https://www.seouldermatologyclinic.com/');
        assert.equal(o.pinSource, 'https://merz.co.kr/wp-content/find-hospital.php');
        assert.match(o.address, /^4th Floor, Building B, 509 Gangnam-daero/);
        assert.match(tenants.find(t => t.id === 'dd48b26a583e').address, /^7F, Building B, 509/);
      } else assert.ok(o.registryId);
    }
    assert.equal(new Set(tenants.map(o => o.registryId)).size, tenants.length);
    for (const field of ['address', 'name', 'website']) {
      assert.ok(tenants.every(o => o[field]));
      assert.equal(new Set(tenants.map(o => o[field])).size, tenants.length);
    }
    reviewed.delete(point);
  }
  assert.equal(reviewed.size, 0);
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
  assert.ok(!points.QRSMP002300);
  // Escandón has a confirmed address. Its registry coordinate conflicts with that branch.
  assert.ok(!points.DFSMP011821);
  const escandon = offices.find(o => o.registryId === 'DFSMP011821');
  assert.ok(escandon && !escandon.pin && !escandon.pinSource);
  assert.ok(!lib.mainPins(offices, areas).some(o => o.key === 'intl-' + escandon.id));
  const ids = new Set(mx.filter(r => !r.historical).map(r => r.id));
  assert.ok(Object.keys(points).length > 0);
  for (const [id, [lat, lon]] of Object.entries(points)) {
    assert.ok(ids.has(id) && lat > 14 && lat < 33 && lon > -119 && lon < -86);
    assert.ok(!areas.some(a => a.center[0] === lat && a.center[1] === lon));
  }
  assert.equal(new Set(Object.values(points).map(String)).size, Object.keys(points).length);
  const pairs = new Set();
  for (const o of offices.filter(o => o.registryId)) {
    const a = areas.find(place => place.key === o.area);
    const r = require('../src/data/registries/' + a.country + '.json').rows.filter(r => r.id === o.registryId);
    assert.equal(r.length, 1);
    assert.ok(!r[0].historical && r[0].regionSlug === a.region && (!a.district || r[0].district === a.district));
    assert.ok(!['other-576', 'QRSMP002300'].includes(o.registryId));
    assert.ok(!pairs.has(a.country + o.registryId));
    pairs.add(a.country + o.registryId);
    if (a.country === 'mexico') {
      // These provider directions are separate from CLUES. Do not create a registry point.
      const directions = {
        DFSMP023260: ['https://www.clinicadentalcentauro.com.mx/sucursales', [19.488998, -99.134147]],
        DFSMP022251: ['https://cdcesarperez.com/', [19.398533, -99.138395]],
        DFSMP011874: ['https://clinicacruztalonia.com/', [19.377222, -99.133332]],
      }[o.registryId];
      if (directions) {
        assert.equal(points[o.registryId], undefined);
        assert.equal(o.pinSource, directions[0]);
        assert.equal(o.pinSource, o.website);
        assert.deepEqual(o.pin, directions[1]);
      } else assert.deepEqual(o.pin, points[o.registryId]);
    }
  }
});

test('main map uses one card per located office and no unreviewed registry points', () => {
  const pins = lib.mainPins(offices, areas);
  assert.equal(pins.length, offices.filter(o => o.pin).length);
  assert.equal(pins.length, new Set(pins.map(p => p.key)).size);
  assert.equal(pins.filter(p => p.priced).length, offices.filter(o => o.pin && o.services.some(s => s.price)).length);
  for (const cc of ['south-korea', 'turkey', 'mexico']) {
    assert.ok(pins.some(p => p.registered && areas.some(a => a.key === p.area && a.country === cc)));
  }
  const o = offices.find(o => o.pin);
  for (const missing of ['pinSource','website','checked','pin']) {
    assert.deepEqual(lib.mainPins([{...o, [missing]: undefined}], areas), []);
  }
});

test('Bogotá points identify a single public site, apart from the main office layer', () => {
  const bog = require('../src/data/international/bogota-points.json');
  const r = require('../src/data/registries/colombia.json').rows;
  const ids = new Set(r.filter(x => x.regionSlug === 'bogota-d-c' && !x.historical).map(x => x.id));
  for (const [key,[lat, lon]] of Object.entries(bog)) {
    assert.ok(ids.has(key) && lat > 4.45 && lat < 4.86 && lon > -74.23 && lon < -73.97);
  }
  assert.equal(new Set(Object.values(bog).map(String)).size, Object.keys(bog).length);
  const matches = offices.filter(o => o.area === 'bogota' && bog[o.registryId]);
  assert.ok(matches.length && matches.length < Object.keys(bog).length);
  for (const o of matches) assert.deepEqual(bog[o.registryId], o.pin);
});

test('typed search finds city, office, treatment and street without hiding address-only entries', () => {
  const rows = lib.searchOffices(offices, areas, 'sao paulo dental');
  assert.ok(rows.length > 20);
  assert.ok(rows.some(o => o.locatorName && o.name.includes(o.locatorName)));
  assert.equal(lib.searchOffices(offices, areas, '').length, offices.length);
  assert.equal(lib.searchOffices(offices, areas, 'xxx-no-site-0123456789').length, 0);
  assert.ok(lib.searchOffices(offices, areas, 'Tambre madrid').some(o => !o.pin));
  assert.ok(lib.searchOffices(offices, areas, 'Bogota 163A').some(o => o.name.includes('LaCardio')));
  assert.equal(lib.searchOffices(offices, areas, 'BCSMP007636').length, 1);
});

test('Brazilian locator records carry intact postal codes and never infer treatment prices', () => {
  const rows = offices.filter(o => o.locatorName && o.name.startsWith('Sorridents'));
  assert.ok(rows.length);
  for (const o of rows) {
    assert.match(o.address, /\b\d{5}-\d{3}, Brazil$/);
    assert.ok(o.services.every(s => s.key === 'dental' && !s.price));
  }
});

test('practice searches require a provider statement and keep clinical leadership separate from ownership', () => {
  const role = o => o.practice?.role;
  const owner = offices.filter(o => role(o) === 'owner-operator');
  const clinical = offices.filter(o => role(o) === 'clinician-led');
  assert.ok(owner.length && clinical.length);
  assert.deepEqual(lib.searchOffices(offices, areas, 'owner-operator'), owner);
  assert.deepEqual(lib.searchOffices(offices, areas, 'practicing owner'), owner);
  assert.deepEqual(lib.searchOffices(offices, areas, 'clinician-led'), offices.filter(o => o.practice));
  for (const o of offices.filter(o => o.practice)) {
    assert.ok(['owner-operator', 'clinician-led'].includes(role(o)));
    assert.equal(new URL(o.practice.source).protocol, 'https:');
    assert.equal(!!o.pin, !!o.pinSource);
    assert.ok(!o.locatorName);
  }
});

test('disputed offices stay address-only and are never plotted on a neighboring suite', () => {
  for (const id of ['87319c423b39', 'bc9a6cbabe2f']) {
    const o = offices.find(item => item.id === id);
    assert.ok(o.address && o.website);
    assert.ok(!o.pin && !o.pinSource && !o.campus);
    assert.deepEqual(lib.mainPins([o], areas), []);
  }
});

test('verified addresses can be found without a marker, fee or ownership claim', () => {
  const row = { ...offices[0], name: 'Test clinic', registryId: 'address-example', services: [{key:'eye', label:'Eye exams', url:'https://example.org/eye'}] };
  for (const key of ['pin','pinSource','practice','campus','locatorName']) delete row[key];
  const visible = lib.matching([row], '', row.area, 'eye', false, areas);
  assert.deepEqual(lib.searchOffices(visible, areas, 'address-example'), [row]);
  assert.deepEqual(lib.mainPins(visible, areas), []);
  assert.deepEqual(lib.matching([row], '', row.area, 'eye', true, areas), []);
  assert.deepEqual(lib.searchOffices(visible, areas, 'owner-operator'), []);
});

test('municipal entrances, named facilities and dental offices retain their own sources', () => {
  const pins = new Map(lib.mainPins(offices, areas).map(p => [p.key, p]));
  const codes = new Set();
  let doors = 0, facilities = 0;
  for (const o of offices) {
    const sourceHost = o.pinSource && new URL(o.pinSource).hostname;
    const mapped = pins.get('intl-' + o.id);
    assert.equal(!!o.entrance, o.pinSource === 'https://datosabiertos.bogota.gov.co/dataset/placa-domiciliaria');
    assert.equal(!!o.catalanCode, sourceHost === 'analisi.transparenciacatalunya.cat');
    if (o.entrance) {
      assert.equal(o.area, 'bogota');
      assert.ok(o.registryId && mapped.registered);
      assert.match(mapped.services, /Building entrance/);
      assert.match(o.pinSource, /\/placa-domiciliaria$/);
      doors++;
    } else if (mapped) assert.doesNotMatch(mapped.services, /Building entrance/);
    if (sourceHost === 'acikveri.kadikoy.bel.tr') {
      assert.equal(o.area, 'istanbul');
      assert.ok(o.registryId && mapped.registered);
      facilities++;
    }
    if (o.catalanCode) {
      assert.equal(o.area, 'barcelona');
      assert.match(o.pinSource, /67jd-4x4g$/);
      assert.ok(mapped.registered && !codes.has(o.catalanCode));
      codes.add(o.catalanCode);
      assert.ok(o.services.every(s => s.key === 'dental'));
      assert.deepEqual(lib.searchOffices([o], areas, o.catalanCode), [o]);
    }
  }
  assert.ok(doors >= 32 && facilities >= 4 && codes.size >= 88);
});
