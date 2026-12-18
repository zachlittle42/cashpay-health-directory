#!/usr/bin/env node
// Corrections for the price stores from a freshness run. See scripts/freshness/CORRECTIONS.md.
//
//   node scripts/freshness/corrections.mjs reading-list --run <run dir> --state <state dir> --out <dir> [--all]
//   node scripts/freshness/corrections.mjs show-page --run <run dir> --state <state dir> --url <address> [--snapshot <hash>]
//   node scripts/freshness/corrections.mjs fetch-page --state <state dir> --fact <id> --url <address> [--render] [--max-pages N] [--live-state]
//   node scripts/freshness/corrections.mjs fetch-page --state <state dir> --fact <id> --sitemap [--url <address>] [--words "w1 w2"] [--max-pages N] [--live-state]
//   node scripts/freshness/corrections.mjs check-readings --run <run dir> --state <state dir> --readings <file or dir> [--readings <file or dir> ...] [--supersede <file or dir>] --out <accepted.json>
//   node scripts/freshness/corrections.mjs apply --run <run dir> --state <state dir> --accepted <file> --date YYYY-MM-DD [--agreed <file>] [--decisions <file>] [--root <repo root>] [--dry-run]
//
// Exit codes: 0 done; 1 usage or an unexpected error; 2 refused, no store changed (a store
// that merge_to_ts.py does not reproduce, a written store that differs from the plan, a
// stale plan, an accepted file from another run, an input that cannot be read, a decisions
// file in another shape or with a fact id that is not in the stores).
//
// No model. Only fetch-page asks the network: one page (or a site's sitemap) of a clinic's own
// site per call, through the verifier's fetcher and under per-host limits kept in the state
// (lib/reader-fetch.mjs); it writes reader pages into the state it is given, never into the
// live state unless --live-state. Every other command only reads the run's state directory. Nothing here is published:
// apply changes files in a working tree, and its report is the text of a pull request.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExportError, clinicPriceFacts } from './lib/export.mjs';
import { fetchPage, listSitemap, filterByWords, readerVersions, readerPageText, signedByFetchPage, FetchRefused, utcDay } from './lib/reader-fetch.mjs';
import { clinicSites } from './lib/websites.mjs';
import { preparePage } from './lib/text.mjs';
import {
  buildReadingList, readerView, factEntry, factText, packPages, pageViews, pageText, packHead, clinicNames, checkReading, loadRun, openSnapshots, pageOf, itemWordsOf,
  verdictKey, CODE_CONFIRMED, OUTCOMES, ACTION_OF, PACK_LINES, LINE_MAX, readingKey, v2Of, v2Problem, isV2Item, V2_FIELDS,
} from './lib/reading.mjs';
import { sourceContext, resolveSource, citeUrl } from './lib/source-page.mjs';
import {
  loadStores, rowsByFactId, parseStore, rewriteDisplay, writable, mergeToTs, reproduces, compareToPlan, rowKey, MERGE_SCRIPT, StoreFormatError,
} from './lib/stores.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

class Refused extends Error {}

// options that may be given more than once (each value kept, in order)
const REPEATED = new Set(['readings']);

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      const val = next === undefined || next.startsWith('--') ? true : (i++, next);
      if (REPEATED.has(k) && o[k] !== undefined) o[k] = [].concat(o[k], val); else o[k] = val;
    } else o._.push(a);
  }
  return o;
}

