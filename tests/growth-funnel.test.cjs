// No network: all analytics, delivery and request-context transports are mocked.
// TypeScript is compiled in memory using the project's existing dev dependency.
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const sourceRoot = path.join(root, 'src') + path.sep;
const originalLoad = Module._load;
const originalTs = require.extensions['.ts'];
const originalEnvironment = { ...process.env };
const originalGlobals = Object.fromEntries(['window', 'document', 'navigator', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
const id = '11111111-1111-4111-8111-111111111111';
const nextId = '22222222-2222-4222-8222-222222222222';
// What the mail server answers when it takes, or refuses, the one recipient.
const ACCEPTED = { accepted: ['inbox@example.invalid'], rejected: [] };
const REFUSED = { accepted: [], rejected: ['inbox@example.invalid'] };
let vercelTracks, captures, initCalls, initOptions, storageWrites, sendCalls, deliveryResult, requestConsent, requestHeaders, customMocks;

const posthog = {
  init(_key, options) { initCalls++; initOptions = options; },
  has_opted_out_capturing: () => false,
  opt_in_capturing() {}, opt_out_capturing() {}, reset() {},
  capture(event, properties) {
    const envelope = { event, properties: { ...properties, token: process.env.NEXT_PUBLIC_POSTHOG_KEY, distinct_id: properties.distinct_id || id, $session_id: nextId, $current_url: 'https://vitalityscout.com/?private=redacted', $referrer: 'https://search.example/?private=redacted' } };
    const cleaned = initOptions.before_send(envelope);
    if (cleaned) captures.push(cleaned);
  },
};
Module._load = function (request, parent, isMain) {
  if (customMocks && Object.hasOwn(customMocks, request)) return customMocks[request];
  if (request === 'posthog-js') return posthog;
  if (request === '@vercel/analytics') return { track: (name, properties) => vercelTracks.push({ name, properties }) };
  if (request === 'nodemailer') return { createTransport: transport => ({ sendMail: async message => {
    sendCalls.push({ message, transport });
    if (deliveryResult instanceof Error) throw deliveryResult;
    return deliveryResult;
  } }) };
  if (request === 'next/headers') return {
    cookies: () => ({ get: () => requestConsent ? { value: requestConsent } : undefined }),
    headers: () => ({ get: key => requestHeaders[key] || null }),
  };
  return originalLoad.call(this, request.startsWith('@/') ? path.join(sourceRoot, request.slice(2)) : request, parent, isMain);
};
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);
const load = relative => require(path.join(sourceRoot, relative));

function browser(consent = 'granted', preferences = {}) {
  const values = new Map();
  const cookies = new Map(consent ? [['vs_consent', consent]] : []);
  const doc = { referrer: 'https://www.google.com/search?q=private' };
  Object.defineProperty(doc, 'cookie', {
    get: () => [...cookies].map(([key, value]) => key + '=' + value).join('; '),
    set: value => { const pair = value.split(';')[0]; const split = pair.indexOf('='); cookies.set(pair.slice(0, split), pair.slice(split + 1)); },
  });
  for (const [key, value] of Object.entries({
    window: { location: new URL('https://vitalityscout.com/guides/online-ed-treatment?private=redacted#private'), dataLayer: [] },
    document: doc,
    navigator: { doNotTrack: '0', globalPrivacyControl: false, ...preferences },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => { storageWrites++; values.set(key, value); }, removeItem: key => values.delete(key) },
  })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  return values;
}

beforeEach(() => {
  for (const filename of Object.keys(require.cache)) if (filename.startsWith(sourceRoot)) delete require.cache[filename];
  vercelTracks = []; captures = []; initCalls = 0; initOptions = undefined; storageWrites = 0; sendCalls = [];
  customMocks = {};
  requestConsent = 'granted'; requestHeaders = {};
  deliveryResult = ACCEPTED;
  for (const key of ['GOOGLE_SMTP_USER', 'GOOGLE_APP_PASSWORD', 'LEAD_FROM_EMAIL', 'LEAD_NOTIFICATION_EMAIL', 'NEXT_PUBLIC_GA4_ID', 'NEXT_PUBLIC_GTM_ID', 'NEXT_PUBLIC_ENABLE_GOOGLE_ANALYTICS', 'ED_HIMS_REFERRAL_URL', 'ED_RO_REFERRAL_URL', 'ED_LEMONAID_REFERRAL_URL', 'ED_BLUECHEW_REFERRAL_URL']) delete process.env[key];
  process.env.NEXT_PUBLIC_POSTHOG_KEY = 'synthetic-test-key';
  browser();
});
after(() => {
  Module._load = originalLoad;
  if (originalTs) require.extensions['.ts'] = originalTs; else delete require.extensions['.ts'];
  for (const key of Object.keys(process.env)) if (!(key in originalEnvironment)) delete process.env[key];
  Object.assign(process.env, originalEnvironment);
  for (const [key, descriptor] of Object.entries(originalGlobals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  }
});

test('first organic landing survives internal navigation; a later campaign changes only last touch', () => {
  const { nextAttribution } = load('lib/tracking/utm.ts');
  for (const referrer of ['https://www.google.com/search?q=private', 'https://www.bing.com/search?q=private']) {
    const first = nextAttribution(undefined, 'https://vitalityscout.com/guides/online-ed-treatment?private=x', referrer, 1000, id);
    const internal = nextAttribution(first, 'https://vitalityscout.com/mens-health', 'https://vitalityscout.com/guides/online-ed-treatment', 2000, nextId);
    assert.deepEqual(internal, first);
    const campaign = nextAttribution(internal, 'https://vitalityscout.com/labs?utm_source=newsletter&utm_medium=email&utm_campaign=fall', '', 3000, nextId);
    assert.equal(campaign.journey_id, id);
    assert.equal(campaign.first_landing_page, '/guides/online-ed-treatment');
    assert.equal(campaign.first_channel, 'organic');
    assert.equal(campaign.first_referrer_host, new URL(referrer).hostname);
    assert.equal(campaign.last_landing_page, '/labs');
    assert.equal(campaign.last_channel, 'email');
    assert.equal(campaign.utm_campaign, 'fall');
  }
  const claimedOrganic = nextAttribution(undefined, 'https://vitalityscout.com/labs?utm_medium=organic', '', 1000, id);
  assert.equal(claimedOrganic.first_channel, 'campaign');
});

test('stale or malformed attribution recovers and browser navigation ignores the original document referrer', () => {
  const values = browser();
  values.set('vs_attribution_v2', '{broken');
  const attribution = load('lib/tracking/utm.ts');
  attribution.captureUTMParams();
  const first = attribution.getAttributionData();
  assert.equal(first.first_channel, 'organic');
  window.location = new URL('https://vitalityscout.com/labs');
  attribution.captureUTMParams();
  assert.deepEqual(attribution.getAttributionData(), first);
  const stale = { ...first, captured_at: 1 };
  const recovered = attribution.nextAttribution(stale, 'https://vitalityscout.com/labs', '', 31 * 864e5, nextId);
  assert.equal(recovered.journey_id, nextId);
  assert.equal(recovered.first_channel, 'direct');
  assert.equal(recovered.first_landing_page, '/labs');
});

test('the property allowlist drops contact content and sanitizes allowed URL fields', () => {
  const { analyticsProperties } = load('lib/tracking/privacy.ts');
  const output = analyticsProperties({ email: 'synthetic@example.invalid', name: 'Synthetic', message: 'private', condition: 'private',
    raw_url: 'https://example.invalid/?email=private', destinationUrl: 'https://example.invalid/?email=private',
    page_path: '/guides/online-ed-treatment?private=x#private', first_referrer_host: 'https://www.bing.com/search?q=private',
    destination_host: 'https://provider.example/?private=x', provider_id: 'ro', lead_id: id,
    utm_campaign: 'private@example.invalid', utm_term: 'private', utm_content: 'private' });
  assert.deepEqual(output, { page_path: '/guides/online-ed-treatment', first_referrer_host: 'www.bing.com', destination_host: 'provider.example', provider_id: 'ro', lead_id: id });
});

test('only explicit external provider links count; citations, mail and internal links do not', () => {
  const { providerClickProperties } = load('lib/tracking/provider-click.ts');
  const origin = 'https://vitalityscout.com';
  const data = { provider_id: 'ro', category: 'ed', placement: 'comparison' };
  assert.equal(providerClickProperties('https://provider.example', origin, {}), null);
  assert.equal(providerClickProperties('https://provider.example', origin, { ...data, link_purpose: 'source' }), null);
  for (const href of ['/labs', 'https://vitalityscout.com/labs', 'mailto:synthetic@example.invalid', 'javascript:void(0)', 'https://user:pass@provider.example']) assert.equal(providerClickProperties(href, origin, data), null);
  assert.deepEqual(providerClickProperties('https://provider.example/visit?private=x', origin, data), { ...data, destination_host: 'provider.example' });
});

test('with no choice yet, analytics run: PostHog initializes, captures and keeps attribution', () => {
  browser(null);
  load('lib/posthog-analytics.ts').initPostHog();
  load('lib/tracking/utm.ts').captureUTMParams();
  load('lib/tracking/events.ts').captureFunnelEvent('provider_click', { provider_id: 'ro', destination_host: 'provider.example' });
  assert.equal(initCalls, 1); assert.deepEqual(captures.map(item => item.event), ['provider_click']); assert.ok(storageWrites > 0);
});

for (const [label, consent, preferences] of [['denied', 'denied', {}], ['DNT', null, { doNotTrack: '1' }], ['GPC', null, { globalPrivacyControl: true }], ['GPC with OK', 'granted', { globalPrivacyControl: true }]]) {
  test(label + ' prevents analytics initialization, capture and attribution storage', () => {
    browser(consent, preferences);
    load('lib/posthog-analytics.ts').initPostHog();
    load('lib/tracking/utm.ts').captureUTMParams();
    load('lib/tracking/events.ts').captureFunnelEvent('provider_click', { provider_id: 'ro', destination_host: 'provider.example' });
    assert.equal(initCalls, 0); assert.equal(captures.length, 0); assert.equal(storageWrites, 0);
    assert.deepEqual(window.dataLayer, []);
  });
}

test('Vercel traffic metrics report every visit regardless of consent, DNT or GPC, with path-only URLs', () => {
  browser('denied', { doNotTrack: '1', globalPrivacyControl: true });
  const { vercelBeforeSend } = load('lib/tracking/vercel-metrics.ts');
  assert.deepEqual(vercelBeforeSend({ type: 'pageview', url: 'https://vitalityscout.com/guides/online-ed-treatment?utm_source=newsletter&private=redacted#private' }), { type: 'pageview', url: 'https://vitalityscout.com/guides/online-ed-treatment' });
  assert.deepEqual(vercelBeforeSend({ type: 'vital', url: '/labs?q=private' }), { type: 'vital', url: 'https://vitalityscout.com/labs' });
  assert.equal(vercelBeforeSend({ type: 'pageview', url: 'https://vitalityscout.com/weird%20path?x=1' }), null);
  assert.equal(initCalls, 0); assert.equal(captures.length, 0); assert.equal(storageWrites, 0);
});

test('Vercel action events keep at most two short labels and drop empty values', () => {
  const { vercelLabels } = load('lib/tracking/vercel-events.ts');
  assert.deepEqual(vercelLabels({ placement: '  dexa   city\ncard ', clinic: '', extra: undefined, host: 'a'.repeat(200), more: 'x' }), { placement: 'dexa city card', host: 'a'.repeat(80) });
  assert.deepEqual(vercelLabels({ count: 3, flag: true }), {});
  assert.deepEqual(vercelLabels(), {});
});

for (const [label, consent, preferences] of [['granted', 'granted', {}], ['unset', null, {}], ['denied', 'denied', {}], ['GPC', 'granted', { globalPrivacyControl: true }]]) {
  test('Vercel action events fire with consent ' + label + ' and add nothing to PostHog or Google', () => {
    browser(consent, preferences);
    process.env.NEXT_PUBLIC_ENABLE_GOOGLE_ANALYTICS = 'true';
    process.env.NEXT_PUBLIC_GA4_ID = 'G-TEST';
    const { captureFunnelEvent } = load('lib/tracking/events.ts');
    captureFunnelEvent('cta_click', { ctaName: 'request_quote', ctaLocation: 'dexa_city_card', provider_id: 'bodyspec', clinic_name: 'BodySpec  Atlanta' });
    captureFunnelEvent('cta_click', { ctaName: 'other', ctaLocation: 'nav' });
    captureFunnelEvent('form_start', { form_type: 'quote_request', form_source: 'quote_nav' });
    captureFunnelEvent('form_complete', { form_type: 'quote_request', form_source: 'quote_nav', lead_id: id });
    captureFunnelEvent('provider_click', { provider_id: 'ro', destination_host: 'provider.example' });
    assert.deepEqual(vercelTracks, [
      { name: 'Quote opened', properties: { placement: 'dexa_city_card', clinic: 'BodySpec Atlanta' } },
      { name: 'Form started', properties: { form: 'quote_request', source: 'quote_nav' } },
    ]);
    const sent = ['cta_click', 'cta_click', 'form_start', 'form_complete', 'provider_click'];
    if (label === 'granted' || label === 'unset') {
      assert.deepEqual(captures.map(item => item.event), sent);
      assert.ok(captures.every(item => item.properties.clinic_name === undefined));
      const google = window.dataLayer.filter(item => item[0] === 'event');
      assert.deepEqual(google.map(item => item[1]), sent);
      assert.ok(google.every(item => item[2].clinic_name === undefined));
    } else {
      assert.equal(captures.length, 0);
      assert.equal(window.dataLayer.filter(item => item[0] === 'event').length, 0);
    }
  });
}

test('the final event filter retains SDK ingestion authentication without retaining private properties', () => {
  load('lib/tracking/events.ts').captureFunnelEvent('provider_click', { provider_id: 'hims', destination_host: 'www.hims.com', email: 'synthetic@example.invalid' });
  assert.equal(captures.length, 1);
  assert.equal(captures[0].properties.token, 'synthetic-test-key');
  assert.equal(captures[0].properties.email, undefined);
  assert.equal(captures[0].properties.$referrer, undefined);
  assert.equal(captures[0].properties.$current_url.includes('?'), false);
  assert.equal(initOptions.disable_surveys, true);
});

for (const transport of ['ga4', 'gtm']) {
  test('the event bridge emits one canonical event per sink with ' + transport, () => {
    process.env.NEXT_PUBLIC_ENABLE_GOOGLE_ANALYTICS = 'true';
    process.env.NEXT_PUBLIC_GTM_ID = 'GTM-TEST';
    if (transport === 'ga4') process.env.NEXT_PUBLIC_GA4_ID = 'G-TEST';
    const { captureFunnelEvent } = load('lib/tracking/events.ts');
    captureFunnelEvent('provider_click', { provider_id: 'ro', destination_host: 'provider.example', email: 'synthetic@example.invalid' });
    captureFunnelEvent('contact_received', { form_type: 'email_capture', form_source: 'guide_ed', lead_id: id });
    assert.deepEqual(captures.map(item => item.event), ['provider_click', 'contact_received']);
    const googleEvents = window.dataLayer.filter(item => transport === 'ga4' ? item[0] === 'event' : Boolean(item.event));
    assert.deepEqual(googleEvents.map(item => transport === 'ga4' ? item[1] : item.event), ['provider_click', 'contact_received']);
    assert.equal(initCalls, 1);
    for (const captured of captures) {
      assert.equal(captured.properties.$site, 'vitality-web');
      assert.equal(captured.properties.schema_version, 2);
      assert.equal(captured.properties.email, undefined);
      assert.equal(captured.properties.$referrer, undefined);
      assert.equal(captured.properties.$current_url, 'https://vitalityscout.com/guides/online-ed-treatment');
    }
    assert.equal(initOptions.autocapture, false);
    assert.equal(initOptions.disable_session_recording, true);
    assert.equal(initOptions.persistence, 'memory');
    if (transport === 'ga4') {
      const configs = window.dataLayer.filter(item => item[0] === 'config');
      assert.equal(configs.length, 1);
      assert.equal(configs[0][2].send_page_view, false);
      assert.equal(googleEvents[0][2].page_referrer, 'https://www.google.com');
    }
  });
}

for (const flag of [undefined, 'false']) {
  test('Google release gate ' + (flag || 'unset') + ' prevents its initialization and queue while PostHog receives events', () => {
    if (flag) process.env.NEXT_PUBLIC_ENABLE_GOOGLE_ANALYTICS = flag;
    process.env.NEXT_PUBLIC_GA4_ID = 'G-TEST';
    process.env.NEXT_PUBLIC_GTM_ID = 'GTM-TEST';
    delete window.dataLayer;
    const { googleAnalyticsEnabled, updateGoogleConsent, sendGoogleEvent } = load('lib/tracking/google.ts');
    assert.equal(googleAnalyticsEnabled(), false);
    updateGoogleConsent(true);
    sendGoogleEvent('provider_click', { provider_id: 'ro' });
    load('lib/tracking/events.ts').captureFunnelEvent('provider_click', { provider_id: 'ro', destination_host: 'provider.example' });
    assert.equal(window.gtag, undefined);
    assert.equal(window.dataLayer, undefined);
    assert.deepEqual(captures.map(item => item.event), ['provider_click']);
  });
}

const contact = () => ({ type: 'email_capture', leadId: id, email: 'synthetic@example.invalid', source: 'test', attribution: {} });
test('delivery requires explicit configuration and a message the mail server accepted; failures log a code and no address', async () => {
  const { contactDeliveryConfigured, deliverContact } = load('lib/forms/delivery.ts');
  const sender = { user: 'sender@example.invalid', appPassword: 'synthetic-test-password' };
  assert.equal(contactDeliveryConfigured(sender), false);
  assert.equal(contactDeliveryConfigured({ ...sender, recipient: 'invalid' }), false);
  assert.equal(contactDeliveryConfigured({ ...sender, user: 'not-an-address', recipient: 'inbox@example.invalid' }), false);
  assert.equal(contactDeliveryConfigured({ user: sender.user, recipient: 'inbox@example.invalid' }), false);
  assert.equal(await deliverContact(contact(), {}), 'not_sent');
  assert.equal(sendCalls.length, 0);
  const config = { ...sender, recipient: 'inbox@example.invalid' };
  assert.equal(contactDeliveryConfigured(config), true);
  const errorLog = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    deliveryResult = REFUSED;
    assert.equal(await deliverContact(contact(), config), 'not_sent');
    deliveryResult = Object.assign(new Error('535 synthetic refusal for sender@example.invalid'), { code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' });
    assert.equal(await deliverContact(contact(), config), 'not_sent');
  } finally { console.error = errorLog; }
  assert.deepEqual(logged, [
    ['Contact delivery failed', { code: 'NOT_ACCEPTED' }],
    ['Contact delivery failed', { code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN' }],
  ]);
  assert.ok(!JSON.stringify(logged).includes('@'));
  deliveryResult = ACCEPTED;
  assert.equal(await deliverContact(contact(), config), 'accepted');
  assert.equal(await deliverContact(contact(), config), 'accepted');
  // SMTP has no idempotency key: an unchanged request sent again carries the same Message-ID.
  assert.equal(new Set(sendCalls.map(call => call.message.messageId)).size, 1);
  assert.equal(sendCalls[0].message.messageId, '<contact.' + id + '@example.invalid>');
  const { message, transport } = sendCalls.at(-1);
  assert.deepEqual([transport.host, transport.port, transport.secure, transport.auth], ['smtp.gmail.com', 465, true, { user: sender.user, pass: sender.appPassword }]);
  assert.deepEqual([message.from, message.to, message.replyTo], ['VitalityScout <sender@example.invalid>', 'inbox@example.invalid', 'synthetic@example.invalid']);
  assert.equal(captures.length, 0);
});

test('server actions never report analytics-only success and independently apply attribution consent', async () => {
  const { submitEmailCapture, getContactAvailability } = load('lib/forms/actions.ts');
  const data = new FormData();
  data.set('email', 'synthetic@example.invalid'); data.set('source', 'guide_ed'); data.set('submission_id', id);
  data.set('attribution_data', JSON.stringify({ first_channel: 'organic', first_landing_page: '/guides/online-ed-treatment?private=x', journey_id: nextId, email: 'synthetic@example.invalid' }));
  assert.equal(await getContactAvailability(), false);
  assert.equal((await submitEmailCapture({ success: false }, data)).success, false);
  assert.equal(sendCalls.length, 0);
  // Pasted values often carry the spaces Google shows in an app password, or a stray space around an address.
  process.env.GOOGLE_SMTP_USER = ' sender@example.invalid'; process.env.GOOGLE_APP_PASSWORD = 'abcd efgh ijkl mnop'; process.env.LEAD_NOTIFICATION_EMAIL = 'inbox@example.invalid ';
  assert.equal(await getContactAvailability(), true);
  deliveryResult = REFUSED;
  const errorLog = console.error;
  console.error = () => {};
  try { assert.equal((await submitEmailCapture({ success: false }, data)).success, false); } finally { console.error = errorLog; }
  deliveryResult = ACCEPTED;
  assert.deepEqual(await submitEmailCapture({ success: false }, data), { success: true, leadId: id });
  assert.deepEqual(sendCalls.at(-1).transport.auth, { user: 'sender@example.invalid', pass: 'abcdefghijklmnop' });
  assert.equal(sendCalls.at(-1).message.to, 'inbox@example.invalid');
  const attributionLine = sendCalls.at(-1).message.text.split('\n').find(line => line.startsWith('Consented attribution: '));
  assert.equal(attributionLine, 'Consented attribution: ' + JSON.stringify({ first_channel: 'organic', first_landing_page: '/guides/online-ed-treatment', journey_id: nextId }));
  for (const deniedHeaders of [{ dnt: '1' }, { 'sec-gpc': '1' }]) {
    requestHeaders = deniedHeaders;
    assert.equal((await submitEmailCapture({ success: false }, data)).success, true);
    assert.ok(sendCalls.at(-1).message.text.includes('Consented attribution: {}'));
  }
  requestHeaders = {}; requestConsent = 'denied';
  assert.equal((await submitEmailCapture({ success: false }, data)).success, true);
  assert.ok(sendCalls.at(-1).message.text.includes('Consented attribution: {}'));
  // No choice yet is not an opt-out: attribution is kept.
  requestConsent = undefined;
  assert.equal((await submitEmailCapture({ success: false }, data)).success, true);
  assert.ok(sendCalls.at(-1).message.text.includes('"journey_id":"' + nextId + '"'));
  assert.equal(captures.length, 0);
});

test('a quote notification is accepted with reply-to and the sharing choice, and stays out of analytics', async () => {
  const { submitQuoteRequest, submitEmailCapture } = load('lib/forms/actions.ts');
  const form = (fields = {}) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ name: 'Synthetic Person', email: 'synthetic@example.invalid', service: 'DEXA scan', location: 'Austin, Texas',
      clinic_id: 'c_08ed14e807', clinic_name: 'Synthetic Clinic', source: 'quote_dexa_city_card', submission_id: id, ...fields })) data.set(key, value);
    return data;
  };
  assert.equal((await submitQuoteRequest({ success: false }, form())).success, false);
  assert.equal(sendCalls.length, 0);
  process.env.GOOGLE_SMTP_USER = 'sender@example.invalid'; process.env.GOOGLE_APP_PASSWORD = 'synthetic-test-password'; process.env.LEAD_NOTIFICATION_EMAIL = 'inbox@example.invalid';
  assert.deepEqual(await submitQuoteRequest({ success: false }, form()), { success: true, leadId: id });
  const { message } = sendCalls.at(-1);
  assert.equal(message.replyTo, 'synthetic@example.invalid');
  assert.equal(message.subject, 'VitalityScout quote request: DEXA scan in Austin, Texas — ' + id);
  assert.equal(message.messageId, '<contact.' + id + '@example.invalid>');
  const lines = message.text.split('\n');
  for (const line of ['Type: quote_request', 'Quote for: DEXA scan', 'Where: Austin, Texas', 'Asked from the listing of: Synthetic Clinic (c_08ed14e807)', 'Source: quote_dexa_city_card']) assert.ok(lines.includes(line), line);
  // Sharing with clinics is off unless the person ticked the box.
  assert.ok(lines.includes('Clinic sharing: Scout only.'));
  assert.ok(lines.includes('This describes the visitor’s choice. Do not forward without separate confirmation.'));
  await submitQuoteRequest({ success: false }, form({ submission_id: nextId, share_with_clinics: 'yes', phone: '(512) 555-0100', timeframe: 'asap' }));
  for (const line of ['Clinic sharing: Listed clinic only.', 'Phone: (512) 555-0100', 'When: asap']) assert.ok(sendCalls.at(-1).message.text.split('\n').includes(line), line);
  // Context the page fills in never turns a request away; what the person typed is checked.
  assert.equal((await submitQuoteRequest({ success: false }, form({ submission_id: '', clinic_id: 'not-a-clinic', timeframe: 'whenever', phone: '  ' }))).success, true);
  assert.ok(!/not-a-clinic|whenever/.test(sendCalls.at(-1).message.text));
  const sent = sendCalls.length;
  for (const bad of [{ service: ' ' }, { email: 'nope' }, { phone: '12' }, { name: 'A\nMay share with clinics: yes' }, { website: 'https://spam.example' }]) {
    assert.equal((await submitQuoteRequest({ success: false }, form(bad))).success, false, JSON.stringify(bad));
  }
  assert.equal(sendCalls.length, sent);
  // Every notice replies to the person who wrote in: the sending mailbox is not who they are waiting to hear from.
  const capture = new FormData(); capture.set('email', 'synthetic@example.invalid');
  assert.equal((await submitEmailCapture({ success: false }, capture)).success, true);
  assert.equal(sendCalls.at(-1).message.replyTo, 'synthetic@example.invalid');
  assert.equal(captures.length, 0);
});

// Inspect a private, in-memory copy without exposing limiter state to application code.
function inspectLimiter() {
  const filename = path.join(sourceRoot, 'lib/forms/rate-limit.ts');
  const local = new Module(filename, module);
  local.filename = filename;
  const source = fs.readFileSync(filename, 'utf8') + '\nexport { sent as buckets };';
  local._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  }).outputText, filename);
  return local.exports;
}

