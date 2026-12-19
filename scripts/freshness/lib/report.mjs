// Run report (JSON) and digest (markdown, at most 30 lines; about 20 today).
import { PRICE_KINDS } from './due.mjs';
import { hostKey, textFromRaw } from './fetcher.mjs';
import { priceFingerprint } from './text.mjs';
import { goneConfirmed, LINK_KINDS, MULTI_SOURCE_KINDS } from './verify.mjs';

const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const vkey = (v) => v.verdict + (v.match ? `:${v.match}` : '');

/**
 * checked: [{ fact, v, fetched }] for this run. sources: [{url, host, result}].
 * stateFacts: rows of the facts table after the run (for the oldest facts).
 */
export function buildReport({ runId, mode, started, finished, checked, sources, stateFacts, stateSources = [], changeQueue, priceFp, ledgers = { checked: false, dirs: [], facts: 0 }, retired = 0, network = null }) {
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
      // a number only in a page's embedded data is neither found nor not found (decision D);
      // numberOnly (only on guides that have one): the amount alone on a guide-role page,
      // with no word of its clause
      if (v.verdict === 'value-found') g.found++; else if (v.verdict === 'number-present' && v.match === 'guide') inc(g, 'numberOnly'); else if (v.verdict === 'number-present') g.onlyInData++; else if (v.verdict === 'not-found') g.notFound++; else g.noVerdict++;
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
    .filter((f) => PRICE_KINDS.has(f.kind) && !MULTI_SOURCE_KINDS.has(f.kind))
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
    state: stateBlock(stateFacts, stateSources, finished),
  };
}

// ---------------------------------------------------------------------------
// Price fingerprints: one page against its last saved page, both read by this code
// ---------------------------------------------------------------------------

/** Most pages listed in priceFingerprint.changedPages, and most amounts per side. */
export const CHANGED_PAGES_MAX = 100;
export const AMOUNTS_MAX = 12;

/** A new tally for report.priceFingerprint. changed: pages whose price lines differ (an amount,
 *  or the words just before one); amountsChanged: of those, the pages where an amount is gone
 *  or new (the others show the same amounts with other words beside them). */
export const newPriceFpTally = () => ({ pages: 0, compared: 0, changed: 0, amountsChanged: 0, notComparable: 0, changedPages: [] });

/**
 * The prices of a page read online against the page saved at its last read, both
 * fingerprinted by the code running now (a fingerprint stored by an older text extraction
 * is never compared). prior: the source row before this run; result: this fetch; fp: the
 * fingerprint of the page read now; cache: the SnapshotCache.
 * Returns null (no earlier page to compare with), { same: true }, { notComparable: true }
 * (the saved page cannot be loaded), or { same: false, amountsGone, amountsAdded } (amounts
 * as "USD 123", at most AMOUNTS_MAX each; both empty when only the words before an amount
 * changed).
 */
export function comparePriceFingerprint(prior, result, fp, cache) {
  if (!prior?.content_hash) return null;
  if (result.class === 'not-modified' || (result.hash && result.hash === prior.content_hash)) return { same: true };
  let text = null;
  try {
    // decoded with the Content-Type it was served with, as an offline run does; bytes that
    // cannot be decoded with certainty keep the text stored at fetch time
    const raw = cache.raw(prior.content_hash);
    if (raw) text = textFromRaw(raw, prior.content_type ?? null);
    if (text == null) text = cache.text(prior.content_hash);
  } catch { text = null; }
  if (text == null) return { notComparable: true };
  const before = priceFingerprint(text);
  if (before.hash === fp.hash) return { same: true };
  const amounts = (entries) => new Set(entries.map((e) => e.slice(e.lastIndexOf('|') + 1)));
  const a = amounts(before.entries), b = amounts(fp.entries);
  return {
    same: false,
    amountsGone: [...a].filter((x) => !b.has(x)).slice(0, AMOUNTS_MAX),
    amountsAdded: [...b].filter((x) => !a.has(x)).slice(0, AMOUNTS_MAX),
  };
}

