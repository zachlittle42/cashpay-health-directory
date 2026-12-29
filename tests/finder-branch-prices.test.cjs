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
    // A physical branch may now also have unpriced services. Only the
    // sourced treatment may expose this rate.
    const sameOffice=feeds.filter(l=>l.id===loc.id);
    assert.ok(sameOffice.filter(l=>l.service!==service).every(l=>!l.price && l.more.length===0));
    const match=sameOffice.filter(l=>l.service===service);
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

const {combineFeeds,verifiedListings} = require('@/components/find/combine');
const {SERVICES,hasPrice} = require('@/lib/find/types');
const allFeeds = Object.fromEntries(SERVICES.map(({key}) => [key, finderData(key)]));
const full = combineFeeds(allFeeds).listings;
const offerings = branch => [branch,...(branch.alternatives||[])];

test('each confirmed branch joins once across service tabs, including same-chain offices', () => {
  const additions = require('@/data/geo/finder-services.json');
  const all = full.flatMap(offerings);
  assert.equal(new Set(all.map(r=>r.key)).size,all.length);
  assert.equal(all.filter(r=>r.key.includes('-also-')).length,additions.length);
  for (const proof of additions) {
    const found = full.filter(l=>offerings(l).some(r=>r.id===proof.id && r.place===proof.place &&
      r.address===proof.address && r.service===proof.from));
    assert.equal(found.length,1,proof.url);
    const list=offerings(found[0]);
    const added=list.filter(r=>r.service===proof.service && r.website===proof.url);
    assert.equal(added.length,1,proof.url);
    assert.deepEqual(added[0].pin,found[0].pin);
    assert.equal(added[0].address,proof.address);
    assert.equal(added[0].price,undefined);
    assert.equal(added[0].more.length,officeFees(added[0]).length);
    assert.ok(proof.evidence && proof.treatment && new URL(proof.url).protocol==='https:');
  }
  for(const branch of full){
    const list=offerings(branch);
    assert.equal(new Set(list.map(l=>l.service)).size,list.length);
    assert.ok(list.every(i=>i.place===branch.place));
    assert.equal(hasPrice(branch),list.some(hasPrice));
  }
});

test('the price filter uses each service’s receipt without leaking prices across services', () => {
  const checked = verifiedListings(full);
  assert.deepEqual(checked.map(r=>r.key),full.filter(r=>offerings(r).some(hasPrice)).map(r=>r.key));
  for(const r of checked)assert.ok(offerings(r).every(hasPrice));
  const vigor = checked.find(l=>l.id==='c_7527c34dab');
  assert.equal(vigor.price,undefined);
  assert.ok(vigor.more.some(i=>i.price==='$220/mo' && i.source.includes('drvigor.com')));
  assert.equal(hasPrice({...vigor,more:[{price:'$30',label:'Missing receipt'}]}),false);
  const office = full.find(l=>l.id==='c_34050bc1492c');
  assert.equal(offerings(office).length,3);
  assert.equal(offerings(office).filter(hasPrice).length,1);
  assert.equal(offerings(checked.find(l=>l.key===office.key)).length,1);
  assert.equal(office.price.what,'Botox');
  assert.deepEqual(offerings(office).map(r=>r.id),Array(3).fill(office.id));
});

test('different identifiers can describe one office while quotes and billing stay service specific', () => {
  const clinic=full.find(l=>l.id==='c_8108099108');
  assert.equal(clinic.service,'weight-loss');
  assert.equal(clinic.price,undefined);
  assert.deepEqual(clinic.more.slice(0,3).map(i=>i.price),['$300 first month','$400/mo','$500/mo (5th month)']);
  assert.equal(clinic.alternatives[0].id,'c_6ba480df8b');
  assert.equal(clinic.alternatives[0].service,'hormone');
  assert.equal(hasPrice(clinic.alternatives[0]),false);
  const blue=allFeeds.dexa.listings.find(l=>l.id==='c_2c5f709c92');
  assert.equal(hasPrice(blue),false);
  assert.doesNotMatch(blue.estimate,/\d/);
  assert.ok(!full.flatMap(offerings).some(l=>['c_71e55efff6','c_435aee376f','c_88d84c8a94','c_cf48a53f58','c_52ab1e4109','c_4d7f22a279'].includes(l.id)));
});

