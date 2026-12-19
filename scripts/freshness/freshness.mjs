#!/usr/bin/env node
// VitalityScout data-freshness verifier. See scripts/freshness/README.md.
//
//   node scripts/freshness/freshness.mjs export [--out FILE] [--ledgers DIR[:DIR]]
//   node scripts/freshness/freshness.mjs due
//   node scripts/freshness/freshness.mjs provider-pages [--offline] [--out FILE] [--concurrency 8] [--host-delay 2000] [--timeout 20000] [--retry-delay 3000]
//   node scripts/freshness/freshness.mjs run [--due] [--offline] [--limit N] [--kinds a,b] [--host H] [--ledgers DIR[:DIR]]
//     [--concurrency 8] [--host-delay 2000] [--timeout 20000] [--retry-delay 3000]
//
// Exit codes: 0 the run completed and its report can be trusted (export, due: done);
// 1 unknown command or an unexpected error (a crashed run changes nothing: its state
// changes are one transaction); 2 the export failed (a store yielded no rows, a required
// field is missing, a kind fell below its floor, or a ledger directory is missing);
// 3 the network was unreachable (canaries failed before the run, or network-class failures
// took over during it): the run is recorded as failed and no verdict changed;
// 4 another run holds the lock.
//
// No model, no browser, no API key. Fetched pages are stored, never executed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportAll, ExportError, guideRoleOnly, providerListings, providerSkipped, loadProviderPages, canonicalUrl, PROVIDER_KINDS, PROVIDER_PAGES_FILE } from './lib/export.mjs';
import { Fetcher, SnapshotCache, READABLE, textFromRaw, decodeBody, checkCanaries, NetWatch } from './lib/fetcher.mjs';
import { preparePage, priceFingerprint, priceLines, sha256 } from './lib/text.mjs';
import { verdictFor, settlePage, candidateCheck, combineCandidates, goneConfirmed, pageKey, MULTI_SOURCE_KINDS, LINK_KINDS } from './lib/verify.mjs';
import { pickPricingPages, mergeProviderPages } from './lib/provider-pages.mjs';
import { isDue, tierOf, PRICE_KINDS, fetchUrls, groupForFetch, recentMissingByUrl, neverCheckedUrls } from './lib/due.mjs';
import { readerHashes } from './lib/reader-fetch.mjs';
import { openState, statePath, stateDir, getSource, allSources, allFacts, saveSource, saveFact, factMemory, logAttempts, retireFacts, acquireLock, LockHeld, nextFailingSince } from './lib/state.mjs';
import { buildReport, digest, newPriceFpTally, comparePriceFingerprint, tallyPriceFp } from './lib/report.mjs';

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

/** Ledger directories: only those passed with --ledgers. */
function ledgerDirs(o) {
  if (o.ledgers === true) throw new ExportError('--ledgers needs a directory');
  return String(o.ledgers || '').split(':').filter(Boolean).map((d) => path.resolve(d));
}

/** Addresses a fact is checked against: its candidate pages (all roles), or its one address. */
const factUrls = (f) => (MULTI_SOURCE_KINDS.has(f.kind) ? f.sources.map((s) => s.url) : [f.url]);

/** { all, facts }: every exported fact, and those the options select. */
function loadFacts(o) {
  const all = exportAll(ROOT, { ledgerDirs: ledgerDirs(o) });
  let facts = all;
  if (o.kinds) { const ks = new Set(String(o.kinds).split(',')); facts = facts.filter((f) => ks.has(f.kind)); }
  if (o.host) facts = facts.filter((f) => factUrls(f).some((u) => new URL(u).hostname === o.host));
  return { all, facts };
}

function writeJsonl(file, rows) {
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
}

/** byUrl: address -> facts that make the run fetch it (groupForFetch: a guide number under
 *  each of its own pages, never under a guide-role page). skipIds: guide numbers checked only
 *  on guide-role pages, whose verdicts do not move a page to another tier. */