test('rate buckets retain only process-specific digests and allowed timestamps, swept even on unrelated refusals', () => {
  const { buckets, withinRateLimit, RATE_LIMIT, RATE_WINDOW_MS } = inspectLimiter();
  const start = 1_800_000_000_000;
  const address = '2001:db8::1';
  assert.equal(withinRateLimit(address, start), true);
  const key = buckets.keys().next().value;
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(withinRateLimit(address, start + 1), true);
  assert.deepEqual([...buckets], [[key, [start, start + 1]]]);
  const fresh = inspectLimiter();
  assert.equal(fresh.withinRateLimit(address, start), true);
  assert.equal(fresh.buckets.has(key), false);

  const other = '203.0.113.5';
  for (let i = 0; i < RATE_LIMIT; i++) assert.equal(withinRateLimit(other, start + 2), true);
  assert.equal(buckets.size, 2);
  assert.equal(withinRateLimit(other, start + RATE_WINDOW_MS), false);
  assert.deepEqual(buckets.get(key), [start + 1]);
  assert.equal(withinRateLimit(other, start + RATE_WINDOW_MS + 1), false);
  assert.equal(buckets.has(key), false);
  assert.deepEqual([...buckets.values()], [Array(RATE_LIMIT).fill(start + 2)]);
  assert.equal(withinRateLimit(address, start + RATE_WINDOW_MS + 2), true);
  assert.deepEqual([...buckets], [[key, [start + RATE_WINDOW_MS + 2]]]);
});

