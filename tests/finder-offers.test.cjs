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
const {reviewedOffers, reviewedOffer}=require('@/lib/find/offers');
const {finderData}=require('@/lib/find/listings');
const {appliesIn,formatAsOfMonth}=require('@/lib/pricing');
const {publishHormoneRow}=require('@/lib/hormone-terms');
const {OFFICE_PRICING}=require('@/data/pricing/office-pricing');
const scopes=require('@/data/geo/finder-fees.json');
const stores={dexa:'dexa',hormone:'hormone','med-spa':'medspa','weight-loss':'weightloss'};

for (const [service,store] of Object.entries(stores)) {
  test(service+' items retain local provider receipts, month and display with no duplicate fees',()=>{
    const prices=require('@/data/pricing/'+store+'-pricing')[store.toUpperCase()+'_PRICING'];
    const {listings}=finderData(service);
    assert.ok(listings.some(l=>l.more.length>5));
    for (const l of listings) {
      const unique=new Set();
      for (const item of l.more) {
        const key=JSON.stringify([item.label,item.price,item.note]).toLowerCase();
        assert.ok(!unique.has(key),key);
        unique.add(key);
        assert.ok(item.label && item.source && item.asOf && item.price);
        const local=OFFICE_PRICING.filter(p=>scopes.some(s=>s.id===l.id && s.service===service &&
          s.address===l.address && s.place===l.place && s.serviceKey===p.serviceKey));
        assert.ok([...prices,...local].some(p=>p.clinicId===l.id && appliesIn(p,l.place) && publishHormoneRow(p) &&
          p.source==='clinic-site' && p.citation.url===item.source && p.citation.quote.trim() &&
          p.display===item.price && formatAsOfMonth(p.asOf)===item.asOf),l.id+' '+item.label);
      }
    }
  });
}
const base={clinicId:'test',serviceLabel:'Test treatment',serviceKey:'other-weight-service',
  display:'$90',unit:'visit',priceType:'standard',asOf:'2026-07-12',low:90,
  source:'clinic-site',citation:{url:'https://clinic.example/fees',quote:'$90 per visit'}};
test('invalid evidence, unmatched units, held rows and estimates stay out',()=>{
  for(const change of [{source:'estimate'},{asOf:'2026-02-30'},{currency:'EUR'},{low:9},{high:110},{unit:''},{low:0},
    {clinicId:'c_ce03e9a5d7'},{clinicId:'c_90b9a439e7',unit:'month'},
    {serviceLabel:''},{citation:{url:'javascript:void(0)',quote:'$90'}},{citation:{url:'https://clinic.example',quote:''}}]) {
    assert.equal(reviewedOffer({...base,...change},{}),undefined);
  }
});
test('product names, fee distinctions, source dates and conditions survive deduplication',()=>{
  const fees=reviewedOffers([base,{...base,asOf:'2026-08-01'},...['floor','member','intro','package'].map(priceType=>({...base,priceType})),
    {...base,medsIncluded:true},{...base,medsIncluded:false}],{});
  assert.equal(fees.length,7);
  assert.equal(fees[0].asOf,'Aug 2026');
  assert.match(fees[0].note,/per visit/);
  for (const term of ['starting price','member price','intro offer','Package','Medication included','Medication billed separately'])
    assert.ok(fees.some(o=>(o.note+' '+o.label).includes(term)),term);
  assert.deepEqual(reviewedOffers([base,{...base}],{},base),[]);
});
test('unidentified packages are held and known bundles state contents',()=>{
  const item={...base,serviceKey:'body-comp-package',priceType:'package',unit:'package',serviceLabel:undefined,display:'$90/package'};
  assert.equal(reviewedOffer(item,{'body-comp-package':'Package'}),undefined);
  assert.match(reviewedOffer({...item,citation:{...base.citation,quote:'$90 2 scans, baseline and follow-up'}},{}).label,/Two scans/);
});