/** Add one comparison to the tally. facts: the price facts stored for the page. */
export function tallyPriceFp(t, cmp, url, facts) {
  if (!cmp) return t;
  if (cmp.notComparable) { t.notComparable++; return t; }
  t.compared++;
  if (cmp.same) return t;
  t.changed++;
  if (cmp.amountsGone.length || cmp.amountsAdded.length) t.amountsChanged++;
  if (t.changedPages.length < CHANGED_PAGES_MAX) t.changedPages.push({ url, facts, amountsGone: cmp.amountsGone, amountsAdded: cmp.amountsAdded });
  return t;
}

// ---------------------------------------------------------------------------
// State: every fact not retired, after the run, whatever the run fetched
// ---------------------------------------------------------------------------

/** No-verdict reasons of a clinic price, by group. A reason not listed is counted under
 *  otherNoVerdict with its name, never dropped. */
export const NO_VERDICT_GROUPS = {
  'not-found': 'notFound', 'dns-failure': 'notFound',
  blocked: 'blocked',
  'needs-browser': 'needsBrowser', 'prices-not-in-html': 'noPricesInHtml',
  'network-error': 'failingToLoad', timeout: 'failingToLoad', 'server-error': 'failingToLoad',
  'robots-unavailable': 'failingToLoad', deferred: 'failingToLoad',
};
const LINK_VERDICTS = { alive: 'alive', 'failing-once': 'failingOnce', dead: 'dead', 'moved-to-home': 'movedToHome', 'moved-off-site': 'movedOffSite', 'no-verdict': 'noVerdict' };

const baseVerdict = (v) => (v ? String(v).split(':')[0] : 'none');
/** { pages, rows } over fact rows (pages: distinct addresses). */
const pagesRows = (rows) => ({ pages: new Set(rows.map((r) => r.url)).size, rows: rows.length });
/** One site per server: "www." and the bare name are the same (the fetcher's hostKey). */
const siteKey = (u) => { try { return hostKey(new URL(u).hostname); } catch { return u; } };

/**
 * The condition of every fact the state holds that is not retired. stateFacts: rows of the
 * facts table (retired ones left out); stateSources: rows of the sources table; now: ms.
 *   prices     clinic-price rows: byVerdict (the stored verdict without its sub-class),
 *              noVerdictByReason, and pages and rows by condition: movedPages (page-moved to
 *              another page), movedToHomePages (page-moved because the address now lands on
 *              the site's home page: the page asked for is most likely gone), notFoundPages (no verdict because the address answered 404/410 or its domain
 *              does not exist), goneForGoodPages (of those, the ones whose address has failed
 *              that way on two checks at least 20 hours apart: the change queue's page-gone),
 *              blocked (the site refuses automated reading or its robots file disallows it;
 *              also hosts, "www." and the bare name counted as one), needsBrowser (the page
 *              answered with no readable text without scripts), noPricesInHtml (the page was
 *              read but its HTML carries no amount at all: prices drawn by scripts, or
 *              removed; a person or a browser decides), failingToLoad
 *              (network errors, timeouts, 5xx, robots.txt unavailable, deferred after a 429
 *              or 503), otherNoVerdict (any other reason, by name).
 *   links      guide-link and dossier-source rows by verdict (movedToHome: lands on the site's
 *              home page; movedOffSite: lands on another site); noVerdictByReason; other: a
 *              verdict not known here.
 *   otherFacts every other kind (guide numbers, ledger rows, provider numbers): rows and
 *              byVerdict; guide numbers and provider numbers also their details
 *              (guideNumberState, providerNumberState).
 *   sources    the addresses those facts are checked against (a guide number's candidate
 *              pages): byStatus (last fetch class), neverFetched.
 */