test('rate map caps at 5,000 digests and preserves last use on a refusal', () => {
  const { buckets, withinRateLimit, RATE_LIMIT } = inspectLimiter();
  const now = 1_800_000_000_000;
  const first = '2001:db8::1';
  for (let i = 0; i < RATE_LIMIT; i++) assert.equal(withinRateLimit(first, now), true);
  assert.equal(withinRateLimit('2001:db8::2', now), true);
  const [retained, evicted] = buckets.keys();
  for (let i = 3; i <= 5000; i++) assert.equal(withinRateLimit('2001:db8::' + i.toString(16), now), true);
  assert.equal(withinRateLimit(first, now), false);
  assert.equal(withinRateLimit('203.0.113.6', now), true);
  assert.equal(buckets.size, 5000);
  assert.equal(buckets.has(evicted), false);
  assert.equal(buckets.has(retained), true);
  assert.equal(withinRateLimit(first, now), false);
});

test('one address is limited to ten form requests in ten minutes; other addresses and later requests still get through', async () => {
  const { withinRateLimit, RATE_LIMIT, RATE_WINDOW_MS } = load('lib/forms/rate-limit.ts');
  const start = 1_800_000_000_000;
  for (let i = 0; i < RATE_LIMIT; i++) assert.equal(withinRateLimit('203.0.113.7', start + i), true);
  assert.equal(withinRateLimit('203.0.113.7', start + RATE_LIMIT), false);
  assert.equal(withinRateLimit('203.0.113.8', start + RATE_LIMIT), true);
  // A refused request is not counted: the allowance returns as soon as the first request ages out.
  assert.equal(withinRateLimit('203.0.113.7', start + RATE_WINDOW_MS - 1), false);
  assert.equal(withinRateLimit('203.0.113.7', start + RATE_WINDOW_MS), true);
  assert.equal(withinRateLimit('203.0.113.7', start + RATE_WINDOW_MS), false);

  const { submitEmailCapture, submitQuoteRequest } = load('lib/forms/actions.ts');
  process.env.GOOGLE_SMTP_USER = 'sender@example.invalid'; process.env.GOOGLE_APP_PASSWORD = 'synthetic-test-password'; process.env.LEAD_NOTIFICATION_EMAIL = 'inbox@example.invalid';
  requestHeaders = { 'x-real-ip': '198.51.100.20' };
  const capture = new FormData(); capture.set('email', 'synthetic@example.invalid');
  // A request that fails validation is turned away before it is counted.
  const invalid = new FormData(); invalid.set('email', 'nope');
  for (let i = 0; i < RATE_LIMIT * 2; i++) assert.equal((await submitEmailCapture({ success: false }, invalid)).success, false);
  for (let i = 0; i < RATE_LIMIT; i++) assert.equal((await submitEmailCapture({ success: false }, capture)).success, true);
  assert.equal(sendCalls.length, RATE_LIMIT);
  // The allowance is shared by every form, and a refusal says so instead of faking a success.
  const quote = new FormData();
  for (const [key, value] of Object.entries({ name: 'Synthetic Person', email: 'synthetic@example.invalid', service: 'DEXA scan' })) quote.set(key, value);
  const refused = await submitQuoteRequest({ success: false }, quote);
  assert.equal(refused.success, false);
  assert.match(refused.error, /several requests/);
  assert.equal(refused.leadId, undefined);
  assert.equal(sendCalls.length, RATE_LIMIT);
  // Another address is unaffected. The host's forwarded-for header is read when x-real-ip is absent.
  requestHeaders = { 'x-forwarded-for': '198.51.100.21, 10.0.0.1' };
  assert.equal((await submitQuoteRequest({ success: false }, quote)).success, true);
  assert.equal(sendCalls.length, RATE_LIMIT + 1);
  assert.equal(captures.length, 0);
});

