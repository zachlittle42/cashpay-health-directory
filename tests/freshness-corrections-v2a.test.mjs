// Corrections tool, version 2, part A: a reading from another page of the clinic's own site
// (sourceUrl), the page fetcher for readers (fetch-page, its sitemap listing) and the
// headless-browser render. Each rule has a test that tries to cheat it. Network code runs only
// against local test servers on 127.0.0.1; the browser is a fake one (a node script), unless
// VS_TEST_REAL_CHROME=1 lets one test run the installed Chrome against a local server.
// Run: npm run test:corrections
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { htmlToText, sha256 } from '../scripts/freshness/lib/text.mjs';
import { clinicPriceFacts } from '../scripts/freshness/lib/export.mjs';
import * as stores from '../scripts/freshness/lib/stores.mjs';
import * as reading from '../scripts/freshness/lib/reading.mjs';
import * as fet from '../scripts/freshness/lib/fetcher.mjs';
import { sitemapsOf } from '../scripts/freshness/lib/robots.mjs';
import { clinicSites, sharedHosts, allowedHosts, hostKeyOf } from '../scripts/freshness/lib/websites.mjs';
import * as rf from '../scripts/freshness/lib/reader-fetch.mjs';
import { findBrowser, chromeArgs, removeStaleProfiles } from '../scripts/freshness/lib/render.mjs';
import { citeUrl } from '../scripts/freshness/lib/source-page.mjs';
import { checkReadings, applyPlan, reasonOf, showPage, settledByAgreement, fetchPageText } from '../scripts/freshness/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'scripts/freshness/corrections.mjs');
const RF = path.join(ROOT, 'scripts/freshness/lib/reader-fetch.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-v2a-'));
// the key that signs reader pages: one for this test process (children inherit it), never the
// user's own
process.env.VS_READER_KEY_FILE = path.join(tmp(), 'reader-fetch.key');

// any fetch from this test process to a host other than the loopback fails at once
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => (['127.0.0.1', 'localhost'].includes(new URL(url).hostname) ? realFetch(url, init)
  : Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(`test guard: no request to ${url}`), { code: 'ECONNREFUSED' }) })));

// ---------------------------------------------------------------------------
// A local server, a repository with one store, a state and a run
// ---------------------------------------------------------------------------

/** routes: path -> (req, res) | html string. hits: [{ url, at, ua }]. */
async function server(routes = {}) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push({ url: req.url, at: Date.now(), ua: req.headers['user-agent'] });
    let r = routes[req.url];
    if (r === undefined && req.url === '/robots.txt') r = (q, s) => { s.writeHead(404); s.end(); };
    if (r === undefined) { res.writeHead(404); res.end(); return; }
    if (typeof r === 'string') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(r); return; }
    r(req, res);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const port = srv.address().port;
  return {
    base: `http://127.0.0.1:${port}`, port, hits, routes,
    pages: () => hits.filter((h) => h.url !== '/robots.txt'),
    close: () => new Promise((ok) => { srv.closeAllConnections?.(); srv.close(ok); }),
  };
}
const filler = `<p>${'Plenty of readable words about the clinic and its care. '.repeat(30)}</p>`;
const page = (...ps) => `<html><head><title>Clinic</title></head><body>${ps.map((p) => `<p>${p}</p>`).join('')}${filler}</body></html>`;

const row = (clinicId, label, display, low, url, quote, over = {}) => ({
  clinicId, serviceKey: 'svc', serviceLabel: label, display, low, high: low, unit: 'visit', currency: 'USD', priceType: 'standard',
  source: 'clinic-site', confidence: 0.9, asOf: '2026-07-12', citation: { url, quote }, ...over,
});
const storeText = (rows) => stores.mergeToTs(rows, { out: path.join(tmp(), 'test-pricing.ts'), exportName: 'TEST_PRICING', batchId: 'pricing-batch-test' });

/**
 * rows; pages: url -> html saved as the run's pages; opts.verdicts (one per row, null: the
 * fact has no verdict in the reading list); opts.sources: url -> { lastOk, hash, finalUrl,
 * status } for freshness.sqlite; opts.idMap: clinicId -> website; opts.attempts: [{ url,
 * class, error }].
 */
