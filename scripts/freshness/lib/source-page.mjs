// The page of a reading's sourceUrl (version 2 of the corrections tool, part A): another
// saved page of the clinic's own site. check-readings and apply resolve it here; checkReading
// then checks the quote against it with every rule. No network: only pages already saved are
// read (a reader page that fetch-page saved, or a page the verifier saved).
import { preparePage } from './text.mjs';
import { landedOnHome } from './fetcher.mjs';
import { readerVersions, readerPageText, signedByFetchPage, utcDay } from './reader-fetch.mjs';
import { clinicSites, sharedHosts, allowedHosts, hostKeyOf, pathKey } from './websites.mjs';

/**
 * What resolving needs, built once per check: { stateDir, snaps, sites, shared, cited, run }.
 * run: loadRun's run (its facts: the clinic-price rows). snaps: openSnapshots(stateDir).
 * root: the repository whose scripts/ingest id maps give the clinics' websites.
 */
export function sourceContext({ run, snaps, stateDir, root }) {
  const { sites, files } = clinicSites(root);
  const rows = [...run.facts.values()].filter((f) => f.kind === 'clinic-price' && f.row).map((f) => f.row);
  // the paths each clinic id (with its places) already cites, and where they now land
  const cited = new Map();
  for (const r of rows) {
    const k = citeKey(r);
    if (!cited.has(k)) cited.set(k, new Set());
    for (const u of [r.citation?.url, snaps.sources.get(r.citation?.url)?.final_url]) if (u) cited.get(k).add(`${hostKeyOf(u)}${pathKey(u)}`);
  }
  return { stateDir, snaps, sites, sitesKnown: files.length > 0, shared: sharedHosts(rows, sites), cited, run };
}
const citeKey = (r) => JSON.stringify([r.clinicId, r.places ?? null]);

const HOME = /^\/(?:index\.\w+|home|default\.aspx)?\/?$/i;
const isHome = (u) => { try { return HOME.test(new URL(u).pathname); } catch { return false; } };

/** The address a row cites for a page: its final address without a fragment and without
 *  utm_*, gclid and fbclid parameters. */
export function citeUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    for (const k of [...x.searchParams.keys()]) if (/^(?:utm_\w+|gclid|fbclid)$/i.test(k)) x.searchParams.delete(k);
    return x.href;
  } catch { return u; }
}

/**
 * The page of a reading's sourceUrl, for a fact: { page (prepared), text, url, finalUrl,
 * hash, savedAt (ISO), pageDay, rendered, reader (a fetch-page page), flags } or { why }.
 * stored: the run's page of the fact ({ url, finalUrl }).
 * Flags: new-address always; home-page; rendered; off-site-host (the host is allowed only
 * because the stored address now lands there); shared-host (a host several clinic ids use, or
 * a row with places, and a path no row of this clinic and places cites).
 */
export function resolveSource(sc, reading, fact, stored = {}) {
  const row = fact.row;
  const url = String(reading.sourceUrl);
  const finals = [stored.finalUrl, sc.snaps.sources.get(row.citation?.url)?.final_url, sc.snaps.sources.get(fact.url)?.final_url].filter(Boolean);
  const allowed = allowedHosts(row, { sites: sc.sites, finalUrls: finals });
  const list = () => [...allowed.keys()].join(', ') || 'none';
  const host = hostKeyOf(url);
  if (!host || !allowed.has(host)) return { why: `other-site: ${host} is not the clinic's site (${list()})${sc.sitesKnown ? '' : '; the clinics\' websites could not be read (scripts/ingest/id_map.json), so only the stored address and where it lands count'}` };

  // the saved copies of the address: the pages fetch-page saved (signed in its ledger) and the
  // copy the verifier saved, newest first. A reading names one (sourceSnapshot), else it is
  // read on the newest; a reading of an older copy, when a newer one differs, is stale: the
  // newer copy may show another price
  const want = reading.sourceSnapshot ?? null;
  const all = readerVersions(sc.stateDir, url);
  const copies = all.filter(signedByFetchPage).map((v) => ({ at: v.at, hash: v.hash, v }));
  const s = sc.snaps.sources.get(url) || [...sc.snaps.sources.values()].find((x) => x.final_url === url);
  if (s && s.content_hash) copies.push({ at: s.last_ok != null ? Number(s.last_ok) : null, hash: s.content_hash, s });
  copies.sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity));
  const pick = want ? copies.find((c) => c.hash === want) : copies[0];
  const day = (c) => (c.at != null ? new Date(c.at).toISOString() : 'an unknown time');
  if (!pick) {
    const unsigned = all.some((v) => !signedByFetchPage(v) && (!want || v.hash === want));
    return { why: `no-saved-page: ${url}${want ? ` at ${want.slice(0, 12)}…` : ''} is not saved in this state${unsigned ? ' (a ledger row names it, but fetch-page did not sign it with this machine\'s key: a page written into the state by hand, or on another machine, is not a page)' : ''}; fetch it with fetch-page first` };
  }
  const newest = copies[0];
  if (newest !== pick && newest.hash !== pick.hash && (newest.at ?? -Infinity) > (pick.at ?? -Infinity)) {
    return { why: `stale-copy: ${url} was saved again at ${day(newest)} (${newest.hash.slice(0, 12)}…), after the copy this reading names (${pick.hash.slice(0, 12)}…, ${day(pick)}), and the two differ; read the newest copy` };
  }
  let src = null;
  if (pick.v) {
    const text = readerPageText(sc.stateDir, pick.v);
    if (text == null) return { why: `no-saved-page: the saved bytes of ${url} (${pick.hash.slice(0, 12)}…) are missing or do not match their hash` };
    src = { url, finalUrl: pick.v.finalUrl, hash: pick.v.hash, at: pick.v.at, rendered: pick.v.rendered, reader: true, text, truncated: pick.v.truncated };
  } else {
    const text = sc.snaps.text(pick.s.content_hash, pick.s.content_type ?? null);
    // dated by its last readable fetch, when that is the copy saved (a failed fetch keeps it)
    if (text != null) src = { url, finalUrl: pick.s.final_url || pick.s.url, hash: pick.s.content_hash, at: pick.at, rendered: false, reader: false, text };
  }
  if (!src) return { why: `no-saved-page: ${url}${want ? ` at ${want.slice(0, 12)}…` : ''} is not saved in this state; fetch it with fetch-page first` };
  const fhost = hostKeyOf(src.finalUrl);
  if (!fhost || !allowed.has(fhost)) return { why: `other-site: ${url} landed on ${fhost}, which is not the clinic's site (${list()})` };

  const flags = ['new-address'];
  if (isHome(url) || isHome(src.finalUrl) || landedOnHome(url, src.finalUrl)) flags.push('home-page');
  if (src.rendered) flags.push('rendered');
  if (allowed.get(host) === 'final' || allowed.get(fhost) === 'final') flags.push('off-site-host');
  if (sc.shared.has(host) || sc.shared.has(fhost) || row.places) {
    const mine = sc.cited.get(citeKey(row)) || new Set();
    if (!mine.has(`${fhost}${pathKey(src.finalUrl)}`)) flags.push('shared-host');
  }
  return {
    page: preparePage(src.text), text: src.text, url, finalUrl: src.finalUrl, hash: src.hash,
    savedAt: src.at != null ? new Date(src.at).toISOString() : null, pageDay: src.at != null ? utcDay(src.at) : null,
    rendered: src.rendered, reader: src.reader, flags,
  };
}
