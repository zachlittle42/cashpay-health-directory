// Pipe this file's generated test to node in an offline Playwright environment.
// The actual ClinicFinder is mounted with fixture data, map, quote and analytics doubles.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const component = read('src/components/find/ClinicFinder.tsx');
const toJS = code => ts.transpileModule(code, {
  fileName: 'test.tsx',
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
}).outputText;

async function fixture() {
  const css = (await require('postcss')([require('tailwindcss')({
    content: [{ raw: component, extension: 'tsx' }],
  })]).process('@tailwind base; @tailwind utilities;', { from: undefined })).css;
  const source = `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <style>${css}</style>
    <main class="flex flex-col" style="height:100dvh">
      <div style="height:72px;flex-shrink:0">Synthetic header</div>
      <div id="root" style="display:contents"></div>
    </main>
    <script>${read('node_modules/react/umd/react.production.min.js')}</script>
    <script>${read('node_modules/react-dom/umd/react-dom.production.min.js')}</script>
    <script>
      const h = React.createElement;
      window.events = [];
      Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (_, denied) => denied() }});
      const deps = {
        'react': React,
        'next/link': { default: ({children}) => h('span', null, children) },
        'lucide-react': new Proxy({}, { get: () => () => null }),
        '@/lib/posthog-analytics': {trackFinder: (...event)=>events.push(event)},
        '@/components/quote/QuoteProvider': { QuoteTopic: () => null, useQuote: () => ({enabled:true}) },
        '@/components/Verified': { Verified: ({children})=>children, NotVerified: ({children})=>children },
        '@/components/quote/RequestQuoteButton': { default: ({placement,clinicName,service,where,className}) =>
          h('button', {className,onClick:()=>{window.requested={placement,clinicName,service,where}}}, 'Request a quote') },
        'next/dynamic': { default: () => ({listings,onSelect}) => h('div', { 'data-map': true }, listings.map(l =>
          h('button', {key:l.key,onClick:()=>onSelect(l.key)}, 'Pin '+l.name))) }
      };
      function load(fn) {
        const exports={};
        fn(exports,k=>deps[k]);
        return exports;
      }
      deps['@/lib/find/types'] = load((exports, require)=>{ ${toJS(read('src/lib/find/types.ts'))} });
      deps['@/lib/address-key'] = load((exports, require)=>{ ${toJS(read('src/lib/address-key.ts'))} });
      deps['./combine'] = load((exports, require)=>{ ${toJS(read('src/components/find/combine.ts'))} });
      deps['./finder-query'] = load((exports, require)=>{ ${toJS(read('src/components/find/finder-query.ts'))} });
      const Finder = load((exports, require)=>{ ${toJS(component)} }).default;
      ReactDOM.createRoot(document.getElementById('root')).render(h(Finder));
    </script>`;
  // Only emit test code to stdout so scripts and real browser binaries can remain isolated.
  console.log('(' + run.toString() + ')(' + JSON.stringify(source) + ').catch(e=>{console.error(e);process.exitCode=1})');
}