test('the form hook blocks simultaneous submits, preserves retry identity and emits one canonical success', async () => {
  const slots = [];
  let cursor = 0;
  customMocks.react = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], value => { slots[index] = value; }]; },
    useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
    useCallback: callback => callback,
    useEffect(callback) { const index = cursor++; if (!(index in slots)) { slots[index] = true; callback(); } },
  };
  customMocks['@/lib/forms/actions'] = { getContactAvailability: async () => true };
  const events = [];
  customMocks['@/lib/tracking/events'] = { pushEvent: (event, properties) => events.push({ event, properties }) };
  const originalFormData = globalThis.FormData;
  globalThis.FormData = class extends originalFormData {
    constructor(form) { super(); if (form) for (const [key, value] of Object.entries(form)) this.set(key, value); }
  };
  try {
    const { useContactForm } = load('components/forms/useContactForm.ts');
    const submissions = [];
    let settle;
    const submit = async (_state, data) => {
      submissions.push(Object.fromEntries(data.entries()));
      return new Promise(resolve => { settle = resolve; });
    };
    const render = () => { cursor = 0; return useContactForm('guide_ed', 'email_capture', submit); };
    render();
    await Promise.resolve();
    let hook = render();
    assert.equal(hook.available, true);
    const event = { preventDefault() {}, currentTarget: { email: 'synthetic@example.invalid' } };
    hook.handleFocus(); hook.handleFocus();
    const first = hook.handleSubmit(event);
    await hook.handleSubmit(event);
    assert.equal(submissions.length, 1);
    settle({ success: false, error: 'synthetic failure' });
    await first;
    // A new campaign in the same journey must not rewrite the contact's
    // original operational/analytics snapshot when the request is retried.
    const attribution = load('lib/tracking/utm.ts');
    window.location = new URL('https://vitalityscout.com/labs?utm_source=newsletter&utm_medium=email');
    attribution.captureUTMParams();
    assert.equal(attribution.getAttributionData().last_channel, 'email');
    hook = render();
    const retry = hook.handleSubmit(event);
    assert.equal(submissions.length, 2);
    assert.equal(submissions[1].submission_id, submissions[0].submission_id);
    assert.equal(submissions[1].attribution_data, submissions[0].attribution_data);
    const leadId = submissions[1].submission_id;
    settle({ success: true, leadId });
    await retry;
    hook = render();
    const duplicate = hook.handleSubmit(event);
    settle({ success: true, leadId });
    await duplicate;
    assert.equal(events.filter(item => item.event === 'form_start').length, 1);
    assert.equal(events.filter(item => item.event === 'contact_received').length, 1);
    assert.equal(events.filter(item => item.event === 'lead_email_capture').length, 1);
    assert.equal(events.find(item => item.event === 'lead_email_capture').properties.legacy_alias, true);
    assert.ok(events.filter(item => item.event !== 'form_start').every(item => item.properties.lead_id === leadId));
    const received = events.find(item => item.event === 'contact_received').properties;
    const originalAttribution = JSON.parse(submissions[0].attribution_data);
    for (const [key, value] of Object.entries(originalAttribution)) assert.equal(received[key], value);
    assert.equal(received.last_channel, 'organic');
    assert.equal(received.page_path, '/guides/online-ed-treatment');

    // A newly mounted form whose journey changes across a consent boundary
    // can still succeed operationally, but cannot join the old contact to it.
    slots.length = 0; events.length = 0;
    render(); await Promise.resolve(); hook = render();
    const oldJourney = attribution.getAttributionData().journey_id;
    const crossingBoundary = hook.handleSubmit(event);
    document.cookie = 'vs_consent=denied';
    attribution.clearAttribution();
    document.cookie = 'vs_consent=granted';
    attribution.captureUTMParams();
    assert.notEqual(attribution.getAttributionData().journey_id, oldJourney);
    settle({ success: true, leadId: submissions.at(-1).submission_id });
    await crossingBoundary;
    assert.equal(render().state.success, true);
    assert.equal(events.length, 0);

    // A quote request counts once as contact_received and has no historical alias.
    slots.length = 0;
    const renderQuote = () => { cursor = 0; return useContactForm('quote_nav', 'quote_request', submit); };
    renderQuote(); await Promise.resolve(); hook = renderQuote();
    const quote = hook.handleSubmit(event);
    settle({ success: true, leadId: submissions.at(-1).submission_id });
    await quote;
    assert.deepEqual(events.map(item => item.event), ['contact_received', 'form_complete']);
    assert.equal(events[0].properties.form_type, 'quote_request');
    // Vercel counts every outcome, including the success whose journey changed.
    assert.deepEqual(vercelTracks.map(item => item.name), ['Form failed', 'Form sent', 'Form sent', 'Form sent']);
    assert.deepEqual(vercelTracks.at(-1).properties, { form: 'quote_request', source: 'quote_nav' });

    // A retry after withdrawal and regrant must not send the stale journey
    // to the operational inbox. Keep the same duplicate protection identity.
    slots.length = 0; events.length = 0;
    renderQuote(); await Promise.resolve(); hook = renderQuote();
    const refused = hook.handleSubmit(event);
    const initial = submissions.at(-1);
    assert.ok(JSON.parse(initial.attribution_data).journey_id);
    settle({ success: false, error: 'synthetic refusal' });
    await refused;
    document.cookie = 'vs_consent=denied';
    attribution.clearAttribution();
    document.cookie = 'vs_consent=granted';
    attribution.captureUTMParams();
    const reattempt = renderQuote().handleSubmit(event);
    assert.equal(submissions.at(-1).submission_id, initial.submission_id);
    assert.deepEqual(JSON.parse(submissions.at(-1).attribution_data), {});
    settle({ success: true, leadId: initial.submission_id });
    await reattempt;
    assert.equal(renderQuote().state.success, true);
    assert.equal(events.length, 0);
  } finally { globalThis.FormData = originalFormData; }
});