const scoped=require('@/data/geo/finder-fees.json');
const {OFFICE_PRICING}=require('@/data/pricing/office-pricing');
const officeFees = r => scoped.filter(b=>b.id===r.id && b.service===r.service && b.address===r.address && b.place===r.place);
test('office fees match one original address, treatment, local receipt and billing terms',()=>{
  const all=full.flatMap(offerings);
  assert.equal(scoped.length,OFFICE_PRICING.length);
  assert.ok(scoped.length>0);
  for(const b of scoped){
    const matches=all.filter(r=>officeFees(r).includes(b));
    assert.equal(matches.length,1,b.serviceKey);
    const row=matches[0];
    const fees=OFFICE_PRICING.filter(p=>p.clinicId===row.id && p.serviceKey===b.serviceKey);
    assert.equal(fees.length,1);
    const p=fees[0];
    assert.deepEqual(p.places,[row.place]);
    assert.ok(p.serviceKey.startsWith(row.service+'-office-'));
    assert.ok(p.currency==='USD' && p.source==='clinic-site' && p.citation.quote && b.note);
    assert.equal(new URL(p.citation.url).hostname.replace(/^www\./,''),new URL(row.website).hostname.replace(/^www\./,''));
    const found=row.more.filter(i=>i.label.startsWith(p.serviceLabel) && i.price===p.display &&
      i.source===p.citation.url && i.note?.includes(b.note) && i.asOf);
    assert.equal(found.length,1,p.serviceKey);
    assert.notEqual(row.price?.source,p.citation.url);
  }
  assert.ok(!all.some(r=>r.id==='c_2fcf21b20e' && r.address==='8111 Creedmoor Rd, Ste 159'));
});

test('metro office fees respect individual terms and do not follow a chain to a different address',()=>{
  const all=full.flatMap(offerings);
  const branch=(place,service,name)=>all.find(r=>r.place===place && r.service===service && name.test(r.name));
  const downtown = 'new-york/new-york-city';
  const manhattan=branch(downtown,'weight-loss',/DexaFit NY/);
  assert.ok(manhattan.pin && !hasPrice(manhattan));
  for (const place of ['new-york/bellmore','new-york/stony-brook']) {
    const glp=branch(place,'weight-loss',/Prefusion/);
    assert.ok(glp.more.some(i=>i.price.includes('$299/month') && i.price.includes('3 months')));
    const scan=branch(place,'dexa',/Prefusion/);
    assert.deepEqual(scan.pin,glp.pin);
    assert.ok(scan.more.some(i=>i.price==='$179/scan'));
    assert.ok(!scan.more.some(i=>i.price.includes('299')));
  }
  const brooklyn=branch(downtown,'weight-loss',/W8MD/);
  assert.ok(brooklyn.pin && brooklyn.address.includes('Suite L3'));
  assert.deepEqual(brooklyn.more.map(i=>i.price).sort(),['From $59.99/week','From $69.99/week']);
  const spring=branch('georgia/atlanta','weight-loss',/Atlanta Medical Institute/);
  assert.ok(spring.pin && !spring.price && spring.more.some(i=>i.price==='$99 once'));
  assert.ok(!hasPrice(branch('georgia/sugar-hill','hormone',/Tactus/)));
  const nearby = full.filter(r=>r.address && r.address.startsWith('2786 ') && r.address.includes('Decatur'));
  assert.ok(nearby.some(r=>r.address.includes('230')) && nearby.some(r=>r.address.includes('260')));
});

