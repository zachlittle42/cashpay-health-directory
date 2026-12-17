#!/usr/bin/env node
// Corrections for the price stores from a freshness run. See scripts/freshness/CORRECTIONS.md.
//
//   node scripts/freshness/corrections.mjs reading-list --run <run dir> --state <state dir> --out <dir> [--all]
//   node scripts/freshness/corrections.mjs show-page --run <run dir> --state <state dir> --url <address>
//   node scripts/freshness/corrections.mjs check-readings --run <run dir> --state <state dir> --readings <file or dir> [--supersede <file or dir>] --out <accepted.json>
//   node scripts/freshness/corrections.mjs apply --run <run dir> --state <state dir> --accepted <file> --date YYYY-MM-DD [--agreed <file>] [--decisions <file>] [--root <repo root>] [--dry-run]
//
// Exit codes: 0 done; 1 usage or an unexpected error; 2 refused, no store changed (a store
// that merge_to_ts.py does not reproduce, a written store that differs from the plan, a
// stale plan, an accepted file from another run, an input that cannot be read, a decisions
// file in another shape or with a fact id that is not in the stores).
//
// No network, no model. The run's state directory is only read. Nothing here is published:
// apply changes files in a working tree, and its report is the text of a pull request.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExportError } from './lib/export.mjs';
import { preparePage } from './lib/text.mjs';
import {
  buildReadingList, readerView, factEntry, packPages, pageViews, pageText, packHead, clinicNames, checkReading, loadRun, openSnapshots, pageOf,
  verdictKey, CODE_CONFIRMED, OUTCOMES, ACTION_OF, PACK_LINES, LINE_MAX,
} from './lib/reading.mjs';
import {
  loadStores, rowsByFactId, parseStore, rewriteDisplay, writable, mergeToTs, reproduces, compareToPlan, MERGE_SCRIPT, StoreFormatError,
} from './lib/stores.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

class Refused extends Error {}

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
 *  stored address, else its final address, among the run's pages, else among the saved
 *  sources (then with no facts). */
export function showPage(runDir, stateDir, url) {
  const list = buildReadingList(runDir, stateDir, { all: true });
  const names = clinicNames(ROOT);
  let p = list.pages.find((x) => x.url === url) || list.pages.find((x) => x.finalUrl === url);
  if (!p) {
    const src = list.snaps.sources.get(url) || [...list.snaps.sources.values()].find((x) => x.final_url === url);
    const text = src ? list.snaps.text(src.content_hash, src.content_type ?? null) : null;
    if (text == null) return null;
    p = { url: src.url, finalUrl: src.final_url || src.url, fetchedAt: src.last_fetch ? new Date(src.last_fetch).toISOString() : null, page: preparePage(text), facts: [] };
  }
  const view = readerView(p.page, p.facts, { whole: true });
  const page = {
    url: p.url, finalUrl: p.finalUrl, fetchedAt: p.fetchedAt, truncated: false, lines: view.lines, dataLines: view.dataLines,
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
  const text = showPage(path.resolve(o.run), path.resolve(o.state), o.url);
  if (text == null) throw new Refused(`no saved page for ${o.url} in this run or state`);
  process.stdout.write(text + '\n');
}

// ---------------------------------------------------------------------------
// check-readings
// ---------------------------------------------------------------------------

/** Readings from a file (a JSON array, one JSON object, or one object per line) or every
 *  .json / .jsonl file of a directory. */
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
    for (const r of [].concat(parsed)) out.push(r);
  }
  return out;
}

/** Check readings against a reading list: { runId, items, rejected, superseded, stats }.
 *  Two readings for one fact that disagree are both rejected; identical copies count once.
 *  supersede: readings that replace every reading of the same fact in readings (a second
 *  reading of a fact, not a disagreement); superseded lists the facts so replaced. */