export function stateBlock(stateFacts, stateSources, now) {
  const srcByUrl = new Map((stateSources || []).map((s) => [s.url, s]));
  const prices = stateFacts.filter((f) => f.kind === 'clinic-price');
  const byVerdict = {}, noVerdictByReason = {};
  const groups = { notFound: [], blocked: [], needsBrowser: [], noPricesInHtml: [], failingToLoad: [], other: [] };
  for (const f of prices) {
    const v = baseVerdict(f.last_verdict);
    inc(byVerdict, v);
    if (v !== 'no-verdict') continue;
    const reason = f.last_reason || 'none';
    inc(noVerdictByReason, reason);
    groups[NO_VERDICT_GROUPS[reason] || 'other'].push(f);
  }
  const gone = groups.notFound.filter((f) => {
    const s = srcByUrl.get(f.url);
    return s && goneConfirmed({ class: s.last_status, failingSince: s.failing_since, checkedAt: s.last_fetch });
  });
  const moved = prices.filter((f) => baseVerdict(f.last_verdict) === 'page-moved');
  const otherReasons = {};
  for (const f of groups.other) inc(otherReasons, f.last_reason || 'none');
  const links = { total: 0, alive: 0, failingOnce: 0, dead: 0, movedToHome: 0, movedOffSite: 0, noVerdict: 0, other: 0, noVerdictByReason: {} };
  const otherFacts = {};
  for (const f of stateFacts) {
    // provider links are counted under otherFacts['provider-number'].links only: `links` stays
    // the links of guides and destination pages, which the daily update names as such
    if (f.kind === 'provider-link') continue;
    if (LINK_KINDS.has(f.kind)) {
      const k = LINK_VERDICTS[baseVerdict(f.last_verdict)] || 'other';
      links.total++; links[k]++;
      if (k === 'noVerdict') inc(links.noVerdictByReason, f.last_reason || 'none');
      continue;
    }
    if (f.kind === 'clinic-price') continue;
    otherFacts[f.kind] ??= { rows: 0, byVerdict: {} };
    otherFacts[f.kind].rows++;
    inc(otherFacts[f.kind].byVerdict, baseVerdict(f.last_verdict));
  }
  if (otherFacts['guide-number']) Object.assign(otherFacts['guide-number'], guideNumberState(stateFacts.filter((f) => f.kind === 'guide-number')));
  if (otherFacts['provider-number']) {
    Object.assign(otherFacts['provider-number'], providerNumberState(stateFacts.filter((f) => f.kind === 'provider-number'), stateFacts.filter((f) => f.kind === 'provider-link')));
  }
  const addresses = new Set();
  for (const f of stateFacts) {
    let urls = [f.url];
    if (MULTI_SOURCE_KINDS.has(f.kind)) {
      try { const s = JSON.parse(f.fact_json || '{}').sources; if (Array.isArray(s) && s.length) urls = s.map((x) => x.url); } catch { /* keep its url */ }
    }
    for (const u of urls) if (u) addresses.add(u);
  }
  const byStatus = {};
  let neverFetched = 0;
  for (const u of addresses) {
    const s = srcByUrl.get(u);
    if (s?.last_fetch) inc(byStatus, s.last_status || 'none'); else neverFetched++;
  }
  return {
    asOf: new Date(now).toISOString(),
    prices: {
      rows: prices.length,
      byVerdict,
      noVerdictByReason,
      movedPages: pagesRows(moved.filter((f) => f.last_reason !== 'moved-to-home')),
      movedToHomePages: pagesRows(moved.filter((f) => f.last_reason === 'moved-to-home')),
      notFoundPages: pagesRows(groups.notFound),
      goneForGoodPages: pagesRows(gone),
      blocked: { hosts: new Set(groups.blocked.map((f) => siteKey(f.url))).size, ...pagesRows(groups.blocked) },
      needsBrowser: pagesRows(groups.needsBrowser),
      noPricesInHtml: pagesRows(groups.noPricesInHtml),
      failingToLoad: pagesRows(groups.failingToLoad),
      otherNoVerdict: { ...pagesRows(groups.other), reasons: otherReasons },
    },
    links,
    otherFacts,
    sources: { total: addresses.size, byStatus, neverFetched },
  };
}

/** Most examples listed under otherFacts["guide-number"].wentMissing. */
export const WENT_MISSING_MAX = 50;