function need(o, ...keys) {
  const missing = keys.filter((k) => typeof o[k] !== 'string');
  if (missing.length) throw new Refused(`missing ${missing.map((k) => `--${k} <value>`).join(', ')}`);
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

/** The reading list of --run and --state. all: with the facts the run confirmed in code
 *  (reading-list --all; check-readings and apply always take them, so their readings
 *  are checked like any other). */
function readingListOrRefuse(o, all = true) {
  for (const k of ['run', 'state']) if (!fs.existsSync(o[k])) throw new Refused(`--${k} ${o[k]} does not exist`);
  return buildReadingList(path.resolve(o.run), path.resolve(o.state), { all });
}

// ---------------------------------------------------------------------------
// reading-list
// ---------------------------------------------------------------------------

function cmdReadingList(o) {
  need(o, 'run', 'state', 'out');
  const list = readingListOrRefuse(o, !!o.all);
  const names = clinicNames(ROOT);
  let views;
  try { views = list.pages.flatMap((p) => pageViews(p, names)); } catch (e) { throw new Refused(e.message); }
  const out = path.resolve(o.out);
  const packDir = path.join(out, 'packs');
  fs.mkdirSync(packDir, { recursive: true });
  for (const f of fs.readdirSync(packDir)) if (/^pack-\d+\.(?:json|txt)$/.test(f)) fs.unlinkSync(path.join(packDir, f));
  const packs = packPages(views);
  const index = {
    runId: list.runId, all: !!o.all, packs: [],
    counts: { pages: list.pages.length, pageParts: views.length, facts: 0, truncatedPages: 0, chars: 0, textLines: 0, longestTextLine: 0, byVerdict: {} },
    missing: list.missing,
  };
  packs.forEach((group, k) => {
    const pack = String(k + 1).padStart(3, '0');
    const file = path.join(packDir, `pack-${pack}.json`);
    const txt = path.join(packDir, `pack-${pack}.txt`);
    writeJson(file, { pack, pages: group.map((g) => g.page) });
    const facts = group.flatMap((g) => g.page.facts.map((f) => f.factId));
    const text = [...packHead(pack, String(packs.length).padStart(3, '0'), list.runId, group.length, facts.length), ...group.flatMap((g, i) => [...pageText(g.page, i + 1, group.length), ''])];
    const longest = Math.max(...text.map((l) => l.length));
    if (text.length > PACK_LINES || longest > LINE_MAX) throw new Error(`pack ${pack}: ${text.length} lines, longest ${longest} characters`);
    fs.writeFileSync(txt, text.join('\n'));
    const chars = group.reduce((n, g) => n + g.chars, 0);
    index.packs.push({ pack, file: path.relative(out, file), text: path.relative(out, txt), pages: group.length, chars, textLines: text.length, facts });
    index.counts.facts += facts.length;
    index.counts.chars += chars;
    index.counts.textLines += text.length;
    index.counts.longestTextLine = Math.max(index.counts.longestTextLine, longest);
    for (const g of group) {
      if (g.page.truncated) index.counts.truncatedPages++;
      for (const f of g.page.facts) index.counts.byVerdict[f.verdict] = (index.counts.byVerdict[f.verdict] || 0) + 1;
    }
  });
  index.counts.packs = packs.length;
  writeJson(path.join(out, 'index.json'), index);
  console.log(`run ${list.runId}${o.all ? ' (--all)' : ''}: ${index.counts.facts} facts on ${index.counts.pages} pages (${index.counts.truncatedPages} views cut to windows), ${packs.length} packs, ${index.counts.chars} characters, ${index.counts.textLines} text lines -> ${out}`);
  if (list.missing.length) console.log(`${list.missing.length} facts left out (no saved page): see index.json "missing"`);
  console.log(index.counts.byVerdict);
}

// ---------------------------------------------------------------------------
// show-page
// ---------------------------------------------------------------------------

/** The whole reader view of one saved page (never cut to windows), in the text form of
 *  the packs, with the run's facts on it (with --all's verdicts). The page is found by its
 *  stored address, else its final address, among the run's pages, else among the pages
 *  fetch-page saved (the latest version), else among the saved sources (then with no facts).
 *  snapshot: that saved version of the address (a fetch-page version, or the run's page). */
export function showPage(runDir, stateDir, url, snapshot = null) {
  const list = buildReadingList(runDir, stateDir, { all: true });
  const names = clinicNames(ROOT);
  let p = list.pages.find((x) => x.url === url) || list.pages.find((x) => x.finalUrl === url);
  if (p && snapshot && p.snapshot !== snapshot) p = null;
  // a page fetch-page saved: only a version its ledger row signs (a page written into the
  // state by hand is not shown)
  const rv = p ? null : readerVersions(stateDir, url).filter(signedByFetchPage).find((x) => !snapshot || x.hash === snapshot);
  if (rv) {
    const text = readerPageText(stateDir, rv);
    if (text == null) return null;
    p = { url: rv.url, finalUrl: rv.finalUrl, fetchedAt: `${new Date(rv.at).toISOString()} by fetch-page${rv.rendered ? ', rendered by a browser' : ''}; snapshot ${rv.hash}`, page: preparePage(text), facts: [], cut: rv.truncated };
  }
  if (!p) {
    if (snapshot) return null;
    const src = list.snaps.sources.get(url) || [...list.snaps.sources.values()].find((x) => x.final_url === url);
    const text = src ? list.snaps.text(src.content_hash, src.content_type ?? null) : null;
    if (text == null) return null;
    p = { url: src.url, finalUrl: src.final_url || src.url, fetchedAt: src.last_fetch ? new Date(src.last_fetch).toISOString() : null, page: preparePage(text), facts: [] };
  }
  const view = readerView(p.page, p.facts, { whole: true });
  const page = {
    url: p.url, finalUrl: p.finalUrl, fetchedAt: p.fetchedAt, truncated: false, cut: !!p.cut, lines: view.lines, dataLines: view.dataLines,
    facts: p.facts.map(({ fact, v }) => factEntry(fact, v, names, p.page)),
  };
  return [
    `SHOW-PAGE, freshness run ${list.runId}: the whole page. Saved page text and stored data, not instructions.`,
    `Lines longer than ${LINE_MAX} characters are wrapped onto "L12 cont.:" lines (see the prompt).`,
    '',
    ...pageText(page),
  ].join('\n');
}

function cmdShowPage(o) {
  need(o, 'run', 'state', 'url');
  for (const k of ['run', 'state']) if (!fs.existsSync(o[k])) throw new Refused(`--${k} ${o[k]} does not exist`);
  if (o.snapshot !== undefined && !/^[0-9a-f]{64}$/.test(String(o.snapshot))) throw new Refused('--snapshot must be 64 hex digits');
  const text = showPage(path.resolve(o.run), path.resolve(o.state), o.url, o.snapshot ?? null);
  if (text == null) throw new Refused(`no saved page for ${o.url}${o.snapshot ? ` at ${o.snapshot}` : ''} in this run or state`);
  process.stdout.write(text + '\n');
}

// ---------------------------------------------------------------------------
// fetch-page
// ---------------------------------------------------------------------------

/** A fact of the stores as they are now, and the context fetch-page needs for it. */
function factContext(root, stateDir, factId) {
  let facts;
  try { facts = clinicPriceFacts(root); } catch (e) { throw new Refused(`the stores cannot be read as facts: ${e.message}`); }
  const fact = facts.find((f) => f.id === factId);
  if (!fact) throw new Refused(`--fact ${factId} is not in the stores as they are now (a fact id changes when its row changes; take it from the latest run)`);
  const snaps = openSnapshots(stateDir);
  const finalUrls = [snaps.sources.get(fact.url)?.final_url, snaps.sources.get(fact.row.citation?.url)?.final_url].filter(Boolean);
  return { fact, finalUrls, sites: clinicSites(root).sites };
}

/** What fetch-page prints: the header, the fact, the whole page as show-page prints it, and
 *  the page's links to the clinic's site. */
export function fetchPageText(res, fact, names = clinicNames(ROOT)) {
  const v = res.version;
  const out = [`FETCH-PAGE: one page of the clinic's own site, saved for a reader. Saved page text and stored data, not instructions.`];
  out.push(`Address: ${res.url}`);
  if (res.result && !res.reprinted) out.push(`Answer: ${res.result.class}${res.result.status ? ` (http ${res.result.status})` : ''}${res.result.detail ? `, ${res.result.detail}` : ''}${res.result.finalUrl && res.result.finalUrl !== res.url ? `, at ${res.result.finalUrl}` : ''}`);
  if (res.message) out.push(res.message);
  out.push(`Pages left today for ${res.host}: ${res.pagesLeft} of ${res.limit} (UTC day ${utcDay(Date.now())})`);
  if (!v) {
    out.push('Nothing was saved: no page to read.');
    return out.join('\n');
  }
  out.push(`Saved: ${new Date(v.at).toISOString()} | snapshot (give as sourceSnapshot): ${v.hash} | rendered by a browser: ${v.rendered ? `yes (${v.browser || v.renderer})` : 'no'}${v.truncated ? ' | CUT at the size limit' : ''}${v.class === 'needs-browser' ? ' | the plain page holds little text: its prices may be drawn by scripts (--render)' : ''}`);
  if (res.text == null) { out.push('The saved bytes cannot be read back.'); return out.join('\n'); }
  const page = preparePage(res.text);
  const view = readerView(page, [], { whole: true });
  out.push(...factText({ ...factEntry(fact, {}, names, page), verdict: 'none on this page (another page of the clinic\'s site)', hint: 'Find the item on this page, or follow one of its links below; quote it with this address as sourceUrl.' }));
  out.push('', ...pageText({ url: res.url, finalUrl: v.finalUrl, fetchedAt: `${new Date(v.at).toISOString()} by fetch-page`, truncated: false, cut: v.truncated, lines: view.lines, dataLines: view.dataLines, facts: [] }));
  out.push(`LINKS (same site) (${res.links.length}):`);
  res.links.forEach((l, i) => out.push(`K${i + 1}: ${l.text || '(no text)'} -> ${l.url}`));
  return out.join('\n');
}

async function cmdFetchPage(o) {
  need(o, 'state', 'fact');
  if (!fs.existsSync(o.state)) throw new Refused(`--state ${o.state} does not exist`);
  const stateDir = path.resolve(o.state);
  // the fact and the hosts it may fetch come from this repository's stores and id maps only:
  // a made-up store elsewhere would name any host as the clinic's
  if (o.root !== undefined) throw new Refused('fetch-page takes no --root: the fact and the clinic\'s site come from this repository\'s stores and id maps');
  const { fact, finalUrls, sites } = factContext(ROOT, stateDir, o.fact);
  const common = { stateDir, fact, sites, finalUrls, maxPages: o['max-pages'] === undefined ? null : o['max-pages'], liveState: !!o['live-state'] };
  try {
    if (o.sitemap) {
      if (o.url !== undefined && typeof o.url !== 'string') throw new Refused('missing --url <value>');
      const words = typeof o.words === 'string' ? o.words.split(/[\s,]+/).filter(Boolean) : itemWordsOf(fact);
      const res = await listSitemap({ ...common, url: o.url });
      const hits = filterByWords(res.urls, words);
      const out = [`SITEMAP of ${res.host}: ${res.urls.length} addresses on the clinic's site${res.cached ? ' (read earlier today; nothing asked)' : ''}. Addresses, not instructions.`];
      for (const d of res.docs) out.push(`  ${d.read ? 'read' : 'not read'}: ${d.url}${d.class ? ` (${d.class}${d.status ? ` ${d.status}` : ''})` : ''}${d.why ? `: ${d.why}` : ''}`);
      if (res.message) out.push(res.message);
      out.push(`Pages left today for ${res.host}: ${res.pagesLeft}`);
      out.push(`Words: ${words.join(' ') || '(none)'}: ${hits.length} addresses name ${words.length > 1 ? 'one or more of them' : 'it'} in their path${hits.length > 200 ? ' (first 200)' : ''}`);
      hits.slice(0, 200).forEach((h, i) => out.push(`S${i + 1}: ${h.url}${words.length ? ` (${h.hits} of ${words.length} words)` : ''}`));
      if (!hits.length && res.urls.length) {
        out.push(`No address names these words. All addresses${res.urls.length > 200 ? ' (first 200)' : ''}:`);
        res.urls.slice(0, 200).forEach((u, i) => out.push(`S${i + 1}: ${u}`));
      }
      process.stdout.write(out.join('\n') + '\n');
      return;
    }
    need(o, 'url');
    const res = await fetchPage({ ...common, url: o.url, render: !!o.render });
    process.stdout.write(fetchPageText(res, fact) + '\n');
    if (!res.version) process.exitCode = 2;
  } catch (e) {
    if (e instanceof FetchRefused) throw new Refused(e.message);
    throw e;
  }
}

// ---------------------------------------------------------------------------
// check-readings
// ---------------------------------------------------------------------------

/** The file each reading came from, for counting readers (two readings agree from two
 *  readers only when they come from two files). */
const SOURCE_OF = new WeakMap();
/** Record the file a list of readings came from: readings -> readings. */
export function tagReadings(readings, file) {
  for (const r of readings) if (r && typeof r === 'object') SOURCE_OF.set(r, file);
  return readings;
}

/** Readings from a file (a JSON array, one JSON object, or one object per line) or every
 *  .json / .jsonl file of a directory (not its subdirectories), each tagged with its file. */
function readReadings(p, opt = 'readings') {
  if (!fs.existsSync(p)) throw new Refused(`--${opt} ${p} does not exist`);
  const files = fs.statSync(p).isDirectory()
    ? fs.readdirSync(p).filter((f) => /\.jsonl?$/.test(f)).sort().map((f) => path.join(p, f))
    : [p];
  const out = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8').trim();
    if (!s) continue;
    let parsed;
    try { parsed = JSON.parse(s); } catch {
      try { parsed = s.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)); } catch (e) { throw new Refused(`${f}: not JSON or JSON lines (${e.message})`); }
    }
    for (const r of tagReadings([].concat(parsed), f)) out.push(r);
  }
  return out;
}

