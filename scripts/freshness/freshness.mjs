#!/usr/bin/env node
// VitalityScout data-freshness verifier. See scripts/freshness/README.md.
//
//   node scripts/freshness/freshness.mjs export [--out FILE]
//   node scripts/freshness/freshness.mjs due
//   node scripts/freshness/freshness.mjs run [--due] [--offline] [--limit N] [--kinds a,b] [--host H]
//
// No model, no browser, no API key. Fetched pages are stored, never executed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportAll } from './lib/export.mjs';
import { Fetcher, SnapshotCache, READABLE, textFromRaw } from './lib/fetcher.mjs';
import { preparePage, priceFingerprint, priceLines } from './lib/text.mjs';
import { verdictFor, settlePage } from './lib/verify.mjs';
import { isDue, tierOf, PRICE_KINDS } from './lib/due.mjs';
import { openState, statePath, stateDir, getSource, allSources, allFacts, saveSource, saveFact, logAttempts } from './lib/state.mjs';
import { buildReport, digest } from './lib/report.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) o[k] = true; else { o[k] = next; i++; }
    } else o._.push(a);
  }
  return o;
}

function ledgerDirs(o) {
  const v = o.ledgers || process.env.VS_FRESHNESS_LEDGERS || '';
  return [path.join(ROOT, 'docs/guide-ledgers'), ...String(v).split(':').filter(Boolean)];
}

function loadFacts(o) {
  let facts = exportAll(ROOT, { ledgerDirs: ledgerDirs(o) });
  if (o.kinds) { const ks = new Set(String(o.kinds).split(',')); facts = facts.filter((f) => ks.has(f.kind)); }
  if (o.host) facts = facts.filter((f) => new URL(f.url).hostname === o.host);
  return facts;
}

function writeJsonl(file, rows) {
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
}

function groupByUrl(facts) {
  const m = new Map();
  for (const f of facts) { if (!m.has(f.url)) m.set(f.url, []); m.get(f.url).push(f); }
  return m;
}

function dueInfo(db, byUrl, now) {
  const factRows = new Map();
  for (const r of allFacts(db)) {
    const cur = factRows.get(r.url) || { recentMissing: null };
    if (r.first_seen_missing) cur.recentMissing = Math.max(cur.recentMissing || 0, r.first_seen_missing);
    factRows.set(r.url, cur);
  }
  const srcRows = new Map(allSources(db).map((s) => [s.url, s]));
  const out = [];
  for (const [url, facts] of byUrl) {
    const s = srcRows.get(url) || {};
    const src = { lastFetch: s.last_fetch, lastStatus: s.last_status, consecutiveFailures: s.consecutive_failures, lastChanged: s.last_changed };
    const fs_ = { priceFacts: facts.filter((f) => PRICE_KINDS.has(f.kind)).length, recentMissing: factRows.get(url)?.recentMissing ?? null };
    out.push({ url, tier: tierOf(src, fs_, now), due: isDue(src, fs_, now) });
  }
  return out;
}

function cmdExport(o) {
  const facts = loadFacts(o);
  const out = o.out || path.join(stateDir(), 'facts.jsonl');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  writeJsonl(out, facts);
  const by = {};
  for (const f of facts) by[f.kind] = (by[f.kind] || 0) + 1;
  console.log(`${facts.length} facts, ${new Set(facts.map((f) => f.url)).size} addresses -> ${out}`);
  console.log(by);
}

function cmdDue(o) {
  const db = openState();
  const info = dueInfo(db, groupByUrl(loadFacts(o)), Date.now());
  const t = {};
  for (const i of info) { t[i.tier] ??= { total: 0, due: 0 }; t[i.tier].total++; if (i.due) t[i.tier].due++; }
  console.log(`state: ${statePath()}`);
  console.log(t);
  console.log(`due now: ${info.filter((i) => i.due).length} of ${info.length}`);
}