function dueInfo(db, byUrl, now, skipIds = new Set()) {
  const stateRows = allFacts(db);
  const missing = recentMissingByUrl(stateRows, skipIds);
  const neverChecked = neverCheckedUrls(byUrl, new Set(stateRows.map((r) => r.id)));
  const srcRows = new Map(allSources(db).map((s) => [s.url, s]));
  const out = [];
  for (const [url, facts] of byUrl) {
    const s = srcRows.get(url) || {};
    const src = { lastFetch: s.last_fetch, lastStatus: s.last_status, consecutiveFailures: s.consecutive_failures, lastChanged: s.last_changed, notBefore: s.not_before };
    const fs_ = { priceFacts: facts.filter((f) => PRICE_KINDS.has(f.kind)).length, recentMissing: missing.get(url) ?? null, neverChecked: neverChecked.has(url) };
    out.push({ url, tier: tierOf(src, fs_, now), due: isDue(src, fs_, now) });
  }
  return out;
}

function cmdExport(o) {
  const { facts } = loadFacts(o);
  const out = o.out || path.join(stateDir(), 'facts.jsonl');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  writeJsonl(out, facts);
  const by = {};
  for (const f of facts) by[f.kind] = (by[f.kind] || 0) + 1;
  console.log(`${facts.length} facts, ${new Set(facts.map((f) => f.url)).size} addresses -> ${out}`);
  console.log(by);
  const skipped = providerSkipped(providerListings(ROOT));
  if (skipped.length) console.log(`provider listings skipped (url not an http address): ${skipped.length} (${skipped.join(', ')})`);
}

function cmdDue(o) {
  const db = openState();
  const { facts } = loadFacts(o);
  const info = dueInfo(db, groupForFetch(facts), Date.now(), new Set(facts.filter(guideRoleOnly).map((f) => f.id)));
  const t = {};
  for (const i of info) { t[i.tier] ??= { total: 0, due: 0 }; t[i.tier].total++; if (i.due) t[i.tier].due++; }
  console.log(`state: ${statePath()}`);
  console.log(t);
  console.log(`due now: ${info.filter((i) => i.due).length} of ${info.length}`);
}

/** Addresses checked before a live run: if fewer than half answer, the machine is offline. */
const CANARIES = ['https://www.iana.org/', 'https://www.wikipedia.org/', 'https://www.cloudflare.com/'];
const canaryList = () => (process.env.VS_FRESHNESS_CANARIES ? process.env.VS_FRESHNESS_CANARIES.split(',').map((s) => s.trim()).filter(Boolean) : CANARIES);
/** Version of the extracted text. Bump it when htmlToText's output changes, so that a new
 *  extraction is not counted as every page changing. */
const TEXT_VERSION = 't4';
/** Snapshots no source points to any more, and no change queue of the last 30 days names,
 *  are deleted once they are this old. */
const PRUNE_AFTER_MS = 7 * 86400000;

class NetworkDown extends Error {}

/** The fetch result an address had at its last fetch (source row prior), as an offline run reads it. */
function storedResult(url, prior) {
  return { url, class: prior.last_status || 'not-fetched', status: prior.http_status, finalUrl: prior.final_url, hash: prior.content_hash, detail: prior.http_status ? `http ${prior.http_status}` : 'robots or challenge', failingSince: prior.failing_since ?? null, checkedAt: prior.last_fetch ?? null };
}

/** Text of a page read (null when it was not). rebuild: offline, or a page that did not change
 *  (304): rebuild the text from the stored bytes, decoded with the Content-Type they were
 *  served with, so text-extraction fixes apply to text cached by an older version. Bytes that
 *  cannot be decoded with certainty (served before the Content-Type was recorded) keep the
 *  text stored at fetch time. save: write the rebuilt text back to the cache. */
function pageText(cache, result, prior, rebuild, save) {
  if (!READABLE.has(result.class) || !result.hash) return null;
  const raw = rebuild ? cache.raw(result.hash) : null;
  const rebuilt = raw ? textFromRaw(raw, prior.content_type ?? null) : null;
  if (rebuilt != null) { if (save) cache.put(result.hash, raw, rebuilt); return rebuilt; }
  return cache.text(result.hash);
}

