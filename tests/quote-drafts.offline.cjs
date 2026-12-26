// Pipe generated code to node in an offline Playwright container. No server,
// API, inbox, tracking transport or live site is used by this fixture.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function fixture() {
  const h = React.createElement;
  window.events = [];
  window.received = [];
  window.journey = 'synthetic';
  const submit = async (_, form) => {
    window.received.push(Object.fromEntries(form));
    return { success: true, leadId: 'fake-' + window.received.length };
  };
  const deps = {
    react: React,
    'next/link': { default: 'a' },
    'lucide-react': { X: () => h('span', null, '×') },
    '@/components/forms/RequestRetry': { default: () => null },
    '@/lib/forms/actions': { getContactAvailability: async () => true, submitQuoteRequest: submit, submitInquiryForm: submit },
    '@/lib/tracking/events': { pushEvent: (name, props) => window.events.push({ name, props }) },
    '@/lib/tracking/utm': { getAttributionData: () => ({ journey_id: window.journey }) },
    '@/lib/tracking/vercel-events': { vercelEvent: () => {} },
  };
  for (const [name, load] of Object.entries(window.modules)) {
    deps[name] = {};
    load(deps[name], key => deps[key]);
    if (name.endsWith('/useContactForm')) deps['./useContactForm'] = deps[name];
  }
  const Provider = deps['./QuoteProvider'].default;
  const Button = deps['./RequestQuoteButton'].default;
  const Inquiry = deps['./InlineInquiryForm'].default;
  ReactDOM.createRoot(document.querySelector('#root')).render(h(Provider, { enabled: true },
    h(Button, { placement: 'nav' }, 'Navigation'),
    h(Button, { placement: 'find_card', clinicId: 'fixture-id', clinicName: 'Example clinic',
      service: 'Example exam', where: 'Example city' }, 'Finder'),
    h('section', null, h(Inquiry, { source: 'test', initialQuestion: 'Pricing question' }))));
}