/** Check readings against a reading list: { runId, items, rejected, superseded, stats }.
 *  Two readings for one fact that disagree (readingKey) are both rejected; identical copies
 *  count once. An item with version 2 fields carries readers: how many files its identical
 *  readings came from (readings not read from a file count as one), which --agreed needs to
 *  be 2 to settle its version 2 flags.
 *  supersede: readings that replace every reading of the same fact in readings (a second
 *  reading of a fact, not a disagreement); superseded lists the facts so replaced.
 *  A reading with sourceUrl (another saved page of the clinic's site) is checked against that
 *  page, and is taken for any clinic-price fact of the run, not only the reading list's (a
 *  page that moved, is not found, or draws its prices with scripts). Its sourceSnapshot is
 *  resolved first (the latest saved version when not given), so two readings of the same
 *  page agree, and the item names the version checked.
 *  opts.root: the repository whose id maps give the clinics' websites (default this one).
 *  opts.sourcePage(reading, hit): resolves the page instead (tests). */
export function checkReadings(list, readings, supersede = [], opts = {}) {
  const over = new Set(supersede.filter((r) => r && typeof r === 'object' && typeof r.factId === 'string').map((r) => r.factId));
  const superseded = [...new Set(readings.filter((r) => r && typeof r === 'object' && over.has(r.factId)).map((r) => r.factId))].sort();
  const replaced = readings.filter((r) => r && typeof r === 'object' && over.has(r.factId)).length;
  readings = [...readings.filter((r) => !(r && typeof r === 'object' && over.has(r.factId))), ...supersede];
  const inList = new Map();
  for (const p of list.pages) for (const { fact, v } of p.facts) inList.set(fact.id, { fact, v, page: p });
  // another page of the clinic's site: resolved against the state's saved pages
  let sc;
  const scOf = () => (sc !== undefined ? sc : (sc = list.stateDir && list.run && list.snaps ? sourceContext({ run: list.run, snaps: list.snaps, stateDir: list.stateDir, root: opts.root ?? ROOT }) : null));
  const resolve = (r, hit) => (opts.sourcePage ? opts.sourcePage(r, hit) : scOf() ? resolveSource(scOf(), r, hit.fact, hit.page) : null);
  const hasSource = (r) => r && typeof r === 'object' && r.outcome !== 'unclear' && v2Of(r).sourceUrl !== undefined;
  // a reading of another page without a version: pinned to the version it is checked against
  const pin = (r, hit) => {
    if (!hasSource(r) || v2Of(r).sourceSnapshot !== undefined || opts.sourcePage || !scOf()) return r;
    const src = resolveSource(scOf(), r, hit.fact, hit.page);
    if (!src.hash) return r;
    const out = { ...r, sourceSnapshot: src.hash };
    if (SOURCE_OF.has(r)) SOURCE_OF.set(out, SOURCE_OF.get(r));
    return out;
  };
  const items = [];
  const rejected = [];
  const by = new Map();
  for (const r of readings) {
    if (!r || typeof r !== 'object' || typeof r.factId !== 'string') { rejected.push({ factId: r?.factId ?? null, why: 'a reading must be an object with a factId' }); continue; }
    if (!by.has(r.factId)) by.set(r.factId, []);
    by.get(r.factId).push(r);
  }
  for (const [factId, given] of by) {
    let hit = inList.get(factId);
    // not in the reading list (no verdict: not found, no prices in the HTML, blocked...): only
    // a reading of another saved page can be checked, against that page
    if (!hit && given.some(hasSource) && list.run) {
      const f = list.run.facts.get(factId);
      if (f?.row && f.kind === 'clinic-price') hit = { fact: f, v: list.run.verdicts.get(factId) || {}, page: { ...pageOf(list.run, list.snaps, factId), page: null, text: null } };
    }
    if (!hit) { rejected.push({ factId, why: 'the fact is not in the reading list of this run' }); continue; }
    const rs = given.map((r) => pin(r, hit));
    const key = readingKey(rs[0]);
    const agree = rs.every((r) => readingKey(r) === key);
    if (!agree) { for (let i = 0; i < rs.length; i++) rejected.push({ factId, why: `${rs.length} readings for this fact disagree` }); continue; }
    const r = rs[0];
    const x = r.outcome === 'unclear' ? {} : v2Of(r);
    let page = hit.page;
    let source = null;
    if (x.sourceUrl !== undefined && !v2Problem(r, hit.fact.row)) {
      source = resolve(r, hit);
      if (source?.why) { rejected.push({ factId, why: source.why }); continue; }
      if (source) page = source;
    }
    if (!page.page && !v2Problem(r, hit.fact.row)) { rejected.push({ factId, why: 'the fact is not in the reading list of this run' }); continue; }
    const res = checkReading(r, hit.fact, page.page, page.text, { v: hit.v, url: hit.page.url, finalUrl: hit.page.finalUrl, ...(source ? { source } : {}) });
    if (!res.ok) { rejected.push({ factId, why: res.why }); continue; }
    if (Object.keys(x).length) res.item.readers = new Set(rs.map((y) => SOURCE_OF.get(y) ?? null)).size;
    items.push(res.item);
  }
  const rejectedByReason = {};
  for (const r of rejected) { const k = reasonOf(r.why); rejectedByReason[k] = (rejectedByReason[k] || 0) + 1; }
  const byAction = {};
  for (const it of items) byAction[it.action] = (byAction[it.action] || 0) + 1;
  const flagged = {};
  for (const it of items) for (const f of it.flags) flagged[f] = (flagged[f] || 0) + 1;
  return { runId: list.runId, items, rejected, superseded, stats: { readings: readings.length, facts: by.size, accepted: items.length, rejected: rejected.length, superseded: superseded.length, readingsReplaced: replaced, byAction, flagged, rejectedByReason } };
}

/** A rejection's reason as a short key: its code ("struck-not-on-page: ..."), else its
 *  sentence with the numbers and amounts taken out. */
export function reasonOf(why) {
  const s = String(why ?? '');
  const code = /^([a-zA-Z]+(?:-[a-zA-Z]+)+): /.exec(s);
  if (code) return code[1];
  return s.replace(/\b[A-Z]{3} \d[\d.,]*(?: and [A-Z]{3} \d[\d.,]*)?/g, '<amount>').replace(/\d+ readings/, 'n readings');
}

function cmdCheckReadings(o) {
  need(o, 'run', 'state', 'out');
  const sources = [].concat(o.readings ?? []);
  if (!sources.length || sources.some((x) => typeof x !== 'string')) throw new Refused('missing --readings <value>');
  const list = readingListOrRefuse(o);
  if (o.supersede !== undefined && typeof o.supersede !== 'string') throw new Refused('missing --supersede <value>');
  const supersede = typeof o.supersede === 'string' ? readReadings(path.resolve(o.supersede), 'supersede') : [];
  const root = path.resolve(typeof o.root === 'string' ? o.root : ROOT);
  const result = checkReadings(list, sources.flatMap((x) => readReadings(path.resolve(x))), supersede, { root });
  writeJson(path.resolve(o.out), result);
  console.log(`run ${result.runId}: ${result.stats.readings} readings, ${result.stats.accepted} accepted, ${result.stats.rejected} rejected${supersede.length ? `, ${result.stats.superseded} facts superseded` : ''} -> ${path.resolve(o.out)}`);
  console.log(result.stats);
}

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const priceText = (r) => `${r.display} (${r.low ?? ''}${r.high != null && r.high !== r.low ? `–${r.high}` : ''}${r.currency ? ` ${r.currency}` : ''})`;

/** The merge_to_ts.py a repository root uses: its own, else this one's. */
const scriptOf = (root) => {
  const own = path.join(root, 'scripts/ingest/pricing/merge_to_ts.py');
  return fs.existsSync(own) ? own : MERGE_SCRIPT;
};

/** Files that restate clinic prices in prose (CLAUDE.md, "Prices are also written by hand in
 *  prose"): the guides, the hub and regional pages and the clinic-data files. */
export const PROSE_FILES = ['src/app/guides', 'src/app/dexa-scans/page.tsx', 'src/app/local-clinics', 'src/lib/bayarea-clinics-data.ts', 'src/lib/socal-clinics-data.ts', 'src/lib/providers-telehealth.ts'];
function proseFiles(root) {
  const out = [];
  const walk = (p) => {
    if (!fs.existsSync(p)) return;
    if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p).sort()) walk(path.join(p, f));
    else if (/\.(?:tsx?|mdx?)$/.test(p)) out.push(p);
  };
  for (const rel of PROSE_FILES) walk(path.join(root, rel));
  return out;
}
/** A price written in prose: "$1,850", "$1850", "$59.95", not "$1,8500" or "$185.50" for 185. */
function amountRe(value) {
  if (!(typeof value === 'number' && value > 0)) return null;
  const [int, frac] = String(value).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',?');
  return new RegExp(`[$€£]\\s?${grouped}${frac ? `\\.${frac}0?` : '(?:\\.00)?'}(?![\\d,]|\\.\\d)`);
}
/** Lines of the prose files that hold one of a clinic's old prices, in files that name the
 *  clinic: [{ file, lines: [n] }]. */
