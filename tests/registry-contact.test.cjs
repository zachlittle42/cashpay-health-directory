const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const { rows } = require('../src/data/registries/turkey.json');
const src = fs.readFileSync('src/lib/registries/contact-review.ts','utf8');
const code = ts.transpileModule(src, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const lib = {};
require('node:vm').runInNewContext(code,{exports:lib});
test('Suppress one disputed contact on the public read path, preserving source data and unrelated entries',()=>{
  const pending = rows.filter(r=>lib.reviewContact(r).historical);
  assert.equal(pending.length,1);
  const [row]=pending;
  assert.equal(row.id,'other-576');
  assert.ok(row.phone && row.address);
  const reviewed=lib.reviewContact({...row,id:'new-id'});
  for(const k of ['phone','address','website','email'])assert.ok(!reviewed[k]);
  assert.equal(reviewed.historical,true);
  assert.ok(!lib.reviewContact({...row,regionSlug:'izmir'}).historical);
  assert.ok(!lib.reviewContact({...row,name:'Unrelated practice'}).historical);
});

const korea = require('../src/data/registries/south-korea.json').rows;
const scope = [...korea, ...rows];
const expected = [
  ['M-2016-01-08-4381', 'https://www.bust1.com/en', '+82 2 512 6838'],
  ['M-2020-01-08-5773', 'https://unupskorea.com/', '+82 2 544 6996'],
  ['other-983', 'https://clinicaura.com/contact/', '+90 539 659 1602'],
];

test('Only the three reviewed branches receive clinic links and phones, with legal rows intact',()=>{
  const snapshot = JSON.stringify(scope);
  const changed = scope.filter(row => lib.reviewContact(row) !== row);
  assert.deepEqual(changed.map(row=>row.id).sort(), [...expected.map(([id])=>id), 'other-576'].sort());
  for (const [id,url,phone] of expected) {
    const row = scope.find(r=>r.id===id);
    const result = lib.reviewContact(row);
    assert.equal(result.name,row.name);
    assert.equal(result.address,row.address);
    assert.equal(result.website,url);
    assert.equal(result.phone,phone);
    assert.equal(lib.reviewContact(result),result);
    for (const key of ['name','address','district','category','regionSlug','id','phone','website']) {
      const other = {...row,[key]:'changed'};
      assert.equal(lib.reviewContact(other),other);
    }
  }
  assert.equal(JSON.stringify(scope),snapshot);
});

test('UMNAGUMO retains the registry parcel and identifies the distinct street format',()=>{
  const row = lib.reviewContact(korea.find(r=>r.id==='M-2016-01-08-4381'));
  assert.match(row.address,/92 Nonhyeon-dong/);
  assert.equal(row.clinicContact.street,'6F, SB Tower, 318 Dosan-daero, Gangnam-gu, Seoul');
  assert.equal(lib.reviewContact(korea.find(r=>r.id==='M-2020-01-08-5773')).clinicContact,undefined);
});

test('Klinik AURA identifies the source discrepancy without displaying the superseded contact',()=>{
  const raw = rows.find(r=>r.id==='other-983');
  const row = lib.reviewContact(raw);
  assert.equal(row.clinicContact.name,'Klinik AURA');
  assert.equal(row.clinicContact.phoneDiffers,true);
  assert.ok(!JSON.stringify(row).includes(raw.phone));
  assert.equal(scope.filter(r => lib.reviewContact(r).historical).length,1);
});
