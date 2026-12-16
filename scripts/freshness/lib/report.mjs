// Run report (JSON) and digest (markdown, at most 30 lines; about 20 today).
import { PRICE_KINDS } from './due.mjs';

const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const vkey = (v) => v.verdict + (v.match ? `:${v.match}` : '');

/**
 * checked: [{ fact, v, fetched }] for this run. sources: [{url, host, result}].
 * stateFacts: rows of the facts table after the run (for the oldest facts).
 */
export function buildReport({ runId, mode, started, finished, checked, sources, stateFacts, changeQueue, priceFp, ledgers = { checked: false, dirs: [], facts: 0 }, retired = 0, network = null }) {
  const byKind = {}, byFamily = {}, reasons = {};
  const guideNumbers = {};
  const numbersToCheck = [];
  const blockedHosts = {};
  for (const { fact, v } of checked) {
    byKind[fact.kind] ??= {}; inc(byKind[fact.kind], vkey(v));
    byFamily[fact.family] ??= {}; inc(byFamily[fact.family], vkey(v));
    if (v.verdict === 'no-verdict') { reasons[fact.kind] ??= {}; inc(reasons[fact.kind], v.reason); }
    if (fact.kind === 'guide-number') {
      guideNumbers[fact.entity] ??= { found: 0, onlyInData: 0, notFound: 0, noVerdict: 0 };
      const g = guideNumbers[fact.entity];
      // a number only in a page's embedded data is neither found nor not found (decision D)
      if (v.verdict === 'value-found') g.found++; else if (v.verdict === 'number-present') g.onlyInData++; else if (v.verdict === 'not-found') g.notFound++; else g.noVerdict++;
      if (v.verdict === 'not-found') numbersToCheck.push({ id: fact.id, guide: fact.entity, value: fact.value, sentence: fact.context, sources: fact.sources });
    }
  }
  const byClass = {};
  for (const s of sources) {
    inc(byClass, s.result.class);
    if (s.result.class === 'blocked') {
      blockedHosts[s.host] ??= { addresses: 0, facts: 0, detail: new Set() };
      blockedHosts[s.host].addresses++;
      blockedHosts[s.host].facts += s.factCount || 0;
      blockedHosts[s.host].detail.add(s.result.detail || 'refused');
    }
  }
  const now = finished;
  const oldest = stateFacts
    .filter((f) => PRICE_KINDS.has(f.kind) && f.kind !== 'guide-number')
    .map((f) => {
      const fact = JSON.parse(f.fact_json);
      const readMs = fact.readOn ? Date.parse(fact.readOn) : null;
      const last = Math.max(f.last_confirmed || 0, readMs || 0) || null;
      return { id: f.id, kind: f.kind, entity: f.entity, publishedIn: f.published_in, url: f.url, value: fact.value, readOn: fact.readOn, lastVerdict: f.last_verdict, lastSupported: last ? new Date(last).toISOString().slice(0, 10) : null, ageDays: last ? Math.floor((now - last) / 86400000) : null };
    })
    .sort((a, b) => (b.ageDays ?? 1e9) - (a.ageDays ?? 1e9));
  const toCheckByGuide = Object.entries(guideNumbers)
    .map(([slug, g]) => ({ slug, ...g }))
    .sort((a, b) => b.notFound - a.notFound || b.noVerdict - a.noVerdict);
  const blockers = Object.entries(blockedHosts)
    .map(([host, b]) => ({ host, addresses: b.addresses, facts: b.facts, detail: [...b.detail].join(', ') }))
    .sort((a, b) => b.facts - a.facts || b.addresses - a.addresses);
  // clinic-site rows past the 90-day window (seo-pricing-batch Gate P5), counted by the date
  // the row was read and whether this run re-confirmed it
  const prices = checked.filter((c) => c.fact.kind === 'clinic-price');
  const past90 = prices.filter((c) => c.fact.readOn && now - Date.parse(c.fact.readOn) > 90 * 86400000);
  // confirmed by sub-class, and stored quotes that cannot tie the price to the item by
  // themselves (only an amount): how many a line of the page tied to their item
  const confirmed = {};
  for (const c of prices) if (c.v.verdict === 'confirmed') inc(confirmed, c.v.match || 'exact');
  const read = prices.filter((c) => c.v.quote);
  const amountOnly = read.filter((c) => c.v.quote === 'amount-only');
  const tied = (list) => list.filter((c) => c.v.verdict === 'confirmed' && c.v.match === 'item-line').length;
  return {
    runId, mode,
    started: new Date(started).toISOString(), finished: new Date(finished).toISOString(),
    durationMin: Math.round((finished - started) / 6000) / 10,
    sources: { total: sources.length, hosts: new Set(sources.map((s) => s.host)).size, byClass },
    facts: { total: checked.length, byKind, byFamily, noVerdictReasons: reasons },
    clinicPriceWindow: {
      rowsReadOver90DaysAgo: past90.length,
      ofThoseReconfirmedNow: past90.filter((c) => c.v.verdict === 'confirmed').length,
    },
    clinicPriceConfirmed: confirmed,
    clinicPriceQuotes: {
      read: read.length,
      amountOnly: amountOnly.length,
      amountOnlyTiedToItem: tied(amountOnly),
      amountOnlyNotTied: amountOnly.length - tied(amountOnly),
      priceNotInQuote: read.filter((c) => c.v.quote === 'price-not-in-quote').length,
    },
    priceFingerprint: priceFp,
    changeQueue: changeQueue.length,
    changeQueueBy: changeQueue.reduce((o, q) => { inc(o, `${q.priority}:${q.reason}`); return o; }, {}),
    // dead: 404/410/no such domain on two runs 20 hours apart; failing once: the first such run
    deadLinks: checked.filter((c) => c.v.verdict === 'dead').map((c) => ({ kind: c.fact.kind, entity: c.fact.entity, url: c.fact.url, reason: c.v.reason, failingSince: c.v.failingSince })),
    failingLinks: checked.filter((c) => c.v.verdict === 'failing-once').map((c) => ({ kind: c.fact.kind, entity: c.fact.entity, url: c.fact.url, reason: c.v.reason })),
    movedToHome: checked.filter((c) => c.v.verdict === 'moved-to-home').map((c) => ({ kind: c.fact.kind, entity: c.fact.entity, url: c.fact.url, finalUrl: c.v.finalUrl })),
    movedOffSite: checked.filter((c) => c.v.verdict === 'moved-off-site').map((c) => ({ kind: c.fact.kind, entity: c.fact.entity, url: c.fact.url, finalUrl: c.v.finalUrl })),
    network,
    movedPages: sources.filter((s) => s.result.class === 'moved').map((s) => ({ url: s.url, finalUrl: s.result.finalUrl, facts: s.factCount })),
    oldest: oldest.slice(0, 25),
    // guide numbers no cited page carries: derived, converted or missing; code cannot tell
    numbersToCheckByGuide: toCheckByGuide.slice(0, 25),
    numbersToCheck,
    ledgers,
    retiredFacts: retired,
    blockingDomains: blockers,
  };
}