async function run(source) {
  const assert = require('node:assert/strict');
  const { webkit,chromium } = require('playwright');
  const origin='https://fixture.invalid';
  const city={place:'sample/test',name:'Test City',state:'AA',center:[10,10]};
  const other={place:'sample/empty',name:'Second City',state:'AA',center:[11,11]};
  const listings=[40,50,60,0,0].map((amount,i)=>({
    ...(i===4?other:city), name:'Clinic '+i, city:i===4?other.name:city.name,
    id:'id'+i,key:'k'+i, pin:[10+i/100,10], tags:[], more:[], estimate:'Ask for cost',website:origin,
    price:amount?{what:'DEXA scan',group:'a single scan',label:'$'+amount+'/scan',amount,short:'$'+amount,asOf:'Dec 2026',source:origin}:undefined
  }));
  for (const [engine,width,height] of [[webkit,320,568],[webkit,375,667],[webkit,393,852],[webkit,734,343],[chromium,1366,768]]) {
    const browser=await engine.launch();
    const mobile=width<1024;
    try {
      const p=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
      p.setDefaultTimeout(3200);
      const errors=[],unexpected=[];
      let failNext = false;
      p.on('pageerror',e=>errors.push(e.message));
      await p.route('**/*',r=>{
        const request=r.request(),u=new URL(request.url());
        if(request.method()==='GET'&&u.origin===origin) {
          if(u.pathname==='/find') return r.fulfill({contentType:'text/html; charset=utf-8',body:source});
          if(failNext && u.pathname === '/find/data/dexa') {
            failNext=false;
            return r.fulfill({status:503,body:'offline'});
          }
          if(u.pathname.startsWith('/find/data/')) return r.fulfill({json:{listings,cities:[city,other]}});
        }
        unexpected.push(u.pathname);
        return r.abort();
      });
      const press=async l=>mobile?l.tap():l.click();
      const btn=name=>p.getByRole('button',{name,exact:true});
      const show=async()=>{ if(mobile)await press(btn('Show the list')) };
      const ver=btn('Verified prices only');
      await p.goto(origin+'/find?service=dexa&city=sample/test&lat=99&source=private');
      await p.getByText(/4 clinics · 3 verified prices/).waitFor();
      assert.equal(await p.locator('[data-map] button').count(),4);
      const onScreen=async loc=>loc.evaluate(el=>{
        const b=el.getBoundingClientRect();
        return b.width>0&&b.height>0&&b.x>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
      });
      assert(await onScreen(ver),'verified price filter must be reachable');
      if(mobile){
        assert(await onScreen(p.getByRole('combobox',{name:'Service'})));
        assert(await onScreen(btn('Show the list')),'list toggle must be reachable');
      }
      await press(ver);
      await p.getByText(/3 clinics · 3 verified prices/).waitFor();
      assert.equal(p.url(),origin+'/find?service=dexa&city=sample/test&verified=1');
      assert.deepEqual(await p.evaluate(()=>window.events),[['finder_filtered']]);
      await p.reload();
      await p.getByText(/3 clinics · 3 verified prices/).waitFor();
      assert.equal(await ver.getAttribute('aria-pressed'),'true');
      assert.deepEqual(await p.evaluate(()=>window.events),[]);
      await show();
      await p.getByText(/median of 3/).waitFor();
      const rows=p.locator('#finder-results li');
      assert.equal(await rows.count(),3);
      assert.equal(await p.locator('html').evaluate(el=>el.scrollWidth<=innerWidth+1),true);
      await press(rows.first().locator('[aria-expanded]'));
      await p.getByText(/confirm the total/).waitFor();
      await press(rows.first().getByRole('button',{name:'Request a quote'}));
      assert.deepEqual(await p.evaluate(()=>window.requested),{placement:'find_card',clinicName:'Clinic 0',service:'DEXA scan',where:'Test City, AA'});
      assert.deepEqual(await p.evaluate(()=>window.events),[['finder_list_selected']]);
      await press(ver);
      await p.getByText(/4 clinics · 3 verified prices/).waitFor();
      await p.getByRole('combobox',{name:'City'}).selectOption('sample/empty');
      await press(ver);
      await press(btn('Include unverified prices'));
      assert.equal(await rows.count(),1);
      if(mobile){
        await press(btn('Show the map'));
        assert(await onScreen(btn('Show the list')));
      }
      await press(btn('Near me'));
      await p.getByText(/could not get your location/).filter({visible:true}).waitFor();
      assert(!p.url().includes('lat='));
      await press(btn('Pin Clinic 4'));
      await p.getByText(/We have not verified a price here yet/).waitFor();
      assert.deepEqual((await p.evaluate(()=>window.events)).at(-1),['finder_pin_selected']);
      await press(rows.first().getByRole('button',{name:'Request a quote'}));
      assert.deepEqual(await p.evaluate(()=>window.requested),{placement:'find_card',clinicName:'Clinic 4',service:'DEXA scan',where:'Second City, AA'});
      failNext=true;
      await p.reload();
      await p.getByText(/Clinics could not load/).waitFor();
      await show();
      await press(btn('Try again'));
      await p.getByText(/1 clinic · 0 verified prices/).waitFor();
      // Each fixture feed has the same providers. All types must count each
      // branch once while retaining the correct service for every quote.
      failNext = true;
      await p.goto(origin+'/find');
      await p.getByText(/Some clinics could not load/).waitFor();
      assert.equal(await p.locator('[data-map] button').count(),5);
      await show();
      await press(btn('Try again'));
      await p.getByText(/5 mapped clinics in 2 cities/).waitFor();
      assert.equal(p.url(),origin+'/find');
      if (mobile) assert.equal(await p.getByRole('combobox',{name:'Service'}).inputValue(),'all');
      else assert.equal(await p.getByRole('button',{name:/All types/}).getAttribute('aria-pressed'),'true');
      await p.getByRole('combobox',{name:'City'}).selectOption('sample/test');
      // The 3 priced offices each expose one price in all four fixture services.
      await p.getByText(/4 clinics · 12 verified prices/).waitFor();
      assert.equal(await p.getByText(/median of/).count(),0);
      assert.equal(p.url(),origin+'/find?city=sample/test');
      await press(rows.first().getByRole('button',{name:'Weight loss',exact:true}));
      await press(rows.first().getByRole('button',{name:'Request a quote'}));
      assert.equal((await p.evaluate(()=>window.requested)).service,'Weight loss program');
      if(mobile)await p.getByRole('combobox',{name:'Service'}).selectOption('dexa');
      else await press(p.getByRole('button',{name:/DEXA scans/}).first());
      await p.getByText(/median of 3/).waitFor();
      assert.equal(p.url(),origin+'/find?service=dexa&city=sample/test');
      assert.deepEqual(errors,[]);
      assert.deepEqual(unexpected,[]);
      console.log('PASS',engine.name(),width,height,'filters, reload, list, median, quote props, empty state, privacy, denial, pin, retry');
    } finally {await browser.close()}
  }
}
fixture().catch(e=>{console.error(e);process.exitCode=1});
