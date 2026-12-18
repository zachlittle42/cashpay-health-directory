// fetch-page: one page of a clinic's own site, fetched for a reader (version 2 of the
// corrections tool, part A). See scripts/freshness/CORRECTIONS.md, "fetch-page".
//
// The page is fetched through the verifier's own Fetcher (its user agent, its robots.txt
// rules, its address guard, its delay between requests to a host) and saved in the state's
// snapshots/ as the verifier saves pages, so show-page and check-readings can read it. The
// verifier's sources table is never written: a reader page is listed in a ledger of its host.
//
// Several readers run at once, so the limits live in the state folder, one directory per
// host (reader-fetch/hosts/<host>/):
//   lock.sqlite    the host's lock: a write transaction (BEGIN IMMEDIATE) held across the
//                  requests of one call; the operating system releases it when a process
//                  dies, so a crashed reader never leaves a stale lock.
//   ledger.sqlite  what was asked of the host: every call (pages counted per UTC day), every
//                  HTTP request (robots.txt too), the saved pages (url, hash, rendered), the
//                  robots.txt outcome of the day, the sitemap listing of the day, and per host
//                  (not per day) the time of the last request, a block and a not-before time.
// Only the holder of the lock writes the ledger.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { Fetcher, SnapshotCache, USER_AGENT, CHALLENGE_RE, decodeBody, textFromRaw } from './fetcher.mjs';
import { htmlToText, sha256, decodeEntities } from './text.mjs';
import { isAllowed } from './robots.mjs';
import { allowedHosts, hostKeyOf } from './websites.mjs';
import { findBrowser, browserVersion, dumpDom } from './render.mjs';

/** Pages per host per UTC day: the default, and the most a state may allow. */
export const DEFAULT_PAGES_PER_DAY = 12;
export const MAX_PAGES_PER_DAY = 25;
/** A render loads the page's own scripts and data, so it counts as this many pages. */
export const RENDER_UNITS = 3;
/** Renders per host per UTC day, at most. */
export const RENDERS_PER_DAY = 2;
/** HTTP requests per host per UTC day (robots.txt, retries and redirect hops included), at
 *  most this many times the page limit. */
export const REQUESTS_PER_PAGE = 3;
/** The verifier's pause between two requests to one host (freshness.mjs run --host-delay). */
export const HOST_DELAY_MS = 2000;
/** How long a call waits for another reader's call to the same host. */
export const LOCK_WAIT_MS = 120000;
/** Same-site links printed after a page, at most. */
export const MAX_LINKS = 300;
/** Sitemap documents read for one listing: the first, and at most this many children. */
export const SITEMAP_CHILDREN = 3;

export class FetchRefused extends Error {}

const DAY_MS = 86400000;
export const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const nextUtcDay = (ms) => Math.floor(ms / DAY_MS) * DAY_MS + DAY_MS;
const iso = (ms) => (ms == null ? null : new Date(Number(ms)).toISOString());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeName = (host) => String(host).toLowerCase().replace(/[^a-z0-9.-]/g, '_');

// ---------------------------------------------------------------------------
// The state folder: live-state guard, limits
// ---------------------------------------------------------------------------

/** The verifier's live state folders: ~/.vitalityscout, and the folder of VS_FRESHNESS_STATE. */
export function liveStateDirs(env = process.env, home = os.homedir()) {
  const out = [path.join(home, '.vitalityscout')];
  if (env.VS_FRESHNESS_STATE) out.push(path.dirname(path.resolve(env.VS_FRESHNESS_STATE)));
  return out;
}
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
/** Refuse a state folder that is, or lies inside, a live state, unless liveState is set. */
export function guardLiveState(stateDir, { liveState = false, env = process.env, home = os.homedir() } = {}) {
  if (liveState) return;
  const s = real(stateDir);
  for (const live of liveStateDirs(env, home).map(real)) {
    if (s === live || s.startsWith(live + path.sep)) throw new FetchRefused(`--state ${stateDir} is the live verifier state (${live}); passes work on a copy of it (CORRECTIONS.md, "Passes work on a copy"). Pass --live-state to write into it.`);
  }
}

/** The page limit of a state (reader-fetch/limits.json { "pagesPerHostPerDay": n }, default
 *  12, at most 25), lowered by --max-pages when given. A flag never raises it. */
export function pageLimit(stateDir, flag = null) {
  const file = path.join(stateDir, 'reader-fetch', 'limits.json');
  let limit = DEFAULT_PAGES_PER_DAY;
  if (fs.existsSync(file)) {
    let n;
    try { n = JSON.parse(fs.readFileSync(file, 'utf8')).pagesPerHostPerDay; } catch (e) { throw new FetchRefused(`${file}: not JSON (${e.message})`); }
    if (!Number.isInteger(n) || n < 1 || n > MAX_PAGES_PER_DAY) throw new FetchRefused(`${file}: pagesPerHostPerDay must be a whole number from 1 to ${MAX_PAGES_PER_DAY}`);
    limit = n;
  }
  if (flag != null) {
    const n = Number(flag);
    if (!Number.isInteger(n) || n < 1 || n > MAX_PAGES_PER_DAY) throw new FetchRefused(`--max-pages must be a whole number from 1 to ${MAX_PAGES_PER_DAY}, not ${flag}`);
    if (n > limit) throw new FetchRefused(`--max-pages ${n} is above this state's limit of ${limit} pages per host per day; the flag may only lower it (the state's limit is set in reader-fetch/limits.json, at most ${MAX_PAGES_PER_DAY})`);
    limit = n;
  }
  return limit;
}