export function checkReadings(list, readings, supersede = []) {
  const over = new Set(supersede.filter((r) => r && typeof r === 'object' && typeof r.factId === 'string').map((r) => r.factId));
  const superseded = [...new Set(readings.filter((r) => r && typeof r === 'object' && over.has(r.factId)).map((r) => r.factId))].sort();
  const replaced = readings.filter((r) => r && typeof r === 'object' && over.has(r.factId)).length;
  readings = [...readings.filter((r) => !(r && typeof r === 'object' && over.has(r.factId))), ...supersede];
  const inList = new Map();
  for (const p of list.pages) for (const { fact, v } of p.facts) inList.set(fact.id, { fact, v, page: p });
  const items = [];
  const rejected = [];
  const by = new Map();
  for (const r of readings) {
    if (!r || typeof r !== 'object' || typeof r.factId !== 'string') { rejected.push({ factId: r?.factId ?? null, why: 'a reading must be an object with a factId' }); continue; }
    if (!by.has(r.factId)) by.set(r.factId, []);
    by.get(r.factId).push(r);
  }
  for (const [factId, rs] of by) {
    const hit = inList.get(factId);
    if (!hit) { rejected.push({ factId, why: 'the fact is not in the reading list of this run' }); continue; }
    const agree = rs.every((r) => r.outcome === rs[0].outcome && (r.quote ?? null) === (rs[0].quote ?? null)
      && Number(r.low ?? -1) === Number(rs[0].low ?? -1) && Number(r.high ?? -1) === Number(rs[0].high ?? -1));
    if (!agree) { for (let i = 0; i < rs.length; i++) rejected.push({ factId, why: `${rs.length} readings for this fact disagree` }); continue; }
    const res = checkReading(rs[0], hit.fact, hit.page.page, hit.page.text, { v: hit.v, url: hit.page.url, finalUrl: hit.page.finalUrl });
    if (res.ok) items.push(res.item); else rejected.push({ factId, why: res.why });
  }
  const byAction = {};
  for (const it of items) byAction[it.action] = (byAction[it.action] || 0) + 1;
  const flagged = {};
  for (const it of items) for (const f of it.flags) flagged[f] = (flagged[f] || 0) + 1;
  return { runId: list.runId, items, rejected, superseded, stats: { readings: readings.length, facts: by.size, accepted: items.length, rejected: rejected.length, superseded: superseded.length, readingsReplaced: replaced, byAction, flagged } };
}

