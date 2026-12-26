const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {checked,locations}=require('../src/app/dexa-scans/booking-prices/offers.json')
test('published comparison has one row per site and a regular price from each seller',()=>{
  assert.equal(checked,'2026-12-23')
  assert.equal(new Set(locations.map(x=>x.address)).size,5)
  assert.deepEqual(locations.map(x=>x.metro),['Atlanta','Atlanta','Atlanta','Denver','Denver'])
  assert.deepEqual(locations.map(x=>x.market-x.clinic),[24,14,30,24,0])
  for(const x of locations){
    assert(new URL(x.marketUrl).hostname==='dexascan.com')
    assert(new URL(x.clinicUrl).protocol==='https:')
    assert(x.clinic>0&&x.market>0&&x.note.trim().length>15)
  }
})
test('both city guides point to the matching section, with no clinic preselection on the price comparison',()=>{
  for(const city of ['atlanta','denver']){
    let html=fs.readFileSync(path.join(__dirname,'../src/app/guides/dexa-scan-cost-'+city+'/page.tsx'),'utf8')
    assert(html.includes('/dexa-scans/booking-prices#'+city))
  }
  const comparison=fs.readFileSync(path.join(__dirname,'../src/app/dexa-scans/booking-prices/page.tsx'),'utf8')
  assert.match(comparison,/placement="price_comparison"/)
  assert.doesNotMatch(comparison,/clinicId=|clinicName=/)
  assert.match(comparison,/href="\/for-clinics"/)
})
test('linked guides separate single bookings from commitments and ask for unverified prices',()=>{
  const guide=city=>fs.readFileSync(path.join(__dirname,'../src/app/guides/dexa-scan-cost-'+city+'/page.tsx'),'utf8')
  const a=guide('atlanta'),d=guide('denver')
  assert.match(a,/\$60 minimum/)
  assert.match(a,/\$149 regular/)
  assert.match(a,/https:\/\/basemarks.health\/membership/)
  assert.match(d,/\$940/)
  assert.match(d,/\$99\/scan/)
  assert.match(d,/https:\/\/www.denver.dexafit.com\/dexa-scan-cost-denver/)
  for(let page of [a,d]){
    assert.match(page,/Request a local quote/)
    assert.doesNotMatch(page,/\$40-150\/scan/)
  }
})