function fixture(rows, pages, opts = {}) {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  fs.mkdirSync(path.join(root, 'src/data/pricing'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/data/pricing/test-pricing.ts'), storeText(rows));
  if (opts.idMap) {
    fs.mkdirSync(path.join(root, 'scripts/ingest'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts/ingest/id_map.json'), JSON.stringify(Object.fromEntries(Object.entries(opts.idMap).map(([id, website]) => [id, { name: id, website }]))));
  }
  const state = path.join(dir, 'state');
  fs.mkdirSync(state, { recursive: true });
  const hashes = {};
  for (const [url, html] of Object.entries(pages)) {
    const raw = Buffer.from(html);
    const h = sha256(raw);
    hashes[url] = h;
    const d = path.join(state, 'snapshots', h.slice(0, 2));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${h}.raw.gz`), zlib.gzipSync(raw));
    fs.writeFileSync(path.join(d, `${h}.txt.gz`), zlib.gzipSync(Buffer.from(htmlToText(html))));
  }
  if (opts.sources || opts.attempts) {
    const db = new DatabaseSync(path.join(state, 'freshness.sqlite'));
    db.exec(`PRAGMA journal_mode=DELETE;
      CREATE TABLE sources (url TEXT PRIMARY KEY, host TEXT, last_fetch INTEGER, last_status TEXT, http_status INTEGER, last_ok INTEGER, final_url TEXT, content_hash TEXT, content_type TEXT);
      CREATE TABLE attempts (run_id TEXT, url TEXT, ts INTEGER, attempt INTEGER, class TEXT, http_status INTEGER, ms INTEGER, bytes INTEGER, error TEXT);`);
    const ins = db.prepare('INSERT INTO sources (url, host, last_fetch, last_status, http_status, last_ok, final_url, content_hash, content_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const [url, s] of Object.entries(opts.sources || {})) ins.run(url, new URL(url).hostname, s.lastFetch ?? s.lastOk ?? null, s.status ?? 'ok', s.http ?? 200, s.lastOk ?? null, s.finalUrl ?? url, s.hash ?? hashes[url] ?? null, 'text/html');
    const at = db.prepare('INSERT INTO attempts (run_id, url, ts, attempt, class, error) VALUES (?, ?, ?, 1, ?, ?)');
    for (const a of opts.attempts || []) at.run('R', a.url, a.ts ?? 1, a.class, a.error ?? null);
    db.close();
  }
  const facts = clinicPriceFacts(root);
  const run = path.join(dir, 'run');
  fs.mkdirSync(run);
  fs.writeFileSync(path.join(run, 'report.json'), JSON.stringify({ runId: 'TESTRUN' }));
  const vs = [];
  const queue = [];
  facts.forEach((f, i) => {
    const v = (opts.verdicts || rows.map(() => ({ verdict: 'number-present' })))[i];
    vs.push({ id: f.id, kind: 'clinic-price', entity: f.entity, url: f.url, class: 'ok', ...(v || { verdict: 'no-verdict', reason: 'not-found' }) });
    if (v) queue.push({ factId: f.id, url: f.url, finalUrl: f.url, snapshot: hashes[f.url] });
  });
  const jsonl = (rs) => rs.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(path.join(run, 'verdicts.jsonl'), jsonl(vs));
  fs.writeFileSync(path.join(run, 'facts.jsonl'), jsonl(facts));
  fs.writeFileSync(path.join(run, 'change-queue.jsonl'), jsonl(queue));
  return { dir, root, state, run, facts, hashes, store: path.join(root, 'src/data/pricing/test-pricing.ts') };
}

const FAST = { allowLoopback: true, retryDelayMs: 1, timeoutMs: 3000 };
/** fetchPage in this process, fast and on the loopback. */
const fp = (fx, i, url, over = {}) => rf.fetchPage({ stateDir: fx.state, fact: fx.facts[i], url, sites: clinicSites(fx.root).sites, finalUrls: [], hostDelayMs: 20, fetcherOpts: FAST, home: fx.dir, env: {}, ...over });
const ls = (fx, i, over = {}) => rf.listSitemap({ stateDir: fx.state, fact: fx.facts[i], sites: new Map(), hostDelayMs: 20, fetcherOpts: FAST, home: fx.dir, env: {}, ...over });
const refusal = async (p) => { try { await p; } catch (e) { if (e instanceof rf.FetchRefused) return e.message; throw e; } assert.fail('not refused'); };

function check(fx, readings, opts = {}) {
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
  return checkReadings(list, readings, [], { root: fx.root, ...opts });
}
const one = (res) => (res.items.length ? { ok: true, flags: res.items[0].flags, item: res.items[0] } : { ok: false, why: res.rejected[0]?.why });
const codeOf = (res) => reasonOf(one(res).why);
function applied(fx, items, { agreed = [], decisions = [], date = new Date().toISOString().slice(0, 10) } = {}) {
  const out = applyPlan({ runDir: fx.run, stateDir: fx.state, accepted: { runId: 'TESTRUN', items, rejected: [] }, date, root: fx.root, agreed, decisions });
  return { ...out, rows: stores.parseStore(fs.readFileSync(fx.store, 'utf8')).rows };
}
/** Two readers' files: tagged so check-readings counts two readers. */
const twoReaders = (fx, r) => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'a.jsonl'), JSON.stringify(r) + '\n');
  fs.writeFileSync(path.join(d, 'b.jsonl'), JSON.stringify(r) + '\n');
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
  const { tagReadings } = awaitedCorrections;
  return checkReadings(list, [...tagReadings([{ ...r }], path.join(d, 'a.jsonl')), ...tagReadings([{ ...r }], path.join(d, 'b.jsonl'))], [], { root: fx.root });
};
const awaitedCorrections = await import('../scripts/freshness/corrections.mjs');

/** Run code in a child node process that imports reader-fetch.mjs as rf; resolves with its
 *  { code, out, err }. */
function child(code, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', `import * as rf from ${JSON.stringify(RF)};\n${code}`], { env: { ...process.env, ...env } });
    let out = '';
    let err = '';
    p.stdout.on('data', (c) => { out += c; });
    p.stderr.on('data', (c) => { err += c; });
    p.on('close', (c) => resolve({ code: c, out, err, pid: p.pid }));
    resolve.child = p;
  });
}
const childFetch = (fx, i, url, over = {}) => child(`
const o = JSON.parse(process.env.O);
o.sites = new Map(o.sites);
try { const r = await rf.fetchPage({ ...o, now: o.offset ? () => Date.now() + o.offset : undefined }); console.log(JSON.stringify({ ok: true, cls: r.result?.class ?? null, saved: r.saved })); }
catch (e) { console.log(JSON.stringify({ ok: false, why: e.message })); }`, { O: JSON.stringify({ stateDir: fx.state, fact: fx.facts[i], url, sites: [], finalUrls: [], hostDelayMs: 20, fetcherOpts: FAST, home: fx.dir, env: {}, ...over }) });

// ---------------------------------------------------------------------------
// The clinic's site (A1)
// ---------------------------------------------------------------------------

test('A1 websites: id_map.json gives each clinic its website host; www and the bare host are one; a subdomain is another host', () => {
  const fx = fixture([row('c_1111111111', 'Hydrafacial', '$199', 199, 'https://www.clinic.example/prices', 'Hydrafacial $199')], {}, { idMap: { c_1111111111: 'https://site.example/?utm_source=x', c_2222222222: 'https://www.vitalityscout.com/' } });
  const { sites, files } = clinicSites(fx.root);
  assert.deepEqual(files, ['scripts/ingest/id_map.json']);
  assert.deepEqual([...sites.get('c_1111111111')], ['site.example']);
  assert.equal(sites.has('c_2222222222'), false, 'our own site is never a clinic\'s');
  const allowed = allowedHosts(fx.facts[0].row, { sites, finalUrls: ['https://moved.example/x'] });
  assert.deepEqual([...allowed], [['clinic.example', 'stored'], ['site.example', 'website'], ['moved.example', 'final']]);
  assert.equal(hostKeyOf('https://WWW.Clinic.example/a'), 'clinic.example');
  assert.equal(allowed.has(hostKeyOf('https://store.clinic.example/')), false);
  // the real id maps: a website for every clinic id of the stores, destinations included
  const real = clinicSites(ROOT);
  const ids = new Set(clinicPriceFacts(ROOT).map((f) => f.row.clinicId));
  assert.equal([...ids].filter((id) => !real.sites.has(id)).length, 0);
  const shared = sharedHosts(clinicPriceFacts(ROOT).map((f) => f.row), real.sites);
  assert.ok(shared.get('bodyspec.com')?.size > 1, 'bodyspec.com is shared by several clinic ids');
});

// ---------------------------------------------------------------------------
// check-readings with sourceUrl (A1, A2, M1-M3, M14)
// ---------------------------------------------------------------------------

const U = 'https://clinic.example/prices';
const HF = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, U, 'Hydrafacial Signature $199')];
const SPEC = 'https://clinic.example/specials';
const DAY1 = Date.parse('2026-12-17T09:00:00Z');

test('U1-U4: a reading from another saved page is checked against that page, on the clinic\'s hosts only', () => {
  const fx = fixture(HF, { [U]: page('Our services'), [SPEC]: page('Hydrafacial Signature $219'), 'https://evil.example/p': page('Hydrafacial Signature $219'), 'https://shop.clinic.example/p': page('Hydrafacial Signature $219'), 'https://www.clinic.example/www': page('Hydrafacial Signature $219') }, {
    sources: { [SPEC]: { lastOk: DAY1 }, 'https://evil.example/p': { lastOk: DAY1 }, 'https://shop.clinic.example/p': { lastOk: DAY1 }, 'https://www.clinic.example/www': { lastOk: DAY1 }, 'https://clinic.example/old': { lastOk: DAY1, finalUrl: 'https://evil.example/p', hash: null } },
  });
  const id = fx.facts[0].id;
  const r = (over) => ({ factId: id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, high: 219, sourceUrl: SPEC, ...over });
  const ok = one(check(fx, [r()]));
  assert.ok(ok.ok, ok.why);
  assert.deepEqual(ok.flags, ['new-address', 'needs-human']);
  assert.equal(ok.item.sourceSnapshot, fx.hashes[SPEC]);
  assert.equal(ok.item.pageDay, '2026-12-17');
  // without the sourceUrl the same quote is not on the stored page
  assert.match(one(check(fx, [r({ sourceUrl: undefined })])).why, /not on the page|not found/i);
  // another site, and a subdomain, are not the clinic's site; www and the bare host are one
  assert.equal(codeOf(check(fx, [r({ sourceUrl: 'https://evil.example/p' })])), 'other-site');
  assert.equal(codeOf(check(fx, [r({ sourceUrl: 'https://shop.clinic.example/p' })])), 'other-site');
  assert.ok(one(check(fx, [r({ sourceUrl: 'https://www.clinic.example/www' })])).ok);
  // a page that landed on another site
  assert.equal(codeOf(check(fx, [r({ sourceUrl: 'https://clinic.example/old' })])), 'no-saved-page');
  // no saved page; a version of another address
  assert.equal(codeOf(check(fx, [r({ sourceUrl: 'https://clinic.example/nowhere' })])), 'no-saved-page');
  assert.equal(codeOf(check(fx, [r({ sourceSnapshot: fx.hashes[U] })])), 'no-saved-page');
  // gone with a sourceUrl; a malformed one
  assert.equal(codeOf(check(fx, [{ factId: id, outcome: 'gone', sourceUrl: SPEC }])), 'source-with-gone');
  assert.equal(codeOf(check(fx, [r({ sourceUrl: 'ftp://clinic.example/x' })])), 'bad-field');
  // unclear drops it
  assert.equal(one(check(fx, [{ factId: id, outcome: 'unclear', sourceUrl: 'https://evil.example/p', note: 'not-shown: nowhere' }])).item.action, 'none');
});

test('U3: a verifier page that redirected to another host is another site', () => {
  const OLD = 'https://clinic.example/old';
  const fx = fixture(HF, { [U]: page('Our services'), [OLD]: page('Hydrafacial Signature $219') }, { sources: { [OLD]: { lastOk: DAY1, finalUrl: 'https://other.example/landing' } } });
  const r = { factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: OLD };
  const res = check(fx, [r]);
  assert.equal(codeOf(res), 'other-site');
  assert.match(one(res).why, /landed on other\.example/);
});

test('A1 website host, and fail-closed without the id maps; M2 off-site-host for a host allowed only because the address lands there', () => {
  const SITE = 'https://clinicsite.example/menu';
  const MOVED = 'https://newowner.example/prices';
  const pages = { [U]: page('Our services'), [SITE]: page('Hydrafacial Signature $219'), [MOVED]: page('Hydrafacial Signature $219') };
  const sources = { [SITE]: { lastOk: DAY1 }, [MOVED]: { lastOk: DAY1 }, [U]: { lastOk: DAY1, finalUrl: MOVED, hash: null } };
  const r = (id, sourceUrl) => ({ factId: id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl });
  const withSite = fixture(HF, pages, { sources, idMap: { c_1111111111: 'https://www.clinicsite.example' } });
  assert.ok(one(check(withSite, [r(withSite.facts[0].id, SITE)])).ok);
  const without = fixture(HF, pages, { sources });
  assert.equal(codeOf(check(without, [r(without.facts[0].id, SITE)])), 'other-site');
  assert.match(one(check(without, [r(without.facts[0].id, SITE)])).why, /id_map\.json/);
  // the stored address now lands on another business: allowed, but a person's call
  const off = one(check(withSite, [r(withSite.facts[0].id, MOVED)]));
  assert.ok(off.ok, off.why);
  assert.ok(off.flags.includes('off-site-host'));
  assert.equal(settledByAgreement({ ...off.item, readers: 2 }, new Set([off.item.factId])), false);
});

test('M3 shared-host: a page of a host several clinics use, or of a row with places, that no row of this clinic and places cites', () => {
  const BS = 'https://bodyspec.example';
  const rows = [
    row('c_1111111111', 'DEXA scan', '$109.95', 109.95, `${BS}/dexa-scan-new-york`, 'DEXA scan $109.95', { places: ['ny/new-york'] }),
    row('c_2222222222', 'DEXA scan', '$59.95', 59.95, `${BS}/dexa-scan-austin`, 'DEXA scan $59.95', { places: ['tx/austin'] }),
  ];
  const pages = { [`${BS}/dexa-scan-new-york`]: page('DEXA scan $109.95'), [`${BS}/dexa-scan-austin`]: page('DEXA scan $59.95'), [`${BS}/dexa-scan-new-york-2`]: page('DEXA scan $119.95') };
  const fx = fixture(rows, pages, { sources: Object.fromEntries(Object.keys(pages).map((u) => [u, { lastOk: DAY1 }])) });
  const ny = fx.facts.find((f) => f.row.clinicId === 'c_1111111111').id;
  // the New York row "changed" to the Austin price, read on the Austin page
  const cheat = one(check(fx, [{ factId: ny, outcome: 'changed', quote: 'DEXA scan $59.95', low: 59.95, sourceUrl: `${BS}/dexa-scan-austin` }]));
  assert.ok(cheat.ok, cheat.why);
  assert.ok(cheat.flags.includes('shared-host'));
  assert.equal(settledByAgreement({ ...cheat.item, readers: 2 }, new Set([ny])), false);
  // a new page for the same row: also shared-host (a person checks the city)
  assert.ok(one(check(fx, [{ factId: ny, outcome: 'changed', quote: 'DEXA scan $119.95', low: 119.95, sourceUrl: `${BS}/dexa-scan-new-york-2` }])).flags.includes('shared-host'));
  // its own page read again (a newer save): no shared-host
  assert.equal(one(check(fx, [{ factId: ny, outcome: 'current', quote: 'DEXA scan $109.95', sourceUrl: `${BS}/dexa-scan-new-york` }])).flags.includes('shared-host'), false);
});

test('M1: a fact with no verdict (not found, no prices in the HTML) is checked with a sourceUrl, and only with one', () => {
  const NF = 'https://clinic.example/gone-page';
  const rows = [row('c_1111111111', 'Hydrafacial Signature', '$199', 199, NF, 'Hydrafacial Signature $199'), row('c_1111111111', 'Botox', '$12/unit', 12, 'https://clinic.example/js', 'Botox $12', { unit: 'unit' })];
  const fx = fixture(rows, { [SPEC]: page('Hydrafacial Signature $219', 'Botox $13 per unit') }, { verdicts: [null, null], sources: { [SPEC]: { lastOk: DAY1 } } });
  const list = reading.buildReadingList(fx.run, fx.state, { all: true });
  assert.equal(list.pages.length, 0, 'neither fact is in the reading list');
  const [a, b] = fx.facts.map((f) => f.id);
  const res = check(fx, [
    { factId: a, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: SPEC },
    { factId: b, outcome: 'changed', quote: 'Botox $13 per unit', low: 13, sourceUrl: SPEC },
  ]);
  assert.equal(res.items.length, 2, JSON.stringify(res.rejected));
  assert.equal(codeOf(check(fx, [{ factId: a, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219 }])), 'the fact is not in the reading list of this run');
  assert.equal(codeOf(check(fx, [{ factId: a, outcome: 'gone' }])), 'the fact is not in the reading list of this run');
});

// ---------------------------------------------------------------------------
// fetch-page (A4) on a local server
// ---------------------------------------------------------------------------

/** A fixture whose stored address is on the local server. */
async function siteFixture(routes, over = {}) {
  const srv = await server(routes);
  const rows = (over.rows || HF).map((r) => ({ ...r, citation: { ...r.citation, url: `${srv.base}${new URL(r.citation.url).pathname}` } }));
  const fx = fixture(rows, over.pages ? Object.fromEntries(Object.entries(over.pages).map(([p, h]) => [`${srv.base}${p}`, h])) : {}, { verdicts: over.verdicts, sources: over.sources?.(srv.base), attempts: over.attempts?.(srv.base), idMap: over.idMap });
  return { srv, fx };
}

test('F2, F3, F8, F9, F10: fetch-page asks the clinic\'s site with the verifier\'s user agent, saves the page, prints it with its same-site links, once a day', async () => {
  const { srv, fx } = await siteFixture({
    '/prices': page('Our services'),
    '/specials?utm_source=mail': page('Hydrafacial Signature $219', '<a href="/menu#top">Menu &amp; prices</a> <a href="https://other.example/x">Elsewhere</a> <a href="mailto:a@b.example">Mail</a> <a href="/logo.png">Logo</a> <a href="/menu">Menu again</a> <a href="tel:123">Call</a>'),
  }, { pages: { '/prices': page('Our services') } });
  try {
    // another host: refused before any request
    assert.match(await refusal(fp(fx, 0, 'http://localhost:1/x')), /other-site/);
    assert.equal(srv.hits.length, 0);
    const url = `${srv.base}/specials?utm_source=mail`;
    const res = await fp(fx, 0, url);
    assert.equal(res.result.class, 'ok');
    assert.ok(srv.hits.every((h) => /VitalityScoutBot\/1\.0/.test(h.ua)), 'the verifier\'s user agent');
    assert.deepEqual(res.links.map((l) => [l.text, l.url]), [['Menu & prices', `${srv.base}/menu`]]);
    assert.equal(res.pagesLeft, 11);
    const text = awaitedCorrections.fetchPageText(res, fx.facts[0]);
    assert.match(text, /Hydrafacial Signature \$219/);
    assert.match(text, /LINKS \(same site\) \(1\):\nK1: Menu & prices -> /);
    assert.match(text, new RegExp(`snapshot \\(give as sourceSnapshot\\): ${res.version.hash}`));
    // the same address again today: no request
    const n = srv.hits.length;
    const again = await fp(fx, 0, url);
    assert.equal(again.reprinted, true);
    assert.equal(srv.hits.length, n);
    // show-page prints the saved version; check-readings reads it through sourceUrl
    assert.match(showPage(fx.run, fx.state, url, res.version.hash), /Hydrafacial Signature \$219/);
    assert.equal(showPage(fx.run, fx.state, url, 'f'.repeat(64)), null);
    const r = { factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: url };
    const ok = one(check(fx, [r]));
    assert.ok(ok.ok, ok.why);
    assert.equal(ok.item.sourceSnapshot, res.version.hash);
    assert.equal(ok.item.sourceRendered, false);
    // one reader is not enough
    assert.equal(applied(fx, [ok.item], { agreed: [fx.facts[0].id] }).rep.manual.length, 1);
    // apply: on two readers, the row cites the page without its tracking parameters and is
    // dated by the day the page was saved
    const two = twoReaders(fx, r);
    assert.equal(two.items[0].readers, 2);
    const out = applied(fx, two.items, { agreed: [fx.facts[0].id] });
    assert.equal(out.rows[0].low, 219);
    assert.equal(out.rows[0].citation.url, `${srv.base}/specials`);
    assert.equal(out.rows[0].asOf, rf.utcDay(res.version.at));
    assert.match(out.md, /## Read from another page/);
  } finally { await srv.close(); }
});

test('M14: a reader page is trusted only as fetch-page saved it: its bytes must hash to the ledger\'s hash, and the stored text is never read', async () => {
  const { srv, fx } = await siteFixture({ '/specials': page('Hydrafacial Signature $219') }, { pages: { '/prices': page('Our services') } });
  try {
    const url = `${srv.base}/specials`;
    const res = await fp(fx, 0, url);
    const h = res.version.hash;
    const file = (ext) => path.join(fx.state, 'snapshots', h.slice(0, 2), `${h}.${ext}.gz`);
    // a hand-edited text file changes nothing: the text is rebuilt from the bytes
    fs.writeFileSync(file('txt'), zlib.gzipSync(Buffer.from('Hydrafacial Signature $99')));
    const r = (low, quote) => ({ factId: fx.facts[0].id, outcome: 'changed', quote, low, sourceUrl: url });
    assert.ok(one(check(fx, [r(219, 'Hydrafacial Signature $219')])).ok);
    assert.equal(one(check(fx, [r(99, 'Hydrafacial Signature $99')])).ok, false);
    // hand-edited bytes do not hash to the ledger's hash
    fs.writeFileSync(file('raw'), zlib.gzipSync(Buffer.from(page('Hydrafacial Signature $99'))));
    assert.equal(codeOf(check(fx, [r(99, 'Hydrafacial Signature $99')])), 'no-saved-page');
    // a page written into snapshots/ without the ledger is not a page
    const fake = Buffer.from(page('Hydrafacial Signature $98'));
    const fh = sha256(fake);
    fs.mkdirSync(path.join(fx.state, 'snapshots', fh.slice(0, 2)), { recursive: true });
    fs.writeFileSync(path.join(fx.state, 'snapshots', fh.slice(0, 2), `${fh}.raw.gz`), zlib.gzipSync(fake));
    assert.equal(codeOf(check(fx, [{ ...r(98, 'Hydrafacial Signature $98'), sourceSnapshot: fh }])), 'no-saved-page');
  } finally { await srv.close(); }
});

test('U7, should-change 10: a reading is pinned to the version it was checked against; an absent snapshot and the same one given agree', async () => {
  let n = 0;
  const { srv, fx } = await siteFixture({ '/specials': (q, s) => { n++; s.writeHead(200, { 'content-type': 'text/html' }); s.end(page(`Hydrafacial Signature $${n === 1 ? 219 : 229}`)); } }, { pages: { '/prices': page('Our services') } });
  try {
    const url = `${srv.base}/specials`;
    const day1 = await fp(fx, 0, url, { now: () => Date.now() });
    const r = { factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: url };
    const res = check(fx, [r, { ...r, sourceSnapshot: day1.version.hash }]);
    assert.equal(res.items.length, 1, JSON.stringify(res.rejected));
    const item = res.items[0];
    // the page changes the next day and is fetched again
    await fp(fx, 0, url, { now: () => Date.now() + 86400000 });
    assert.match(one(check(fx, [r])).why, /not on the page/);
    // the accepted item still names its version, but a newer copy of the page differs: the
    // reading is stale, and apply refuses it (review finding: an old copy never confirms a
    // price the newer copy contradicts)
    const out = applied(fx, [item], { decisions: [{ factId: item.factId, decision: 'release', by: 'test', reason: 'test' }] });
    assert.equal(out.rows[0].low, 199);
    assert.match(out.rep.refused[0].why, /^stale-copy: /);
  } finally { await srv.close(); }
});

test('U8: an accepted item whose sourceUrl was removed is checked against the stored page and refused', async () => {
  const { srv, fx } = await siteFixture({ '/specials': page('Hydrafacial Signature $219') }, { pages: { '/prices': page('Our services') } });
  try {
    await fp(fx, 0, `${srv.base}/specials`);
    const item = one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/specials` }])).item;
    const { sourceUrl, sourceSnapshot, ...edited } = item;
    void sourceUrl; void sourceSnapshot;
    const out = applied(fx, [edited], { decisions: [{ factId: item.factId, decision: 'release', by: 'test', reason: 'test' }] });
    assert.equal(out.rep.refused.length, 1);
    assert.equal(out.rows[0].low, 199);
  } finally { await srv.close(); }
});

