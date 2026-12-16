#!/usr/bin/env node
// Corrections for the price stores from a freshness run. See scripts/freshness/CORRECTIONS.md.
//
//   node scripts/freshness/corrections.mjs reading-list --run <run dir> --state <state dir> --out <dir>
//   node scripts/freshness/corrections.mjs check-readings --run <run dir> --state <state dir> --readings <file or dir> --out <accepted.json>
//   node scripts/freshness/corrections.mjs apply --run <run dir> --state <state dir> --accepted <file> --date YYYY-MM-DD [--root <repo root>] [--dry-run]
//
// Exit codes: 0 done; 1 usage or an unexpected error; 2 refused, nothing written to a store
// (a store does not round-trip, the plan is stale, the accepted file is from another run,
// or an input cannot be read).
//
// No network, no model. The run's state directory is only read. Nothing here is published:
// apply changes files in a working tree, and its report is the text of a pull request.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExportError } from './lib/export.mjs';
import { preparePage } from './lib/text.mjs';
import {
  buildReadingList, readerView, factEntry, packPages, clinicNames, checkReading, loadRun, openSnapshots, pageOf,
  verdictKey, CODE_CONFIRMED, OUTCOMES, ACTION_OF,
} from './lib/reading.mjs';
import {
  loadStores, rowsByFactId, parseStore, renderStore, updateHeader, rewriteDisplay, writable, StoreFormatError,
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

function readingListOrRefuse(o) {
  for (const k of ['run', 'state']) if (!fs.existsSync(o[k])) throw new Refused(`--${k} ${o[k]} does not exist`);
  return buildReadingList(path.resolve(o.run), path.resolve(o.state));
}

// ---------------------------------------------------------------------------
// reading-list
// ---------------------------------------------------------------------------

function cmdReadingList(o) {
  need(o, 'run', 'state', 'out');
  const list = readingListOrRefuse(o);
  const names = clinicNames(ROOT);
  const views = list.pages.map((p) => {
    const view = readerView(p.page, p.facts);
    return {
      chars: view.chars,
      page: {
        url: p.url, finalUrl: p.finalUrl, fetchedAt: p.fetchedAt, truncated: view.truncated,
        lines: view.lines, dataLines: view.dataLines,
        facts: p.facts.map(({ fact, v }) => factEntry(fact, v, names, p.page)),
      },
    };
  });
  const out = path.resolve(o.out);
  const packDir = path.join(out, 'packs');
  fs.mkdirSync(packDir, { recursive: true });
  for (const f of fs.readdirSync(packDir)) if (/^pack-\d+\.json$/.test(f)) fs.unlinkSync(path.join(packDir, f));
  const packs = packPages(views);
  const index = { runId: list.runId, packs: [], counts: { pages: list.pages.length, facts: 0, truncatedPages: 0, chars: 0, byVerdict: {} }, missing: list.missing };
  packs.forEach((group, k) => {
    const pack = String(k + 1).padStart(3, '0');
    const file = path.join(packDir, `pack-${pack}.json`);
    writeJson(file, { pack, pages: group.map((g) => g.page) });
    const facts = group.flatMap((g) => g.page.facts.map((f) => f.factId));
    const chars = group.reduce((n, g) => n + g.chars, 0);
    index.packs.push({ pack, file: path.relative(out, file), pages: group.length, chars, facts });
    index.counts.facts += facts.length;
    index.counts.chars += chars;
    for (const g of group) {
      if (g.page.truncated) index.counts.truncatedPages++;
      for (const f of g.page.facts) index.counts.byVerdict[f.verdict] = (index.counts.byVerdict[f.verdict] || 0) + 1;
    }
  });
  index.counts.packs = packs.length;
  writeJson(path.join(out, 'index.json'), index);
  console.log(`run ${list.runId}: ${index.counts.facts} facts on ${index.counts.pages} pages (${index.counts.truncatedPages} cut to windows), ${packs.length} packs, ${index.counts.chars} characters -> ${out}`);
  if (list.missing.length) console.log(`${list.missing.length} facts left out (no saved page): see index.json "missing"`);
  console.log(index.counts.byVerdict);
}

// ---------------------------------------------------------------------------
// check-readings
// ---------------------------------------------------------------------------

/** Readings from a file (a JSON array, one JSON object, or one object per line) or every
 *  .json / .jsonl file of a directory. */
function readReadings(p) {
  if (!fs.existsSync(p)) throw new Refused(`--readings ${p} does not exist`);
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

/** Check readings against a reading list: { runId, items, rejected, stats }. Two readings
 *  for one fact that disagree are both rejected; identical copies count once. */
export function checkReadings(list, readings) {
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
  return { runId: list.runId, items, rejected, stats: { readings: readings.length, facts: by.size, accepted: items.length, rejected: rejected.length, byAction, flagged } };
}

function cmdCheckReadings(o) {
  need(o, 'run', 'state', 'readings', 'out');
  const list = readingListOrRefuse(o);
  const result = checkReadings(list, readReadings(path.resolve(o.readings)));
  writeJson(path.resolve(o.out), result);
  console.log(`run ${result.runId}: ${result.stats.readings} readings, ${result.stats.accepted} accepted, ${result.stats.rejected} rejected -> ${path.resolve(o.out)}`);
  console.log(result.stats);
}

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
const priceText = (r) => `${r.display} (${r.low ?? ''}${r.high != null && r.high !== r.low ? `–${r.high}` : ''}${r.currency ? ` ${r.currency}` : ''})`;

export function applyPlan({ runDir, stateDir, accepted, date, root, dryRun }) {
  const stores = loadStores(root);
  const bad = stores.filter((s) => !s.roundTrip);
  if (bad.length) throw new Refused(`stores that do not round-trip (nothing written):\n${bad.map((s) => `- ${s.rel}: ${s.problem}`).join('\n')}`);
  let rows;
  try { rows = rowsByFactId(root, stores); } catch (e) {
    if (e instanceof ExportError || e instanceof StoreFormatError) throw new Refused(`the stores cannot be read as facts: ${e.message}`);
    throw e;
  }
  const run = loadRun(runDir);
  if (accepted.runId !== run.runId) throw new Refused(`the accepted file is from run ${accepted.runId}, not ${run.runId}`);
  const snaps = openSnapshots(stateDir);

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
  const recheck = checkReadings(buildReadingList(runDir, stateDir), asReadings);
  refused.push(...recheck.rejected);
  const givenFlags = new Map(given.map((it) => [it.factId, Array.isArray(it.flags) ? it.flags.filter((f) => typeof f === 'string') : []]));
  const checked = recheck.items.map((it) => ({ ...it, flags: [...new Set([...it.flags, ...(givenFlags.get(it.factId) || [])])] }));

  // the plan: dates of facts the run confirmed in code, and the accepted readings that change something
  const confirmed = [...run.verdicts.values()].filter((v) => v.kind === 'clinic-price' && CODE_CONFIRMED.has(verdictKey(v)));
  const readings = checked.filter((it) => it.action !== 'none');
  const readIds = new Set(readings.map((it) => it.factId));
  const planIds = [...confirmed.map((v) => v.id).filter((id) => !readIds.has(id)), ...readIds];
  const stale = planIds.filter((id) => !rows.has(id));
  if (stale.length) throw new Refused(`the plan is stale: ${stale.length} of its ${planIds.length} fact ids are not in the stores as they are now (first: ${stale.slice(0, 5).join(', ')}). Run the verifier again.`);

  const names = new Map([...clinicNames(ROOT), ...clinicNames(root)]);
  const nameOf = (r) => names.get(r.clinicId) || r.clinicId;
  const service = (r) => r.serviceLabel || r.serviceKey;
  const work = new Map(stores.map((s) => [s.rel, s.store.rows.map((r) => structuredClone(r))]));
  const removed = new Set(); // "rel#index"
  const rep = { dated: 0, quoteUpgrades: [], quoteKept: [], confirmed: [], changed: [], removed: [], moved: [], manual: [], refused };
  const later = (a, b) => (!a || b > a ? b : a); // asOf never moves backwards

  for (const v of confirmed) {
    if (readIds.has(v.id)) continue;
    const { rel, index, fact } = rows.get(v.id);
    const row = work.get(rel)[index];
    row.asOf = later(row.asOf, date);
    rep.dated++;
    if (verdictKey(v) === 'confirmed:item-line' && v.itemLine) {
      // the item line becomes the quote only if it passes every check a "current" reading
      // of it would, with no flag
      const p = pageOf(run, snaps, v.id);
      const page = p.text != null ? preparePage(p.text) : null;
      const res = page ? checkReading({ outcome: 'current', quote: v.itemLine }, fact, page, p.text, { v, url: p.url, finalUrl: p.finalUrl }) : null;
      const why = !page ? 'no saved page' : !res.ok ? res.why : res.item.flags.length ? `flagged ${res.item.flags.join(', ')}` : null;
      if (why) rep.quoteKept.push({ row, why, line: v.itemLine });
      else { rep.quoteUpgrades.push({ row, old: row.citation.quote, line: v.itemLine }); row.citation = { ...row.citation, quote: v.itemLine }; }
    }
  }

  for (const it of readings) {
    const { rel, index } = rows.get(it.factId);
    const row = work.get(rel)[index];
    const v = run.verdicts.get(it.factId);
    if (it.flags.includes('needs-human') || it.flags.includes('item-words-missing')) { rep.manual.push({ row, factId: it.factId, why: `${it.action}: flagged ${(it.flags || []).join(', ')}${it.action === 'change' ? ` (new price ${it.low}–${it.high} against ${row.low}–${row.high})` : ''}${it.note ? `; reader's note: ${it.note}` : ''}` }); continue; }
    const moved = v?.verdict === 'page-moved' ? pageOf(run, snaps, it.factId).finalUrl : null;
    const moveUrl = () => {
      if (moved && moved !== row.citation.url) { rep.moved.push({ row, from: row.citation.url, to: moved }); row.citation = { ...row.citation, url: moved }; }
    };
    if (it.action === 'confirm') {
      row.asOf = later(row.asOf, date);
      row.citation = { ...row.citation, quote: it.quote };
      moveUrl();
      rep.confirmed.push({ row, factId: it.factId });
    } else if (it.action === 'change') {
      const display = rewriteDisplay(row.display, row.low, row.high, it.low, it.high);
      if (!writable(it.low) || !writable(it.high)) { rep.manual.push({ row, factId: it.factId, why: `change to ${it.low}–${it.high}: the number cannot be written exactly` }); continue; }
      if (display === null) { rep.manual.push({ row, factId: it.factId, why: `change to ${it.low}${it.high !== it.low ? `–${it.high}` : ''}: the display "${row.display}" does not hold exactly the old price, so it is not rewritten` }); continue; }
      const old = { ...row, citation: { ...row.citation } };
      Object.assign(row, { display, low: it.low, high: it.high, asOf: date });
      row.citation = { ...row.citation, quote: it.quote };
      moveUrl();
      rep.changed.push({ old, row, factId: it.factId });
    } else if (it.action === 'remove') {
      removed.add(`${rel}#${index}`);
      rep.removed.push({ row, factId: it.factId, note: it.note });
    } else {
      rep.manual.push({ row, factId: it.factId, why: `unknown action ${it.action}` });
    }
  }

  // stores that changed: header row count, the maintained-in-place line, rows sorted as merge_to_ts.py sorts them
  const written = [];
  for (const s of stores) {
    const next = work.get(s.rel).filter((_, i) => !removed.has(`${s.rel}#${i}`));
    const store = { ...s.store, rows: next };
    const unchanged = renderStore({ ...s.store, rows: next }) === s.src;
    if (unchanged) continue;
    store.prefix = updateHeader(s.store.prefix, next.length, date);
    const text = renderStore(store);
    if (renderStore(parseStore(text)) !== text) throw new Refused(`${s.rel}: the corrected store does not round-trip; nothing written`);
    written.push({ file: s.file, rel: s.rel, text, rows: next.length, before: s.store.rows.length });
  }
  if (!dryRun) for (const w of written) fs.writeFileSync(w.file, w.text);

  // the report: the text of the pull request
  const md = [];
  md.push(`# Price corrections from freshness run ${run.runId}`, '');
  md.push(`Date: ${date}. ${dryRun ? 'Dry run: no store was written.' : `Stores written: ${written.map((w) => `\`${w.rel}\``).join(', ') || 'none'}.`} Nothing is published until this pull request is merged.`, '');
  md.push('Each price change and each confirmation by a reading rests on a quote that code found word for word in the page the verifier saved, holding the price; dates of rows the verifier confirmed in code move with no reading. A reading that failed a check changed nothing (see "Rejected readings").', '');
  md.push('## Counts', '', '| What | Rows |', '|---|---|');
  md.push(`| Date moved: confirmed by the verifier in code | ${rep.dated} |`);
  md.push(`| Quote replaced by the verifier's item line | ${rep.quoteUpgrades.length} |`);
  md.push(`| Confirmed by a reading (date and quote) | ${rep.confirmed.length} |`);
  md.push(`| Price changed | ${rep.changed.length} |`);
  md.push(`| Row removed | ${rep.removed.length} |`);
  md.push(`| Address moved | ${rep.moved.length} |`);
  md.push(`| Left for a person | ${rep.manual.length} |`);
  md.push(`| Item line not used as a quote (date moved, quote kept) | ${rep.quoteKept.length} |`);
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
    const total = written.reduce((n, w) => n + w.rows, 0) + stores.filter((s) => !written.some((w) => w.rel === s.rel)).reduce((n, s) => n + s.store.rows.length, 0);
    md.push('', `Removing rows lowers the clinic-price count to ${total}: lower the \`clinic-price\` floor in \`scripts/freshness/export-floors.json\` in the same pull request, or the next export fails.`);
  } else md.push('None.');
  md.push('', '## Moved addresses', '');
  if (rep.moved.length) {
    md.push('| Clinic | Service | Old address | New address |', '|---|---|---|---|');
    for (const m of rep.moved) md.push(`| ${cell(nameOf(m.row))} | ${cell(service(m.row))} | ${cell(m.from)} | ${cell(m.to)} |`);
  } else md.push('None.');
  md.push('', '## Left for a person', '');
  if (rep.manual.length) {
    md.push('| Clinic | Service | Fact | Why |', '|---|---|---|---|');
    for (const m of rep.manual) md.push(`| ${cell(nameOf(m.row))} | ${cell(service(m.row))} | ${cell(m.factId)} | ${cell(m.why)} |`);
  } else md.push('None.');
  md.push('', '## Item lines not used as quotes', '');
  if (rep.quoteKept.length) {
    md.push('The verifier confirmed these rows from a line of the page; their date moved, but the line failed the quote check, so the stored quote stays.', '');
    md.push('| Clinic | Service | Why | Line |', '|---|---|---|---|');
    for (const q of rep.quoteKept) md.push(`| ${cell(nameOf(q.row))} | ${cell(service(q.row))} | ${cell(q.why)} | ${cell(q.line)} |`);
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
  const root = path.resolve(typeof o.root === 'string' ? o.root : ROOT);
  const { md, rep, written } = applyPlan({ runDir: path.resolve(o.run), stateDir: path.resolve(o.state), accepted, date: o.date, root, dryRun: !!o['dry-run'] });
  const reportFile = path.join(path.dirname(path.resolve(o.accepted)), 'apply-report.md');
  fs.writeFileSync(reportFile, md);
  console.log(`${o['dry-run'] ? 'dry run: ' : ''}${rep.dated} dates moved, ${rep.quoteUpgrades.length} quotes upgraded, ${rep.confirmed.length} confirmed, ${rep.changed.length} changed, ${rep.removed.length} removed, ${rep.moved.length} moved, ${rep.manual.length} for a person, ${rep.refused.length} refused at apply; ${written.length} stores ${o['dry-run'] ? 'would change' : 'written'}`);
  console.log(`report: ${reportFile}`);
}

// ---------------------------------------------------------------------------

const COMMANDS = { 'reading-list': cmdReadingList, 'check-readings': cmdCheckReadings, apply: cmdApply };
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const o = args(process.argv.slice(2));
  const cmd = COMMANDS[o._[0]];
  if (!cmd) {
    console.log('usage: corrections.mjs reading-list --run DIR --state DIR --out DIR | check-readings --run DIR --state DIR --readings FILE|DIR --out FILE | apply --run DIR --state DIR --accepted FILE --date YYYY-MM-DD [--root DIR] [--dry-run]');
    process.exit(o._[0] ? 1 : 0);
  }
  try { cmd(o); } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error(e.message);
    process.exit(2);
  }
}