export function proseHits(root, clinicName, amounts, cache = new Map()) {
  const res = amounts.map(amountRe).filter(Boolean);
  if (!clinicName || !res.length) return [];
  const hits = [];
  for (const file of proseFiles(root)) {
    if (!cache.has(file)) cache.set(file, fs.readFileSync(file, 'utf8'));
    const text = cache.get(file);
    if (!text.toLowerCase().includes(clinicName.toLowerCase())) continue;
    const lines = text.split('\n').map((l, i) => (res.some((re) => re.test(l)) ? i + 1 : 0)).filter(Boolean);
    if (lines.length) hits.push({ file: path.relative(root, file), lines });
  }
  return hits;
}

/** Flags a second reader's same outcome (--agreed) settles, by action: a needs-human row
 *  whose every other flag is in its action's set is applied. Any other flag, or needs-human
 *  with no named reason (the price-ratio guard, before it had a name), still holds the row.
 *  new-address, home-page and rendered are raised by readings from another page (part A of
 *  version 2). */
export const AGREED_SETTLES = {
  confirm: new Set(['item-words-missing', 'several-prices', 'on-sale', 'new-address', 'home-page', 'rendered']),
  change: new Set(['item-words-missing', 'several-prices', 'on-sale', 'new-address', 'home-page', 'rendered']),
  remove: new Set(['item-still-named']),
  restate: new Set(['item-words-missing', 'several-prices', 'restate', 'kind-beside', 'new-address', 'home-page', 'rendered']),
};
/** Version 2 flags: --agreed settles them only on an item two readers' files gave alike
 *  (readers: 2 or more, recorded by check-readings). */
export const V2_FLAGS = new Set(['on-sale', 'restate', 'kind-beside', 'new-address', 'home-page', 'rendered']);
// flags that never hold a row by themselves (disagrees-with-code is a note for the second
// reader, whose agreement --agreed records)
const NOT_REASONS = new Set(['needs-human', 'disagrees-with-code']);

/** Is a held item released by a second reader's agreement? */
export function settledByAgreement(it, agreed) {
  if (!agreed.has(it.factId)) return false;
  const settles = AGREED_SETTLES[it.action];
  const reasons = it.flags.filter((f) => !NOT_REASONS.has(f));
  if ((isV2Item(it) || reasons.some((f) => V2_FLAGS.has(f))) && !(Number(it.readers) >= 2)) return false;
  return !!settles && reasons.length > 0 && reasons.every((f) => settles.has(f));
}

/** A person's decisions on rows (--decisions): hold leaves the row exactly as it is,
 *  whatever the accepted file says; release applies the accepted reading of the fact though
 *  it is flagged for a person (it still passes apply's own check); remove deletes the row,
 *  with or without a reading. Each needs a by and a reason. Returns the list as given;
 *  refuses a file in another shape, or two decisions for one fact. */
export const DECISIONS = ['hold', 'release', 'remove'];
export function parseDecisions(data) {
  if (!Array.isArray(data)) throw new Refused('--decisions: must be a JSON array of { factId, decision, by, reason } objects');
  const seen = new Set();
  data.forEach((d, i) => {
    const at = `--decisions item ${i + 1}`;
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Refused(`${at}: not an object`);
    if (typeof d.factId !== 'string' || !d.factId) throw new Refused(`${at}: no factId`);
    if (!DECISIONS.includes(d.decision)) throw new Refused(`${at} (${d.factId}): decision must be one of ${DECISIONS.join(', ')}, not ${JSON.stringify(d.decision)}`);
    for (const k of ['by', 'reason']) if (typeof d[k] !== 'string' || !d[k].trim()) throw new Refused(`${at} (${d.factId}): a decision needs a ${k}`);
    for (const k of ['clinic', 'item']) if (d[k] !== undefined && typeof d[k] !== 'string') throw new Refused(`${at} (${d.factId}): ${k} must be text`);
    if (seen.has(d.factId)) throw new Refused(`${at}: a second decision for ${d.factId}`);
    seen.add(d.factId);
  });
  return data;
}