test('U9: a reading from another page is dated by that page\'s save day; --date before it refuses', async () => {
  const { srv, fx } = await siteFixture({ '/specials': page('Hydrafacial Signature $219') }, { pages: { '/prices': page('Our services') } });
  try {
    const res = await fp(fx, 0, `${srv.base}/specials`, { now: () => Date.parse('2027-01-05T10:00:00Z') });
    assert.equal(res.version.day, '2027-01-05', 'the version is dated by when it was saved');
    const item = one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/specials` }])).item;
    const release = [{ factId: item.factId, decision: 'release', by: 'test', reason: 'test' }];
    assert.equal(item.pageDay, '2027-01-05');
    assert.throws(() => applied(fx, [item], { decisions: release, date: '2026-12-31' }), /before the day a page was saved \(2027-01-05/);
    assert.equal(applied(fx, [item], { decisions: release, date: '2030-01-01' }).rows[0].asOf, '2027-01-05');
  } finally { await srv.close(); }
});

test('U5: a home page is flagged home-page; M10: a redirect to another host is not followed', async () => {
  const other = await server({ '/landing': page('Hydrafacial Signature $219') });
  const { srv, fx } = await siteFixture({
    '/': page('Hydrafacial Signature $219'),
    '/away': (q, s) => { s.writeHead(301, { location: `http://localhost:${other.port}/landing` }); s.end(); },
  }, { pages: { '/prices': page('Our services') } });
  try {
    await fp(fx, 0, `${srv.base}/`);
    const home = one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/` }]));
    assert.deepEqual(home.flags, ['new-address', 'home-page', 'needs-human']);
    const res = await fp(fx, 0, `${srv.base}/away`);
    assert.equal(res.result.class, 'moved-off-host');
    assert.equal(res.result.finalUrl, `http://localhost:${other.port}/landing`);
    assert.equal(res.version, null);
    assert.equal(other.hits.length, 0, 'the other host got no request');
  } finally { await srv.close(); await other.close(); }
});