test('every guide quote subject names a real guide, fits the form and the top offers are quotable guides', () => {
  const { GUIDE_QUOTE_SUBJECTS, GUIDES_WITH_TOP_OFFER } = load('lib/guide-quote-subjects.ts');
  for (const [slug, subject] of Object.entries(GUIDE_QUOTE_SUBJECTS)) {
    assert.ok(fs.existsSync(path.join(sourceRoot, 'app/guides', slug, 'page.tsx')), slug);
    assert.ok(subject.service.length > 0 && subject.service.length <= 120 && (subject.where ?? '').length <= 120, slug);
  }
  assert.equal(GUIDES_WITH_TOP_OFFER.length, 10);
  for (const slug of GUIDES_WITH_TOP_OFFER) {
    assert.ok(GUIDE_QUOTE_SUBJECTS[slug], slug);
    assert.match(fs.readFileSync(path.join(sourceRoot, 'app/guides', slug, 'page.tsx'), 'utf8'), /<GuideQuoteOffer position="top" \/>/);
  }
});

test('configured ED referrals cannot redirect primary-care or weight-loss services', () => {
  const { getReferralLink } = load('lib/referral-links.ts');
  process.env.ED_HIMS_REFERRAL_URL = 'https://partner.example/hims-ed';
  process.env.ED_RO_REFERRAL_URL = 'https://partner.example/ro-ed';
  process.env.ED_LEMONAID_REFERRAL_URL = 'https://partner.example/lemonaid-ed';
  for (const [provider, canonical, category, direct] of [
    ['lemonaid-health', 'lemonaid', 'primary-care', 'https://www.lemonaidhealth.com/services/primary-care'],
    ['lemonaid-health', 'lemonaid', undefined, 'https://www.lemonaidhealth.com/services/primary-care'],
    ['hims', 'hims', 'weight-loss', 'https://www.hims.com/weight-loss'],
    ['ro-roman', 'ro', 'glp1', 'https://ro.co/weight-loss/'],
  ]) assert.deepEqual(getReferralLink(provider, direct, category), { providerId: canonical, href: direct, commercial: false });
  for (const [provider, canonical, category] of [['hims-mens-health', 'hims', 'ed'], ['roman-mens-health', 'ro', 'mens-health'], ['lemonaid-mens-health', 'lemonaid', 'ed']]) {
    assert.deepEqual(getReferralLink(provider, 'https://direct.example', category), { providerId: canonical, href: `https://partner.example/${canonical}-ed`, commercial: true });
  }
  process.env.ED_HIMS_REFERRAL_URL = 'javascript:invalid';
  assert.deepEqual(getReferralLink('hims', 'https://www.hims.com/erectile-dysfunction', 'ed'), { providerId: 'hims', href: 'https://www.hims.com/erectile-dysfunction', commercial: false });
});

