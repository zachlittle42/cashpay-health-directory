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
  assert.equal(finderPath('dexa', undefined, true), '/find?service=dexa&verified=1');
  assert.equal(finderPath('dexa', undefined, false), '/find?service=dexa');
});

test('ambiguous flags and unsupported values cannot silently change or narrow a search', () => {
  for (const query of [
    '?verified=1&verified=0&service=hormone&service=dexa&city=one/two&city=three/four',
    '?verified=true&city=12.34,-10.00&service=checkup',
    '?verified=01&city=one%2Ftwo%26private%3Dxyz',
  ]) assert.deepEqual(readFinderQuery(query), { service: 'all', place: '', verifiedOnly: false });
});

test('clinic, location, user and sort data never appear in the regenerated link', () => {
  const state = readFinderQuery('?verified=1&service=med-spa&lat=34.56&ll=-120.1&city=unknown/city&key=fake&nearest=1&email=example');
  assert.equal(finderPath(state.service, undefined, state.verifiedOnly), '/find?service=med-spa&verified=1');
});

test('the default view is all types, while a DEXA-only link stays specific', () => {
  assert.equal(readFinderQuery('').service, 'all');
  assert.equal(readFinderQuery('?service=all').service, 'all');
  assert.equal(finderPath('all', undefined, false), '/find');
  assert.equal(finderPath('all', {place:'colorado/denver'}, true), '/find?city=colorado/denver&verified=1');
  assert.equal(readFinderQuery('?service=dexa').service, 'dexa');
  assert.equal(readFinderQuery('?city=colorado/denver').service, 'all');
});

test('combined clinics preserve services, price context and branches without double-counting the same provider', () => {
  const {combineFeeds} = load('components/find/combine.ts', {'@/lib/find/types': types, '@/lib/address-key': load('lib/address-key.ts')});
  const city={place:'colorado/denver',page:true,state:'Colorado',name:'Denver'};
  const clinic={id:'a',place:city.place,address:'1 Pine',key:'dexa-0'};
  const other={...clinic,key:'weight-loss-0',price:{amount:95}};
  const a={listings:[clinic],cities:[city]};
  const b={listings:[other,{...other,id:'b',key:'weight-loss-1'},{...other,address:'2 Pine',key:'weight-loss-2'}],cities:[city]};
  assert.equal(combineFeeds({}),undefined);
  assert.equal(combineFeeds({dexa:a}).listings.length,1);
  const view=combineFeeds({'weight-loss':b,dexa:a});
  assert.equal(view.cities.length,1);
  assert.equal(view.cities[0].page,false);
  assert.equal(view.listings.length,3);
  assert.equal(view.listings[0].service,'weight-loss');
  assert.equal(view.listings[0].alternatives[0].service,'dexa');
  assert.equal(view.listings[0].alternatives[0].price,undefined);
  assert.deepEqual(a.listings,[clinic]);
  assert.deepEqual(view,combineFeeds({dexa:a,'weight-loss':b}));
  const offices = combineFeeds({dexa:a, hormone:{cities:[city], listings:[
    {...clinic, key:'hormone-0', address:'1 Pine, United States'},
    {...clinic, key:'hormone-1', address:'1 Pine, Suite 201, United States'},
    {...clinic, key:'hormone-2', address:'1 Pine', place:'colorado/aurora'}
  ]}});
  assert.equal(offices.listings.length,3);
  assert.equal(offices.listings[0].alternatives[0].service,'hormone');
  assert.equal(offices.listings[1].address,'1 Pine, Suite 201, United States');
  assert.equal(offices.listings[2].place,'colorado/aurora');
});