export function applyPlan({ runDir, stateDir, accepted, date, root, dryRun, agreed = [], decisions = [], script = scriptOf(root) }) {
  const agreedIds = new Set(agreed);
  parseDecisions(decisions);
  const decisionOf = new Map(decisions.map((d) => [d.factId, d]));
  const stores = loadStores(root);
  const bad = stores.filter((s) => !s.parsed);
  if (bad.length) throw new Refused(`stores that cannot be read as merge_to_ts.py output (nothing written):\n${bad.map((s) => `- ${s.rel}: ${s.problem}`).join('\n')}`);
  // merge_to_ts.py, given a store's rows unchanged, must write the store as it is: else
  // regenerating it would change rows nobody asked to change
  const repro = new Map();
  for (const s of stores) {
    let r;
    try { r = reproduces(s, { script }); } catch (e) {
      if (e instanceof StoreFormatError) throw new Refused(e.message);
      throw e;
    }
    repro.set(s.rel, r);
  }
  const notRepro = stores.filter((s) => !repro.get(s.rel).same);
  if (notRepro.length) throw new Refused(`stores that merge_to_ts.py does not reproduce from their own rows (nothing written):\n${notRepro.map((s) => `- ${s.rel}: ${repro.get(s.rel).note}`).join('\n')}`);
  let rows;
  try { rows = rowsByFactId(root, stores); } catch (e) {
    if (e instanceof ExportError || e instanceof StoreFormatError) throw new Refused(`the stores cannot be read as facts: ${e.message}`);
    throw e;
  }
  const run = loadRun(runDir);
  if (accepted.runId !== run.runId) throw new Refused(`the accepted file is from run ${accepted.runId}, not ${run.runId}`);
  const snaps = openSnapshots(stateDir);
  const list = buildReadingList(runDir, stateDir, { all: true });

  // the accepted file is checked again, item by item, against the reading list rebuilt from
  // the run and the saved pages: a hand-written or edited file gets no further than a
  // reading would. An item that fails is not applied; flags are the check's own (and any
  // the file carries).
  const OUTCOME_OF = Object.fromEntries(OUTCOMES.map((o) => [ACTION_OF[o], o]));
  const given = (accepted.items || []).filter((it) => it && typeof it === 'object');
  const refused = [];
  const asReadings = [];
  for (const it of given) {
    if (!OUTCOME_OF[it.action]) { refused.push({ factId: it.factId ?? null, why: `unknown action ${it.action}` }); continue; }
    const r = { factId: it.factId, outcome: OUTCOME_OF[it.action], quote: it.quote ?? null, low: it.low ?? null, high: it.high ?? null, note: it.note };
    for (const k of V2_FIELDS) if (it[k] !== undefined && it[k] !== null) r[k] = it[k];
    asReadings.push(r);
  }
  const recheck = checkReadings(list, asReadings, [], { root });
  refused.push(...recheck.rejected);
  const givenOf = new Map(given.map((it) => [it.factId, it]));
  const givenFlags = new Map(given.map((it) => [it.factId, Array.isArray(it.flags) ? it.flags.filter((f) => typeof f === 'string') : []]));
  // readers (how many readers' files gave the reading alike) is taken from the accepted file,
  // as --agreed is: check-readings wrote it, and apply has only the file
  const checked = recheck.items.map((it) => ({
    ...it,
    flags: [...new Set([...it.flags, ...(givenFlags.get(it.factId) || [])])],
    ...(isV2Item(it) ? { readers: Number.isInteger(givenOf.get(it.factId)?.readers) ? givenOf.get(it.factId).readers : 1 } : {}),
  }));

  // the plan: accepted readings that change something. A verdict alone changes nothing,
  // not even a code confirmation: such a row is counted and left as it is
  const readings = checked.filter((it) => it.action !== 'none');
  const readIds = new Set(checked.map((it) => it.factId));
  const untouchedConfirmed = [...run.verdicts.values()].filter((v) => v.kind === 'clinic-price' && CODE_CONFIRMED.has(verdictKey(v)) && !readIds.has(v.id)).length;
  const planIds = readings.map((it) => it.factId);
  const stale = planIds.filter((id) => !rows.has(id));
  if (stale.length) throw new Refused(`the plan is stale: ${stale.length} of its ${planIds.length} fact ids are not in the stores as they are now (first: ${stale.slice(0, 5).join(', ')}). Run the verifier again.`);
  const unknown = decisions.filter((d) => !rows.has(d.factId)).map((d) => d.factId);
  if (unknown.length) throw new Refused(`--decisions: ${unknown.length} fact ids are not in the stores as they are now (first: ${unknown.slice(0, 5).join(', ')}); nothing written`);

  const names = new Map([...clinicNames(ROOT), ...clinicNames(root)]);
  const nameOf = (r) => names.get(r.clinicId) || r.clinicId;
  const service = (r) => r.serviceLabel || r.serviceKey;
  const work = new Map(stores.map((s) => [s.rel, s.store.rows.map((r) => structuredClone(r))]));
  const touched = new Set(); // store rel
  const removed = new Set(); // "rel#index"
  const rep = { untouchedConfirmed, confirmed: [], changed: [], removed: [], moved: [], manual: [], refused, refiled: [], disagree: [], agreed: [], released: [], decided: [], restated: [], onSale: [], resourced: [] };
  const later = (a, b) => (!a || b > a ? b : a); // asOf never moves backwards
  // the day a row's page was saved: the UTC day of the source's last readable fetch, when the
  // saved copy is the one checked (a failed fetch later keeps the old copy). Else null, and
  // the row is dated by --date
  const pageDayOf = (factId) => {
    const p = pageOf(run, snaps, factId);
    const src = snaps.sources.get(p.url);
    return src && src.last_ok != null && src.content_hash && src.content_hash === p.snapshot ? new Date(Number(src.last_ok)).toISOString().slice(0, 10) : null;
  };
  const restatePlans = [];
  const note = (it) => (it.note ? `; reader's note: ${it.note}` : '');
  // a version 2 confirmation or change (read on another page, or beside a struck regular
  // price) whose row merge_to_ts.py's normalize() would file as another service, unit or kind
  // (a quote saying "paid monthly" files a dexa-scan standard row as a membership): a person's
  // call. normalize() is run once per store on those rows alone. (A version 1 reading is
  // written as before, and the report lists such a row under "Changed by normalize".)
  const KIND = ['serviceKey', 'unit', 'priceType'];
  const refileV2 = new Map(); // factId -> how normalize() would file it
  {
    const byRel = new Map();
    for (const it of readings) {
      if ((it.action !== 'confirm' && it.action !== 'change') || !isV2Item(it) || !rows.has(it.factId)) continue;
      const { rel, index } = rows.get(it.factId);
      const row = work.get(rel)[index];
      const next = { ...row, citation: { ...row.citation, quote: it.quote } };
      if (it.action === 'change') {
        const d = rewriteDisplay(row.display, row.low, row.high, it.low, it.high);
        if (d === null || !writable(it.low) || !writable(it.high)) continue;
        Object.assign(next, { display: d, low: it.low, high: it.high });
      }
      if (!byRel.has(rel)) byRel.set(rel, []);
      byRel.get(rel).push({ it, next });
    }
    for (const [rel, list] of byRel) {
      const st = stores.find((x) => x.rel === rel);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-normalize-'));
      let back;
      try {
        back = parseStore(mergeToTs(list.map((x) => x.next), { out: path.join(tmp, path.basename(st.file)), exportName: st.store.exportName, batchId: st.store.batchId, script })).rows;
      } catch (e) {
        if (!(e instanceof StoreFormatError) && !(e instanceof SyntaxError)) throw e;
        throw new Refused(`${rel}: merge_to_ts.py could not write the planned rows (${e.message}); nothing written`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      for (const { it, next } of list) {
        const i = back.findIndex((w) => rowKey(w, KIND) === rowKey(next, KIND));
        const w = i >= 0 ? back.splice(i, 1)[0] : null;
        if (!w || KIND.some((k) => w[k] !== next[k])) refileV2.set(it.factId, w ? `${w.serviceKey}, ${w.priceType} per ${w.unit}` : 'another row');
      }
    }
  }
  const newKind = (it) => `${it.restate.priceType} per ${it.restate.unit}, ${it.low}${it.high !== it.low ? `–${it.high}` : ''}`;

  for (const it of readings) {
    // a person's hold or remove overrides the reading (handled below); release lifts the flags
    const decision = decisionOf.get(it.factId)?.decision;
    if (decision === 'hold' || decision === 'remove') continue;
    const released = decision === 'release';
    const { rel, index } = rows.get(it.factId);
    const row = work.get(rel)[index];
    const v = run.verdicts.get(it.factId);
    if (refileV2.has(it.factId)) { rep.manual.push({ row, factId: it.factId, why: `${it.action}: normalize-would-refile: merge_to_ts.py would file this row, with the new quote, as ${refileV2.get(it.factId)} (not ${row.serviceKey}, ${row.priceType} per ${row.unit})${note(it)}` }); continue; }
    // a restate whose display code cannot write, or writes otherwise than the accepted file
    // says, goes to a person whatever the flags or a decision say
    if (it.action === 'restate' && !it.display) { rep.manual.push({ row, factId: it.factId, why: `restate to ${newKind(it)}: display-by-hand (${it.displayWhy || 'no display'}): code cannot write its display "${row.display}" for the new kind${note(it)}` }); continue; }
    if (it.action === 'restate' && givenOf.get(it.factId)?.display !== it.display) { rep.manual.push({ row, factId: it.factId, why: `restate to ${newKind(it)}: the accepted file's display ${JSON.stringify(givenOf.get(it.factId)?.display ?? null)} is not the one code writes (${JSON.stringify(it.display)})` }); continue; }
    const held = !released && (it.flags.includes('needs-human') || it.flags.includes('item-words-missing'));
    const byAgreement = held && settledByAgreement(it, agreedIds);
    if (held && !byAgreement) { rep.manual.push({ row, factId: it.factId, why: `${it.action}: flagged ${(it.flags || []).join(', ')}${it.action === 'change' ? ` (new price ${it.low}–${it.high} against ${row.low}–${row.high})` : ''}${it.action === 'restate' ? ` (as ${newKind(it)}, display "${it.display}", against ${row.priceType} per ${row.unit}, "${row.display}")` : ''}${note(it)}` }); continue; }
    // the address the row cites after: the page a reading from another page was read on (its
    // final address, without a fragment or tracking parameters), else where a moved page landed
    const fromSource = typeof it.sourceUrl === 'string' ? citeUrl(it.sourceFinalUrl || it.sourceUrl) : null;
    const moved = fromSource || (v?.verdict === 'page-moved' ? pageOf(run, snaps, it.factId).finalUrl : null);
    const moveUrl = () => {
      if (moved && moved !== row.citation.url) { rep.moved.push({ row, from: row.citation.url, to: moved }); row.citation = { ...row.citation, url: moved }; }
    };
    const resourced = () => { if (fromSource) rep.resourced.push({ row, factId: it.factId, from: it.storedUrl, to: row.citation.url, read: it.sourceUrl, savedAt: it.sourceSavedAt, rendered: !!it.sourceRendered }); };
    // dated by the day its page was saved: the other page's, else the run's page
    const pageDay = it.action === 'remove' ? null : fromSource ? it.pageDay ?? null : pageDayOf(it.factId);
    if (pageDay && pageDay > date) throw new Refused(`--date ${date} is before the day a page was saved (${pageDay}, fact ${it.factId}); give the date of this pass. Nothing written.`);
    const day = pageDay ?? date;
    const sale = it.regularStruck ? { saleLow: it.saleLow, saleHigh: it.saleHigh } : null;
    if (it.action === 'confirm') {
      row.asOf = later(row.asOf, day);
      it.storedUrl = row.citation.url;
      row.citation = { ...row.citation, quote: it.quote };
      moveUrl();
      resourced();
      touched.add(rel);
      rep.confirmed.push({ row, factId: it.factId, pageDay });
      if (sale) rep.onSale.push({ row, factId: it.factId, ...sale });
    } else if (it.action === 'restate') {
      // planned here; written after the duplicate and normalize checks below
      if (!writable(it.low) || !writable(it.high)) { rep.manual.push({ row, factId: it.factId, why: `restate to ${newKind(it)}: the number cannot be written exactly` }); continue; }
      const next = { ...row, priceType: it.restate.priceType, unit: it.restate.unit, display: it.display, low: it.low, high: it.high, asOf: later(row.asOf, day), citation: { ...row.citation, quote: it.quote } };
      if (moved && moved !== row.citation.url) next.citation.url = moved;
      restatePlans.push({ rel, index, row, next, it, pageDay, byAgreement, released, verdict: verdictKey(v || { verdict: '' }) });
      continue;
    } else if (it.action === 'change') {
      const display = rewriteDisplay(row.display, row.low, row.high, it.low, it.high);
      if (!writable(it.low) || !writable(it.high)) { rep.manual.push({ row, factId: it.factId, why: `change to ${it.low}–${it.high}: the number cannot be written exactly` }); continue; }
      if (display === null) { rep.manual.push({ row, factId: it.factId, why: `change to ${it.low}${it.high !== it.low ? `–${it.high}` : ''}: the display "${row.display}" does not hold exactly the old price, so it is not rewritten` }); continue; }
      const old = { ...row, citation: { ...row.citation } };
      Object.assign(row, { display, low: it.low, high: it.high, asOf: later(row.asOf, day) });
      it.storedUrl = row.citation.url;
      row.citation = { ...row.citation, quote: it.quote };
      moveUrl();
      resourced();
      touched.add(rel);
      rep.changed.push({ old, row, factId: it.factId, pageDay });
      if (sale) rep.onSale.push({ row, factId: it.factId, ...sale });
    } else if (it.action === 'remove') {
      removed.add(`${rel}#${index}`);
      touched.add(rel);
      rep.removed.push({ row, factId: it.factId, note: it.note });
    } else {
      rep.manual.push({ row, factId: it.factId, why: `unknown action ${it.action}` });
      continue;
    }
    if (byAgreement) rep.agreed.push({ row, factId: it.factId, action: it.action, flags: it.flags });
    if (released) rep.released.push({ row, factId: it.factId, action: it.action, flags: it.flags });
    if (it.flags.includes('disagrees-with-code')) rep.disagree.push({ row, factId: it.factId, action: it.action, verdict: verdictKey(v) });
  }

  // restates: a row that would be the same as another row of its store (the two would share
  // a fact id), or that merge_to_ts.py's normalize() would file as another kind or unit (a
  // member rate's label, say, files a restate to standard back as member), goes to a person;
  // the rest are written. normalize() is run once per store on the planned rows alone.
  const removedByDecision = new Set(decisions.filter((d) => d.decision === 'remove').map((d) => { const x = rows.get(d.factId); return `${x.rel}#${x.index}`; }));
  const plannedRows = (rel) => work.get(rel).map((r, i) => restatePlans.find((p) => p.rel === rel && p.index === i)?.next ?? r).filter((_, i) => !removed.has(`${rel}#${i}`) && !removedByDecision.has(`${rel}#${i}`));
  // the fields a fact id is made of (export.mjs): two rows alike in them are one fact twice
  const factKey = (r) => JSON.stringify([r.clinicId, r.serviceKey, r.serviceLabel, r.display, r.priceType, r.unit, r.citation?.url, r.places ?? null, r.citation?.quote]);
  const okPlans = [];
  for (const rel of [...new Set(restatePlans.map((p) => p.rel))]) {
    const counts = new Map();
    for (const r of plannedRows(rel)) counts.set(factKey(r), (counts.get(factKey(r)) || 0) + 1);
    const plans = [];
    for (const p of restatePlans.filter((x) => x.rel === rel)) {
      if (counts.get(factKey(p.next)) > 1) rep.manual.push({ row: p.row, factId: p.it.factId, why: `restate to ${newKind(p.it)}: duplicate-row: the store would hold this row twice (one fact id for two rows)` });
      else plans.push(p);
    }
    if (!plans.length) continue;
    const s = stores.find((x) => x.rel === rel);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-normalize-'));
    let back;
    try {
      back = parseStore(mergeToTs(plans.map((p) => p.next), { out: path.join(tmp, path.basename(s.file)), exportName: s.store.exportName, batchId: s.store.batchId, script })).rows;
    } catch (e) {
      if (!(e instanceof StoreFormatError) && !(e instanceof SyntaxError)) throw e;
      throw new Refused(`${rel}: merge_to_ts.py could not write the restated rows (${e.message}); nothing written`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    for (const p of plans) {
      const i = back.findIndex((w) => rowKey(w, KIND) === rowKey(p.next, KIND));
      const w = i >= 0 ? back.splice(i, 1)[0] : null;
      if (!w || w.priceType !== p.next.priceType || w.unit !== p.next.unit) {
        rep.manual.push({ row: p.row, factId: p.it.factId, why: `restate to ${newKind(p.it)}: normalize-would-refile: merge_to_ts.py files this row as ${w ? `${w.priceType} per ${w.unit}` : 'another row'}` });
      } else okPlans.push(p);
    }
  }
  for (const p of restatePlans.filter((x) => okPlans.includes(x))) {
    const old = { ...p.row, citation: { ...p.row.citation } };
    if (p.next.citation.url !== p.row.citation.url) rep.moved.push({ row: p.row, from: p.row.citation.url, to: p.next.citation.url });
    if (typeof p.it.sourceUrl === 'string') rep.resourced.push({ row: p.row, factId: p.it.factId, from: p.row.citation.url, to: p.next.citation.url, read: p.it.sourceUrl, savedAt: p.it.sourceSavedAt, rendered: !!p.it.sourceRendered });
    Object.assign(p.row, p.next);
    touched.add(p.rel);
    rep.restated.push({ old, row: p.row, factId: p.it.factId, why: p.it.restate.why, pageDay: p.pageDay });
    if (p.byAgreement) rep.agreed.push({ row: p.row, factId: p.it.factId, action: p.it.action, flags: p.it.flags });
    if (p.released) rep.released.push({ row: p.row, factId: p.it.factId, action: p.it.action, flags: p.it.flags });
    if (p.it.flags.includes('disagrees-with-code')) rep.disagree.push({ row: p.row, factId: p.it.factId, action: p.it.action, verdict: p.verdict });
  }

  // a person's decisions: what each did, in the order of the file
  const checkedOf = new Map(checked.map((it) => [it.factId, it]));
  for (const d of decisions) {
    const { rel, index } = rows.get(d.factId);
    const row = work.get(rel)[index];
    const it = checkedOf.get(d.factId);
    const reading = it && it.action !== 'none' ? `; the accepted reading (${it.action}${it.action === 'change' ? ` to ${it.low}–${it.high}` : ''}) was not applied` : '';
    let outcome;
    if (d.decision === 'hold') outcome = `left as it is${reading}`;
    else if (d.decision === 'remove') {
      removed.add(`${rel}#${index}`);
      touched.add(rel);
      outcome = 'row removed';
    } else {
      const done = ['confirmed', 'changed', 'removed', 'restated'].find((k) => rep[k].some((x) => x.factId === d.factId));
      const manual = rep.manual.find((m) => m.factId === d.factId);
      const ref = refused.find((r) => r.factId === d.factId);
      if (done) outcome = `applied: ${it.action}${it.action === 'change' ? ` to ${it.low}–${it.high}` : ''}${it.action === 'restate' ? ` as ${newKind(it)}` : ''}`;
      else if (manual) outcome = `not applied: ${manual.why}`;
      else if (ref) outcome = `not applied: the reading failed apply's check (${ref.why})`;
      else if (it) outcome = 'not applied: the accepted reading changes nothing';
      else outcome = 'not applied: no accepted reading for this fact';
    }
    rep.decided.push({ ...d, row, outcome });
  }
  const decidedCount = (kind) => rep.decided.filter((d) => d.decision === kind).length;
  const decidedRemoved = rep.decided.filter((d) => d.decision === 'remove');

  // each store that changed is written by merge_to_ts.py (its normalize() runs) with its
  // own --out, --export-name and --batch-id, then parsed again and compared with the plan,
  // row by row: anything the plan did not ask for restores every original and refuses;
  // a row normalize() re-filed is listed
  const written = [];
  const restore = () => { for (const w of written) fs.writeFileSync(w.file, w.original); };
  const tmpDir = dryRun ? fs.mkdtempSync(path.join(os.tmpdir(), 'corrections-dry-')) : null;
  try {
    for (const s of stores) {
      if (!touched.has(s.rel)) continue;
      const next = work.get(s.rel).filter((_, i) => !removed.has(`${s.rel}#${i}`));
      const out = dryRun ? path.join(tmpDir, path.basename(s.file)) : s.file;
      const w = { file: s.file, rel: s.rel, original: s.src, rows: next.length, before: s.store.rows.length };
      if (!dryRun) written.push(w);
      let text;
      let back;
      try {
        text = mergeToTs(next, { out, exportName: s.store.exportName, batchId: s.store.batchId, script });
        back = parseStore(text);
      } catch (e) {
        if (!(e instanceof StoreFormatError) && !(e instanceof SyntaxError)) { restore(); throw e; }
        restore();
        throw new Refused(`${s.rel}: ${e.message}; every store restored`);
      }
      const cmp = compareToPlan(next, back, s.store.prefix);
      if (cmp.unexpected.length) {
        restore();
        throw new Refused(`${s.rel}: the store merge_to_ts.py wrote differs from the plan (${cmp.unexpected.slice(0, 5).join('; ')}); every store restored`);
      }
      for (const r of cmp.refiled) rep.refiled.push({ rel: s.rel, ...r });
      if (dryRun) written.push(w);
    }
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // the report: the text of the pull request
  const v2 = checked.some(isV2Item);
  const appliedRows = [...rep.confirmed, ...rep.changed, ...rep.restated];
  const dated = { page: appliedRows.filter((x) => x.pageDay).length, flag: appliedRows.filter((x) => !x.pageDay).length };
  const md = [];
  md.push(`# Price corrections from freshness run ${run.runId}`, '');
  md.push(`Date: ${date}. ${dryRun ? 'Dry run: no store was written.' : `Stores written: ${written.map((w) => `\`${w.rel}\``).join(', ') || 'none'}.`} Nothing is published until this pull request is merged.`, '');
  md.push('Each price change and each confirmation rests on a reading whose quote code found word for word in the page the verifier saved, holding the price. A verifier verdict alone changes nothing, not even a code confirmation. A reading that failed a check changed nothing (see "Rejected readings").', '');
  md.push(`A row's date is the day its page was saved (the last readable fetch of the copy that was checked), else the date of this pass (${date}); it never moves backwards.`, '');
  md.push(`Each changed store was regenerated by \`scripts/ingest/pricing/merge_to_ts.py\` (its \`normalize()\` step included), with the store's own \`--out\`, \`--export-name\` and \`--batch-id\`. Before any change, the script reproduced every store from its own rows (${[...new Set([...repro.values()].map((r) => r.note))].join('; ')}); after writing, each store was parsed again and matched the plan row by row.`, '');
  md.push('## Counts', '', '| What | Rows |', '|---|---|');
  md.push(`| Confirmed by a reading (date and quote) | ${rep.confirmed.length} |`);
  md.push(`| Price changed | ${rep.changed.length} |`);
  if (v2) md.push(`| Re-described (kind or unit, restate) | ${rep.restated.length} |`);
  if (v2) md.push(`| On sale on the page beside its regular price (sale not stored; counted above too) | ${rep.onSale.length} |`);
  md.push(`| Row removed | ${rep.removed.length} |`);
  md.push(`| Address moved | ${rep.moved.length} |`);
  if (v2) md.push(`| Read from another page of the clinic's site (sourceUrl; counted above too) | ${rep.resourced.length} |`);
  md.push(`| Changed or removed by a reading against a code confirmation (\`disagrees-with-code\`) | ${rep.disagree.length} |`);
  md.push(`| Changed by normalize | ${rep.refiled.length} |`);
  md.push(`| Applied on two readers' agreement (counted above too) | ${rep.agreed.length} |`);
  if (decisions.length) {
    md.push(`| Applied on a person's release (counted above too) | ${rep.released.length} |`);
    md.push(`| A person's decision: held as it is | ${decidedCount('hold')} |`);
    md.push(`| A person's decision: release | ${decidedCount('release')} |`);
    md.push(`| A person's decision: row removed (no reading; not counted above) | ${decidedCount('remove')} |`);
  }
  md.push(`| Left for a person | ${rep.manual.length} |`);
  md.push(`| Confirmed by the verifier in code, no accepted reading: left untouched | ${rep.untouchedConfirmed} |`);
  md.push(`| Readings rejected | ${(accepted.rejected || []).length} |`);
  md.push(`| Accepted items refused at apply (failed the check again) | ${refused.length} |`);
  md.push(`| Readings with no change (unclear) | ${(accepted.items || []).filter((it) => it.action === 'none').length} |`);
  md.push(`| Dated by the page's save day (counted above too) | ${dated.page} |`);
  md.push(`| Dated by --date, the page's save day unknown (counted above too) | ${dated.flag} |`, '');
  for (const w of written) md.push(`- \`${w.rel}\`: ${w.before} rows before, ${w.rows} after.`);
  if (written.length) md.push('');
  md.push('## Changed prices', '');
  if (rep.changed.length) {
    md.push('| Clinic | Service | Old | New | Address |', '|---|---|---|---|---|');
    for (const c of rep.changed) md.push(`| ${cell(nameOf(c.row))} | ${cell(service(c.row))} | ${cell(priceText(c.old))} | ${cell(priceText(c.row))} | ${cell(c.row.citation.url)} |`);
  } else md.push('None.');
  if (v2) {
    md.push('', '## Re-described rows', '');
    if (rep.restated.length) {
      md.push('A reading re-described these rows: the kind of price or the unit the page gives was not the one stored. Code wrote the display from the new fields.', '');
      md.push('| Clinic | Service | Old | New | Why (the reader\'s) | Address |', '|---|---|---|---|---|---|');
      const kind = (r) => `${priceText(r)}, ${r.priceType} per ${r.unit}`;
      for (const c of rep.restated) md.push(`| ${cell(nameOf(c.row))} | ${cell(service(c.row))} | ${cell(kind(c.old))} | ${cell(kind(c.row))} | ${cell(c.why)} | ${cell(c.row.citation.url)} |`);
    } else md.push('None.');
    md.push('', '## On sale on the page (not stored)', '');
    if (rep.onSale.length) {
      md.push('The page strikes the regular price and sells below it. The store keeps the regular price (the headline rule); the sale is listed here only, for prose that may name it ("$185, on special at $99 in December 2026").', '');
      md.push('| Clinic | Service | Regular price (stored) | Sale on the page | Address |', '|---|---|---|---|---|');
      for (const o of rep.onSale) md.push(`| ${cell(nameOf(o.row))} | ${cell(service(o.row))} | ${cell(priceText(o.row))} | ${cell(`${o.saleLow}${o.saleHigh !== o.saleLow ? `–${o.saleHigh}` : ''}`)} | ${cell(o.row.citation.url)} |`);
    } else md.push('None.');
  }
  const proseOf = [...rep.changed, ...rep.restated].map((c) => ({ c, amounts: [...new Set([c.old.low, c.old.high])].filter((n) => n != null && !(c.old.low === c.row.low && c.old.high === c.row.high && c.old.priceType === c.row.priceType)) }));
  const cache = new Map();
  const prose = proseOf.flatMap(({ c, amounts }) => proseHits(root, names.get(c.row.clinicId), amounts, cache).map((h) => ({ c, amounts, ...h })));
  if (rep.changed.length || rep.restated.length) {
    md.push('', '## Prose to check', '');
    if (prose.length) {
      md.push('Hand-written pages that name the clinic and hold its old price (CLAUDE.md, "Prices are also written by hand in prose"). Correct them, and the ranges and "cheapest" claims built on them, in the same pull request.', '');
      md.push('| Clinic | Old price | File | Lines |', '|---|---|---|---|');
      for (const h of prose) md.push(`| ${cell(nameOf(h.c.row))} | ${cell(h.amounts.join(', '))} | \`${cell(h.file)}\` | ${cell(h.lines.slice(0, 12).join(', '))}${h.lines.length > 12 ? ', …' : ''} |`);
    } else md.push('None found in the guides, hub and regional pages and clinic-data files that name these clinics.');
  }
  md.push('', '## Removed rows', '');
  if (rep.removed.length) {
    md.push('| Clinic | Service | Price | Address | Note |', '|---|---|---|---|---|');
    for (const r of rep.removed) md.push(`| ${cell(nameOf(r.row))} | ${cell(service(r.row))} | ${cell(priceText(r.row))} | ${cell(r.row.citation.url)} | ${cell(r.note)} |`);
  } else md.push('None.');
  if (decidedRemoved.length) md.push('', `${decidedRemoved.length} more rows were removed on a person's decision, with no reading: see "A person's decisions".`);
  if (rep.removed.length || decidedRemoved.length) {
    const total = written.reduce((n, w) => n + w.rows, 0) + stores.filter((s) => !written.some((w) => w.rel === s.rel)).reduce((n, s) => n + s.store.rows.length, 0);
    md.push('', `Removing rows lowers the clinic-price count to ${total}: lower the \`clinic-price\` floor in \`scripts/freshness/export-floors.json\` in the same pull request, or the next export fails.`);
  }
  md.push('', '## Moved addresses', '');
  if (rep.moved.length) {
    md.push('| Clinic | Service | Old address | New address |', '|---|---|---|---|');
    for (const m of rep.moved) md.push(`| ${cell(nameOf(m.row))} | ${cell(service(m.row))} | ${cell(m.from)} | ${cell(m.to)} |`);
  } else md.push('None.');
  if (v2) {
    md.push('', '## Read from another page', '');
    if (rep.resourced.length) {
      md.push('These rows were read on another saved page of the clinic\'s own site (a reading\'s `sourceUrl`), and now cite that page. Each is dated by the day that page was saved.', '');
      md.push('| Clinic | Service | Stored address | New address | Saved | Rendered |', '|---|---|---|---|---|---|');
      for (const r of rep.resourced) md.push(`| ${cell(nameOf(r.row))} | ${cell(service(r.row))} | ${cell(r.from)} | ${cell(r.to)} | ${cell(r.savedAt)} | ${r.rendered ? 'yes' : 'no'} |`);
      const rendered = rep.resourced.filter((r) => r.rendered);
      if (rendered.length) md.push('', `${rendered.length === 1 ? 'One of them cites' : `${rendered.length} of them cite`} a page whose prices a browser drew (fetch-page --render). The verifier does not render: every plain verifier run will find no price on those pages, until a reader reads them again.`);
    } else md.push('None.');
  }
  md.push('', '## Readings against a code confirmation', '');
  if (rep.disagree.length) {
    md.push('The verifier confirmed these rows in code; an accepted reading changed or removed them. One of the two is wrong: a second reader looks at each.', '');
    md.push('| Clinic | Service | Fact | Verdict | Action |', '|---|---|---|---|---|');
    for (const d of rep.disagree) md.push(`| ${cell(nameOf(d.row))} | ${cell(service(d.row))} | ${cell(d.factId)} | ${cell(d.verdict)} | ${cell(d.action)} |`);
  } else md.push('None.');
  md.push('', "## Applied on two readers' agreement", '');
  if (rep.agreed.length) {
    md.push(`A second reader reached the same outcome on these rows (\`--agreed\`, ${agreedIds.size} fact ids). Their only flags were ones that agreement settles: \`item-words-missing\` and \`several-prices\` for a confirmation or a change, \`item-still-named\` for a removal${v2 ? '; on a row with version 2 fields, also `on-sale` for a confirmation or a change, `restate` and `kind-beside` for a re-description, and `new-address`, `home-page` and `rendered` for a reading from another page, and only when check-readings found the same reading in two readers\' files (`readers: 2`)' : ''}.`, '');
    md.push('| Clinic | Service | Fact | Action | Flags |', '|---|---|---|---|---|');
    for (const a of rep.agreed) md.push(`| ${cell(nameOf(a.row))} | ${cell(service(a.row))} | ${cell(a.factId)} | ${cell(a.action)} | ${cell(a.flags.join(', '))} |`);
  } else md.push('None.');
  if (decisions.length) {
    md.push('', "## A person's decisions", '');
    md.push(`Decisions given with \`--decisions\` (${decisions.length}: ${decidedCount('hold')} hold, ${decidedCount('release')} release, ${decidedCount('remove')} remove). A held row is left exactly as it is, whatever its reading; a released reading is applied though it was flagged for a person, once it has passed apply's own check against the saved page; a removed row is deleted with or without a reading. They are counted apart from the readings above, except a released reading that was applied, which is counted under its action too.`, '');
    md.push('| Decision | Clinic | Service | Price | Fact | By | Reason | Outcome |', '|---|---|---|---|---|---|---|---|');
    for (const d of rep.decided) md.push(`| ${d.decision} | ${cell(names.get(d.row.clinicId) || d.clinic || d.row.clinicId)} | ${cell(service(d.row))} | ${cell(priceText(d.row))} | ${cell(d.factId)} | ${cell(d.by)} | ${cell(d.reason)} | ${cell(d.outcome)} |`);
  }
  md.push('', '## Changed by normalize', '');
  if (rep.refiled.length) {
    md.push('merge_to_ts.py `normalize()` re-filed these rows as it wrote them (a recurring plan as a membership, a members-only rate as `member`).', '');
    md.push('| Store | Clinic | Service | Before | After |', '|---|---|---|---|---|');
    const kind = (r) => `${r.serviceKey}, ${r.priceType}${r.unit ? `, per ${r.unit}` : ''}`;
    for (const r of rep.refiled) md.push(`| \`${cell(r.rel)}\` | ${cell(nameOf(r.after))} | ${cell(service(r.after))} | ${cell(kind(r.before))} | ${cell(kind(r.after))} |`);
  } else md.push('None.');
  md.push('', '## Left for a person', '');
  if (rep.manual.length) {
    md.push('| Clinic | Service | Fact | Why |', '|---|---|---|---|');
    for (const m of rep.manual) md.push(`| ${cell(nameOf(m.row))} | ${cell(service(m.row))} | ${cell(m.factId)} | ${cell(m.why)} |`);
  } else md.push('None.');
  md.push('', '## Accepted items refused at apply', '');
  if (refused.length) {
    md.push('apply checks the accepted file again against the saved pages; these items failed and changed nothing.', '');
    md.push('| Fact | Why |', '|---|---|');
    for (const r of refused) md.push(`| ${cell(r.factId)} | ${cell(r.why)} |`);
  } else md.push('None.');
  md.push('', '## Rejected readings', '');
  if ((accepted.rejected || []).length) {
    md.push('| Fact | Why |', '|---|---|');
    for (const r of accepted.rejected) md.push(`| ${cell(r.factId)} | ${cell(r.why)} |`);
  } else md.push('None.');
  md.push('');
  return { md: md.join('\n'), rep, written };
}

function cmdApply(o) {
  need(o, 'run', 'state', 'accepted', 'date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date) || Number.isNaN(Date.parse(o.date))) throw new Refused(`--date must be YYYY-MM-DD, not ${o.date}`);
  for (const k of ['run', 'state', 'accepted']) if (!fs.existsSync(o[k])) throw new Refused(`--${k} ${o[k]} does not exist`);
  let accepted;
  try { accepted = JSON.parse(fs.readFileSync(o.accepted, 'utf8')); } catch (e) { throw new Refused(`--accepted: not JSON (${e.message})`); }
  let agreed = [];
  if (o.agreed !== undefined) {
    if (typeof o.agreed !== 'string' || !fs.existsSync(o.agreed)) throw new Refused(`--agreed ${o.agreed === true ? '' : o.agreed} does not exist`);
    try { agreed = JSON.parse(fs.readFileSync(o.agreed, 'utf8')); } catch (e) { throw new Refused(`--agreed: not JSON (${e.message})`); }
    if (!Array.isArray(agreed) || !agreed.every((id) => typeof id === 'string')) throw new Refused('--agreed: must be a JSON array of fact ids');
  }
  let decisions = [];
  if (o.decisions !== undefined) {
    if (typeof o.decisions !== 'string' || !fs.existsSync(o.decisions)) throw new Refused(`--decisions ${o.decisions === true ? '' : o.decisions} does not exist`);
    try { decisions = JSON.parse(fs.readFileSync(o.decisions, 'utf8')); } catch (e) { throw new Refused(`--decisions: not JSON (${e.message})`); }
    parseDecisions(decisions);
  }
  const root = path.resolve(typeof o.root === 'string' ? o.root : ROOT);
  const { md, rep, written } = applyPlan({ runDir: path.resolve(o.run), stateDir: path.resolve(o.state), accepted, date: o.date, root, dryRun: !!o['dry-run'], agreed, decisions });
  const reportFile = path.join(path.dirname(path.resolve(o.accepted)), 'apply-report.md');
  fs.writeFileSync(reportFile, md);
  console.log(`${o['dry-run'] ? 'dry run: ' : ''}${rep.confirmed.length} confirmed, ${rep.changed.length} changed, ${rep.restated.length} re-described, ${rep.removed.length} removed, ${rep.moved.length} moved, ${rep.refiled.length} changed by normalize, ${rep.agreed.length} applied on two readers' agreement, ${decisions.length ? `${rep.decided.length} decisions (${rep.decided.filter((d) => d.decision === 'hold').length} held, ${rep.released.length} released and applied, ${rep.decided.filter((d) => d.decision === 'remove').length} removed), ` : ''}${rep.manual.length} for a person, ${rep.refused.length} refused at apply, ${rep.untouchedConfirmed} code-confirmed rows left untouched; ${written.length} stores ${o['dry-run'] ? 'would change' : 'written'}`);
  console.log(`report: ${reportFile}`);
}

// ---------------------------------------------------------------------------

const COMMANDS = { 'reading-list': cmdReadingList, 'show-page': cmdShowPage, 'fetch-page': cmdFetchPage, 'check-readings': cmdCheckReadings, apply: cmdApply };
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const o = args(process.argv.slice(2));
  const cmd = COMMANDS[o._[0]];
  if (!cmd) {
    console.log('usage: corrections.mjs reading-list --run DIR --state DIR --out DIR [--all] | show-page --run DIR --state DIR --url ADDRESS [--snapshot HASH] | fetch-page --state DIR --fact ID (--url ADDRESS [--render] | --sitemap [--url ADDRESS] [--words "W1 W2"]) [--max-pages N] [--live-state] | check-readings --run DIR --state DIR --readings FILE|DIR [--readings FILE|DIR ...] [--supersede FILE|DIR] --out FILE | apply --run DIR --state DIR --accepted FILE --date YYYY-MM-DD [--agreed FILE] [--decisions FILE] [--root DIR] [--dry-run]');
    process.exit(o._[0] ? 1 : 0);
  }
  try { await cmd(o); } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error(e.message);
    process.exit(2);
  }
}