function cmdCheckReadings(o) {
  need(o, 'run', 'state', 'readings', 'out');
  const list = readingListOrRefuse(o);
  if (o.supersede !== undefined && typeof o.supersede !== 'string') throw new Refused('missing --supersede <value>');
  const supersede = typeof o.supersede === 'string' ? readReadings(path.resolve(o.supersede), 'supersede') : [];
  const result = checkReadings(list, readReadings(path.resolve(o.readings)), supersede);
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

/** Flags a second reader's same outcome (--agreed) settles, by action: a needs-human row
 *  whose every other flag is in its action's set is applied. Any other flag, or needs-human
 *  with no named reason (the price-ratio guard, before it had a name), still holds the row. */
export const AGREED_SETTLES = {
  confirm: new Set(['item-words-missing', 'several-prices']),
  change: new Set(['item-words-missing', 'several-prices']),
  remove: new Set(['item-still-named']),
};
// flags that never hold a row by themselves (disagrees-with-code is a note for the second
// reader, whose agreement --agreed records)
const NOT_REASONS = new Set(['needs-human', 'disagrees-with-code']);

/** Is a held item released by a second reader's agreement? */
export function settledByAgreement(it, agreed) {
  if (!agreed.has(it.factId)) return false;
  const settles = AGREED_SETTLES[it.action];
  const reasons = it.flags.filter((f) => !NOT_REASONS.has(f));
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
    asReadings.push({ factId: it.factId, outcome: OUTCOME_OF[it.action], quote: it.quote ?? null, low: it.low ?? null, high: it.high ?? null, note: it.note });
  }
  const recheck = checkReadings(list, asReadings);
  refused.push(...recheck.rejected);
  const givenFlags = new Map(given.map((it) => [it.factId, Array.isArray(it.flags) ? it.flags.filter((f) => typeof f === 'string') : []]));
  const checked = recheck.items.map((it) => ({ ...it, flags: [...new Set([...it.flags, ...(givenFlags.get(it.factId) || [])])] }));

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
  const rep = { untouchedConfirmed, confirmed: [], changed: [], removed: [], moved: [], manual: [], refused, refiled: [], disagree: [], agreed: [], released: [], decided: [] };
  const later = (a, b) => (!a || b > a ? b : a); // asOf never moves backwards

  for (const it of readings) {
    // a person's hold or remove overrides the reading (handled below); release lifts the flags
    const decision = decisionOf.get(it.factId)?.decision;
    if (decision === 'hold' || decision === 'remove') continue;
    const released = decision === 'release';
    const { rel, index } = rows.get(it.factId);
    const row = work.get(rel)[index];
    const v = run.verdicts.get(it.factId);
    const held = !released && (it.flags.includes('needs-human') || it.flags.includes('item-words-missing'));
    const byAgreement = held && settledByAgreement(it, agreedIds);
    if (held && !byAgreement) { rep.manual.push({ row, factId: it.factId, why: `${it.action}: flagged ${(it.flags || []).join(', ')}${it.action === 'change' ? ` (new price ${it.low}–${it.high} against ${row.low}–${row.high})` : ''}${it.note ? `; reader's note: ${it.note}` : ''}` }); continue; }
    const moved = v?.verdict === 'page-moved' ? pageOf(run, snaps, it.factId).finalUrl : null;
    const moveUrl = () => {
      if (moved && moved !== row.citation.url) { rep.moved.push({ row, from: row.citation.url, to: moved }); row.citation = { ...row.citation, url: moved }; }
    };
    if (it.action === 'confirm') {
      row.asOf = later(row.asOf, date);
      row.citation = { ...row.citation, quote: it.quote };
      moveUrl();
      touched.add(rel);
      rep.confirmed.push({ row, factId: it.factId });
    } else if (it.action === 'change') {
      const display = rewriteDisplay(row.display, row.low, row.high, it.low, it.high);
      if (!writable(it.low) || !writable(it.high)) { rep.manual.push({ row, factId: it.factId, why: `change to ${it.low}–${it.high}: the number cannot be written exactly` }); continue; }
      if (display === null) { rep.manual.push({ row, factId: it.factId, why: `change to ${it.low}${it.high !== it.low ? `–${it.high}` : ''}: the display "${row.display}" does not hold exactly the old price, so it is not rewritten` }); continue; }
      const old = { ...row, citation: { ...row.citation } };
      Object.assign(row, { display, low: it.low, high: it.high, asOf: later(row.asOf, date) });
      row.citation = { ...row.citation, quote: it.quote };
      moveUrl();
      touched.add(rel);
      rep.changed.push({ old, row, factId: it.factId });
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
      const done = ['confirmed', 'changed', 'removed'].find((k) => rep[k].some((x) => x.factId === d.factId));
      const manual = rep.manual.find((m) => m.factId === d.factId);
      const ref = refused.find((r) => r.factId === d.factId);
      if (done) outcome = `applied: ${it.action}${it.action === 'change' ? ` to ${it.low}–${it.high}` : ''}`;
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
  const md = [];
  md.push(`# Price corrections from freshness run ${run.runId}`, '');
  md.push(`Date: ${date}. ${dryRun ? 'Dry run: no store was written.' : `Stores written: ${written.map((w) => `\`${w.rel}\``).join(', ') || 'none'}.`} Nothing is published until this pull request is merged.`, '');
  md.push('Each price change and each confirmation rests on a reading whose quote code found word for word in the page the verifier saved, holding the price. A verifier verdict alone changes nothing, not even a code confirmation. A reading that failed a check changed nothing (see "Rejected readings").', '');
  md.push(`Each changed store was regenerated by \`scripts/ingest/pricing/merge_to_ts.py\` (its \`normalize()\` step included), with the store's own \`--out\`, \`--export-name\` and \`--batch-id\`. Before any change, the script reproduced every store from its own rows (${[...new Set([...repro.values()].map((r) => r.note))].join('; ')}); after writing, each store was parsed again and matched the plan row by row.`, '');
  md.push('## Counts', '', '| What | Rows |', '|---|---|');
  md.push(`| Confirmed by a reading (date and quote) | ${rep.confirmed.length} |`);
  md.push(`| Price changed | ${rep.changed.length} |`);
  md.push(`| Row removed | ${rep.removed.length} |`);
  md.push(`| Address moved | ${rep.moved.length} |`);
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
  md.push(`| Readings with no change (unclear) | ${(accepted.items || []).filter((it) => it.action === 'none').length} |`, '');
  for (const w of written) md.push(`- \`${w.rel}\`: ${w.before} rows before, ${w.rows} after.`);
  if (written.length) md.push('');
  md.push('## Changed prices', '');
  if (rep.changed.length) {
    md.push('| Clinic | Service | Old | New | Address |', '|---|---|---|---|---|');
    for (const c of rep.changed) md.push(`| ${cell(nameOf(c.row))} | ${cell(service(c.row))} | ${cell(priceText(c.old))} | ${cell(priceText(c.row))} | ${cell(c.row.citation.url)} |`);
  } else md.push('None.');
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
  md.push('', '## Readings against a code confirmation', '');
  if (rep.disagree.length) {
    md.push('The verifier confirmed these rows in code; an accepted reading changed or removed them. One of the two is wrong: a second reader looks at each.', '');
    md.push('| Clinic | Service | Fact | Verdict | Action |', '|---|---|---|---|---|');
    for (const d of rep.disagree) md.push(`| ${cell(nameOf(d.row))} | ${cell(service(d.row))} | ${cell(d.factId)} | ${cell(d.verdict)} | ${cell(d.action)} |`);
  } else md.push('None.');
  md.push('', "## Applied on two readers' agreement", '');
  if (rep.agreed.length) {
    md.push(`A second reader reached the same outcome on these rows (\`--agreed\`, ${agreedIds.size} fact ids). Their only flags were ones that agreement settles: \`item-words-missing\` and \`several-prices\` for a confirmation or a change, \`item-still-named\` for a removal.`, '');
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
  console.log(`${o['dry-run'] ? 'dry run: ' : ''}${rep.confirmed.length} confirmed, ${rep.changed.length} changed, ${rep.removed.length} removed, ${rep.moved.length} moved, ${rep.refiled.length} changed by normalize, ${rep.agreed.length} applied on two readers' agreement, ${decisions.length ? `${rep.decided.length} decisions (${rep.decided.filter((d) => d.decision === 'hold').length} held, ${rep.released.length} released and applied, ${rep.decided.filter((d) => d.decision === 'remove').length} removed), ` : ''}${rep.manual.length} for a person, ${rep.refused.length} refused at apply, ${rep.untouchedConfirmed} code-confirmed rows left untouched; ${written.length} stores ${o['dry-run'] ? 'would change' : 'written'}`);
  console.log(`report: ${reportFile}`);
}

// ---------------------------------------------------------------------------

const COMMANDS = { 'reading-list': cmdReadingList, 'show-page': cmdShowPage, 'check-readings': cmdCheckReadings, apply: cmdApply };
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const o = args(process.argv.slice(2));
  const cmd = COMMANDS[o._[0]];
  if (!cmd) {
    console.log('usage: corrections.mjs reading-list --run DIR --state DIR --out DIR [--all] | show-page --run DIR --state DIR --url ADDRESS | check-readings --run DIR --state DIR --readings FILE|DIR [--supersede FILE|DIR] --out FILE | apply --run DIR --state DIR --accepted FILE --date YYYY-MM-DD [--agreed FILE] [--decisions FILE] [--root DIR] [--dry-run]');
    process.exit(o._[0] ? 1 : 0);
  }
  try { cmd(o); } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error(e.message);
    process.exit(2);
  }
}