test('F1: the live state is refused without --live-state, and nothing is asked', async () => {
  const { srv, fx } = await siteFixture({ '/specials': page('x') });
  try {
    const home = tmp();
    fs.mkdirSync(path.join(home, '.vitalityscout', 'sub'), { recursive: true });
    const link = path.join(home, 'link');
    fs.symlinkSync(path.join(home, '.vitalityscout'), link);
    for (const stateDir of [path.join(home, '.vitalityscout'), path.join(home, '.vitalityscout', 'sub'), link]) {
      assert.match(await refusal(fp(fx, 0, `${srv.base}/specials`, { stateDir, home })), /live verifier state/);
    }
    const other = tmp();
    assert.match(await refusal(fp(fx, 0, `${srv.base}/specials`, { stateDir: other, home, env: { VS_FRESHNESS_STATE: path.join(other, 'freshness.sqlite') } })), /live verifier state/);
    assert.equal(srv.hits.length, 0);
    const ok = await fp(fx, 0, `${srv.base}/specials`, { stateDir: link, home, liveState: true });
    assert.equal(ok.result.class, 'ok');
  } finally { await srv.close(); }
});

test('F4: robots.txt that disallows an address refuses it with no page request, and is read once a day across two processes', async () => {
  const { srv, fx } = await siteFixture({ '/robots.txt': 'User-agent: *\nDisallow: /private\n', '/a': page('a'), '/b': page('b'), '/private/x': page('x') });
  srv.routes['/robots.txt'] = (q, s) => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end('User-agent: *\nDisallow: /private\n'); };
  try {
    const res = await fp(fx, 0, `${srv.base}/private/x`);
    assert.equal(res.result.class, 'blocked');
    assert.equal(res.version, null);
    assert.equal(srv.pages().length, 0);
    // the host is not blocked by a robots refusal
    const [a, b] = await Promise.all([childFetch(fx, 0, `${srv.base}/a`), childFetch(fx, 0, `${srv.base}/b`)]);
    assert.ok(JSON.parse(a.out).ok && JSON.parse(b.out).ok, a.out + a.err + b.out + b.err);
    assert.equal(srv.hits.filter((h) => h.url === '/robots.txt').length, 1);
  } finally { await srv.close(); }
});

test('F5: two processes on one host take turns, the delay apart, and leave the lock free', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('a'), '/b': page('b'), '/c': page('c') });
  try {
    const delay = 400;
    const runs = await Promise.all(['/a', '/b', '/c'].map((p) => childFetch(fx, 0, `${srv.base}${p}`, { hostDelayMs: delay })));
    for (const r of runs) assert.ok(JSON.parse(r.out).ok, r.out + r.err);
    const times = srv.hits.map((h) => h.at).sort((x, y) => x - y);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= delay - 5, `requests ${times[i] - times[i - 1]} ms apart`);
    assert.equal(srv.pages().length, 3);
  } finally { await srv.close(); }
});

test('F11: a held lock makes another call wait, then refuse "host busy"; a crashed holder leaves no lock', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('a') });
  try {
    const lockFile = path.join(fx.state, 'reader-fetch', 'hosts', '127.0.0.1', 'lock.sqlite');
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    const holder = spawn(process.execPath, ['--input-type=module', '-e', `import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(${JSON.stringify(lockFile)}); d.exec('CREATE TABLE IF NOT EXISTS lock (x)'); d.exec('BEGIN IMMEDIATE'); console.log('held'); setInterval(() => {}, 1000);`]);
    await new Promise((ok) => holder.stdout.once('data', ok));
    assert.match(await refusal(fp(fx, 0, `${srv.base}/a`, { lockWaitMs: 600 })), /host busy/);
    assert.equal(srv.hits.length, 0);
    holder.kill('SIGKILL');
    await new Promise((ok) => holder.on('close', ok));
    const res = await fp(fx, 0, `${srv.base}/a`, { lockWaitMs: 600 });
    assert.equal(res.result.class, 'ok');
  } finally { await srv.close(); }
});

test('F6: the page limit of the day: the next page is refused with no request; the next UTC day is allowed; --max-pages only lowers it', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('a'), '/b': page('b'), '/c': page('c') });
  try {
    await fp(fx, 0, `${srv.base}/a`, { maxPages: 2 });
    await fp(fx, 0, `${srv.base}/b`, { maxPages: 2 });
    const n = srv.hits.length;
    assert.match(await refusal(fp(fx, 0, `${srv.base}/c`, { maxPages: 2 })), /limit: 2 pages/);
    assert.equal(srv.hits.length, n);
    // the default 12 counts the same two pages
    assert.equal((await fp(fx, 0, `${srv.base}/c`)).pagesLeft, 9);
    // another process sees the same count
    const c = await childFetch(fx, 0, `${srv.base}/d`, { maxPages: 3 });
    assert.match(JSON.parse(c.out).why, /limit: 3 pages/);
    // the next UTC day
    const next = await fp(fx, 0, `${srv.base}/a`, { maxPages: 2, now: () => Date.now() + 86400000 });
    assert.equal(next.result.class, 'ok');
    for (const bad of [0, 26, 13, 'x']) assert.match(await refusal(fp(fx, 0, `${srv.base}/a`, { maxPages: bad })), /--max-pages/);
    fs.writeFileSync(path.join(fx.state, 'reader-fetch', 'limits.json'), JSON.stringify({ pagesPerHostPerDay: 20 }));
    assert.equal(rf.pageLimit(fx.state, 15), 15);
    assert.equal(rf.pageLimit(fx.state), 20);
    fs.writeFileSync(path.join(fx.state, 'reader-fetch', 'limits.json'), JSON.stringify({ pagesPerHostPerDay: 30 }));
    assert.throws(() => rf.pageLimit(fx.state), /from 1 to 25/);
  } finally { await srv.close(); }
});