function fmtCounts(o) {
  return Object.entries(o || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
}

export function digest(r) {
  const L = [];
  L.push(`# Freshness run ${r.runId} (${r.mode})`);
  const net = r.network?.addressesFetched ? ` Network-class failures ${r.network.networkClassFailures} of ${r.network.addressesFetched}.` : '';
  L.push(`${r.finished.slice(0, 16).replace('T', ' ')} UTC, ${r.durationMin} min. ${r.sources.total} addresses on ${r.sources.hosts} hosts: ${fmtCounts(r.sources.byClass)}.${net}`);
  const ledgers = r.ledgers.checked ? `${r.ledgers.facts} facts from ${r.ledgers.dirs.join(', ')}` : 'not checked (no --ledgers given)';
  L.push(`Guide ledgers: ${ledgers}.${r.retiredFacts ? ` Retired ${r.retiredFacts} facts in state that the export no longer yields.` : ''}`);
  L.push('');
  L.push('## Facts by kind');
  for (const [k, c] of Object.entries(r.facts.byKind)) L.push(`- **${k}** (${Object.values(c).reduce((a, b) => a + b, 0)}): ${fmtCounts(c)}`);
  const nv = Object.entries(r.facts.noVerdictReasons).map(([k, c]) => `${k}: ${fmtCounts(c)}`).join('; ');
  if (nv) L.push(`- No verdict because: ${nv}`);
  const q = r.clinicPriceQuotes;
  L.push(`- Clinic prices confirmed: ${fmtCounts(r.clinicPriceConfirmed) || 'none'}. Amount-only quotes: ${q.amountOnly} on pages read, ${q.amountOnlyNotTied} not tied to their item (${q.amountOnlyTiedToItem} tied by an item line). Read over 90 days ago: ${r.clinicPriceWindow.rowsReadOver90DaysAgo}, re-confirmed now: ${r.clinicPriceWindow.ofThoseReconfirmedNow}. Change queue ${r.changeQueue}: ${fmtCounts(r.changeQueueBy)}. Price fingerprints: ${r.priceFingerprint.pages} pages, ${r.priceFingerprint.changed} changed since last run.`);
  L.push('');
  L.push('## By store or guide family (supported / number present / changed candidate, needs reading, gone, moved or dead / no verdict)');
  // three families to a line, so the digest stays well under 30 lines as families are added
  const fams = Object.entries(r.facts.byFamily).sort().map(([fam, c]) => {
    let ok = 0, weak = 0, bad = 0, nvv = 0;
    for (const [k, n] of Object.entries(c)) {
      if (/^(confirmed|value-found|alive)/.test(k)) ok += n; else if (/^number-present/.test(k)) weak += n; else if (/^(changed-candidate|needs-reading|number-gone|page-moved|words-gone|not-found|dead|moved-to-home|moved-off-site)/.test(k)) bad += n; else nvv += n;
    }
    return `${fam}: ${ok} / ${weak} / ${bad} / ${nvv}`;
  });
  for (let i = 0; i < fams.length; i += 3) L.push(`- ${fams.slice(i, i + 3).join('; ')}`);
  L.push('');
  const old = r.oldest.slice(0, 3).map((o) => `${o.entity} ${o.value} (${o.lastSupported}, ${o.lastVerdict})`).join('; ');
  L.push(`**Oldest facts (by last support):** ${old || 'none'}`);
  const g = r.numbersToCheckByGuide.filter((x) => x.notFound).slice(0, 5).map((x) => `${x.slug} ${x.notFound}/${x.found + x.onlyInData + x.notFound + x.noVerdict}`).join(', ');
  L.push(`**Numbers to check (typed in a guide, on none of its cited pages; may be derived):** ${r.numbersToCheck.length}. Most: ${g || 'none'}`);
  const b = r.blockingDomains.slice(0, 8).map((x) => `${x.host} (${x.facts} facts, ${x.detail})`).join(', ');
  L.push(`**Domains that block us (${r.blockingDomains.length}):** ${b || 'none'}`);
  return L.slice(0, 30).join('\n') + '\n';
}