async function run(source) {
  const assert = require('node:assert/strict');
  const playwright = require('playwright');
  const paths = { dexa: '/guides/dexa-scan-cost-san-francisco', vo2: '/guides/vo2-max-test-cost', other: '/guides/unsupported' };
  const service = { dexa: 'DEXA scan', vo2: 'VO2 max test', other: '' };
  const origin = 'https://fixture.invalid';
  for (const engine of ['chromium', 'webkit']) {
    const browser = await playwright[engine].launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.setDefaultTimeout(3500);
      await page.route('**/*', r => {
        if (r.request().url() === origin + '/') return r.fulfill({ contentType: 'text/html', body: source });
        errors.push('unexpected network request');
        return r.abort();
      });
      const reset = () => page.goto(origin + '/');
      const click = name => page.getByRole('button', { name, exact: true }).click();
      const input = name => page.locator('dialog [name=' + name + ']');
      const starts = () => page.evaluate(() => events.filter(e => e.name === 'form_start').length);
      const open = async (topic, choice) => {
        await page.evaluate(p => history.pushState({}, '', p), paths[topic] || '/find');
        await click(topic === 'finder' ? 'Finder' : 'Navigation');
        if (choice) await click(choice);
        if (choice !== 'Cancel') await input('service').waitFor();
      };
      const close = async (label = 'Close') => {
        await click(label);
        await page.waitForFunction(() => !document.querySelector('dialog').open && !document.documentElement.style.overflow);
      };
      const keep = 'Continue earlier request';
      const replace = 'Discard and start new';
      const sharing = input('share_with_clinics');
      const check = async (topic, share) => {
        assert.equal(await input('service').inputValue(), service[topic]);
        assert.equal(await input('location').inputValue(), topic === 'dexa' ? 'San Francisco, California' : '');
        assert.equal(await sharing.isChecked(), share);
      };
      for (const [before, after, choice] of [
        ['dexa', 'vo2'], ['vo2', 'dexa'], ['dexa', 'other'],
        ['dexa', 'vo2', keep], ['dexa', 'vo2', replace], ['vo2', 'other', replace],
      ]) {
        for (const share of [false, true]) {
          await reset();
          await open(before);
          if (choice) await input('message').fill('Synthetic draft');
          if (share) await sharing.check();
          await close();
          await open(after, choice || (share ? replace : undefined));
          await check(choice === keep ? before : after, choice === keep && share);
          assert.equal(await input('message').inputValue(), choice === keep ? 'Synthetic draft' : '');
        }
      }
      console.log(engine, '12 draft context and permission checks passed');

      await reset();
      await open('dexa');
      await input('service').focus();
      await close();
      await open('dexa');
      assert.equal(await starts(), 0);
      await click('Use this service');
      assert.equal(await starts(), 1);
      await input('message').fill('Synthetic message');
      await input('timeframe').selectOption('later');
      assert.equal(await starts(), 1);
      await close();
      await open('vo2', 'Cancel');
      await page.waitForFunction(() => !document.documentElement.style.overflow);
      await open('vo2', keep);
      assert.equal(await starts(), 1);
      await check('dexa', false);
      await input('name').fill('Example');
      await input('email').fill('example@fixture.invalid');
      await click('Send request');
      await page.getByText('Request sent', { exact: true }).waitFor();
      assert.match(await page.locator('dialog').innerText(), /No appointment was booked/);
      const first = await page.evaluate(() => received[0]);
      assert.equal(JSON.parse(first.attribution_data).page_path, paths.dexa);
      assert.equal(first.share_with_clinics, undefined);
      await close('Done');
      await open('other');
      await input('service').fill('Example exam');
      assert.equal(await starts(), 2);
      await close();
      await open('finder', replace);
      await sharing.check();
      await input('name').fill('Example');
      await input('email').fill('example@fixture.invalid');
      assert.equal(await starts(), 2);
      assert.equal(await input('clinic_id').inputValue(), 'fixture-id');
      assert.equal(await sharing.isChecked(), false);
      await sharing.check();
      await input('service').fill('New request');
      assert.equal(await sharing.isChecked(), false);
      await page.getByText(/we turned sharing off/).waitFor();
      assert.equal(await starts(), 3);
      await close();
      await open('dexa', replace);
      assert.equal(await input('clinic_id').inputValue(), '');
      await input('name').fill('Example');
      await input('email').fill('example@fixture.invalid');
      await click('Send request');
      await page.getByText('Request sent', { exact: true }).waitFor();
      assert.equal(await starts(), 4);
      await close('Done');
      const inquiry = page.locator('section');
      await inquiry.locator('[name=message]').focus();
      assert.equal(await starts(), 4);
      await inquiry.locator('[name=name]').fill('Example');
      await inquiry.locator('[name=email]').fill('example@fixture.invalid');
      await page.evaluate(() => { window.journey = 'replacement'; });
      await click('Send question');
      await page.getByText('Question sent', { exact: true }).waitFor();
      assert.equal(await starts(), 5);
      assert.equal(await page.evaluate(() => received[2].attribution_data), '{}');
      const trace = await page.evaluate(() => JSON.stringify({ events, localStorage, sessionStorage }));
      assert.doesNotMatch(trace, /example@|Example|fixture-id|Synthetic message|New request/);
      assert.deepEqual(errors, []);
      console.log(engine, 'intent, attribution, clinic reset, send state, consent and no-network checks passed');
    } finally {
      await browser.close();
    }
  }
}

const files = {
  '@/lib/guide-quote-subjects': 'lib/guide-quote-subjects.ts',
  '@/components/forms/useContactForm': 'components/forms/useContactForm.ts',
  './QuoteForm': 'components/quote/QuoteForm.tsx',
  './QuoteProvider': 'components/quote/QuoteProvider.tsx',
  './RequestQuoteButton': 'components/quote/RequestQuoteButton.tsx',
  './InlineInquiryForm': 'components/forms/InlineInquiryForm.tsx',
};
const modules = Object.entries(files).map(([name, file]) => {
  const code = ts.transpileModule(read('src/' + file), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return JSON.stringify(name) + ': (exports,require)=>{' + code + '}';
});
const source = '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>' +
  '<script>' + read('node_modules/react/umd/react.production.min.js') + '</script>' +
  '<script>' + read('node_modules/react-dom/umd/react-dom.production.min.js') + '</script>' +
  '<script>window.modules={' + modules.join(',') + '};(' + fixture.toString() + ')()</script>';
console.log('(' + run.toString() + ')(' + JSON.stringify(source) + ').catch(e=>{console.error(e);process.exitCode=1})');