/**
 * Guide numbers in the state, beyond byVerdict:
 *   foundOn       value-found by where: primary (a link of its own sentence or row),
 *                 alternative (another link of its paragraph), guide (another link of the guide)
 *   noSource      no verdict for want of a page: guideLinksNoPage (the guide links no outside
 *                 page), noLinkedPageReadable (none of the guide's linked pages could be read),
 *                 foundPageUnread (the page it was found on before could not be read this run)
 *   wentMissing   value-found on an earlier run and not-found now: count, and the most recent
 *                 (at most WENT_MISSING_MAX) as { guide, amount, clause, since } (since: the
 *                 date it was first seen missing)
 */
export function guideNumberState(rows) {
  const foundOn = { primary: 0, alternative: 0, guide: 0 };
  for (const f of rows) {
    const [v, m] = String(f.last_verdict || '').split(':');
    if (v === 'value-found') inc(foundOn, m || 'unknown');
  }
  const nv = (reason) => rows.filter((f) => baseVerdict(f.last_verdict) === 'no-verdict' && f.last_reason === reason).length;
  const gone = rows.filter((f) => baseVerdict(f.last_verdict) === 'not-found' && f.last_confirmed && f.first_seen_missing)
    .sort((a, b) => b.first_seen_missing - a.first_seen_missing || String(a.id).localeCompare(String(b.id)));
  const examples = gone.slice(0, WENT_MISSING_MAX).map((f) => {
    let fact = {};
    try { fact = JSON.parse(f.fact_json || '{}'); } catch { /* keep the row's own fields */ }
    return { guide: f.entity, amount: fact.value ?? null, clause: fact.context ?? null, since: new Date(f.first_seen_missing).toISOString().slice(0, 10) };
  });
  return {
    foundOn,
    noSource: { guideLinksNoPage: nv('guide-links-no-page'), noLinkedPageReadable: nv('no-linked-page-readable'), foundPageUnread: nv('found-page-unread') },
    wentMissing: { count: gone.length, examples },
  };
}

/** The per-listing roll-up of provider numbers: { total, allFound, someNotFound,
 *  notReadable, other } over listings with at least one exported amount. allFound: every
 *  amount value-found; someNotFound: at least one not-found; notReadable: no amount has a
 *  verdict other than no-verdict; other: the rest (an amount only as a number, say). */
function providerRollup(list) {
  const r = { total: 0, allFound: 0, someNotFound: 0, notReadable: 0, other: 0 };
  for (const l of list) {
    r.total++;
    if (l.found === l.total) r.allFound++;
    else if (l.notFound) r.someNotFound++;
    else if (l.noVerdict === l.total) r.notReadable++;
    else r.other++;
  }
  return r;
}

/**
 * Amounts typed in the provider listings (provider-number rows), beyond byVerdict. They appear
 * on the provider's site or not; this check does not tie an amount to its item.
 *   foundOn          value-found by the role of the page: listing (the listing's url), pricing
 *                    (a pricing page of its site from the watchlist), store (a page a price row
 *                    of the same clinic id cites)
 *   numberPresent    number-present by match: amount-only (beside no word of its field),
 *                    structured-data (only in a page's embedded data)
 *   noVerdictByReason
 *   links            the listings' links (provider-link rows): total, byVerdict; listings: how
 *                    many listings the state holds a link for
 *   listings         the per-listing roll-up (providerRollup), and the same byCategory and
 *                    byLastVerifiedMonth (the month of the listing's "Last verified" date)
 *   toCheck          listings with amounts not found, most first: { slug, notFound, total }
 */