test('F7: a 403, a challenge header, a 200 challenge page, a 429 and a robots.txt 403 each block the host: no request after, until 24 h later', async () => {
  const challenge = '<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>';
  const cases = {
    403: (q, s) => { s.writeHead(403); s.end('no'); },
    'cf-mitigated': (q, s) => { s.writeHead(403, { 'cf-mitigated': 'challenge' }); s.end('no'); },
    'challenge page': (q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end(challenge); },
    429: (q, s) => { s.writeHead(429, { 'retry-after': '60' }); s.end(); },
  };
  for (const [name, handler] of Object.entries(cases)) {
    const { srv, fx } = await siteFixture({ '/a': handler, '/b': page('b') });
    try {
      const res = await fp(fx, 0, `${srv.base}/a`);
      assert.equal(res.result.class, 'blocked', name);
      assert.match(res.message, /BLOCKED/);
      const n = srv.hits.length;
      assert.match(await refusal(fp(fx, 0, `${srv.base}/b`)), /blocked/, name);
      assert.match(await refusal(ls(fx, 0)), /blocked/, name);
      assert.match(await refusal(fp(fx, 0, `${srv.base}/b`, { render: true, browser: '/bin/false' })), /blocked/, name);
      const c = await childFetch(fx, 0, `${srv.base}/b`);
      assert.match(JSON.parse(c.out).why, /blocked/);
      assert.equal(srv.hits.length, n, `${name}: nothing asked after the block`);
      assert.match(await refusal(fp(fx, 0, `${srv.base}/b`, { now: () => Date.now() + 23 * 3600000 })), /blocked/);
      assert.equal((await fp(fx, 0, `${srv.base}/b`, { now: () => Date.now() + 25 * 3600000 })).result.class, 'ok', name);
    } finally { await srv.close(); }
  }
  const { srv, fx } = await siteFixture({ '/robots.txt': (q, s) => { s.writeHead(403); s.end(); }, '/a': page('a') });
  try {
    const res = await fp(fx, 0, `${srv.base}/a`);
    assert.match(res.message, /robots\.txt answered 403/);
    assert.match(await refusal(fp(fx, 0, `${srv.base}/b`)), /blocked/);
  } finally { await srv.close(); }
});

test('a host the verifier\'s last run was refused by is not asked (a robots.txt refusal does not count); a 503 leaves it alone for the day', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('a'), '/busy': (q, s) => { s.writeHead(503); s.end(); } }, {
    sources: (b) => ({ [`${b}/blocked`]: { status: 'blocked', http: 403, lastFetch: 5 } }),
  });
  try {
    assert.match(await refusal(fp(fx, 0, `${srv.base}/a`)), /verifier's last run was refused/);
    assert.equal(srv.hits.length, 0);
  } finally { await srv.close(); }
  const two = await siteFixture({ '/a': page('a'), '/busy': (q, s) => { s.writeHead(503); s.end(); } }, {
    sources: (b) => ({ [`${b}/robots-only`]: { status: 'blocked', lastFetch: 5 } }),
    attempts: (b) => [{ url: `${b}/robots-only`, class: 'blocked', error: 'robots.txt' }],
  });
  try {
    assert.equal((await fp(two.fx, 0, `${two.srv.base}/busy`)).result.class, 'server-error');
    assert.match(await refusal(fp(two.fx, 0, `${two.srv.base}/a`)), /left alone until/);
    assert.equal((await fp(two.fx, 0, `${two.srv.base}/a`, { now: () => Date.now() + 86400000 })).result.class, 'ok');
  } finally { await two.srv.close(); }
});

test('F12: the command line cannot reach the loopback (allowLoopback is for tests only), and takes no --root (a made-up store would name any host as the clinic\'s)', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('a') });
  try {
    const r = await new Promise((resolve) => {
      const p = spawn(process.execPath, [CLI, 'fetch-page', '--state', fx.state, '--fact', fx.facts[0].id, '--url', `${srv.base}/a`, '--root', fx.root], { env: { ...process.env, HOME: fx.dir } });
      let out = '';
      p.stdout.on('data', (c) => { out += c; });
      p.stderr.on('data', (c) => { out += c; });
      p.on('close', (code) => resolve({ code, out }));
    });
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /fetch-page takes no --root/);
    assert.equal(srv.hits.length, 0);
    assert.doesNotMatch(fs.readFileSync(CLI, 'utf8'), /allowLoopback/, 'the command line never sets allowLoopback');
  } finally { await srv.close(); }
});

// ---------------------------------------------------------------------------
// The sitemap listing
// ---------------------------------------------------------------------------

test('S-1: the sitemap: robots.txt Sitemap: lines on the same host, an index followed to 3 children, counted, filtered by words, read once a day', async () => {
  const xml = (body) => (q, s) => { s.writeHead(200, { 'content-type': 'application/xml' }); s.end(`<?xml version="1.0"?>${body}`); };
  const { srv, fx } = await siteFixture({});
  const b = srv.base;
  Object.assign(srv.routes, {
    '/robots.txt': (q, s) => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end(`User-agent: *\nDisallow:\nSitemap: ${b}/sitemap_index.xml\nSitemap: http://localhost:1/elsewhere.xml\n`); },
    '/sitemap_index.xml': xml(`<sitemapindex>${['post-sitemap.xml', 'a.xml', 'page-sitemap.xml', 'gz.xml.gz', 'c.xml'].map((c) => `<sitemap><loc>${b}/${c}</loc></sitemap>`).join('')}<sitemap><loc>http://localhost:1/x.xml</loc></sitemap></sitemapindex>`),
    '/page-sitemap.xml': xml(`<urlset><url><loc>${b}/services/hydrafacial-signature</loc></url><url><loc>${b}/about</loc></url><url><loc>http://localhost:1/hydrafacial</loc></url></urlset>`),
    '/post-sitemap.xml': xml(`<urlset><url><loc>${b}/blog/hydrafacial-facts</loc></url></urlset>`),
    '/a.xml': xml('<urlset></urlset>'),
    '/gz.xml.gz': (q, s) => { s.writeHead(200, { 'content-type': 'application/x-gzip' }); s.end(zlib.gzipSync('x')); },
  });
  try {
    const res = await ls(fx, 0);
    assert.deepEqual(res.urls, [`${b}/about`, `${b}/blog/hydrafacial-facts`, `${b}/services/hydrafacial-signature`]);
    assert.ok(res.docs.some((d) => d.url === 'http://localhost:1/elsewhere.xml' && /another host/.test(d.why)));
    assert.ok(res.docs.some((d) => d.url === 'http://localhost:1/x.xml' && /another host/.test(d.why)));
    assert.equal(srv.pages().length, 4, 'the index and 3 children');
    assert.deepEqual(srv.pages().map((h) => h.url).slice(1, 2), ['/page-sitemap.xml'], 'page sitemaps first');
    assert.equal(res.pagesLeft, 8);
    assert.deepEqual(rf.filterByWords(res.urls, ['hydrafacial', 'signature']).map((x) => [x.url, x.hits]), [[`${b}/services/hydrafacial-signature`, 2], [`${b}/blog/hydrafacial-facts`, 1]]);
    const again = await ls(fx, 0);
    assert.equal(again.cached, true);
    assert.equal(srv.pages().length, 4);
  } finally { await srv.close(); }
  // no Sitemap: line: /sitemap.xml; a gzipped one is reported as not read
  const two = await siteFixture({ '/sitemap.xml': (q, s) => { s.writeHead(200, { 'content-type': 'application/x-gzip' }); s.end(zlib.gzipSync('x')); } });
  try {
    const res = await ls(two.fx, 0);
    assert.deepEqual(res.urls, []);
    assert.match(res.docs[0].why, /gzipped/);
  } finally { await two.srv.close(); }
  assert.deepEqual(sitemapsOf('Sitemap: https://a.example/s.xml\n# Sitemap: https://b.example/x.xml\nsitemap:/relative.xml\n'), ['https://a.example/s.xml']);
});

// ---------------------------------------------------------------------------
// --render (A5)
// ---------------------------------------------------------------------------

/**
 * A fake browser: a node script that speaks the DevTools protocol over its pipe (fd 3 in, fd 4
 * out). It records its arguments; on Page.navigate it pauses the page's requests one by one
 * (the address, then requests: [path or { path, type, document }]) and makes each request it
 * is allowed to make itself, then fires the load event; Runtime.evaluate returns dom and href
 * (default the address).
 */