async function cmdRun(o) {
  const started = Date.now();
  const runId = new Date(started).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const db = openState();
  const facts = loadFacts(o);
  const byUrl = groupByUrl(facts);
  let urls = [...byUrl.keys()];
  if (o.due) { const due = new Set(dueInfo(db, byUrl, started).filter((i) => i.due).map((i) => i.url)); urls = urls.filter((u) => due.has(u)); }
  if (o.limit) urls = urls.slice(0, Number(o.limit));
  const runDir = path.join(stateDir(), 'runs', runId);
  fs.mkdirSync(runDir, { recursive: true });
  writeJsonl(path.join(runDir, 'facts.jsonl'), urls.flatMap((u) => byUrl.get(u)));
  db.prepare('INSERT INTO runs (id, started, mode) VALUES (?,?,?)').run(runId, started, o.offline ? 'offline' : o.due ? 'due' : 'full');

  const cache = new SnapshotCache(process.env.VS_FRESHNESS_CACHE || path.join(stateDir(), 'snapshots'));
  let done = 0;
  const fetcher = new Fetcher({
    cache,
    concurrency: Number(o.concurrency || 8),
    hostDelayMs: Number(o['host-delay'] || 2000),
    timeoutMs: Number(o.timeout || 20000),
  });
  console.log(`run ${runId}: ${urls.length} addresses, ${urls.reduce((n, u) => n + byUrl.get(u).length, 0)} facts; state ${statePath()}`);

  const checked = [];
  const sources = [];
  const changeQueue = [];
  const attemptsOut = fs.createWriteStream(path.join(runDir, 'attempts.jsonl'));
  const verdictsOut = fs.createWriteStream(path.join(runDir, 'verdicts.jsonl'));
  const priceFp = { pages: 0, changed: 0 };

  await Promise.all(urls.map(async (url) => {
    const host = new URL(url).hostname;
    const prior = getSource(db, url) || {};
    // --offline: re-verify from the stored snapshot; no request, no change to the source row
    const { result, attempts } = o.offline
      ? { result: { url, class: prior.last_status || 'not-fetched', status: prior.http_status, finalUrl: prior.final_url, hash: prior.content_hash, detail: prior.http_status ? `http ${prior.http_status}` : 'robots or challenge' }, attempts: [] }
      : await fetcher.fetch(url, { etag: prior.etag, lastModified: prior.last_modified, contentHash: prior.content_hash });
    const now = Date.now();
    logAttempts(db, runId, attempts, now);
    for (const a of attempts) attemptsOut.write(JSON.stringify({ ...a, ts: new Date(now).toISOString() }) + '\n');
    const fl = byUrl.get(url);
    let page = null;
    let text = null;
    if (READABLE.has(result.class) && result.hash) {
      // offline: rebuild the text from the stored bytes, so text-extraction fixes apply
      const raw = o.offline ? cache.raw(result.hash) : null;
      if (raw) { text = textFromRaw(raw); cache.put(result.hash, raw, text); } else text = cache.text(result.hash);
      if (text != null) page = preparePage(text);
    }
    let fp = null;
    if (page && fl.some((f) => PRICE_KINDS.has(f.kind))) {
      fp = priceFingerprint(text);
      priceFp.pages++;
      if (prior.price_fp_hash && fp.hash !== prior.price_fp_hash && !o.offline) priceFp.changed++;
    }
    if (!o.offline) saveSource(db, url, host, result, fp, now);
    sources.push({ url, host, result, factCount: fl.length });
    const items = settlePage(fl.map((fact) => ({ fact, v: verdictFor(fact, result, page) })), page);
    for (const { fact, v } of items) {
      saveFact(db, fact, v, now);
      checked.push({ fact, v });
      verdictsOut.write(JSON.stringify({ id: fact.id, kind: fact.kind, entity: fact.entity, url, class: result.class, ...v }) + '\n');
      const gone = !LINKISH(fact) && ['not-found', 'dns-failure'].includes(result.class);
      const q = gone ? ['page-gone', 'high']
        : v.verdict === 'price-changed' || v.verdict === 'page-moved' ? [v.verdict, 'high']
        : v.verdict === 'number-gone' ? [v.verdict, 'medium']
        : v.verdict === 'number-present' || v.verdict === 'words-gone' ? [v.verdict, 'low']
        : v.reason === 'prices-not-in-html' || (v.reason === 'needs-browser' && !LINKISH(fact)) ? [v.reason, 'browser']
        : null;
      if (q) {
        changeQueue.push({
          factId: fact.id, kind: fact.kind, entity: fact.entity, publishedIn: fact.publishedIn,
          reason: q[0], priority: q[1], url, finalUrl: result.finalUrl || url, snapshot: result.hash || null,
          old: fact.row || { value: fact.value, words: fact.words, claim: fact.claim, readOn: fact.readOn },
          nowReads: v.nowReads || null,
          priceLinesNow: text ? priceLines(text) : [],
        });
      }
    }
    if (++done % 100 === 0 || done === urls.length) console.log(`  ${done}/${urls.length} (${Math.round((Date.now() - started) / 1000)}s)`);
  }));
  attemptsOut.end();
  verdictsOut.end();

  const finished = Date.now();
  const report = buildReport({ runId, mode: o.offline ? 'offline' : o.due ? 'due' : 'full', started, finished, checked, sources, stateFacts: allFacts(db), changeQueue, priceFp });
  writeJsonl(path.join(runDir, 'change-queue.jsonl'), changeQueue);
  fs.writeFileSync(path.join(runDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const md = digest(report);
  fs.writeFileSync(path.join(runDir, 'digest.md'), md);
  fs.writeFileSync(path.join(stateDir(), 'latest-run.txt'), runDir + '\n');
  db.prepare('UPDATE runs SET finished = ?, counts_json = ? WHERE id = ?').run(finished, JSON.stringify({ sources: report.sources.byClass, facts: report.facts.byKind }), runId);
  console.log('\n' + md);
  console.log(`report: ${runDir}`);
}

const LINKISH = (f) => f.kind === 'dossier-source' || f.kind === 'guide-link';

const o = args(process.argv.slice(2));
const cmd = o._[0];
if (cmd === 'export') cmdExport(o);
else if (cmd === 'due') cmdDue(o);
else if (cmd === 'run') await cmdRun(o);
else {
  console.log('usage: freshness.mjs export [--out FILE] | due | run [--due] [--offline] [--limit N] [--kinds k1,k2] [--host H] [--concurrency 8] [--host-delay 2000] [--timeout 20000] [--ledgers DIR[:DIR]]');
  process.exit(cmd ? 1 : 0);
}