export function providerNumberState(rows, linkRows = []) {
  const foundOn = { listing: 0, pricing: 0, store: 0 };
  const numberPresent = {};
  const noVerdictByReason = {};
  const bySlug = new Map();
  for (const f of rows) {
    const [v, m] = String(f.last_verdict || '').split(':');
    let fact = {};
    try { fact = JSON.parse(f.fact_json || '{}'); } catch { /* keep the row's own fields */ }
    if (v === 'value-found') inc(foundOn, m || 'unknown');
    else if (v === 'number-present') inc(numberPresent, m || 'unknown');
    else if (v === 'no-verdict') inc(noVerdictByReason, f.last_reason || 'none');
    const slug = fact.slug || f.entity;
    if (!bySlug.has(slug)) bySlug.set(slug, { slug, category: fact.category || 'none', month: String(fact.lastVerified || '').slice(0, 7) || 'none', total: 0, found: 0, notFound: 0, noVerdict: 0 });
    const l = bySlug.get(slug);
    l.total++;
    if (v === 'value-found') l.found++; else if (v === 'not-found') l.notFound++; else if (v === 'no-verdict' || !v) l.noVerdict++;
  }
  const list = [...bySlug.values()];
  const group = (key) => {
    const g = {};
    for (const l of list) { g[l[key]] ??= []; g[l[key]].push(l); }
    return Object.fromEntries(Object.keys(g).sort().map((k) => [k, providerRollup(g[k])]));
  };
  const linkVerdicts = {};
  const linkSlugs = new Set();
  for (const f of linkRows) {
    inc(linkVerdicts, baseVerdict(f.last_verdict));
    try { linkSlugs.add(JSON.parse(f.fact_json || '{}').slug || f.entity); } catch { linkSlugs.add(f.entity); }
  }
  return {
    foundOn,
    numberPresent,
    noVerdictByReason,
    links: { total: linkRows.length, listings: linkSlugs.size, byVerdict: linkVerdicts },
    listings: providerRollup(list),
    byCategory: group('category'),
    byLastVerifiedMonth: group('month'),
    toCheck: list.filter((l) => l.notFound).sort((a, b) => b.notFound - a.notFound || (a.slug < b.slug ? -1 : 1)).map((l) => ({ slug: l.slug, notFound: l.notFound, total: l.total })),
  };
}

/** The provider-listing state in words. */
export function providerSentence(p) {
  const b = p.byVerdict || {};
  const lv = p.links.byVerdict || {};
  const r = p.listings;
  const most = p.toCheck.slice(0, 3).map((t) => `${t.slug} ${t.notFound}/${t.total}`).join(', ');
  return `${plural(p.links.listings, 'listing')}; their links: alive ${lv.alive || 0}, failing once ${lv['failing-once'] || 0}, dead ${lv.dead || 0}, to a home page ${lv['moved-to-home'] || 0}, to another site ${lv['moved-off-site'] || 0}, no verdict ${lv['no-verdict'] || 0}. ${plural(p.rows, 'amount')} typed in the prices of ${plural(r.total, 'listing')}: appear on the provider's site ${b['value-found'] || 0} (on the listing's page ${p.foundOn.listing}, on a pricing page of its site ${p.foundOn.pricing}, on a page a price row cites ${p.foundOn.store}); number only ${b['number-present'] || 0} (beside no word of its field ${p.numberPresent['amount-only'] || 0}, only in embedded data ${p.numberPresent['structured-data'] || 0}); on none of the pages that could be read ${b['not-found'] || 0}; no verdict ${b['no-verdict'] || 0}${Object.keys(p.noVerdictByReason).length ? ` (${fmtCounts(p.noVerdictByReason)})` : ''}. By listing: every amount appears ${r.allFound}, at least one on none of the pages read ${r.someNotFound}, no page readable ${r.notReadable}, other ${r.other}${most ? `. Most not found: ${most}` : ''}. An amount that appears is not tied to its item.`;
}

/** The guide-number state in words. */
export function guideNumberSentence(g) {
  const b = g.byVerdict || {};
  const ex = g.wentMissing.examples.slice(0, 3).map((e) => `${e.guide} ${e.amount} (since ${e.since})`).join('; ');
  return `${plural(g.rows, 'amount')} typed in the guides: value found ${b['value-found'] || 0} (on a link of its own sentence ${g.foundOn.primary}, of its paragraph ${g.foundOn.alternative}, on another link of the guide ${g.foundOn.guide}); number only ${b['number-present'] || 0}; on none of its pages that could be read ${b['not-found'] || 0}; no verdict ${b['no-verdict'] || 0}, of them ${g.noSource.guideLinksNoPage} in guides that link no outside page, ${g.noSource.noLinkedPageReadable} whose linked pages could not be read and ${g.noSource.foundPageUnread} whose page of an earlier find could not be read. Went missing since an earlier run: ${g.wentMissing.count}${ex ? ` (${ex})` : ''}.`;
}