// ---------------------------------------------------------------------------
// The host's lock and ledger
// ---------------------------------------------------------------------------

const hostDir = (stateDir, host) => path.join(stateDir, 'reader-fetch', 'hosts', safeName(host));

const LEDGER = `
CREATE TABLE IF NOT EXISTS host (id INTEGER PRIMARY KEY CHECK (id = 1), last_request_at INTEGER, blocked_until INTEGER, blocked_at INTEGER, blocked_why TEXT, not_before INTEGER, not_before_why TEXT);
CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, day TEXT NOT NULL, url TEXT NOT NULL, kind TEXT NOT NULL, units INTEGER NOT NULL, class TEXT, status INTEGER, detail TEXT, fact_id TEXT);
CREATE TABLE IF NOT EXISTS requests (at INTEGER NOT NULL, day TEXT NOT NULL, url TEXT NOT NULL, robots INTEGER NOT NULL DEFAULT 0, class TEXT, status INTEGER, error TEXT);
CREATE TABLE IF NOT EXISTS pages (url TEXT NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL, final_url TEXT, class TEXT, status INTEGER, hash TEXT NOT NULL, content_type TEXT, rendered INTEGER NOT NULL DEFAULT 0, renderer TEXT, browser TEXT, fact_id TEXT);
CREATE INDEX IF NOT EXISTS pages_url ON pages(url);
CREATE TABLE IF NOT EXISTS robots (origin TEXT NOT NULL, day TEXT NOT NULL, at INTEGER, outcome TEXT, PRIMARY KEY (origin, day));
CREATE TABLE IF NOT EXISTS sitemaps (day TEXT PRIMARY KEY, at INTEGER, result TEXT);
INSERT OR IGNORE INTO host (id) VALUES (1);
`;

function openLedger(stateDir, host) {
  const dir = hostDir(stateDir, host);
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'ledger.sqlite'));
  db.exec('PRAGMA busy_timeout = 10000; PRAGMA journal_mode = DELETE;');
  db.exec(LEDGER);
  return db;
}

const chains = new Map(); // lock file -> promise chain (one call at a time per host in this process)

/**
 * Run fn(ledger) holding the host's lock: one call at a time per host across processes.
 * Waits up to waitMs for another call, then refuses ("host busy").
 */
export function withHostLock(stateDir, host, fn, { waitMs = LOCK_WAIT_MS, pollMs = 250 } = {}) {
  const dir = hostDir(stateDir, host);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'lock.sqlite');
  const prev = chains.get(file) || Promise.resolve();
  const run = prev.then(async () => {
    const lock = new DatabaseSync(file);
    // an empty database: BEGIN IMMEDIATE takes its write lock and writes nothing
    lock.exec('PRAGMA busy_timeout = 0');
    const t0 = Date.now();
    for (;;) {
      try { lock.exec('BEGIN IMMEDIATE'); break; } catch (e) {
        if (!/locked|busy/i.test(String(e.message))) { lock.close(); throw e; }
        if (Date.now() - t0 >= waitMs) { lock.close(); throw new FetchRefused(`host busy: another reader's fetch-page call to ${host} has held its lock for ${Math.round((Date.now() - t0) / 1000)} s; try again later`); }
        await sleep(pollMs);
      }
    }
    const ledger = openLedger(stateDir, host);
    try { return await fn(ledger); } finally {
      ledger.close();
      try { lock.exec('ROLLBACK'); } catch { /* none */ }
      lock.close();
    }
  });
  chains.set(file, run.catch(() => {}));
  return run;
}

const hostRow = (db) => db.prepare('SELECT * FROM host WHERE id = 1').get();
const setHost = (db, fields) => {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE host SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = 1`).run(...keys.map((k) => fields[k]));
};
const unitsToday = (db, day) => Number(db.prepare('SELECT COALESCE(SUM(units), 0) AS n FROM calls WHERE day = ?').get(day).n);
const rendersToday = (db, day) => Number(db.prepare("SELECT COUNT(*) AS n FROM calls WHERE day = ? AND kind = 'render'").get(day).n);
const requestsToday = (db, day) => Number(db.prepare('SELECT COUNT(*) AS n FROM requests WHERE day = ?').get(day).n);

/** Why the host may not be asked now, or null. */
function hostClosed(db, nowMs, verifierBlock) {
  const h = hostRow(db);
  if (h.blocked_until != null && Number(h.blocked_until) > nowMs) return `blocked: the host refused a request at ${iso(h.blocked_at)} (${h.blocked_why}). It is not asked again before ${iso(h.blocked_until)}, by any reader, under any identity.`;
  if (h.not_before != null && Number(h.not_before) > nowMs) return `the host is left alone until ${iso(h.not_before)} (${h.not_before_why}).`;
  if (verifierBlock) return `blocked: the verifier's last run was refused by this host (${verifierBlock.url}, ${verifierBlock.status ?? 'no status'}, ${iso(verifierBlock.at)}). fetch-page does not ask a host that refused the verifier.`;
  return null;
}