function fakeBrowser(dom, { exit = 0, requests = [], href = null } = {}) {
  const d = tmp();
  const bin = path.join(d, 'chrome');
  const rec = path.join(d, 'args.json');
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs');
const http = require('http');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('FakeChrome 1.0'); process.exit(0); }
const prof = args.find((a) => a.startsWith('--user-data-dir='))?.slice(16);
const seen = { args, profileExisted: !!prof && fs.existsSync(prof), answers: [] };
const save = () => fs.writeFileSync(${JSON.stringify(rec)}, JSON.stringify(seen));
save();
const out = fs.createWriteStream(null, { fd: 4 });
const send = (m) => out.write(JSON.stringify(m) + '\0');
const waiting = new Map();
let target = null;
const get = (u) => new Promise((ok) => { http.get(u, (r) => { r.resume(); r.on('end', ok); }).on('error', ok); });
async function load(url) {
  const list = [{ path: url, type: 'Document', document: true }, ...${JSON.stringify(requests)}.map((r) => (typeof r === 'string' ? { path: r, type: 'Script' } : r))];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const u = new URL(r.path, url).href;
    const answer = new Promise((ok) => waiting.set('q' + i, ok));
    send({ method: 'Fetch.requestPaused', sessionId: 'S', params: { requestId: 'q' + i, request: { url: u, method: 'GET' }, frameId: r.document ? 'F' : 'F', resourceType: r.type } });
    const a = await answer;
    seen.answers.push([new URL(u).pathname, a]);
    save();
    if (a === 'continue') await get(u);
  }
  send({ method: 'Page.loadEventFired', sessionId: 'S', params: {} });
}
let buf = '';
const inp = fs.createReadStream(null, { fd: 3 });
inp.on('data', (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    let result = {};
    if (m.method === 'Target.createTarget') result = { targetId: 'T' };
    if (m.method === 'Target.attachToTarget') result = { sessionId: 'S' };
    if (m.method === 'Page.navigate') { target = m.params.url; result = { frameId: 'F' }; setTimeout(() => load(target), 10); }
    if (m.method === 'Fetch.continueRequest') waiting.get(m.params.requestId)?.('continue');
    if (m.method === 'Fetch.failRequest') waiting.get(m.params.requestId)?.('fail');
    if (m.method === 'Runtime.evaluate') result = { result: { value: { href: ${JSON.stringify(href)} || target, html: ${JSON.stringify(dom)} } } };
    send({ id: m.id, result });
    if (m.method === 'Browser.close') setTimeout(() => process.exit(${exit}), 10);
  }
});
inp.on('end', () => process.exit(${exit}));
`);
  fs.chmodSync(bin, 0o755);
  return { bin, args: () => JSON.parse(fs.readFileSync(rec, 'utf8')) };
}

test('RN1: no browser found is a clear refusal', async () => {
  const { srv, fx } = await siteFixture({ '/js': page('x') });
  try {
    assert.equal(findBrowser({ VS_CHROME: '/nowhere/chrome', PATH: '' }), null);
    assert.equal(findBrowser({ PATH: '' }, { home: tmp() }) === null || fs.existsSync('/Applications/Google Chrome.app'), true);
    assert.match(await refusal(fp(fx, 0, `${srv.base}/js`, { render: true, browser: null })), /no Chrome or Chromium found; set VS_CHROME/);
    assert.equal(srv.hits.length, 0);
  } finally { await srv.close(); }
});

test('RN2: --render fetches the page plainly first, runs the browser with the verifier\'s user agent, a temporary profile and the host only, and saves the DOM marked rendered', async () => {
  const shell = '<html><head><title>Prices</title><script src="/app.js"></script><script></script><script></script></head><body><div id="root"></div></body></html>';
  const { srv, fx } = await siteFixture({ '/js': shell }, { pages: { '/prices': page('Our services') } });
  const fake = fakeBrowser('<html><head><link rel="canonical" href="/js"></head><body><p>Hydrafacial Signature $219</p></body></html>');
  try {
    const res = await fp(fx, 0, `${srv.base}/js`, { render: true, browser: fake.bin });
    assert.equal(res.version.rendered, true);
    assert.equal(res.version.browser, 'FakeChrome 1.0');
    assert.equal(res.plain.class, 'needs-browser');
    assert.equal(res.pagesLeft, 12 - 1 - rf.RENDER_UNITS);
    const { args, profileExisted } = fake.args();
    assert.ok(args.includes('--headless=new') && args.includes('--remote-debugging-pipe'));
    assert.ok(args.includes(`--user-agent=${fet.USER_AGENT}`));
    assert.ok(args.includes('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE www.127.0.0.1'));
    assert.equal(args[args.length - 1], 'about:blank', 'the page is opened over the pipe');
    const prof = args.find((a) => a.startsWith('--user-data-dir=')).slice(16);
    assert.ok(profileExisted && !fs.existsSync(prof), 'a fresh profile, removed afterwards');
    const ok = one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/js` }]));
    assert.deepEqual(ok.flags, ['new-address', 'rendered', 'needs-human']);
    assert.equal(ok.item.sourceRendered, true);
    // a rendered row: on two readers' agreement it is applied and the report says the
    // verifier will not see its price
    const two = twoReaders(fx, { factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/js` });
    const out = applied(fx, two.items, { agreed: [fx.facts[0].id] });
    assert.equal(out.rows[0].low, 219);
    assert.match(out.md, /The verifier does not render/);
    // the same render again today: no browser, no request
    const n = srv.hits.length;
    assert.equal((await fp(fx, 0, `${srv.base}/js`, { render: true, browser: '/bin/false' })).reprinted, true);
    assert.equal(srv.hits.length, n);
    assert.deepEqual(chromeArgs({ userAgent: 'UA', profile: '/p', host: 'www.x.example' }).filter((a) => a.startsWith('--host')), ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE x.example , EXCLUDE www.x.example']);
  } finally { await srv.close(); }
});

test('RN3, RN4: --render is never a way past a block: a blocked plain fetch, a challenge in the plain page or in the DOM, an off-site canonical address; at most 2 renders a day', async () => {
  const challenge = '<html><head><title>Just a moment...</title></head><body>x</body></html>';
  const { srv, fx } = await siteFixture({ '/blocked': (q, s) => { s.writeHead(403); s.end(); } });
  try {
    const fake = fakeBrowser('<html><body>Hydrafacial $1</body></html>');
    assert.match(await refusal(fp(fx, 0, `${srv.base}/blocked`, { render: true, browser: fake.bin })), /plain fetch first was blocked/);
    assert.equal(fs.existsSync(path.join(path.dirname(fake.bin), 'args.json')), false, 'the browser never ran');
  } finally { await srv.close(); }
  const big = `<html><head><title>Clinic</title></head><body>${filler.repeat(40)}<script src="/cdn-cgi/challenge-platform/h/b/orchestrate/jsch/v1"></script><div class="cf-browser-verification"></div></body></html>`;
  const bigSite = await siteFixture({ '/big': big, '/other': page('other') });
  try {
    const fake = fakeBrowser('<html><body>Hydrafacial $1</body></html>');
    // a large challenge page (past the fetcher's small-body check): the plain fetch blocks the
    // host for the day, and the browser never runs
    assert.match(await refusal(fp(bigSite.fx, 0, `${bigSite.srv.base}/big`, { render: true, browser: fake.bin })), /plain fetch first was blocked/);
    assert.equal(fs.existsSync(path.join(path.dirname(fake.bin), 'args.json')), false, 'the browser never ran');
    assert.match(await refusal(fp(bigSite.fx, 0, `${bigSite.srv.base}/other`)), /blocked/);
  } finally { await bigSite.srv.close(); }
  const two = await siteFixture({ '/js': page('shell'), '/js2': page('shell2'), '/js3': page('shell3'), '/canon': page('canon') });
  try {
    const fake = fakeBrowser('<html><body>Hydrafacial $1</body></html>');
    const other = fakeBrowser('<html><head><meta property="og:url" content="https://another.example/p"></head><body>Hydrafacial $1</body></html>');
    assert.match(await refusal(fp(two.fx, 0, `${two.srv.base}/canon`, { render: true, browser: other.bin })), /another site \(another\.example\)/);
    await fp(two.fx, 0, `${two.srv.base}/js`, { render: true, browser: fake.bin });
    assert.match(await refusal(fp(two.fx, 0, `${two.srv.base}/js2`, { render: true, browser: fake.bin })), /2 renders/);
    // a challenge in the rendered page: nothing saved, the host blocked
    const three = await siteFixture({ '/js': page('shell') });
    try {
      const ch = fakeBrowser(challenge);
      assert.match(await refusal(fp(three.fx, 0, `${three.srv.base}/js`, { render: true, browser: ch.bin })), /BLOCKED: the rendered page is a bot challenge/);
      assert.equal(rf.readerVersions(three.fx.state, `${three.srv.base}/js`).filter((v) => v.rendered).length, 0);
      assert.match(await refusal(fp(three.fx, 0, `${three.srv.base}/other`)), /blocked/);
    } finally { await three.srv.close(); }
  } finally { await two.srv.close(); }
});

test('RN5: the installed Chrome renders a page drawn by a script (VS_TEST_REAL_CHROME=1 only)', { skip: process.env.VS_TEST_REAL_CHROME !== '1' || !findBrowser() }, async () => {
  const shell = '<html><head><title>Prices</title></head><body><div id="root"></div><script>document.getElementById("root").innerHTML = "<p>Hydrafacial Signature $" + (200 + 19) + "</p>";</script></body></html>';
  const { srv, fx } = await siteFixture({ '/js': shell });
  try {
    const res = await fp(fx, 0, `${srv.base}/js`, { render: true, browser: findBrowser() });
    assert.match(res.text, /Hydrafacial Signature \$219/);
  } finally { await srv.close(); }
});

// ---------------------------------------------------------------------------
// The verifier's changes
// ---------------------------------------------------------------------------

test('P1, fetcher: pruning keeps reader pages; allowHop stops a redirect; useRobots seeds robots.txt', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('a'), '/r': (q, s) => { s.writeHead(302, { location: 'http://localhost:1/x' }); s.end(); } });
  try {
    const res = await fp(fx, 0, `${srv.base}/a`);
    const keep = rf.readerHashes(fx.state);
    assert.ok(keep.has(res.version.hash));
    const cache = new fet.SnapshotCache(path.join(fx.state, 'snapshots'));
    assert.equal(cache.prune(keep, 0, Date.now() + 1e9), 0);
    assert.equal(cache.has(res.version.hash), true);
    const f = new fet.Fetcher({ cache, hostDelayMs: 0, ...FAST, allowHop: (u) => new URL(u).hostname === '127.0.0.1' });
    f.useRobots(srv.base, { group: { rules: [{ allow: false, pattern: '/a' }], crawlDelay: null } });
    const n = srv.hits.length;
    assert.equal((await f.fetch(`${srv.base}/a`)).result.class, 'blocked');
    assert.equal(srv.hits.length, n, 'seeded: robots.txt not asked, /a refused');
    assert.equal((await f.fetch(`${srv.base}/r`)).result.class, 'moved-off-host');
  } finally { await srv.close(); }
  assert.equal(citeUrl('https://a.example/p?utm_source=x&id=2&gclid=1#top'), 'https://a.example/p?id=2');
});

test('should-change 6, 7: blocks last 24 h past the block; robots.txt 503 leaves the host alone for the day', async () => {
  const { srv, fx } = await siteFixture({ '/robots.txt': (q, s) => { s.writeHead(503); s.end(); }, '/a': page('a') });
  try {
    const res = await fp(fx, 0, `${srv.base}/a`);
    assert.equal(res.result.class, 'robots-unavailable');
    assert.match(await refusal(fp(fx, 0, `${srv.base}/a`)), /left alone until/);
  } finally { await srv.close(); }
  void spawnSync;
});

// ---------------------------------------------------------------------------
// Review of version 2: each finding on fetch-page, --render and saved pages, and its cheat
// ---------------------------------------------------------------------------

test('review: --render never saves a page the browser was moved to (a script\'s location.replace, a redirect, history.pushState)', async () => {
  const { srv, fx } = await siteFixture({ '/sf': page('San Francisco'), '/ny': page('DEXA Scan $109.95') }, { pages: { '/prices': page('Our services') } });
  try {
    // the page's script opens another page of the host: the browser asks for it as the page
    const moved = fakeBrowser('<html><body><p>Hydrafacial Signature $109.95</p></body></html>', { requests: [{ path: '/ny', type: 'Document', document: true }] });
    assert.match(await refusal(fp(fx, 0, `${srv.base}/sf`, { render: true, browser: moved.bin })), /moved the browser from .*\/sf to .*\/ny\. A page is saved only under the address it was read at; nothing saved/);
    assert.deepEqual(moved.args().answers, [['/sf', 'continue'], ['/ny', 'fail']]);
    assert.equal(srv.hits.filter((h) => h.url === '/ny').length, 0, 'the other page was never asked');
    assert.equal(rf.readerVersions(fx.state, `${srv.base}/sf`).filter((v) => v.rendered).length, 0);
    // the address changed without a load (history.pushState): the DOM is refused too
    const pushed = fakeBrowser('<html><body><p>Hydrafacial Signature $109.95</p></body></html>', { href: `${srv.base}/ny` });
    const two = await siteFixture({ '/sf': page('San Francisco') });
    try {
      assert.match(await refusal(fp(two.fx, 0, `${two.srv.base}/sf`, { render: true, browser: pushed.bin })), /moved the browser from .*\/sf to .*\/ny/);
    } finally { await two.srv.close(); }
  } finally { await srv.close(); }
});

test('review: --render\'s own requests: the host only, robots.txt allowed, one at a time at the host\'s delay, recorded, at most RENDER_MAX_REQUESTS', async () => {
  const robots = (q, s) => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end('User-agent: *\nDisallow: /api/\n'); };
  const js = (q, s) => { s.writeHead(200, { 'content-type': 'text/javascript' }); s.end('/* */'); };
  const { srv, fx } = await siteFixture({ '/robots.txt': robots, '/shop': page('Shop'), '/js/a.js': js, '/js/b.js': js, '/api/prices': js });
  try {
    const fake = fakeBrowser('<html><body><p>Hydrafacial Signature $219</p></body></html>', { requests: ['/js/a.js', '/api/prices', 'http://localhost:1/cdn.js', '/js/b.js'] });
    const res = await fp(fx, 0, `${srv.base}/shop`, { render: true, browser: fake.bin, hostDelayMs: 60 });
    assert.equal(res.version.rendered, true);
    assert.deepEqual(fake.args().answers, [['/shop', 'continue'], ['/js/a.js', 'continue'], ['/api/prices', 'fail'], ['/cdn.js', 'fail'], ['/js/b.js', 'continue']]);
    assert.equal(srv.hits.filter((h) => h.url === '/api/prices').length, 0, 'a disallowed address is never asked');
    const asked = srv.hits.filter((h) => /^\/(?:shop|js\/)/.test(h.url)).map((h) => h.at);
    for (let i = 1; i < asked.length; i++) assert.ok(asked[i] - asked[i - 1] >= 50, `requests ${asked[i] - asked[i - 1]} ms apart`);
    const db = new DatabaseSync(path.join(fx.state, 'reader-fetch', 'hosts', '127.0.0.1', 'ledger.sqlite'), { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests WHERE render = 1').get().n, 3);
      assert.match(db.prepare("SELECT detail FROM calls WHERE kind = 'render'").get().detail, /3 requests made; refused: 1 \(robots.txt disallows it\), 1 \(another host\)/);
    } finally { db.close(); }
    assert.match(res.message, /A price the page loads from a refused address is not on the saved page/);
  } finally { await srv.close(); }
  const many = await siteFixture({ '/shop': page('Shop') });
  try {
    const fake = fakeBrowser('<html><body><p>Hydrafacial Signature $219</p></body></html>', { requests: Array.from({ length: rf.RENDER_MAX_REQUESTS + 3 }, (_, i) => `/s${i}.js`) });
    await fp(many.fx, 0, `${many.srv.base}/shop`, { render: true, browser: fake.bin, hostDelayMs: 1 });
    const answers = fake.args().answers;
    assert.equal(answers.filter((a) => a[1] === 'continue').length, rf.RENDER_MAX_REQUESTS);
    assert.deepEqual(answers.slice(rf.RENDER_MAX_REQUESTS).map((a) => a[1]), ['fail', 'fail', 'fail', 'fail']);
  } finally { await many.srv.close(); }
});

test('review: a render\'s profile lives in the state and one left by a killed reader is removed', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'p999999999-abc'));
  fs.mkdirSync(path.join(dir, `p${process.pid}-mine`));
  assert.equal(removeStaleProfiles(dir), 1);
  assert.deepEqual(fs.readdirSync(dir), [`p${process.pid}-mine`]);
});

test('review: the installed Chrome is stopped with a killed reader and asks the host nothing more (VS_TEST_REAL_CHROME=1 only)', { skip: process.env.VS_TEST_REAL_CHROME !== '1' || !findBrowser() }, async () => {
  const { srv, fx } = await siteFixture({ '/poll': 'x', '/hang': `<html><body>${filler}<script>setInterval(() => fetch('/poll?' + Date.now()), 300)</script></body></html>` });
  try {
    const code = `const rf = await import(${JSON.stringify(RF)}); const { findBrowser } = await import(${JSON.stringify(path.join(ROOT, 'scripts/freshness/lib/render.mjs'))});
await rf.fetchPage({ stateDir: ${JSON.stringify(fx.state)}, fact: ${JSON.stringify(fx.facts[0])}, url: ${JSON.stringify(`${srv.base}/hang`)}, sites: new Map(), finalUrls: [], hostDelayMs: 20, fetcherOpts: { allowLoopback: true, retryDelayMs: 1, timeoutMs: 3000 }, home: ${JSON.stringify(fx.dir)}, env: {}, render: true, browser: findBrowser(), renderOpts: { quietMs: 60000 } });`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'ignore' });
    for (let i = 0; i < 100 && !srv.hits.some((h) => h.url.startsWith('/poll')); i++) await new Promise((r) => setTimeout(r, 100));
    child.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 1000));
    const n = srv.hits.length;
    await new Promise((r) => setTimeout(r, 4000));
    assert.equal(srv.hits.length, n, 'no request after the reader died');
    const ps = spawnSync('ps', ['-axo', 'command'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.includes(path.join(fx.state, 'reader-fetch', 'render-profiles')));
    assert.deepEqual(ps, [], 'no browser left running');
  } finally { await srv.close(); }
});

test('review: a page or ledger row written into the state by hand is not a page (signed by fetch-page with a key outside the state)', async () => {
  const { srv, fx } = await siteFixture({ '/specials': page('Hydrafacial Signature $219') }, { pages: { '/prices': page('Our services') } });
  try {
    const res = await fp(fx, 0, `${srv.base}/specials`);
    assert.match(res.version.sig, /^[0-9a-f]{64}$/);
    const ok = one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/specials` }]));
    assert.ok(ok.ok, ok.why);
    // a made-up page: its bytes saved under their own hash, and a ledger row naming it
    const fake = Buffer.from(page('Hydrafacial Signature $99'));
    const h = sha256(fake);
    const d = path.join(fx.state, 'snapshots', h.slice(0, 2));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${h}.raw.gz`), zlib.gzipSync(fake));
    fs.writeFileSync(path.join(d, `${h}.txt.gz`), zlib.gzipSync(Buffer.from(htmlToText(fake.toString()))));
    const db = new DatabaseSync(path.join(fx.state, 'reader-fetch', 'hosts', '127.0.0.1', 'ledger.sqlite'));
    const at = Date.now();
    for (const [u, sig] of [[`${srv.base}/never-fetched`, null], [`${srv.base}/forged`, res.version.sig]]) {
      db.prepare("INSERT INTO pages (url, at, day, final_url, class, status, hash, content_type, rendered, sig) VALUES (?, ?, ?, ?, 'ok', 200, ?, 'text/html', 0, ?)").run(u, at, rf.utcDay(at), u, h, sig);
    }
    db.close();
    for (const u of [`${srv.base}/never-fetched`, `${srv.base}/forged`]) {
      const r = one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $99', low: 99, sourceUrl: u }]));
      assert.match(r.why, /^no-saved-page: .*fetch-page did not sign it/, u);
      assert.equal(showPage(fx.run, fx.state, u), null, u);
    }
    // a key that is not the one that signed: no page at all
    const keep = process.env.VS_READER_KEY_FILE;
    process.env.VS_READER_KEY_FILE = path.join(tmp(), 'other.key');
    fs.writeFileSync(process.env.VS_READER_KEY_FILE, Buffer.alloc(32, 7));
    try {
      assert.match(one(check(fx, [{ factId: fx.facts[0].id, outcome: 'changed', quote: 'Hydrafacial Signature $219', low: 219, sourceUrl: `${srv.base}/specials` }])).why, /^no-saved-page/);
    } finally { process.env.VS_READER_KEY_FILE = keep; }
  } finally { await srv.close(); }
});

test('review: the live-state guard knows the live folder by device and inode: another spelling, a link, or a copy whose snapshots/ links into it', () => {
  const home = tmp();
  const live = path.join(home, '.vitalityscout');
  fs.mkdirSync(path.join(live, 'snapshots'), { recursive: true });
  const guard = (p) => { try { rf.guardLiveState(p, { home, env: {} }); return null; } catch (e) { return e.message; } };
  assert.match(guard(live), /is the live verifier state/);
  assert.match(guard(path.join(live, 'runs')), /is the live verifier state/);
  const alias = path.join(tmp(), 'alias');
  fs.symlinkSync(live, alias);
  assert.match(guard(alias), /is the live verifier state/);
  const upper = path.join(home, '.VITALITYSCOUT');
  if (fs.existsSync(upper)) assert.match(guard(upper), /is the live verifier state/, 'a case-insensitive disk: another case is the same folder');
  const copy = tmp();
  fs.symlinkSync(path.join(live, 'snapshots'), path.join(copy, 'snapshots'));
  assert.match(guard(copy), /its snapshots\/ is in it/);
  assert.equal(guard(tmp()), null);
});

test('review: a large challenge or block page served with 200 blocks the host and is not saved', async () => {
  for (const title of ['Just a moment...', 'Access Denied', 'Please Wait... | Cloudflare']) {
    const big = `<html><head><title>${title}</title></head><body>${filler.repeat(60)}</body></html>`;
    const { srv, fx } = await siteFixture({ '/a': big, '/b': page('b') });
    try {
      const res = await fp(fx, 0, `${srv.base}/a`);
      assert.equal(res.version, null, title);
      assert.match(res.message, /^BLOCKED: .* answered with a challenge or block page/, title);
      assert.match(await refusal(fp(fx, 0, `${srv.base}/b`)), /^blocked: /, title);
      assert.equal(srv.hits.filter((h) => h.url === '/b').length, 0);
    } finally { await srv.close(); }
  }
});

test('review: a page cut at the size limit says so in fetch-page, show-page and the ledger', async () => {
  const huge = `<html><body><p>Hydrafacial Signature $219</p>${'<p>More words about the clinic and its care, line after line.</p>'.repeat(120000)}<p>TAIL $999</p></body></html>`;
  const { srv, fx } = await siteFixture({ '/big': huge }, { pages: { '/prices': page('Our services') } });
  try {
    const res = await fp(fx, 0, `${srv.base}/big`);
    assert.equal(res.version.truncated, true);
    const text = fetchPageText(res, fx.facts[0]);
    assert.match(text, /\| CUT at the size limit/);
    assert.match(text, /Truncated: yes, the page was cut at the size limit when it was fetched/);
    assert.doesNotMatch(text, /Truncated: no, the whole page/);
    assert.match(showPage(fx.run, fx.state, `${srv.base}/big`), /Truncated: yes, the page was cut at the size limit/);
  } finally { await srv.close(); }
});

test('review: a ledger left with a hot journal by a killed call is still read (check-readings, show-page, the verifier\'s pruning)', async () => {
  const { srv, fx } = await siteFixture({ '/a': page('Hydrafacial Signature $219') });
  try {
    await fp(fx, 0, `${srv.base}/a`);
    const file = path.join(fx.state, 'reader-fetch', 'hosts', '127.0.0.1', 'ledger.sqlite');
    // a writer killed in the middle of a write (journal_mode DELETE leaves a hot journal)
    spawnSync(process.execPath, ['--input-type=module', '-e', `import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(${JSON.stringify(file)}); db.exec('PRAGMA journal_mode = DELETE; PRAGMA cache_size = 1; BEGIN IMMEDIATE'); for (let i = 0; i < 400; i++) db.prepare('INSERT INTO requests (at, day, url) VALUES (?, ?, ?)').run(i, 'x', 'y'.repeat(2000)); process.kill(process.pid, 'SIGKILL');`]);
    assert.ok(fs.existsSync(`${file}-journal`), 'a hot journal');
    assert.equal(rf.readerHashes(fx.state).size, 1);
    assert.equal(rf.readerVersions(fx.state, `${srv.base}/a`).length, 1);
  } finally { await srv.close(); }
});

test('review: an address with a user name or password is never asked or written; links and sitemap entries with them, or with control characters, are not offered', async () => {
  const xml = (body) => (q, s) => { s.writeHead(200, { 'content-type': 'application/xml' }); s.end(`<?xml version="1.0"?>${body}`); };
  const { srv, fx } = await siteFixture({});
  const b = srv.base;
  Object.assign(srv.routes, {
    '/sitemap.xml': xml(`<urlset><url><loc>${b}/hydrafacial&#10;S2:${b}/fake-entry</loc></url><url><loc>${b.replace('://', '://user:pw@')}/hydrafacial-creds</loc></url><url><loc>${b}/hydrafacial-ok</loc></url></urlset>`),
    '/links': page(`<a href="${b.replace('://', '://user:secret@')}/creds">creds</a> <a href="/menu">Menu</a>`),
  });
  try {
    assert.match(await refusal(fp(fx, 0, `${b.replace('://', '://user:secret@')}/creds`)), /user name or password is never asked/);
    assert.equal(srv.hits.length, 0);
    const res = await fp(fx, 0, `${b}/links`);
    assert.deepEqual(res.links.map((l) => l.url), [`${b}/menu`]);
    const sm = await ls(fx, 0);
    assert.deepEqual(sm.urls, [`${b}/hydrafacial-ok`]);
    const db = new DatabaseSync(path.join(fx.state, 'reader-fetch', 'hosts', '127.0.0.1', 'ledger.sqlite'), { readOnly: true });
    try { assert.equal(db.prepare("SELECT COUNT(*) AS n FROM requests WHERE url LIKE '%secret%' OR url LIKE '%user:%'").get().n, 0); } finally { db.close(); }
  } finally { await srv.close(); }
});