function fmtCounts(o) {
  return Object.entries(o || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The price-fingerprint counts in words. */
export function fpSentence(p) {
  if (!p) return 'Price fingerprints: not available.';
  if (p.compared == null) return `Price fingerprints: ${p.pages} pages, ${p.changed} changed since last run (compared with stored fingerprints).`;
  const ex = (p.changedPages || []).slice(0, 3).map((c) => `${c.url} (gone ${c.amountsGone.join(', ') || 'none'}; new ${c.amountsAdded.join(', ') || 'none'})`).join('; ');
  const words = p.amountsChanged == null ? '' : `: ${p.amountsChanged} with an amount gone or new, ${p.changed - p.amountsChanged} with the same amounts and other words beside them`;
  return `Price fingerprints: ${plural(p.pages, 'page')} with prices read; ${p.compared} compared with their last saved page, both read by this code; ${p.changed} show different price lines${words}${ex ? ` (${ex})` : ''}; ${p.notComparable} could not be compared (last saved page missing). A different fingerprint is a reason to read the page, not a price change.`;
}

/** The state block in words. */
export function stateSentence(s) {
  const p = s.prices, l = s.links;
  return `${plural(p.rows, 'clinic price')}: ${fmtCounts(p.byVerdict)}. Moved to another page ${p.movedPages.pages} pages (${p.movedPages.rows} prices); to the site's home page ${p.movedToHomePages.pages} (${p.movedToHomePages.rows}); not found ${p.notFoundPages.pages} (${p.notFoundPages.rows}), of them on two checks a day apart ${p.goneForGoodPages.pages}; blocked ${p.blocked.rows} prices on ${p.blocked.hosts} sites; need a browser ${p.needsBrowser.pages} pages; no amount in the HTML ${p.noPricesInHtml.pages} pages; failing to load ${p.failingToLoad.pages} pages; other no verdict ${p.otherNoVerdict.rows}. Links ${l.total}: alive ${l.alive}, failing once ${l.failingOnce}, dead ${l.dead}, to a home page ${l.movedToHome}, to another site ${l.movedOffSite}, no verdict ${l.noVerdict}. Addresses ${s.sources.total}, never fetched ${s.sources.neverFetched}.`;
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
  L.push(`- Clinic prices confirmed: ${fmtCounts(r.clinicPriceConfirmed) || 'none'}. Amount-only quotes: ${q.amountOnly} on pages read, ${q.amountOnlyNotTied} not tied to their item (${q.amountOnlyTiedToItem} tied by an item line). Read over 90 days ago: ${r.clinicPriceWindow.rowsReadOver90DaysAgo}, re-confirmed now: ${r.clinicPriceWindow.ofThoseReconfirmedNow}. Change queue ${r.changeQueue}: ${fmtCounts(r.changeQueueBy)}.`);
  L.push(`- ${fpSentence(r.priceFingerprint)}`);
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
  const g = r.numbersToCheckByGuide.filter((x) => x.notFound).slice(0, 5).map((x) => `${x.slug} ${x.notFound}/${x.found + x.onlyInData + (x.numberOnly || 0) + x.notFound + x.noVerdict}`).join(', ');
  L.push(`**Numbers to check (typed in a guide, on none of its cited pages; may be derived):** ${r.numbersToCheck.length}. Most: ${g || 'none'}`);
  const b = r.blockingDomains.slice(0, 8).map((x) => `${x.host} (${x.facts} facts, ${x.detail})`).join(', ');
  L.push(`**Domains that block us (${r.blockingDomains.length}):** ${b || 'none'}`);
  if (r.state) L.push(`**State after this run (every fact, not only this run's):** ${stateSentence(r.state)}`);
  const gs = r.state?.otherFacts?.['guide-number'];
  if (gs?.foundOn) L.push(`**Guide amounts (state):** ${guideNumberSentence(gs)}`);
  const ps = r.state?.otherFacts?.['provider-number'];
  if (ps?.foundOn) L.push(`**Provider listings (state):** ${providerSentence(ps)}`);
  return L.slice(0, 30).join('\n') + '\n';
}