/** Hosts whose last verifier fetch was refused (the class blocked), robots.txt refusals left
 *  out: hostKey -> { url, status, at }. Read from the state's freshness.sqlite, never written. */
export function verifierBlocks(stateDir) {
  const file = path.join(stateDir, 'freshness.sqlite');
  const out = new Map();
  if (!fs.existsSync(file)) return out;
  const db = new DatabaseSync(`${pathToFileURL(file).href}?immutable=1`, { readOnly: true });
  try {
    const robotsOnly = new Set();
    const hasAttempts = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'attempts'").get();
    const blocked = db.prepare("SELECT url, host, http_status, last_fetch FROM sources WHERE last_status = 'blocked'").all();
    if (hasAttempts && blocked.length) {
      const last = db.prepare("SELECT error FROM attempts WHERE url = ? AND class = 'blocked' ORDER BY ts DESC LIMIT 1");
      for (const s of blocked) if (last.get(s.url)?.error === 'robots.txt') robotsOnly.add(s.url);
    }
    for (const s of blocked) {
      if (robotsOnly.has(s.url)) continue;
      const h = hostKeyOf(s.url);
      if (h && !out.has(h)) out.set(h, { url: s.url, status: s.http_status, at: s.last_fetch });
    }
  } finally { db.close(); }
  return out;
}

// ---------------------------------------------------------------------------
// Reader pages: what the ledgers list (for check-readings, show-page and pruning)
// ---------------------------------------------------------------------------

/** Every saved version of an address in its host's ledger (by its address or the address it
 *  landed on), newest first: [{ url, finalUrl, at, day, hash, contentType, rendered, renderer,
 *  browser, class }]. */
export function readerVersions(stateDir, url) {
  const host = hostKeyOf(url);
  if (!host) return [];
  const file = path.join(hostDir(stateDir, host), 'ledger.sqlite');
  if (!fs.existsSync(file)) return [];
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 10000');
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pages'").get()) return [];
    return db.prepare('SELECT * FROM pages WHERE url = ? OR final_url = ? ORDER BY at DESC, rowid DESC').all(url, url).map((r) => ({
      url: r.url, finalUrl: r.final_url || r.url, at: Number(r.at), day: r.day, hash: r.hash, contentType: r.content_type, rendered: !!r.rendered, renderer: r.renderer, browser: r.browser, class: r.class,
    }));
  } finally { db.close(); }
}

/**
 * The text of a reader page's version, rebuilt from its raw bytes after their sha256 is
 * checked against the hash the ledger lists (the stored .txt.gz is never read): a page a
 * reader wrote by hand into the state is not a page. Null when the bytes are missing or do not
 * hash to it.
 */
export function readerPageText(stateDir, version) {
  const cache = new SnapshotCache(path.join(stateDir, 'snapshots'));
  const raw = cache.raw(version.hash);
  if (!raw || sha256(raw) !== version.hash) return null;
  if (version.rendered) return htmlToText(raw.toString('utf8'));
  return textFromRaw(raw, version.contentType || 'text/html');
}

/** The hashes of every reader page of a state (kept when the verifier prunes snapshots). */
export function readerHashes(stateDir) {
  const out = new Set();
  const root = path.join(stateDir, 'reader-fetch', 'hosts');
  if (!fs.existsSync(root)) return out;
  for (const h of fs.readdirSync(root)) {
    const file = path.join(root, h, 'ledger.sqlite');
    if (!fs.existsSync(file)) continue;
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      db.exec('PRAGMA busy_timeout = 10000');
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pages'").get()) for (const r of db.prepare('SELECT hash FROM pages').all()) out.add(r.hash);
    } finally { db.close(); }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Links of a page
// ---------------------------------------------------------------------------

const ASSET = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|css|js|mjs|json|xml|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|zip|gz|pdf|docx?|xlsx?)$/i;
/** The page's links to the given hosts: [{ text, url }], resolved against base, without
 *  fragments, no mailto/tel/javascript, no images, styles, scripts or documents, each address
 *  once (its first non-empty text), at most MAX_LINKS. */
