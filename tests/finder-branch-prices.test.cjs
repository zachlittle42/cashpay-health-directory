// Load the actual server-side feeds, with the same module resolution as the app.
const {test, after} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const orig = Module._load;
const previous = require.extensions['.ts'];
Module._load = function(request, parent, isMain) {
  return orig.call(this, request.startsWith('@/') ? path.join(__dirname, '../src', request.slice(2)) : request, parent, isMain);
};
require.extensions['.ts'] = (m, f) => m._compile(ts.transpileModule(fs.readFileSync(f, 'utf8'), {
  fileName: f, compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true}
}).outputText, f);
after(() => {Module._load = orig; if (previous) require.extensions['.ts'] = previous; else delete require.extensions['.ts'];});
const { FINDER_PRICING: rates } = require('@/data/geo/finder-rates');
const { locations } = require('@/data/geo/finder-locations.json');
const { finderData } = require('@/lib/find/listings');
const { getClinicPricing } = require('@/lib/pricing');
const supplemental = new Set(locations.map(row => row.id));
const feeds = ['dexa','med-spa','weight-loss','hormone'].flatMap(service =>
  finderData(service).listings.filter(x => supplemental.has(x.id)).map(row => ({...row,service})));

test('each rate has one matching physical branch, public source, exact amount, date and service unit', () => {
  assert.equal(new Set(rates.map(r => r.clinicId)).size, rates.length);
  for(const r of rates) {
    const loc = locations.find(l => l.id === r.clinicId);
    assert.ok(loc);
    assert.deepEqual(r.places,[loc.place]);
    assert.equal(r.currency,'USD');
    assert.equal(r.low,r.high);
    assert.ok(Number.isFinite(r.low) && r.low > 0);
    assert.equal(r.source,'clinic-site');
    const domain = link => new URL(link).hostname.replace(/^www\./,'');
    assert.equal(domain(r.citation.url),domain(loc.website));
    assert.match(r.citation.url,/^https:\/\//);
    assert.ok(r.citation.quote.replace(/\s/g,'').includes('$'+r.low));
    assert.match(r.asOf,/^\d{4}-\d{2}-\d{2}$/);
    assert.equal(getClinicPricing(loc.id, 'unrelated/branch').length,0);
    const [service,unit,type,group] = r.serviceKey === 'dexa-scan'
      ? ['dexa','scan','standard','one DEXA scan'] : ['med-spa','unit','per-unit','Botox, per unit'];
    assert.equal(r.unit,unit);
    assert.equal(r.priceType,type);
    assert.equal(loc.service,service);
    const match=feeds.filter(l=>l.id===loc.id);
    assert.equal(match.length,1);
    const price=match[0].price;
    assert.equal(price.group,group);
    assert.equal(price.amount,r.low);
    assert.equal(price.source,r.citation.url);
    assert.equal(price.label,r.display);
    assert.equal(price.what,match[0].treatment);
  }
  assert.equal(feeds.filter(x=>x.price).length,rates.length);
});
test('finder prices reject wrong branches, units, introductory offers, ranges and missing proof', () => {
  const r=rates.find(x=>x.serviceKey==='dexa-scan');
  const original={...r};
  try {
    for (const change of [{places:['wrong/branch']},{unit:'package'},{priceType:'intro'},{high:r.low+5},
      {citation:{quote:'',url:r.citation.url}},{source:'estimate'},{serviceKey:'botox-per-unit'}]) {
      Object.assign(r,original,change);
      assert.equal(finderData('dexa').listings.find(x=>x.id===r.clinicId).price,undefined);
    }
  } finally {Object.assign(r,original)}
});

test('provider fixes preserve the real weight clinic and disambiguate shared scan IDs by city', () => {
  const office = finderData('weight-loss').listings.find(l => l.id === 'c_78652b4c83' && l.address?.startsWith('One Embarcadero'));
  assert.deepEqual(office.pin, [37.7944882, -122.3996223]);
  assert.equal(office.pinSource,'clinic');
  const chain = finderData('dexa').listings.filter(l => l.id === 'c_5daa27dacc');
  for (const city of ['fremont', 'palo-alto']) {
    const office = chain.find(l => l.place === 'california/' + city);
    assert.ok(office.pin);
    assert.equal(office.price.source,office.website);
    assert.equal(office.price.amount,59.95);
    assert.deepEqual(chain.filter(l => l.price?.source === office.website), [office]);
  }
});

test('online offices have no patient address, and appointments use the current branch', () => {
  const clinics = finderData('weight-loss').listings;
  for(const id of ['c_aa5da36484','c_ba9589fa8b']) {
    const row=clinics.find(l=>l.id===id);
    assert.ok(row.tags.includes('Telehealth'));
    assert.equal(row.pin,undefined);
    assert.equal(row.address,undefined);
  }
  const moved=clinics.find(l=>l.id==='c_499101d751');
  assert.equal(moved.place,'california/sunnyvale');
  assert.equal(moved.address,'500 E Remington Dr, Suite 16A, Sunnyvale, CA 94087');
  assert.deepEqual(moved.pin,[37.35888,-122.02852]);
  assert.ok(clinics.find(l=>l.id==='c_b3bee4ec6a').website.endsWith('/south-san-jose-ca/weight-loss-clinic'));
  assert.equal(clinics.find(l=>l.name==='Nura Integrative Health').website,'https://nuraintegrativehealth.com/all-services');
  const spa=clinics.find(l=>l.name==='The G Spa San Francisco');
  assert.equal(spa.website,'https://thegspasf.com/weight-loss-program/');
  assert.equal(spa.officeUrl,'https://thegspasf.com/contact/');
  for (const row of feeds.filter(l=>l.officeUrl)) {
    assert.equal(new URL(row.officeUrl).protocol,'https:');
    assert.equal(new URL(row.officeUrl).hostname,new URL(row.website).hostname);
    assert.notEqual(row.officeUrl,row.website);
  }
});

test('hormone comparisons exclude memberships, ambiguous fees, examples and unmatched offices', () => {
  const {getHormoneProgramPrice, getTrtProgramRows, getTrtProgramStats} = require('@/lib/pricing');
  const list = finderData('hormone').listings;
  const ids = [
    'c_e3f3791f99','c_dbf5b98885','c_7b2ccf9fe7','c_d331924a63','c_3c5395f8fe','c_90b9a439e7',
    'c_c76eeebb3a','c_7527c34dab','c_1f080fb89e','c_40eb4d7a81','c_cab9e6dd5a','c_ce03e9a5d7',
  ];
  const row = id => list.find(x => x.id === id);
  for (const id of ids) {
    const l = row(id);
    assert.equal(l.price, undefined, id);
    assert.equal(getHormoneProgramPrice(id), undefined, id);
    assert.doesNotMatch(l.estimate, /\d/);
    assert.match(l.terms.url, /^https:\/\//);
    assert.doesNotMatch(JSON.stringify(l.more), /\$147|\$13\/draw|\$159|\$217|\$35\/mo|\$109|\$199|\$200\/mo|\$210|\$349/);
  }
  for (const id of ['c_e3f3791f99','c_dbf5b98885','c_7b2ccf9fe7','c_c76eeebb3a']) {
    assert.equal(row(id).address, undefined);
    assert.equal(row(id).pin, undefined);
  }
  const allure = row('c_6bf70e6eb3');
  assert.equal(allure.price.amount, 199);
  assert.match(allure.terms.note, /one-time \$99/);
  assert.match(row('c_7527c34dab').terms.note, /start at \$189.*\$220\/month/);
  assert.match(row('c_90b9a439e7').terms.note, /\$109 per vial.*\$209 per vial/);
  assert.match(row('c_3c5395f8fe').terms.note, /\$700.*\$250\/month.*six months/);
  assert.match(row('c_40eb4d7a81').terms.note, /\$329 every six months/);
  assert.doesNotMatch(row('c_ce03e9a5d7').terms.note, /\d/);
  assert.ok(row('c_ce03e9a5d7').terms.other.url.endsWith('/faq'));
  assert.ok(!getTrtProgramRows().some(p => ids.includes(p.clinicId)));
  if (getTrtProgramRows().length < 3) assert.equal(getTrtProgramStats(), null);
});