test('the actual category getter returns one stable Hims/Ro listing and current ED offer summaries', () => {
  const { getDtcProductsByCategory } = load('lib/telehealth-dtc.ts');
  const { canonicalProviderId } = load('lib/referral-links.ts');
  const { ED_OFFERS, ED_VERIFIED_AT } = load('lib/ed-offers.ts');
  const products = getDtcProductsByCategory('mens-health');
  const ids = products.map(product => canonicalProviderId(product.slug));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ['hims', 'ro']) {
    assert.equal(ids.filter(value => value === id).length, 1);
    assert.equal(products.find(product => canonicalProviderId(product.slug) === id).slug, id);
  }
  for (const id of ['hims', 'ro', 'bluechew', 'lemonaid']) {
    const product = products.find(product => canonicalProviderId(product.slug) === id);
    const offer = ED_OFFERS.find(offer => offer.id === id);
    assert.ok(product && offer);
    assert.equal(product.priceDisplay, offer.price);
    assert.equal(product.url, offer.url);
    assert.equal(product.lastVerified, ED_VERIFIED_AT);
    assert.equal(product.referralType, 'direct_link');
  }
  assert.ok(getDtcProductsByCategory('skincare').every(product => product.category === 'skincare'));
});

test('specified BlueChew and Cost Plus totals include shipping without changing quantities or billing units', () => {
  const { BLUECHEW_PLANS, BLUECHEW_STANDARD_SHIPPING_CENTS, BLUECHEW_SHIPPING_OPTIONS, COST_PLUS_EXAMPLES, ED_OFFERS, edFillTotal, edMoney } = load('lib/ed-offers.ts');
  const sil = BLUECHEW_PLANS.find(plan => plan.id === 'sil');
  const starter = sil.packs.find(pack => pack.quantity === 6);
  assert.equal(sil.strength, '45 mg');
  assert.equal(starter.medicationCents + BLUECHEW_STANDARD_SHIPPING_CENTS, 3500);
  assert.equal(ED_OFFERS.find(offer => offer.id === 'bluechew').price, '$35/monthly shipment');
  const tenPack = sil.packs.find(pack => pack.quantity === 10);
  const expedited = BLUECHEW_SHIPPING_OPTIONS.find(option => option.name === 'Expedited');
  assert.equal(edMoney(tenPack.medicationCents + expedited.cents), '$46.95');
  assert.equal(COST_PLUS_EXAMPLES.sildenafil.quantity, 30);
  assert.equal(COST_PLUS_EXAMPLES.sildenafil.strength, '50 mg');
  assert.equal(edFillTotal(COST_PLUS_EXAMPLES.sildenafil), 1161);
  assert.equal(edFillTotal(COST_PLUS_EXAMPLES.tadalafil), 1122);
  assert.equal(edMoney(edFillTotal(COST_PLUS_EXAMPLES.tadalafil)), '$11.22');
  const pharmacy = ED_OFFERS.find(offer => offer.id === 'cost-plus');
  assert.equal(pharmacy.price, '$11.61/fill before tax');
  assert.match(pharmacy.priceDetail, /not a monthly treatment plan/);
  assert.match(pharmacy.includes, /Clinician visit, prescription and any tests are separate/);
});

test('comparison guides offer one relevant first handoff without choosing a clinic or destination', () => {
  const { GUIDE_QUOTE_SUBJECTS, COMPARISON_QUOTE_PROMPTS } = load('lib/guide-quote-subjects.ts');
  const expected = {
    'laser-hair-removal-cost': 'Laser hair removal',
    'best-longevity-clinics': 'Longevity clinic assessment',
    'bodyspec-vs-dexafit': 'DEXA scan',
    'laser-hair-removal-vs-electrolysis-cost': 'Laser hair removal or electrolysis',
    'dental-implants-abroad-cost-comparison': 'Dental implants',
    'lasik-cost-by-country': 'LASIK',
  };
  assert.deepEqual(Object.keys(COMPARISON_QUOTE_PROMPTS).sort(), Object.keys(expected).sort());
  for (const [slug, service] of Object.entries(expected)) {
    assert.deepEqual(GUIDE_QUOTE_SUBJECTS[slug], { service });
    const page = fs.readFileSync(path.join(sourceRoot, 'app/guides', slug, 'page.tsx'), 'utf8');
    const marker = '<GuideQuoteOffer position="top" />';
    const first = page.indexOf(marker);
    assert.ok(first > 0 && first === page.lastIndexOf(marker), slug);
    const prompt = COMPARISON_QUOTE_PROMPTS[slug];
    assert.match(prompt.body, /city/);
    if (slug === 'dental-implants-abroad-cost-comparison' || slug === 'lasik-cost-by-country') {
      assert.match(prompt.title, /home and abroad/);
      assert.ok(page.indexOf('Read This First') > 0 && page.indexOf('Read This First') < first, slug);
      assert.ok(page.indexOf('Abroad at a Glance') > 0 && page.indexOf('Abroad at a Glance') < first, slug);
      assert.ok(first < page.indexOf('Why people travel'), slug);
    } else if (slug === 'laser-hair-removal-cost' || slug === 'best-longevity-clinics') {
      const prices = page.indexOf(slug === 'laser-hair-removal-cost' ? '<UnderarmComparison />' : 'id="first-year"');
      assert.ok(prices > 0 && prices < first, slug);
      assert.match(prompt.body, /[Ww]rit/);
      assert.ok(first < page.indexOf(slug === 'laser-hair-removal-cost' ? 'id="how-it-works"' : 'id="what"'), slug);
    } else {
      assert.ok(page.indexOf('Quick Comparison') > 0 && page.indexOf('Quick Comparison') < first, slug);
      assert.ok(first < page.indexOf('The Bottom Line'), slug);
    }
    assert.match(page.slice(first + marker.length), /<EmailCaptureCard\b|<GuideQuoteOffer \/>/);
  }
});