export function sameSiteLinks(html, base, hosts) {
  const out = new Map();
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const m of String(html).matchAll(re)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    if (!href) continue;
    const raw = decodeEntities(href[1] ?? href[2] ?? href[3] ?? '').trim();
    if (!raw || /^(?:mailto|tel|javascript|data|sms):/i.test(raw) || raw.startsWith('#')) continue;
    let u;
    try { u = new URL(raw, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !hosts.has(hostKeyOf(u.href)) || ASSET.test(u.pathname)) continue;
    u.hash = '';
    const text = decodeEntities(m[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 100);
    const prev = out.get(u.href);
    if (prev === undefined) out.set(u.href, text);
    else if (!prev && text) out.set(u.href, text);
    if (out.size >= MAX_LINKS) break;
  }
  return [...out].map(([url, text]) => ({ url, text }));
}

// ---------------------------------------------------------------------------
// One call
// ---------------------------------------------------------------------------

/**
 * The context of a fact for fetch-page: its row, the hosts it may fetch, and where it may
 * start. fact: a clinic-price fact (row inside). sites: clinicSites(root).sites. finalUrls: the
 * addresses its stored address landed on (the verifier's sources.final_url).
 */
export function hostsOfFact(fact, { sites, finalUrls = [] }) {
  return allowedHosts(fact.row, { sites, finalUrls });
}

function recordAttempts(db, attempts, nowMs) {
  const ins = db.prepare('INSERT INTO requests (at, day, url, robots, class, status, error) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const a of attempts) ins.run(nowMs, utcDay(nowMs), a.url, a.robots ? 1 : 0, a.class ?? null, a.status ?? null, a.error ?? null);
}
async function recordRobots(db, fetcher, nowMs) {
  const ins = db.prepare('INSERT OR REPLACE INTO robots (origin, day, at, outcome) VALUES (?, ?, ?, ?)');
  for (const [origin, entry] of fetcher.robots) {
    if (entry.seeded) continue;
    const out = await entry.p.catch(() => null);
    if (out) ins.run(origin, utcDay(nowMs), nowMs, JSON.stringify(out));
  }
}
function seedRobots(db, fetcher, day) {
  for (const r of db.prepare('SELECT origin, outcome FROM robots WHERE day = ?').all(day)) {
    try { fetcher.useRobots(r.origin, JSON.parse(r.outcome)); } catch { /* unreadable: asked again */ }
  }
}
function crawlDelayMs(db, day, origin) {
  const r = db.prepare('SELECT outcome FROM robots WHERE day = ? AND origin = ?').get(day, origin);
  try { return Math.min(Number(JSON.parse(r.outcome).group?.crawlDelay) || 0, 10) * 1000; } catch { return 0; }
}

/** After a request: mark the host blocked, or leave it alone for the day, as the answers say.
 *  Returns the message to print, or null. */
function judgeHost(db, result, attempts, nowMs) {
  const robotsRefused = attempts.find((a) => a.robots && [401, 403, 429, 451].includes(a.status));
  let why = null;
  if (robotsRefused) why = `robots.txt answered ${robotsRefused.status}`;
  else if (result.class === 'blocked' && result.detail !== 'robots') why = `${result.detail || 'blocked'}${result.status ? `, http ${result.status}` : ''}`;
  if (why) {
    const until = Math.max(nextUtcDay(nowMs), nowMs + DAY_MS);
    setHost(db, { blocked_at: nowMs, blocked_until: until, blocked_why: why });
    return `BLOCKED: ${why}. The host is marked blocked until ${iso(until)}: no retry, no other identity, no render. Stop here for this host; write the reading as unclear (not-shown:) if the item cannot be read elsewhere on the pages already saved.`;
  }
  let notBefore = null;
  let nbWhy = null;
  if (result.class === 'robots-unavailable') { notBefore = nextUtcDay(nowMs); nbWhy = `robots.txt could not be read: ${result.detail}`; }
  if (result.class === 'server-error' && result.status === 503) { notBefore = nextUtcDay(nowMs); nbWhy = 'the host answered 503'; }
  if (result.notBefore && Number(result.notBefore) > (notBefore || 0)) { notBefore = Number(result.notBefore); nbWhy = nbWhy ? `${nbWhy}; Retry-After` : 'Retry-After'; }
  if (notBefore) {
    setHost(db, { not_before: notBefore, not_before_why: nbWhy });
    return `The host is left alone until ${iso(notBefore)} (${nbWhy}).`;
  }
  return null;
}

/**
 * Fetch one page of the clinic's own site for a reader and save it in the state.
 * o: { stateDir, fact, url, render, maxPages, sites, finalUrls, verifierBlocked (Map, default
 *     read from the state), liveState, env, home, now, hostDelayMs, lockWaitMs, fetcherOpts,
 *     browser, renderOpts }. fetcherOpts.allowLoopback is for tests only: the command line
 *     never sets it.
 * Returns { url, host, version (the saved version, or null), saved (a request was made),
 * reprinted, result (the fetch result), message, pagesLeft, links, text }. Throws FetchRefused
 * with the reason when nothing may be asked.
 */
export async function fetchPage(o) {
  const { stateDir, fact } = o;
  const now = o.now || (() => Date.now());
  guardLiveState(stateDir, { liveState: o.liveState, env: o.env, home: o.home });
  let u;
  try { u = new URL(String(o.url)); } catch { throw new FetchRefused(`--url ${o.url} is not an address`); }
  if (!/^https?:$/.test(u.protocol)) throw new FetchRefused(`--url ${o.url}: only http(s) addresses`);
  u.hash = '';
  const url = u.href;
  const hosts = hostsOfFact(fact, { sites: o.sites || new Map(), finalUrls: o.finalUrls || [] });
  const host = hostKeyOf(url);
  if (!hosts.has(host)) throw new FetchRefused(`other-site: ${host} is not the clinic's site for fact ${fact.id} (allowed: ${[...hosts.keys()].join(', ') || 'none'}). fetch-page asks only the clinic's own site; never another site.`);
  const limit = pageLimit(stateDir, o.maxPages ?? null);
  const blocks = o.verifierBlocked || verifierBlocks(stateDir);
  const cache = new SnapshotCache(path.join(stateDir, 'snapshots'));
  const delay = o.hostDelayMs ?? HOST_DELAY_MS;

  return withHostLock(stateDir, host, async (db) => {
    const t = now();
    const day = utcDay(t);
    const closed = hostClosed(db, t, blocks.get(host));
    if (closed) throw new FetchRefused(closed);
    const left = () => Math.max(0, limit - unitsToday(db, day));
    const plainToday = () => db.prepare('SELECT * FROM pages WHERE url = ? AND day = ? AND rendered = 0 ORDER BY at DESC, rowid DESC').get(url, day);
    const renderedToday = () => db.prepare('SELECT * FROM pages WHERE url = ? AND day = ? AND rendered = 1 ORDER BY at DESC, rowid DESC').get(url, day);
    const asVersion = (r) => r && ({ url: r.url, finalUrl: r.final_url || r.url, at: Number(r.at), day: r.day, hash: r.hash, contentType: r.content_type, rendered: !!r.rendered, renderer: r.renderer, browser: r.browser, class: r.class, status: r.status });
    const done = (version, extra) => {
      const html = version ? cache.raw(version.hash)?.toString('utf8') ?? '' : '';
      const text = version ? readerPageText(stateDir, version) : null;
      return { url, host, limit, version, pagesLeft: left(), links: version ? sameSiteLinks(html, version.finalUrl, hosts) : [], text, ...extra };
    };

    // the same address saved today: printed again, nothing asked
    const again = o.render ? renderedToday() : plainToday();
    if (again) return done(asVersion(again), { reprinted: true, saved: false, message: `already saved today at ${iso(again.at)}; printed again, nothing was asked of the host` });

    const fetcher = new Fetcher({
      cache, concurrency: 1, hostDelayMs: delay, ...(o.fetcherOpts || {}),
      allowHop: (next) => hostKeyOf(next) === host,
    });
    seedRobots(db, fetcher, day);

    // one plain request, under the limits; returns the call's result
    const plainFetch = async () => {
      if (left() < 1) throw new FetchRefused(`limit: ${limit} pages of ${host} today (UTC ${day}) already; nothing was asked. The next UTC day starts at ${iso(nextUtcDay(t))}. Stop walking this site today.`);
      if (requestsToday(db, day) >= limit * REQUESTS_PER_PAGE) throw new FetchRefused(`limit: ${limit * REQUESTS_PER_PAGE} requests to ${host} today (robots.txt, retries and redirects count); nothing was asked`);
      const wait = Number(hostRow(db).last_request_at || 0) + Math.max(delay, crawlDelayMs(db, day, u.origin)) - now();
      if (wait > 0) await sleep(wait);
      const at = now();
      setHost(db, { last_request_at: at });
      const call = db.prepare('INSERT INTO calls (at, day, url, kind, units, class, fact_id) VALUES (?, ?, ?, ?, 1, ?, ?)').run(at, day, url, 'page', 'pending', fact.id).lastInsertRowid;
      const { result, attempts } = await fetcher.fetch(url);
      const end = now();
      setHost(db, { last_request_at: end });
      recordAttempts(db, attempts, end);
      await recordRobots(db, fetcher, end);
      db.prepare('UPDATE calls SET class = ?, status = ?, detail = ? WHERE id = ?').run(result.class, result.status ?? null, result.detail ?? result.error ?? null, call);
      const message = judgeHost(db, result, attempts, end);
      let version = null;
      if (['ok', 'moved', 'needs-browser'].includes(result.class) && result.hash) {
        db.prepare('INSERT INTO pages (url, at, day, final_url, class, status, hash, content_type, rendered, fact_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)')
          .run(url, end, utcDay(end), result.finalUrl || url, result.class, result.status ?? null, result.hash, result.contentType || null, fact.id);
        version = asVersion(plainToday());
      }
      return { result, version, message };
    };

    if (!o.render) {
      const { result, version, message } = await plainFetch();
      return done(version, { saved: true, result, message });
    }

    // --render: never a way past a block, and only after a plain fetch of the address today
    if (rendersToday(db, day) >= RENDERS_PER_DAY) throw new FetchRefused(`limit: ${RENDERS_PER_DAY} renders of ${host} today already; nothing was asked`);
    const browser = o.browser !== undefined ? o.browser : findBrowser(o.env || process.env, { home: o.home });
    if (!browser) throw new FetchRefused('no Chrome or Chromium found; set VS_CHROME to the browser\'s executable');
    const plainCall = db.prepare("SELECT * FROM calls WHERE url = ? AND day = ? AND kind = 'page' ORDER BY at DESC, id DESC").get(url, day);
    if (plainCall && plainCall.class === 'blocked') throw new FetchRefused(`--render refused: the plain fetch of ${url} today was blocked (${plainCall.detail}); a browser is never a way past a block`);
    const need = (plainToday() ? 0 : 1) + RENDER_UNITS;
    if (left() < need) throw new FetchRefused(`limit: a render needs ${need} of ${host}'s pages today (a render counts ${RENDER_UNITS}${need > RENDER_UNITS ? ', and the plain fetch before it 1' : ''}); ${left()} left of ${limit} (UTC ${day}); nothing was asked`);
    let plain = asVersion(plainToday());
    let firstMessage = null;
    if (!plain) {
      const p = await plainFetch();
      firstMessage = p.message;
      if (!p.version) {
        if (hostClosed(db, now(), null)) throw new FetchRefused(`--render refused: the plain fetch first was ${p.result.class}${p.result.status ? ` (http ${p.result.status})` : ''}. ${p.message || ''}`.trim());
        throw new FetchRefused(`--render refused: the plain fetch first was ${p.result.class}${p.result.status ? ` (http ${p.result.status})` : ''}${p.result.finalUrl && p.result.finalUrl !== url ? `, at ${p.result.finalUrl}` : ''}; nothing to render`);
      }
      plain = p.version;
    }
    // a challenge anywhere in the plain body: a browser would only meet it
    const body = cache.raw(plain.hash);
    const decoded = body ? decodeBody(body, plain.contentType || 'text/html') ?? '' : '';
    if (CHALLENGE_MARK.test(decoded)) throw new FetchRefused(`--render refused: the plain page of ${url} carries a bot challenge; a browser is never a way past it`);
    // robots.txt must allow the address the plain fetch landed on
    const fu = new URL(plain.finalUrl);
    const robotsAsked = [];
    const rb = await fetcher.robotsFor(fu, robotsAsked);
    if (robotsAsked.length) { recordAttempts(db, robotsAsked, now()); await recordRobots(db, fetcher, now()); setHost(db, { last_request_at: now() }); }
    if (rb.unavailable || (rb.group && !isAllowed(rb.group, fu.pathname + fu.search))) throw new FetchRefused(`--render refused: robots.txt does not allow ${plain.finalUrl}`);
    const wait = Number(hostRow(db).last_request_at || 0) + Math.max(delay, crawlDelayMs(db, day, fu.origin)) - now();
    if (wait > 0) await sleep(wait);
    const at = now();
    setHost(db, { last_request_at: at });
    const call = db.prepare('INSERT INTO calls (at, day, url, kind, units, class, fact_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(at, day, url, 'render', RENDER_UNITS, 'pending', fact.id).lastInsertRowid;
    const version = browserVersion(browser);
    const r = await dumpDom(browser, plain.finalUrl, { userAgent: USER_AGENT, host: fu.hostname, ...(o.renderOpts || {}) });
    const end = now();
    setHost(db, { last_request_at: end });
    const finish = (cls, detail) => db.prepare('UPDATE calls SET class = ?, detail = ? WHERE id = ?').run(cls, detail, call);
    if (r.timedOut || !r.dom.trim() || r.code !== 0) {
      finish('render-failed', `exit ${r.code}${r.timedOut ? ', killed after the time limit' : ''}`);
      throw new FetchRefused(`--render failed: the browser ${r.timedOut ? 'was killed after the time limit' : `exited with ${r.code}`} and printed ${r.dom.trim() ? 'a page' : 'nothing'}; nothing saved. ${r.stderr.split('\n').filter(Boolean).slice(-2).join(' ')}`.trim());
    }
    if (CHALLENGE_RE.test(r.dom)) {
      finish('blocked', 'challenge page in the rendered page');
      const until = Math.max(nextUtcDay(end), end + DAY_MS);
      setHost(db, { blocked_at: end, blocked_until: until, blocked_why: 'a bot challenge in the rendered page' });
      throw new FetchRefused(`BLOCKED: the rendered page is a bot challenge. Nothing saved; the host is marked blocked until ${iso(until)}. Stop here for this host.`);
    }
    const said = canonicalHosts(r.dom).filter((h) => !hosts.has(h));
    if (said.length) {
      finish('refused', `canonical address on ${said.join(', ')}`);
      throw new FetchRefused(`--render refused to save: the rendered page names its address on another site (${said.join(', ')})`);
    }
    const buf = Buffer.from(r.dom, 'utf8');
    const hash = sha256(buf);
    cache.put(hash, buf, htmlToText(r.dom));
    finish('ok', r.truncated ? 'cut at the size limit' : null);
    db.prepare("INSERT INTO pages (url, at, day, final_url, class, status, hash, content_type, rendered, renderer, browser, fact_id) VALUES (?, ?, ?, ?, 'ok', NULL, ?, 'text/html', 1, 'chrome-dump-dom', ?, ?)")
      .run(url, end, utcDay(end), plain.finalUrl, hash, version, fact.id);
    return done(asVersion(renderedToday()), { saved: true, result: { class: 'ok', rendered: true }, message: firstMessage, plain });
  }, { waitMs: o.lockWaitMs ?? LOCK_WAIT_MS });
}

/** A challenge marker in a whole plain body (the fetcher looks only at small bodies): a
 *  challenge page's title or its captcha scripts. */
const CHALLENGE_MARK = /<title>\s*(just a moment|attention required|security check|ddos-guard|verifying you are human|are you a robot|pardon our interruption)|cf-browser-verification|_incapsula_resource|px-captcha|captcha-delivery/i;

/** Hosts a page names as its own address: link rel=canonical and og:url. */
export function canonicalHosts(html) {
  const out = [];
  for (const m of String(html).matchAll(/<(?:link|meta)\b[^>]*>/gi)) {
    const tag = m[0];
    const isCanon = /\brel\s*=\s*["']?canonical\b/i.test(tag) || /\bproperty\s*=\s*["']og:url["']/i.test(tag);
    if (!isCanon) continue;
    const v = /\b(?:href|content)\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const h = v ? hostKeyOf(decodeEntities(v[1] ?? v[2] ?? '')) : null;
    if (h && !out.includes(h)) out.push(h);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The sitemap listing
// ---------------------------------------------------------------------------

const locsOf = (xml) => [...String(xml).matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
const PAGE_SITEMAP = /page|service|treatment|price|pricing|product|menu/i;
const pathTokens = (url) => { try { return new URL(url).pathname.toLowerCase().split(/[-_/.]+/).filter(Boolean); } catch { return []; } };

/** Addresses whose path holds a word: [{ url, hits }], most words first. */
export function filterByWords(urls, words) {
  const ws = [...new Set(words.map((w) => String(w).toLowerCase()).filter((w) => w.length >= 3))];
  if (!ws.length) return urls.map((url) => ({ url, hits: 0 }));
  const hit = (t, w) => t === w || (w.length >= 4 && (t.startsWith(w) || (t.length >= 4 && w.startsWith(t))));
  return urls.map((url) => ({ url, hits: ws.filter((w) => pathTokens(url).some((t) => hit(t, w))).length }))
    .filter((x) => x.hits > 0).sort((a, b) => b.hits - a.hits || (a.url < b.url ? -1 : 1));
}

/**
 * The sitemap addresses of the clinic's site, read once per host per UTC day: the Sitemap:
 * lines of robots.txt on the same host, else /sitemap.xml; an index is followed to at most
 * SITEMAP_CHILDREN children on the same host. Each sitemap document counts as a page.
 * o: as fetchPage, with url (an address on the host; default the stored address).
 * Returns { host, urls, docs: [{ url, class, status, read, why }], cached, pagesLeft }.
 */
export async function listSitemap(o) {
  const { stateDir, fact } = o;
  const now = o.now || (() => Date.now());
  guardLiveState(stateDir, { liveState: o.liveState, env: o.env, home: o.home });
  const base = String(o.url || fact.row.citation?.url || fact.url);
  const hosts = hostsOfFact(fact, { sites: o.sites || new Map(), finalUrls: o.finalUrls || [] });
  const host = hostKeyOf(base);
  if (!host || !hosts.has(host)) throw new FetchRefused(`other-site: ${host} is not the clinic's site for fact ${fact.id} (allowed: ${[...hosts.keys()].join(', ') || 'none'})`);
  const limit = pageLimit(stateDir, o.maxPages ?? null);
  const blocks = o.verifierBlocked || verifierBlocks(stateDir);
  const cache = new SnapshotCache(path.join(stateDir, 'snapshots'));
  const delay = o.hostDelayMs ?? HOST_DELAY_MS;
  const origin = new URL(base).origin;

  return withHostLock(stateDir, host, async (db) => {
    const t = now();
    const day = utcDay(t);
    const left = () => Math.max(0, limit - unitsToday(db, day));
    const kept = db.prepare('SELECT result FROM sitemaps WHERE day = ?').get(day);
    if (kept) return { host, ...JSON.parse(kept.result), cached: true, pagesLeft: left() };
    const closed = hostClosed(db, t, blocks.get(host));
    if (closed) throw new FetchRefused(closed);
    const fetcher = new Fetcher({ cache, concurrency: 1, hostDelayMs: delay, ...(o.fetcherOpts || {}), allowHop: (next) => hostKeyOf(next) === host });
    seedRobots(db, fetcher, day);
    const docs = [];
    const message = [];
    const read = async (docUrl) => {
      if (left() < 1) { docs.push({ url: docUrl, read: false, why: 'the page limit of the day' }); return null; }
      if (requestsToday(db, day) >= limit * REQUESTS_PER_PAGE) { docs.push({ url: docUrl, read: false, why: 'the request limit of the day' }); return null; }
      const wait = Number(hostRow(db).last_request_at || 0) + Math.max(delay, crawlDelayMs(db, day, origin)) - now();
      if (wait > 0) await sleep(wait);
      const at = now();
      setHost(db, { last_request_at: at });
      const call = db.prepare("INSERT INTO calls (at, day, url, kind, units, class, fact_id) VALUES (?, ?, ?, 'sitemap', 1, 'pending', ?)").run(at, day, docUrl, fact.id).lastInsertRowid;
      const { result, attempts } = await fetcher.fetch(docUrl);
      const end = now();
      setHost(db, { last_request_at: end });
      recordAttempts(db, attempts, end);
      await recordRobots(db, fetcher, end);
      db.prepare('UPDATE calls SET class = ?, status = ?, detail = ? WHERE id = ?').run(result.class, result.status ?? null, result.detail ?? result.error ?? null, call);
      const m = judgeHost(db, result, attempts, end);
      if (m) message.push(m);
      const ok = ['ok', 'moved', 'needs-browser'].includes(result.class) && result.hash;
      const raw = ok ? cache.raw(result.hash) : null;
      const xml = raw ? decodeBody(raw, result.contentType || 'text/xml') ?? '' : '';
      const isXml = /<(?:urlset|sitemapindex)\b/i.test(xml);
      docs.push({ url: docUrl, class: result.class, status: result.status ?? null, read: isXml, why: isXml ? null : result.class === 'unsupported-type' ? 'not XML (a gzipped sitemap is not read)' : ok ? 'not a sitemap' : result.class });
      return isXml ? xml : null;
    };
    // robots.txt first (its Sitemap: lines), unless read today
    if (!fetcher.robots.has(origin)) {
      if (requestsToday(db, day) >= limit * REQUESTS_PER_PAGE) throw new FetchRefused(`limit: ${limit * REQUESTS_PER_PAGE} requests to ${host} today; nothing was asked`);
      const wait = Number(hostRow(db).last_request_at || 0) + delay - now();
      if (wait > 0) await sleep(wait);
      setHost(db, { last_request_at: now() });
    }
    const rb = await fetcher.robotsFor(new URL(origin), []);
    const robotsAttempts = fetcher.robots.get(origin)?.own || [];
    if (robotsAttempts.length) {
      recordAttempts(db, robotsAttempts.map((a) => ({ ...a, robots: true })), now());
      setHost(db, { last_request_at: now() });
      await recordRobots(db, fetcher, now());
      const m = judgeHost(db, rb.unavailable ? { class: rb.unavailable, detail: rb.detail } : { class: 'ok' }, robotsAttempts.map((a) => ({ ...a, robots: true })), now());
      if (m) message.push(m);
      if (hostClosed(db, now(), null)) throw new FetchRefused(message.join(' '));
    } else if (rb.unavailable) throw new FetchRefused(`robots.txt of ${origin} could not be read today (${rb.detail}); the host is left alone`);
    const listed = (rb.sitemaps || []).filter((s) => hostKeyOf(s) === host);
    const skipped = (rb.sitemaps || []).filter((s) => hostKeyOf(s) !== host);
    for (const s of skipped) docs.push({ url: s, read: false, why: 'on another host' });
    const first = listed.length ? listed : [`${origin}/sitemap.xml`];
    const urls = new Set();
    for (const s of first.slice(0, 1 + SITEMAP_CHILDREN)) {
      if (hostClosed(db, now(), null)) break;
      const xml = await read(s);
      if (!xml) continue;
      if (/<sitemapindex\b/i.test(xml)) {
        const children = locsOf(xml);
        const same = children.filter((c) => hostKeyOf(c) === host);
        for (const c of children.filter((c) => hostKeyOf(c) !== host)) docs.push({ url: c, read: false, why: 'on another host' });
        const order = [...same.filter((c) => PAGE_SITEMAP.test(c)), ...same.filter((c) => !PAGE_SITEMAP.test(c))];
        for (const c of order.slice(0, SITEMAP_CHILDREN)) {
          if (hostClosed(db, now(), null)) break;
          const cx = await read(c);
          if (cx) for (const l of locsOf(cx)) if (hostKeyOf(l) && hosts.has(hostKeyOf(l))) urls.add(l);
        }
        for (const c of order.slice(SITEMAP_CHILDREN)) docs.push({ url: c, read: false, why: `more than ${SITEMAP_CHILDREN} child sitemaps` });
      } else for (const l of locsOf(xml)) if (hostKeyOf(l) && hosts.has(hostKeyOf(l))) urls.add(l);
      if (urls.size) break;
    }
    const result = { urls: [...urls].sort(), docs, message: message.join(' ') || null };
    // cached for the day only when it was read whole (a limit or a block may cut it short)
    if (!docs.some((d) => d.why && /limit/.test(d.why)) && !hostClosed(db, now(), null)) {
      db.prepare('INSERT OR REPLACE INTO sitemaps (day, at, result) VALUES (?, ?, ?)').run(day, now(), JSON.stringify(result));
    }
    return { host, ...result, cached: false, pagesLeft: left() };
  }, { waitMs: o.lockWaitMs ?? LOCK_WAIT_MS });
}
