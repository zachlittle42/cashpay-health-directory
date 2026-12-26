// No geolocation, live data requests or third-party analytics in these tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file, imports = {}) {
  const code = fs.readFileSync(path.resolve(__dirname, '../src', file), 'utf8');
  const script = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }}).outputText;
  const result = {};
  new Function('exports', 'require', script)(result, key => {
    assert.ok(Object.hasOwn(imports, key));
    return imports[key];
  });
  return result;
}

const types = load('lib/find/types.ts');
const { readFinderQuery, finderPath } = load('components/find/finder-query.ts', { '@/lib/find/types': types });
test('the shared finder view restores price, service and directory city choices together', () => {
  for (const { key: service } of types.SERVICES) {
    for (const city of [undefined, { place: 'sample/example-city-2' }]) {
      for (const verifiedOnly of [false,true]) {
        const url = new URL(finderPath(service, city, verifiedOnly), 'https://sample.invalid');
        assert.deepEqual(readFinderQuery(url.search), { service, place: city?.place || '', verifiedOnly });
      }
    }
  }
  assert.equal(finderPath('dexa', undefined, true), '/find?verified=1');
  assert.equal(finderPath('dexa', undefined, false), '/find');
});

test('ambiguous flags and unsupported values cannot silently change or narrow a search', () => {
  for (const query of [
    '?verified=1&verified=0&service=hormone&service=dexa&city=one/two&city=three/four',
    '?verified=true&city=12.34,-10.00&service=checkup',
    '?verified=01&city=one%2Ftwo%26private%3Dxyz',
  ]) assert.deepEqual(readFinderQuery(query), { service: 'dexa', place: '', verifiedOnly: false });
});

test('clinic, location, user and sort data never appear in the regenerated link', () => {
  const state = readFinderQuery('?verified=1&service=med-spa&lat=34.56&ll=-120.1&city=unknown/city&key=fake&nearest=1&email=example');
  assert.equal(finderPath(state.service, undefined, state.verifiedOnly), '/find?service=med-spa&verified=1');
});