test('Chicago and Triangle keep office, service and conditional fee boundaries', () => {
  const rows = service => finderData(service).listings;
  const office = (service, id) => rows(service).find(x => x.id === id);
  const bz = office('dexa', 'c_e75774da63');
  assert.ok(bz.pin && bz.address.startsWith('1747 N Elston'));
  assert.deepEqual(bz.more.map(o => o.price).sort(), ['$350/package', '$99/scan']);
  assert.ok(bz.more.every(o => new URL(o.source).hostname === 'www.bzlongevity.com'));
  assert.equal(bz.website, bz.more.find(o => o.price === '$99/scan').source);
  const cary = office('dexa', 'c_d07a0297b7');
  assert.deepEqual(cary.treatments, ['DEXA']);
  const split = cary.more.filter(o => /RMR|VO2/.test(o.price));
  assert.equal(split.length, 4);
  assert.ok(split.every(o => o.note.includes('1107 Capital Blvd')));
  assert.equal(office('weight-loss','c_2935bfe9cf').more.length, 0);
  assert.ok(!rows('weight-loss').some(x => x.key === 'weight-loss-333' || x.id === 'c_c19ed97e80'));
  assert.equal(office('weight-loss', 'c_8108099108').key, 'weight-loss-336');
  const wellness = office('hormone', 'c_f0fd03a8db');
  assert.ok(wellness.pin && wellness.more.some(o => o.price === '$489/visit'));
  assert.equal(office('weight-loss',wellness.id).more.length, 0);
  const better = office('weight-loss','c_9d1b2feca3');
  assert.ok(better.more.some(o => o.label.includes('3-month') && o.price === '$390/month'));
  assert.ok(better.more.every(o => /virtual/i.test(o.note)));
  const durham = rows('dexa').filter(x => x.place === 'north-carolina/durham');
  assert.equal(durham.length, 2);
  assert.deepEqual(durham.flatMap(x => x.more.map(o => o.price)), ['$129/scan']);
});

test('review holds keep regional examples and mismatched treatments out of the finder and aggregates', () => {
  const {getClinicPricing, getGlp1ProgramPrice, getGlp1ProgramStats} = require('@/lib/pricing');
  const clinic = (category, id) => finderData(category).listings.find(x => x.id === id);
  const md = clinic('weight-loss', 'c_ac0c1f7877');
  assert.equal(md.price, undefined);
  assert.equal(getGlp1ProgramPrice(md.id), undefined);
  assert.equal(getGlp1ProgramStats([md.id]).medsIncluded.n, 0);
  assert.equal(md.more.length, 2);
  assert.ok(getClinicPricing(md.id).every(p => p.serviceLabel.startsWith('Phentermine ')));
  assert.match(md.more.find(p => p.price === '$110 first month').note, /in person/i);
  assert.doesNotMatch(JSON.stringify(md), /retatrutide|\$275|\$85|\$95/i);
  const beach = clinic('weight-loss', 'c_da354c2eb2');
  assert.equal(beach.price, undefined);
  assert.deepEqual(beach.more.map(p => p.price), ['from $30/week']);
  assert.match(beach.more[0].note, /non-GLP-1/);
  const clinicMA = clinic('hormone','c_8594d48462');
  assert.deepEqual(getClinicPricing(clinicMA.id), []);
  assert.equal(clinicMA.price, undefined);
  assert.equal(clinicMA.more.length, 0);
  assert.match(clinicMA.terms.note, /regional estimate/);
  assert.equal(clinicMA.address, undefined);
  for (const row of [clinic('hormone','c_0b31e99b65'),clinic('weight-loss','c_110c6a6fa8'),clinic('weight-loss','c_4cfdd91f27')]) {
    assert.ok(!row.pin && !row.address && !row.price && !row.more.length);
  }
  for (const id of ['c_9cddf9951a','c_644e0110d3','c_f0ff647e83','c_e3615aee65']) {
    const office = clinic('weight-loss',id);
    assert.equal(office.price, undefined);
    assert.deepEqual(office.more, []);
    assert.doesNotMatch(office.estimate, /\$/);
  }
  assert.equal(clinic('hormone','c_0b31e99b65').more.length, 0);
  assert.equal(clinic('weight-loss','c_51ac147390').price?.amount,250);
  assert.equal(clinic('weight-loss','c_51ac147390').more.length,0);
  assert.equal(clinic('weight-loss','c_4cfdd91f27').more.length,0);
  assert.equal(clinic('weight-loss','c_e7df9af803').more.length,0);
});