async function cmdRun(o) {
  const started = Date.now();
  const { all, facts } = loadFacts(o); // throws ExportError before anything is recorded
  const release = acquireLock(); // throws LockHeld when another run is going
  process.on('exit', release);
  try { await runLocked(o, started, all, facts); } finally { release(); }
}

/** A run id not used yet (two runs in the same second get -2, -3…). */
function freshRunId(db, started) {
  const base = new Date(started).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  let id = base;
  for (let n = 2; db.prepare('SELECT 1 FROM runs WHERE id = ?').get(id) || fs.existsSync(path.join(stateDir(), 'runs', id)); n++) id = `${base}-${n}`;
  return id;
}

/** Record a run that changed nothing: its row (status failed) and failed.json. */
function recordFailed(db, runId, runDir, started, mode, why) {
  const finished = Date.now();
  db.prepare('INSERT INTO runs (id, started, mode, status) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING').run(runId, started, mode, 'failed');
  db.prepare('UPDATE runs SET finished = ?, status = ?, counts_json = ? WHERE id = ?').run(finished, 'failed', JSON.stringify(why), runId);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'failed.json'), JSON.stringify({ runId, mode, status: 'failed', started: new Date(started).toISOString(), finished: new Date(finished).toISOString(), ...why }, null, 2) + '\n');
}