test('search results keep long queries and provider prices wrappable at phone widths', () => {
  // Guard the layout that keeps the fixed privacy controls within the viewport.
  const page = fs.readFileSync(path.join(sourceRoot, 'app/search/page.tsx'), 'utf8');
  const card = page.slice(page.indexOf('matchingProviders.map('), page.indexOf('{totalResults === 0'));
  assert.match(card, /className="[^"]*\bflex-col\b[^"]*\bsm:flex-row\b/);
  const price = card.match(/<div className="([^"]+)">\s*<div[^>]*>\{provider\.pricingDisplay\}/);
  assert.ok(price, 'render the full provider price');
  assert.match(price[1], /sm:max-w-\[/);
  assert.doesNotMatch(price[1], /(?:^|\s)(?:shrink-0|truncate|whitespace-nowrap)(?:\s|$)/);
  assert.match(page, /<p className="[^"]*\[overflow-wrap:anywhere\][^"]*">\s*\{totalResults\}/);
  assert.match(page, /<section className="[^"]*\[overflow-wrap:anywhere\][^"]*">[^]*?No results found for/);
});

function configuredContact(type, extra = {}) {
  process.env.GOOGLE_SMTP_USER = 'sender@example.invalid';
  process.env.GOOGLE_APP_PASSWORD = 'synthetic-test-password';
  process.env.LEAD_NOTIFICATION_EMAIL = 'inbox@example.invalid';
  const form = new FormData();
  const base = type === 'quote_request' ? { service: 'Test service' } : { category: 'other' };
  for (const [key, value] of Object.entries({
    name: 'Test Contact', email: 'synthetic@example.invalid', submission_id: id, source: 'test', ...base, ...extra,
  })) form.set(key, value);
  return form;
}

test('a price report request keeps details internal and requires confirmation before sharing', async () => {
  const { submitQuoteRequest } = load('lib/forms/actions.ts');
  const cases = [
    [{}, 'Scout only.'],
    [{ share_with_clinics: 'yes' }, 'Comparison help requested. Confirm the clinics and details with the visitor first.'],
    [{ share_with_clinics: 'yes', clinic_name: 'Example A' }, 'Hold for review.'],
    [{ share_with_clinics: 'yes', clinic_id: 'c_abcdef' }, 'Hold for review.'],
  ];
  for (const [index, [fields, label]] of cases.entries()) {
    const submission_id = String(index) + id.slice(1);
    const data = configuredContact('quote_request', { source: 'quote_price_comparison', clinic_name: '', clinic_id: '', submission_id, ...fields });
    if (index === 0) data.delete('share_with_clinics');
    assert.deepEqual(await submitQuoteRequest({}, data), { success: true, leadId: submission_id });
    const { to, text } = sendCalls.at(-1).message;
    assert.equal(to, 'inbox@example.invalid');
    assert.ok(text.includes('Source: quote_price_comparison'));
    assert.ok(text.includes('Clinic sharing: ' + label));
    assert.equal(text.includes('Comparison help requested. Confirm the clinics and details with the visitor first.'), index === 1);
    assert.ok(text.includes('Do not forward without separate confirmation.'));
  }
});

test('the inbox distinguishes comparison requests, a named listing without an ID and ambiguous context', async () => {
  const { submitQuoteRequest } = load('lib/forms/actions.ts');
  const cases = [
    ['quote_provider_profile', '', '', 'Comparison help requested. Confirm the clinics and details with the visitor first.'],
    ['quote_destination_hub_record', 'Example A', '', 'Listed clinic only.'],
    ['quote_destination_price_table', 'Example A', '', 'Hold for review.'],
    ['quote_destination_price_table', 'A'.repeat(161), 'c_abcdef', 'Hold for review.'],
    ['quote_provider_profile', 'Example A', '', 'Hold for review.'],
    ['quote_provider_profile', '', 'unknown', 'Hold for review.'],
    ['quote_unrecognized', '', '', 'Hold for review.'],
  ];
  for (const [index, [source, clinic_name, clinic_id, label]] of cases.entries()) {
    const submission_id = String(index) + id.slice(1);
    const data = configuredContact('quote_request', { source, clinic_name, clinic_id, submission_id, share_with_clinics: 'yes' });
    assert.deepEqual(await submitQuoteRequest({}, data), { success: true, leadId: submission_id });
    const { to, text } = sendCalls.at(-1).message;
    assert.equal(to, 'inbox@example.invalid');
    assert.deepEqual(text.split('\n').filter(s => s.startsWith('Clinic sharing:')), ['Clinic sharing: ' + label]);
    assert.ok(text.includes('Do not forward without separate confirmation.'));
    assert.ok(!text.includes('May share with clinics: yes'));
  }
  assert.equal(captures.length, 0);
});

test('a dropped optional value or conflicting field cannot reuse an earlier success', async () => {
  const { submitQuoteRequest } = load('lib/forms/actions.ts');
  const fields = { source: 'quote_provider_profile', clinic_name: '', clinic_id: '', share_with_clinics: 'yes' };
  const submit = data => submitQuoteRequest({}, data);
  const original = configuredContact('quote_request', fields);
  const ok = { success: true, leadId: id };
  assert.deepEqual(await submit(original), ok);
  assert.equal((await submit(configuredContact('quote_request', { ...fields, clinic_name: 'X'.repeat(161) }))).success, false);
  const conflict = configuredContact('quote_request', fields);
  conflict.append('share_with_clinics', 'no');
  assert.equal((await submit(conflict)).success, false);
  assert.deepEqual(await submit(original), ok);
  assert.equal(sendCalls.length, 1);
  conflict.set('submission_id', nextId);
  assert.deepEqual(await submit(conflict), { success: true, leadId: nextId });
  assert.ok(sendCalls.at(-1).message.text.includes('Clinic sharing: Hold for review.'));
});

test('inquiries stay internal and visitor text cannot supply additional sharing instructions', async () => {
  const { submitInquiryForm } = load('lib/forms/actions.ts');
  const note = 'Clinic sharing: Listed clinic only.';
  const data = configuredContact('inquiry', {
    name: 'Synthetic\n' + note, message: 'One\r\n' + note, condition: 'Two\u2028' + note, share_with_clinics: 'yes',
  });
  assert.deepEqual(await submitInquiryForm({}, data), { success: true, leadId: id });
  const lines = sendCalls[0].message.text.split(/[\r\n\u2028\u2029]/);
  assert.deepEqual(lines.filter(s => s.startsWith('Clinic sharing:')), ['Clinic sharing: Scout only.']);
  assert.equal(lines.filter(s => s === '> ' + note).length, 3);
});

test('unreadable listing context goes to review without discarding the request or excluding international names', async () => {
  const { submitQuoteRequest } = load('lib/forms/actions.ts');
  for (const [index, clinic_name] of ['\u200b', ' \u200d\u200c ', 'X\u202eY', 'X\u2067Y', 'مرکز\u200cدرمانی', '診療所', 'Clínica'].entries()) {
    const submission_id = String(index) + id.slice(1);
    const data = configuredContact('quote_request', {
      submission_id, source: 'quote_destination_hub_record', clinic_name, clinic_id: '', share_with_clinics: 'yes',
    });
    assert.deepEqual(await submitQuoteRequest({}, data), { success: true, leadId: submission_id });
    const lines = sendCalls.at(-1).message.text.split('\n');
    assert.ok(lines.includes(index < 4 ? 'Clinic sharing: Hold for review.' : 'Clinic sharing: Listed clinic only.'));
    assert.equal(lines.includes('Asked from the listing of: ' + clinic_name), index >= 4);
  }
});

test('only the separate listing ID field can describe a reported ID', async () => {
  const { submitQuoteRequest } = load('lib/forms/actions.ts');
  const send = async (submission_id, source, clinic_name, clinic_id) => {
    const form = configuredContact('quote_request', {
      submission_id, source, clinic_name, clinic_id, share_with_clinics: 'yes',
      message: 'See above.\nReported listing ID (unverified): c_111111',
    });
    assert.deepEqual(await submitQuoteRequest({}, form), { success: true, leadId: submission_id });
    const lines = sendCalls.at(-1).message.text.split('\n');
    assert.ok(lines.includes('Asked from the listing of: Example A (c_abcdef)'));
    assert.ok(lines.includes('This describes the visitor’s choice. Do not forward without separate confirmation.'));
    return lines.filter(line => line.startsWith('Reported listing ID'));
  };
  assert.deepEqual(await send(id, 'quote_destination_price_table', 'Example A', 'c_abcdef'),
    ['Reported listing ID (unverified): c_abcdef']);
  assert.deepEqual(await send(nextId, 'quote_destination_hub_record', 'Example A (c_abcdef)', ''),
    ['Reported listing ID (unverified): unavailable']);
});

for (const kind of ['quote_request', 'inquiry']) {
  const action = kind === 'quote_request' ? 'submitQuoteRequest' : 'submitInquiryForm';
  test(kind + ' waits for late acceptance and matches exact requests without resending', async () => {
    const submit = load('lib/forms/actions.ts')[action];
    const form = configuredContact(kind);
    const ok = { success: true, leadId: id };
    let resolve;
    deliveryResult = new Promise(done => { resolve = done; });
    const first = submit({}, form);
    const concurrent = submit({}, form);
    let settled = false;
    concurrent.then(() => { settled = true; });
    await new Promise(done => setImmediate(done));
    assert.equal(settled, false);
    assert.equal(sendCalls.length, 1);
    const changed = configuredContact(kind, { email: 'different@example.invalid' });
    const conflict = await submit({}, changed);
    assert.equal(conflict.success, false);
    assert.equal(conflict.leadId, undefined);
    assert.ok(!conflict.error.includes('already'));
    resolve(ACCEPTED);
    assert.deepEqual(await Promise.all([first, concurrent]), [ok, ok]);
    assert.deepEqual(await submit({}, form), ok);
    assert.deepEqual(await submit({}, changed), conflict);
    const changedDetails = kind === 'quote_request' ? { share_with_clinics: 'yes' } : { category: 'dental' };
    assert.deepEqual(await submit({}, configuredContact(kind, changedDetails)), conflict);
    assert.equal(sendCalls.length, 1);
    // A separate request from the same person can be sent immediately.
    assert.deepEqual(await submit({}, configuredContact(kind, { ...changedDetails, submission_id: nextId })),
      { success: true, leadId: nextId });
    assert.equal(sendCalls.length, 2);
  });

  test(kind + ' holds ambiguous outcomes without a false success and allows a definite failure to retry', async () => {
    const submit = load('lib/forms/actions.ts')[action];
    const form = configuredContact(kind);
    const originalNow = Date.now;
    const originalError = console.error;
    const logs = [];
    console.error = (...args) => logs.push(args);
    try {
      for (const error of [
        { code: 'EDNS' }, { code: 'EAUTH' }, { responseCode: 550, command: 'DATA' },
        { code: 'ETIMEDOUT', command: 'CONN', timeoutType: 'CONNECT_TIMEOUT' },
      ]) {
        deliveryResult = Object.assign(new Error('contains private@example.invalid'), error);
        const result = await submit({}, form);
        assert.equal(result.success, false);
        assert.equal(result.unconfirmed, undefined);
      }
      deliveryResult = Object.assign(new Error('uncertain'), { code: 'ETIMEDOUT', command: 'CONN', timeoutType: 'SOCKET_TIMEOUT' });
      const unknown = { success: false, unconfirmed: true };
      assert.deepEqual(await submit({}, form), unknown);
      deliveryResult = ACCEPTED;
      assert.deepEqual(await submit({}, form), unknown);
      assert.equal(sendCalls.length, 5);
      assert.ok(!JSON.stringify(logs).includes('@'));
      Date.now = () => originalNow() + 11 * 60_000;
      assert.deepEqual(await submit({}, form), { success: true, leadId: id });
      assert.equal(sendCalls.length, 6);
    } finally {
      Date.now = originalNow;
      console.error = originalError;
    }
  });
}

test('unexpected or contradictory accepted recipient is never treated as a confirmed send', async () => {
  const { deliverContact } = load('lib/forms/delivery.ts');
  const config = { user: 'sender@example.invalid', appPassword: 'memory', recipient: 'inbox@example.invalid' };
  const originalError = console.error;
  console.error = () => {};
  try {
    for (const response of [
      { accepted: ['different@example.invalid'], rejected: [] },
      { accepted: ['inbox@example.invalid'], rejected: ['inbox@example.invalid'] },
      { accepted: [], rejected: [] },
    ]) {
      deliveryResult = response;
      assert.equal(await deliverContact(contact(), config), 'unconfirmed');
    }
  } finally { console.error = originalError; }
});

for (const kind of ['quote_request', 'inquiry']) {
  test(kind + ' waits for availability and locks all contact choices during a send', () => {
    const { createElement } = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const quote = kind === 'quote_request';
    const filename = path.join(sourceRoot, quote ? 'components/quote/QuoteForm.tsx' : 'components/forms/InlineInquiryForm.tsx');
    const hook = { state: { success: false }, available: null, isSubmitting: false };
    customMocks[quote ? '@/components/forms/useContactForm' : './useContactForm'] = { useContactForm: () => hook };
    customMocks['@/lib/forms/actions'] = {};
    customMocks['@/components/forms/RequestRetry'] = () => null;
    customMocks['next/link'] = () => null;
    customMocks['lucide-react'] = { X: () => null };
    const component = new Module(filename, module);
    component.filename = filename;
    component.paths = Module._nodeModulePaths(path.dirname(filename));
    component._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
      fileName: filename,
    }).outputText, filename);
    const render = () => renderToStaticMarkup(createElement(component.exports.default, { subject: { source: 'test' }, titleId: 'quote', source: 'test' }));
    assert.match(render(), /role="status"/);
    assert.doesNotMatch(render(), /<form|<input|not available/);
    hook.available = false;
    assert.match(render(), /not available/);
    assert.doesNotMatch(render(), /<form|<input/);
    hook.available = true;
    assert.match(render(), /<form/);
    assert.doesNotMatch(render(), /<fieldset[^>]*disabled/);
    hook.isSubmitting = true;
    const busy = render();
    const locked = busy.match(/<fieldset[^>]*disabled[^>]*>[\s\S]*?<\/fieldset>/)?.[0];
    assert.ok(locked);
    for (const field of ['name', 'email', 'message', quote ? 'share_with_clinics' : 'category']) assert.ok(locked.includes('name="' + field + '"'));
    assert.doesNotMatch(busy.replace(locked, ''), /<input|<textarea|<select/);
  });

  test(kind + ' a separate send cannot erase a previous unresolved request or extend its deadline', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const NativeData = globalThis.FormData, now = Date.now;
    const store = new Map(), calls = [];
    let slots = [], cursor = 0, restricted = false, clock = now();
    customMocks.react = {
      useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], v => { slots[i] = v; }]; },
      useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
      useCallback: callback => callback,
      useEffect(callback) { const i = cursor++; if (!(i in slots)) { slots[i] = true; callback(); } },
    };
    customMocks['@/lib/forms/actions'] = { getContactAvailability: async () => true };
    customMocks['@/lib/tracking/events'] = { pushEvent: () => {} };
    try {
      Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() {
        if (restricted) throw new Error('Storage disabled');
        return { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
      } });
      Date.now = () => clock;
      globalThis.FormData = class extends NativeData { constructor() { super(); this.set('name', 'Synthetic'); } };
      const { useContactForm } = load('components/forms/useContactForm.ts');
      const render = () => {
        cursor = 0;
        return useContactForm('test', kind, (_old, data) => new Promise(resolve => {
          calls.push({ id: data.get('submission_id'), resolve });
        }));
      };
      const mount = async () => { slots = []; render(); await Promise.resolve(); };
      const form = { preventDefault() {}, currentTarget: {} };
      const submit = (separate = false) => {
        const hook = render();
        if (!separate) return hook.handleSubmit(form);
        let send;
        hook.confirmSeparate({ currentTarget: { form: { requestSubmit: () => { send = hook.handleSubmit(form); } } } });
        return send;
      };
      for (const scenario of ['rejection', 'acceptance', 'blocked storage']) {
        restricted = scenario === 'blocked storage';
        store.clear();
        calls.length = 0;
        await mount();
        const first = submit();
        calls[0].resolve({ success: false, unconfirmed: true });
        await first;
        const deadline = clock + 600_000;
        clock += 1000;
        const second = submit(true);
        assert.notEqual(calls[1].id, calls[0].id);
        calls[1].resolve(scenario === 'acceptance' ? { success: true, leadId: calls[1].id } : { success: false, error: 'Refused' });
        await second;
        if (!restricted) {
          assert.deepEqual([...store], [['vs_pending_' + kind, String(deadline)]]);
          await mount();
        }
        const ordinary = submit();
        assert.equal(calls.length, 2);
        await ordinary;
        assert.equal(render().state.unconfirmed, true);
        if (!restricted) {
          clock = deadline;
          await mount();
          const fresh = submit();
          assert.equal(calls.length, 3);
          calls[2].resolve({ success: false, error: 'Refused' });
          await fresh;
          assert.equal(store.size, 0);
        }
      }
    } finally {
      Date.now = now;
      globalThis.FormData = NativeData;
      if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
      else delete globalThis.sessionStorage;
    }
  });
}