async function runLocked(o, started, all, facts) {
  const db = openState();
  // a run row still open belongs to a run that crashed: the lock was free to take
  db.prepare("UPDATE runs SET status = 'crashed' WHERE finished IS NULL AND (status IS NULL OR status = 'running')").run();
  const runId = freshRunId(db, started);
  const mode = o.offline ? 'offline' : o.due ? 'due' : 'full';
  const runDir = path.join(stateDir(), 'runs', runId);
  const timeoutMs = Number(o.timeout || 20000);

  // a run that cannot reach the network must not change any verdict
  let canaries = null;
  if (!o.offline) {
    canaries = await checkCanaries(canaryList(), timeoutMs);
    if (!canaries.ok) {
      recordFailed(db, runId, runDir, started, mode, { reason: 'canaries-unreachable', canaries: canaries.results });
      throw new NetworkDown(`run ${runId} not started: fewer than half of the canary addresses answered (${canaries.results.map((r) => `${r.url} ${r.ok ? r.status : r.error}`).join('; ')}). Nothing was changed.`);
    }
  }

  const byUrl = groupForFetch(facts);
  // guide numbers checked only on the guide's other links (role guide): those pages are fetched
  // as guide-link addresses, never for these numbers. A page of theirs not fetched in this run
  // is read from its last saved snapshot.
  const guideOnly = facts.filter(guideRoleOnly);
  const guideOnlyIds = new Set(guideOnly.map((f) => f.id));
  // the single-page facts of each page, its address variants together (decision L(a))
  const siblingsByPage = new Map();
  for (const [u, fl] of byUrl) {
    const k = pageKey(u);
    if (!siblingsByPage.has(k)) siblingsByPage.set(k, []);
    siblingsByPage.get(k).push(...fl.filter((f) => !MULTI_SOURCE_KINDS.has(f.kind)));
  }
  let urls = [...byUrl.keys()];
  if (o.due) {
    const due = new Set(dueInfo(db, byUrl, started, guideOnlyIds).filter((i) => i.due).map((i) => i.url));
    // a guide number due on one candidate page is checked against all of them (role guide aside)
    for (const u of [...due]) for (const f of byUrl.get(u)) if (MULTI_SOURCE_KINDS.has(f.kind)) for (const c of fetchUrls(f)) due.add(c);
    urls = urls.filter((u) => due.has(u));
  }
  if (o.host) urls = urls.filter((u) => new URL(u).hostname === o.host);
  if (o.limit) urls = urls.slice(0, Number(o.limit));
  // guide-role numbers: every one, except in a --host or --limit run (only those with a page in it)
  const inRun = new Set(urls);
  const guideRun = o.host || o.limit ? guideOnly.filter((f) => f.sources.some((s) => inRun.has(s.url))) : guideOnly;
  const guideByUrl = new Map();
  for (const f of guideRun) for (const s of f.sources) { if (!guideByUrl.has(s.url)) guideByUrl.set(s.url, []); guideByUrl.get(s.url).push(f); }
  const runFacts = [...new Set(urls.flatMap((u) => byUrl.get(u))), ...guideRun];
  fs.mkdirSync(runDir, { recursive: true });
  writeJsonl(path.join(runDir, 'facts.jsonl'), runFacts);
  db.prepare('INSERT INTO runs (id, started, mode, status) VALUES (?,?,?,?)').run(runId, started, mode, 'running');
  // every change to state below is one transaction: committed when the run completes,
  // rolled back when it is aborted (and discarded if the process dies)
  db.exec('BEGIN IMMEDIATE');
  // facts no longer exported (row removed, id changed) leave the oldest list and due selection
  const retired = o.kinds || o.host ? 0 : retireFacts(db, new Set(all.map((f) => f.id)), started);
  const ledgers = { checked: ledgerDirs(o).length > 0, dirs: ledgerDirs(o).map((d) => path.basename(d)), facts: all.filter((f) => f.kind === 'guide-ledger').length };

  const cache = new SnapshotCache(process.env.VS_FRESHNESS_CACHE || path.join(stateDir(), 'snapshots'));
  let done = 0;
  const fetcher = new Fetcher({
    cache,
    concurrency: Number(o.concurrency || 8),
    hostDelayMs: Number(o['host-delay'] || 2000),
    timeoutMs,
    retryDelayMs: Number(o['retry-delay'] || 3000),
  });
  const watch = new NetWatch();
  let abort = null;
  console.log(`run ${runId}: ${urls.length} addresses, ${runFacts.length} facts; state ${statePath()}`);

  const checked = [];
  const sources = [];
  const changeQueue = [];
  const attemptsOut = fs.createWriteStream(path.join(runDir, 'attempts.jsonl'));
  const verdictsOut = fs.createWriteStream(path.join(runDir, 'verdicts.jsonl'));
  const priceFp = newPriceFpTally();
  const candidateChecks = new Map(); // guide-number id -> [candidateCheck]

  await Promise.all(urls.map(async (url) => {
    if (abort) return;
    const host = new URL(url).hostname;
    const prior = getSource(db, url) || {};
    // --offline: re-verify from the stored snapshot; no request, no change to the source row
    let fetched;
    try {
      fetched = o.offline
        ? { result: storedResult(url, prior), attempts: [] }
        : await fetcher.fetch(url, { etag: prior.etag, lastModified: prior.last_modified, contentHash: prior.content_hash, lastStatus: prior.last_status });
    } catch (e) {
      if (e?.name === 'RunStopped') return;
      throw e;
    }
    const { result, attempts } = fetched;
    const now = Date.now();
    for (const a of attempts) attemptsOut.write(JSON.stringify({ ...a, ts: new Date(now).toISOString() }) + '\n');
    if (abort) return;
    if (!o.offline) {
      const why = watch.record(result, host);
      if (why) { abort = why; fetcher.stop(); return; }
      result.checkedAt = now;
      result.failingSince = nextFailingSince(prior, result.class, now);
    }
    logAttempts(db, runId, attempts, now);
    const fl = byUrl.get(url) || [];
    const text = pageText(cache, result, prior, o.offline || result.class === 'not-modified', true);
    const page = text != null ? preparePage(text) : null;
    let fp = null;
    const priceFacts = fl.filter((f) => PRICE_KINDS.has(f.kind)).length;
    if (page && priceFacts) {
      fp = priceFingerprint(text);
      priceFp.pages++;
      // against the page saved at the last read, fingerprinted again by this code: a stored
      // fingerprint may come from an older text extraction. Offline runs compare nothing.
      if (!o.offline) tallyPriceFp(priceFp, comparePriceFingerprint(prior, result, fp, cache), url, priceFacts);
    }
    if (!o.offline) saveSource(db, url, host, result, fp, now, { textHash: text != null ? `${TEXT_VERSION}:${sha256(text)}` : null });
    sources.push({ url, host, result, factCount: fl.length });
    for (const fact of fl.filter((f) => MULTI_SOURCE_KINDS.has(f.kind))) {
      if (!candidateChecks.has(fact.id)) candidateChecks.set(fact.id, []);
      candidateChecks.get(fact.id).push(candidateCheck(fact, fact.sources.find((s) => s.url === url), result, page));
    }
    for (const fact of guideByUrl.get(url) || []) {
      if (!candidateChecks.has(fact.id)) candidateChecks.set(fact.id, []);
      candidateChecks.get(fact.id).push(candidateCheck(fact, { url, role: 'guide' }, result, page));
    }
    const single = fl.filter((f) => !MULTI_SOURCE_KINDS.has(f.kind));
    // the other stored rows of this page, under any variant of its address: a quote word they
    // share does not name the item
    const siblings = siblingsByPage.get(pageKey(url)) || single;
    const items = settlePage(single.map((fact) => ({ fact, v: verdictFor(fact, result, page, { siblings }) })), page);
    for (const { fact, v } of items) {
      saveFact(db, fact, v, now);
      checked.push({ fact, v });
      verdictsOut.write(JSON.stringify({ id: fact.id, kind: fact.kind, entity: fact.entity, url, class: result.class, ...v }) + '\n');
      // a price page is gone only after 404/410/no such domain on two runs 20 hours apart
      const gone = !LINKISH(fact) && goneConfirmed(result);
      // changed-candidate is a line to read, never a price to apply; confirmed:item-line
      // asks for a real quote to replace an amount-only one (itemLine is that line)
      const q = gone ? ['page-gone', 'high']
        : v.verdict === 'changed-candidate' || v.verdict === 'page-moved' ? [v.verdict, 'high']
        : v.verdict === 'number-gone' || v.verdict === 'needs-reading' ? [v.verdict, 'medium']
        : v.verdict === 'number-present' && v.match === 'elsewhere' ? ['number-present:elsewhere', 'medium']
        : v.verdict === 'number-present' || v.verdict === 'words-gone' ? [v.verdict, 'low']
        : v.verdict === 'confirmed' && v.match === 'item-line' ? ['quote-upgrade', 'low']
        : v.reason === 'prices-not-in-html' || (v.reason === 'needs-browser' && !LINKISH(fact)) ? [v.reason, 'browser']
        : null;
      // provider listings never enter the change queue (it is the price-store rows' input)
      if (q && !PROVIDER_KINDS.has(fact.kind)) {
        changeQueue.push({
          factId: fact.id, kind: fact.kind, entity: fact.entity, publishedIn: fact.publishedIn,
          reason: q[0], priority: q[1], url, finalUrl: result.finalUrl || url, snapshot: result.hash || null,
          old: fact.row || { value: fact.value, words: fact.words, claim: fact.claim, readOn: fact.readOn },
          nowReads: v.nowReads || v.itemLine || null,
          candidate: v.candidate || null,
          priceLinesNow: text ? priceLines(text) : [],
        });
      }
    }
    if (++done % 100 === 0 || done === urls.length) console.log(`  ${done}/${urls.length} (${Math.round((Date.now() - started) / 1000)}s)`);
  }));
  attemptsOut.end();
  // a run too small for the window is judged as a whole; and the network is checked again
  // at the end, because it can go away after the canaries answered
  if (!abort && !o.offline) abort = watch.finish();
  if (!abort && !o.offline && watch.failed) {
    const again = await checkCanaries(canaryList(), timeoutMs);
    if (!again.ok) abort = `the canary addresses stopped answering during the run (${again.results.map((r) => `${r.url} ${r.ok ? r.status : r.error}`).join('; ')})`;
  }
  if (abort) {
    db.exec('ROLLBACK');
    verdictsOut.end();
    recordFailed(db, runId, runDir, started, mode, { reason: 'network-failures', detail: abort, addressesDone: watch.seen, networkFailures: watch.failed });
    throw new NetworkDown(`run ${runId} aborted: ${abort}. No verdict or source was changed; see ${path.join(runDir, 'failed.json')}.`);
  }
  // guide numbers: one verdict from all their candidate pages; a candidate not fetched in
  // this run counts as unread. Not queued: their dead links are reported as guide-link facts.
  const finishedAt = Date.now();
  // a guide-role page not fetched in this run: its last saved snapshot, as an offline run reads it
  const stored = new Map();
  const storedPage = (url) => {
    if (!stored.has(url)) {
      const prior = getSource(db, url);
      const result = prior ? storedResult(url, prior) : { url, class: 'not-fetched' };
      const text = prior ? pageText(cache, result, prior, true, false) : null;
      stored.set(url, { result, page: text != null ? preparePage(text) : null });
    }
    return stored.get(url);
  };
  for (const fact of runFacts.filter((f) => MULTI_SOURCE_KINDS.has(f.kind))) {
    const got = candidateChecks.get(fact.id) || [];
    const guideRole = guideOnlyIds.has(fact.id);
    const checks = fact.sources.map((s) => got.find((c) => c.url === s.url)
      || (s.role === 'guide' ? { ...candidateCheck(fact, s, storedPage(s.url).result, storedPage(s.url).page), stored: true } : null)
      || { url: s.url, role: s.role, read: false, found: false, reason: 'not-fetched' });
    const v = combineCandidates(fact, checks, factMemory(db, fact.id));
    saveFact(db, fact, v, finishedAt);
    checked.push({ fact, v });
    // guide-role numbers: only the pages that were read (a guide can link dozens), and a count of the rest
    const shown = guideRole ? { checks: checks.filter((c) => c.read), unreadPages: checks.filter((c) => !c.read).length } : { checks };
    verdictsOut.write(JSON.stringify({ id: fact.id, kind: fact.kind, entity: fact.entity, url: fact.url, ...v, ...shown }) + '\n');
  }
  verdictsOut.end();

  const finished = Date.now();
  const network = { canaries: canaries?.results ?? null, addressesFetched: watch.seen, networkClassFailures: watch.failed };
  const report = buildReport({ runId, mode, started, finished, checked, sources, stateFacts: allFacts(db), stateSources: allSources(db), changeQueue, priceFp, ledgers, retired, network });
  db.prepare('UPDATE runs SET finished = ?, status = ?, counts_json = ? WHERE id = ?').run(finished, 'done', JSON.stringify({ sources: report.sources.byClass, facts: report.facts.byKind }), runId);
  db.exec('COMMIT');
  writeJsonl(path.join(runDir, 'change-queue.jsonl'), changeQueue);
  if (!o.offline) report.snapshotsPruned = pruneSnapshots(db, cache, finished);
  fs.writeFileSync(path.join(runDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  const md = digest(report);
  fs.writeFileSync(path.join(runDir, 'digest.md'), md);
  fs.writeFileSync(path.join(stateDir(), 'latest-run.txt'), runDir + '\n');
  console.log('\n' + md);
  console.log(`report: ${runDir}`);
}

/** Delete snapshots that no source points to, no change queue of the last 30 days names and
 *  no reader page (fetch-page, listed in reader-fetch/hosts/) is, once they are a week old. */
function pruneSnapshots(db, cache, now) {
  const keep = new Set([...allSources(db).map((s) => s.content_hash).filter(Boolean), ...readerHashes(stateDir())]);
  const runsDir = path.join(stateDir(), 'runs');
  for (const id of fs.existsSync(runsDir) ? fs.readdirSync(runsDir) : []) {
    const q = path.join(runsDir, id, 'change-queue.jsonl');
    if (!fs.existsSync(q) || now - fs.statSync(q).mtimeMs > 30 * 86400000) continue;
    for (const line of fs.readFileSync(q, 'utf8').split('\n')) {
      if (!line) continue;
      try { const s = JSON.parse(line).snapshot; if (s) keep.add(s); } catch { /* skip */ }
    }
  }
  return cache.prune(keep, PRUNE_AFTER_MS, now);
}

const LINKISH = (f) => LINK_KINDS.has(f.kind);

/** Classes whose saved bytes are a page whose links can be read (a page that needs a browser
 *  for its text still carries the links of its HTML). */
const LINKS_READABLE = new Set([...READABLE, 'needs-browser']);

/**
 * provider-pages: the watchlist of pricing pages (scripts/freshness/provider-pages.json). For
 * each listing, the saved page of its url (fetched through the run's fetcher when the state has
 * none: same robots rules, host delay, canaries, lock and exit codes; the fetch is recorded in
 * the state like a run's), its links to its own site that name prices, at most 3. Never run by
 * the scheduled job; the export only reads the file. --offline: saved pages only, no request.
 */
async function cmdProviderPages(o) {
  const listings = providerListings(ROOT).filter(({ listing }) => !providerSkipped([{ listing }]).length)
    .map(({ listing: p }) => ({ id: p.id, slug: p.slug, url: canonicalUrl(p.url) }));
  const release = acquireLock();
  process.on('exit', release);
  try { await providerPagesLocked(o, listings); } finally { release(); }
}

async function providerPagesLocked(o, listings) {
  const started = Date.now();
  const db = openState();
  const cache = new SnapshotCache(process.env.VS_FRESHNESS_CACHE || path.join(stateDir(), 'snapshots'));
  const runId = `provider-pages-${new Date(started).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
  const timeoutMs = Number(o.timeout || 20000);
  const pages = new Map(); // listing url -> { html, base } of its saved page
  const unread = new Map(); // listing url -> fetch class
  const savedPage = (url, s) => {
    const raw = s && LINKS_READABLE.has(s.class) && s.hash ? cache.raw(s.hash) : null;
    return raw ? { html: decodeBody(raw, s.contentType ?? ''), base: s.finalUrl || url } : null;
  };
  const toFetch = [];
  for (const url of new Set(listings.map((l) => l.url))) {
    const prior = getSource(db, url);
    const p = prior ? savedPage(url, { class: prior.last_status, hash: prior.content_hash, contentType: prior.content_type, finalUrl: prior.final_url }) : null;
    if (p) pages.set(url, p); else if (o.offline) unread.set(url, prior?.last_status || 'not-fetched'); else toFetch.push(url);
  }
  let requests = 0;
  const hosts = new Set();
  if (toFetch.length) {
    const canaries = await checkCanaries(canaryList(), timeoutMs);
    if (!canaries.ok) throw new NetworkDown(`provider-pages not started: fewer than half of the canary addresses answered (${canaries.results.map((r) => `${r.url} ${r.ok ? r.status : r.error}`).join('; ')}). Nothing was changed.`);
    const fetcher = new Fetcher({
      cache,
      concurrency: Number(o.concurrency || 8),
      hostDelayMs: Number(o['host-delay'] || 2000),
      timeoutMs,
      retryDelayMs: Number(o['retry-delay'] || 3000),
    });
    const watch = new NetWatch();
    let abort = null;
    let done = 0;
    console.log(`provider-pages: ${listings.length} listings, ${pages.size} pages saved, ${toFetch.length} to fetch; state ${statePath()}`);
    db.exec('BEGIN IMMEDIATE');
    await Promise.all(toFetch.map(async (url) => {
      if (abort) return;
      const host = new URL(url).hostname;
      const prior = getSource(db, url) || {};
      let fetched;
      try {
        fetched = await fetcher.fetch(url, { etag: prior.etag, lastModified: prior.last_modified, contentHash: prior.content_hash, lastStatus: prior.last_status });
      } catch (e) {
        if (e?.name === 'RunStopped') return;
        throw e;
      }
      const { result, attempts } = fetched;
      requests += attempts.length;
      for (const a of attempts) { try { hosts.add(new URL(a.url).hostname); } catch { /* bad url */ } }
      if (abort) return;
      const why = watch.record(result, host);
      if (why) { abort = why; fetcher.stop(); return; }
      const now = Date.now();
      result.checkedAt = now;
      result.failingSince = nextFailingSince(prior, result.class, now);
      logAttempts(db, runId, attempts, now);
      const text = READABLE.has(result.class) && result.hash ? cache.text(result.hash) : null;
      saveSource(db, url, host, result, null, now, { textHash: text != null ? `${TEXT_VERSION}:${sha256(text)}` : null });
      const p = savedPage(url, result);
      if (p) pages.set(url, p); else unread.set(url, result.class);
      if (++done % 50 === 0 || done === toFetch.length) console.log(`  ${done}/${toFetch.length} (${Math.round((Date.now() - started) / 1000)}s)`);
    }));
    if (!abort) abort = watch.finish();
    if (!abort && watch.failed) {
      const again = await checkCanaries(canaryList(), timeoutMs);
      if (!again.ok) abort = `the canary addresses stopped answering (${again.results.map((r) => `${r.url} ${r.ok ? r.status : r.error}`).join('; ')})`;
    }
    if (abort) {
      db.exec('ROLLBACK');
      throw new NetworkDown(`provider-pages aborted: ${abort}. No source was changed and ${PROVIDER_PAGES_FILE} was not written.`);
    }
    db.exec('COMMIT');
  }
  const found = new Map();
  for (const l of listings) {
    const p = pages.get(l.url);
    if (p?.html != null) found.set(l.slug, pickPricingPages(p.html, p.base, { siteUrl: l.url, exclude: [l.url, p.base] }));
  }
  const out = mergeProviderPages(listings, found, loadProviderPages(ROOT));
  const file = o.out ? path.resolve(o.out) : path.join(ROOT, PROVIDER_PAGES_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  const entries = Object.values(out);
  const unreadBy = {};
  for (const c of unread.values()) unreadBy[c] = (unreadBy[c] || 0) + 1;
  const fetchedNow = new Set(toFetch);
  const savedBefore = listings.filter((l) => found.has(l.slug) && !fetchedNow.has(l.url)).length;
  console.log(`${listings.length} listings: page read ${found.size} (${savedBefore} from a page saved before), not readable ${listings.length - found.size}; with a pricing page ${entries.filter((e) => e.pages.length).length}, pages ${entries.reduce((n, e) => n + e.pages.length, 0)}. Requests ${requests} on ${hosts.size} hosts.`);
  if (unread.size) console.log('not readable:', unreadBy);
  console.log(`-> ${file}`);
}

const o = args(process.argv.slice(2));
const cmd = o._[0];
try {
  if (cmd === 'export') cmdExport(o);
  else if (cmd === 'due') cmdDue(o);
  else if (cmd === 'provider-pages') await cmdProviderPages(o);
  else if (cmd === 'run') await cmdRun(o);
} catch (e) {
  const code = e instanceof ExportError ? 2 : e instanceof NetworkDown ? 3 : e instanceof LockHeld ? 4 : null;
  if (code == null) throw e;
  console.error(e.message);
  process.exit(code);
}
if (!['export', 'due', 'run', 'provider-pages'].includes(cmd)) {
  console.log('usage: freshness.mjs export [--out FILE] [--ledgers DIR[:DIR]] | due | provider-pages [--offline] [--out FILE] | run [--due] [--offline] [--limit N] [--kinds k1,k2] [--host H] [--concurrency 8] [--host-delay 2000] [--timeout 20000] [--retry-delay 3000] [--ledgers DIR[:DIR]]');
  process.exit(cmd ? 1 : 0);
}
