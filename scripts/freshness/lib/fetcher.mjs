// Polite fetcher: robots.txt, one request at a time per host with a pause, a global
// limit on parallel requests, timeouts, two retries, conditional requests, and a
// content-addressed snapshot cache. Downloaded bytes are data: they are stored
// gzipped under the cache directory and never executed.
//
// Before each request (robots.txt, every page, every redirect hop) the host name is
// resolved and the request is refused when any of its addresses is loopback, link-local,
// private, carrier-grade NAT or otherwise not public, or the scheme is not http(s).
// After a 429 or 503 the host is left alone for the rest of the run.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import dns from 'node:dns';
import net from 'node:net';
import { parseRobots, groupFor, isAllowed, sitemapsOf } from './robots.mjs';
import { htmlToText, looksScriptRendered, sha256 } from './text.mjs';

export const USER_AGENT = 'Mozilla/5.0 (compatible; VitalityScoutBot/1.0; +https://vitalityscout.com)';
export const AGENT_TOKEN = 'vitalityscoutbot';

/** Fetch outcome classes. Every attempt gets exactly one. */
export const CLASSES = {
  ok: 'page read',
  'not-modified': 'server says unchanged since last read (304); cached snapshot used',
  moved: 'redirected to a different page; the page it landed on was read',
  'not-found': '404 or 410',
  blocked: 'robots.txt disallows us, or the server refused (401/403/429/451, bot challenge)',
  'needs-browser': 'page answered but has no readable text without scripts',
  timeout: 'no complete answer within the time limit',
  'dns-failure': 'domain name does not exist (ENOTFOUND)',
  'server-error': '5xx after retries (a 503 is not retried)',
  'network-error': 'connection refused or reset, TLS failure, or a temporary DNS failure (EAI_AGAIN)',
  'http-error': 'other 4xx',
  'unsupported-type': 'not HTML or text (PDF, image); reachable, but words cannot be checked (the body is not downloaded)',
  'robots-unavailable': 'robots.txt answered 5xx or timed out: the host is not fetched in this run',
  deferred: 'not requested: the host answered 429 or 503 earlier in this run',
  'refused-address': 'not http(s), or the host resolves to a loopback, link-local, private or carrier-grade NAT address',
  'moved-off-host': 'redirected to an address the caller does not allow (allowHop); not requested (fetch-page: another host)',
};

export const READABLE = new Set(['ok', 'not-modified', 'moved']);
/** Classes that say the network, not the site, may be at fault. A run watches their share. */
export const NETWORK_CLASSES = new Set(['dns-failure', 'network-error', 'timeout']);
/** Failures that may be retried within one fetch. */
const RETRYABLE = new Set(['timeout', 'network-error']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Politeness key of a host: "www." is the same server as the bare name. */
export const hostKey = (hostname) => String(hostname).toLowerCase().replace(/^www\./, '');

export class SnapshotCache {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  _p(hash, ext) { return path.join(this.dir, hash.slice(0, 2), `${hash}.${ext}.gz`); }
  has(hash) { return !!hash && fs.existsSync(this._p(hash, 'txt')); }
  put(hash, raw, text) {
    const d = path.dirname(this._p(hash, 'txt'));
    fs.mkdirSync(d, { recursive: true });
    if (!fs.existsSync(this._p(hash, 'raw'))) fs.writeFileSync(this._p(hash, 'raw'), zlib.gzipSync(raw));
    fs.writeFileSync(this._p(hash, 'txt'), zlib.gzipSync(Buffer.from(text, 'utf8')));
  }
  text(hash) {
    try { return zlib.gunzipSync(fs.readFileSync(this._p(hash, 'txt'))).toString('utf8'); } catch { return null; }
  }
  raw(hash) {
    try { return zlib.gunzipSync(fs.readFileSync(this._p(hash, 'raw'))); } catch { return null; }
  }
  /** Delete every snapshot whose hash is not in `keep` and whose files are all older than
   *  `olderThanMs`. Returns how many snapshots were deleted. */
  prune(keep, olderThanMs, now = Date.now()) {
    let n = 0;
    for (const sub of fs.readdirSync(this.dir)) {
      const d = path.join(this.dir, sub);
      if (!/^[0-9a-f]{2}$/.test(sub) || !fs.statSync(d).isDirectory()) continue;
      const byHash = new Map();
      for (const f of fs.readdirSync(d)) {
        const m = /^([0-9a-f]{64})\.(raw|txt)\.gz$/.exec(f);
        if (!m) continue;
        if (!byHash.has(m[1])) byHash.set(m[1], []);
        byHash.get(m[1]).push(path.join(d, f));
      }
      for (const [hash, files] of byHash) {
        if (keep.has(hash)) continue;
        if (files.some((f) => now - fs.statSync(f).mtimeMs < olderThanMs)) continue;
        for (const f of files) fs.unlinkSync(f);
        n++;
      }
    }
    return n;
  }
}

/** Is the landing page a different page from the one asked for? Scheme, "www." and a
 *  trailing slash do not count. */
export function materiallyMoved(from, to) {
  try {
    const a = new URL(from), b = new URL(to);
    const key = (u) => `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '') || '/'}${u.search}`.toLowerCase();
    return key(a) !== key(b);
  } catch { return false; }
}

const HOME_PATH = /^(?:\/(?:[a-z]{2}(?:[-_][a-z]{2,4})?|home|main|index(?:\.\w+)?|default\.aspx))?(?:\/(?:index|main)(?:\.\w+)?)?\/?$/i;
const TRACKING_ONLY = (u) => [...u.searchParams.keys()].every((k) => /^(utm_\w+|ref|source|lang|lan|gclid|fbclid)$/i.test(k));
const segments = (u) => u.pathname.toLowerCase().split('/').filter(Boolean);
/** Did a deep link (a path or a query) land on a site's home page ("/", "/en", "/index.html"),
 *  or on the index of a section above it ("/news" for "/news/prp-therapy")? Such a redirect
 *  is how many sites retire a page: the page asked for is gone. */
export function landedOnHome(from, to) {
  try {
    const a = new URL(from), b = new URL(to);
    if (!materiallyMoved(from, to) || !TRACKING_ONLY(b)) return false;
    // a link that was itself a home page ("/", "/en", ".../main/index.do") is not deep
    const deep = !(HOME_PATH.test(a.pathname) || /\/(?:main|home|index)(?:\/index)?(?:\.\w+)?\/?$/i.test(a.pathname)) || !TRACKING_ONLY(a);
    if (!deep) return false;
    if (HOME_PATH.test(b.pathname)) return true;
    const sa = segments(a), sb = segments(b);
    // an AMP or print copy landing on its own page ("/x/amp" to "/x") is the same page
    const dropped = sa.slice(sb.length);
    return sb.length < sa.length && sb.every((s, i) => s === sa[i]) && !dropped.every((s) => /^(amp|print|index(\.\w+)?)$/.test(s));
  } catch { return false; }
}

/** Is an IP address one we must never request: loopback, unspecified, private (RFC 1918,
 *  unique-local), link-local, carrier-grade NAT (100.64.0.0/10), benchmarking, multicast or
 *  reserved? A string that is not an IP address counts as not public. */
export function isNonPublicAddress(ip) {
  let a = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(a);
  if (mapped) {
    const hi = parseInt(mapped[1], 16), lo = parseInt(mapped[2], 16);
    a = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  a = a.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '');
  if (net.isIPv4(a)) {
    const [x, y, z] = a.split('.').map(Number);
    return x === 0 || x === 10 || x === 127 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254)
      || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 192 && y === 0 && z === 0)
      || (x === 198 && (y === 18 || y === 19)) || x >= 224;
  }
  if (net.isIPv6(a)) {
    if (a === '::' || a === '::1') return true;
    const first = parseInt(a.split(':')[0] || '0', 16);
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00;
  }
  return true;
}
const isLoopback = (ip) => /^(127\.|::1$|::ffff:127\.)/.test(String(ip).replace(/^\[|\]$/g, ''));

class RunStopped extends Error { constructor() { super('run stopped'); this.name = 'RunStopped'; } }
class Refused extends Error { constructor(m) { super(m); this.name = 'Refused'; } }
class Deferred extends Error { constructor(m) { super(m); this.name = 'Deferred'; } }

function errorClass(err) {
  if (err instanceof Refused) return 'refused-address';
  if (err instanceof Deferred) return 'deferred';
  const code = err?.cause?.code || err?.code || '';
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError' || /TIMEOUT/i.test(code)) return 'timeout';
  // EAI_AGAIN is a temporary resolver failure (no network, a busy resolver): never "no such domain"
  if (code === 'ENOTFOUND' || code === 'EAI_NONAME' || code === 'ENODATA') return 'dns-failure';
  return 'network-error';
}

/** The charset a response declares: its Content-Type header, else a meta tag in the head
 *  (comments, scripts and styles removed first, so a long inline style does not hide it). */
export function declaredCharset(contentType, buf) {
  const h = /charset\s*=\s*["']?([\w:.-]+)/i.exec(contentType || '');
  if (h) return h[1].toLowerCase();
  let head = buf.subarray(0, 262144).toString('latin1')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ');
  const end = head.search(/<body[\s>]/i);
  if (end > 0) head = head.slice(0, end);
  const m = /<meta[^>]+charset\s*=\s*["']?([\w:.-]+)/i.exec(head);
  return m ? m[1].toLowerCase() : null;
}

/** Decode a body: the declared charset, else UTF-8 when the bytes are valid UTF-8, else
 *  windows-1252 (what browsers assume). contentType null means the header is unknown (bytes
 *  stored before it was recorded): then bytes that declare nothing and are not UTF-8 give
 *  null, because the header may have named a charset we can no longer see. */
export function decodeBody(buf, contentType = '') {
  const cs = declaredCharset(contentType, buf);
  if (cs) { try { return new TextDecoder(cs).decode(buf); } catch { /* unknown label */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
  if (contentType == null) return null;
  return new TextDecoder('windows-1252').decode(buf);
}

/** Text of stored bytes, decoded with the Content-Type they were served with (null when it
 *  was not recorded). Returns null when the bytes cannot be decoded with certainty: keep the
 *  text stored at fetch time instead. */
export function textFromRaw(buf, contentType = null) {
  const decoded = decodeBody(buf, contentType);
  if (decoded == null) return null;
  if (/^text\/plain/i.test(contentType || '')) return decoded;
  return /<html|<body|<div|<p[\s>]/i.test(decoded.slice(0, 200000)) ? htmlToText(decoded) : decoded;
}

/** A body worth downloading: HTML, XML, plain text, or no type given (sniffed). */
const isTextType = (ctype) => !ctype || /html|xml/.test(ctype) || /^text\/plain/.test(ctype);

export const CHALLENGE_RE = /<title>\s*(just a moment|attention required|access denied|security check|ddos-guard|please wait|verifying you are human|are you a robot|pardon our interruption)|cf-browser-verification|challenge-platform|_incapsula_resource|px-captcha|captcha-delivery/i;

async function readBody(res, maxBytes) {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    if (n > maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } break; }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

async function dropBody(res) { try { await res.body?.cancel(); } catch { /* ignore */ } }

/** Retry-After as milliseconds from now (seconds or an HTTP date), or null. */
export function retryAfterMs(value, now = Date.now()) {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}
const MAX_RETRY_AFTER = 7 * 86400000;

export class Fetcher {
  /** lookup(host) -> [{address}] resolves a host name (default: the system resolver).
   *  allowLoopback lets tests reach a server on 127.0.0.1; nothing else may set it.
   *  allowHop(url) -> boolean, optional: asked before every redirect hop (of a page and of
   *  robots.txt) is requested; a hop it refuses is not requested, and the fetch ends as
   *  moved-off-host (the page) or robots-unavailable (robots.txt). The verifier sets none. */
  constructor({ cache, concurrency = 8, hostDelayMs = 2000, timeoutMs = 20000, retries = 2, retryDelayMs = 3000, maxBytes = 6e6, log = () => {}, lookup = null, allowLoopback = false, allowHop = null } = {}) {
    Object.assign(this, { cache, concurrency, hostDelayMs, timeoutMs, retries, retryDelayMs, maxBytes, log, allowLoopback, allowHop });
    this.lookup = lookup || ((host) => dns.promises.lookup(host, { all: true, verbatim: true }));
    this.robots = new Map(); // origin -> { p: Promise<robots outcome>, logged }
    this.active = 0;
    this.waiters = [];
    this.hostNext = new Map(); // host key -> earliest next request time
    this.hostChains = new Map(); // host key -> promise chain (serialises requests per host)
    this.crawlDelay = new Map(); // host key -> seconds
    this.backoff = new Map(); // host key -> { status, until } after a 429 or 503
    this.stopped = false;
  }

  /** Stop the run: no request starts after this; pending fetches reject with RunStopped. */
  stop() { this.stopped = true; }

  async _acquire() {
    if (this.active < this.concurrency) { this.active++; return; }
    await new Promise((r) => this.waiters.push(r));
    this.active++;
  }
  _release() { this.active--; const w = this.waiters.shift(); if (w) w(); }

  /** Run fn with the host's lock held and the pause respected. */
  _onHost(hostname, fn) {
    const key = hostKey(hostname);
    const prev = this.hostChains.get(key) || Promise.resolve();
    const next = prev.then(async () => {
      const wait = (this.hostNext.get(key) || 0) - Date.now();
      if (wait > 0) await sleep(wait);
      await this._acquire();
      try { return await fn(); } finally {
        this._release();
        const delay = Math.max(this.hostDelayMs, (this.crawlDelay.get(key) || 0) * 1000);
        this.hostNext.set(key, Date.now() + delay);
      }
    });
    this.hostChains.set(key, next.catch(() => {}));
    return next;
  }

  /** Refuse a scheme other than http(s) and a host that resolves to a non-public address. */
  async _guard(u) {
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Refused(`scheme ${u.protocol}`);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    let timer;
    const addrs = net.isIP(host) ? [{ address: host }] : await Promise.race([
      this.lookup(host),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(`lookup ${host} timed out`), { name: 'TimeoutError' })), this.timeoutMs); }),
    ]).finally(() => clearTimeout(timer));
    if (!addrs?.length) throw Object.assign(new Error(`no address for ${host}`), { code: 'ENOTFOUND' });
    for (const { address } of addrs) {
      if (isNonPublicAddress(address) && !(this.allowLoopback && isLoopback(address))) throw new Refused(`${host} resolves to ${address}`);
    }
  }

  async _request(url, headers, { textOnly = false } = {}) {
    if (this.stopped) throw new RunStopped();
    const u = new URL(url);
    const off = this.backoff.get(hostKey(u.hostname));
    if (off) throw new Deferred(`host answered ${off.status} earlier in this run`);
    await this._guard(u);
    if (this.stopped) throw new RunStopped();
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'accept-language': 'en-US,en;q=0.8,*;q=0.5',
        ...headers,
      },
    });
    if (res.status === 429 || res.status === 503) {
      const ms = retryAfterMs(res.headers.get('retry-after'));
      this.backoff.set(hostKey(u.hostname), { status: res.status, until: ms == null ? null : Date.now() + Math.min(ms, MAX_RETRY_AFTER) });
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status >= 300 && res.status < 400) { await dropBody(res); return { res, body: Buffer.alloc(0) }; }
    // a PDF or an image is reachable, but its words cannot be checked: do not download it
    if (textOnly && res.status >= 200 && res.status < 300 && !isTextType(ctype)) { await dropBody(res); return { res, body: Buffer.alloc(0), skipped: true }; }
    return { res, body: await readBody(res, this.maxBytes) };
  }

  /** One request with retries (timeouts, network errors, 5xx other than 503). Pushes a row
   *  per attempt. Returns { out, row } or { cls, error }. */
  async _try(url, headers, attempts, opts) {
    for (let attempt = 1; ; attempt++) {
      const t0 = Date.now();
      try {
        const out = await this._onHost(new URL(url).hostname, () => this._request(url, headers, opts));
        const st = out.res.status;
        const row = { url, attempt, status: st, ms: Date.now() - t0, bytes: out.body.length, class: null, error: null };
        attempts.push(row);
        if (st >= 500 && st !== 503 && !out.res.headers.get('cf-mitigated') && attempt <= this.retries) { row.class = 'server-error'; await sleep(this.retryDelayMs * attempt); continue; }
        return { out, row };
      } catch (err) {
        if (err instanceof RunStopped) throw err;
        const cls = errorClass(err);
        const error = String(err?.cause?.code || err?.code || err?.message || err).slice(0, 200);
        attempts.push({ url, attempt, status: null, ms: Date.now() - t0, bytes: 0, class: cls, error });
        if (!RETRYABLE.has(cls) || attempt > this.retries) return { cls, error };
        await sleep(this.retryDelayMs * attempt);
      }
    }
  }

  /** Seed the robots.txt outcome of an origin read earlier (by another process the same
   *  day): it is used as if this fetcher had read it, and robots.txt is not requested. */
  useRobots(origin, outcome) {
    this.robots.set(origin, { p: Promise.resolve(outcome), own: [], logged: true, seeded: true });
  }

  /** robots.txt of an origin, read once per run (through the host lock). Outcome:
   *  { group, sitemaps } (group null: no rules; sitemaps: its Sitemap: lines) or
   *  { unavailable: class, detail, cause }. A 4xx means no rules;
   *  a 5xx or a timeout means the host is not fetched in this run (robots-unavailable); a
   *  network failure or a refused address is reported as itself. */
  async robotsFor(u, attempts = []) {
    const origin = u.origin;
    if (!this.robots.has(origin)) {
      const own = [];
      const p = (async () => {
        let target = `${origin}/robots.txt`;
        for (let hop = 0; hop < 5; hop++) {
          const r = await this._try(target, {}, own);
          if (!r.out) {
            if (r.cls === 'timeout') return { unavailable: 'robots-unavailable', detail: 'robots.txt timed out', cause: 'timeout' };
            return { unavailable: r.cls, detail: `robots.txt: ${r.error}`, cause: r.cls };
          }
          const { res, body } = r.out;
          const st = res.status;
          if (st >= 300 && st < 400 && res.headers.get('location')) {
            r.row.class = 'moved';
            target = new URL(res.headers.get('location'), target).toString();
            if (this.allowHop && !this.allowHop(target)) return { unavailable: 'robots-unavailable', detail: `robots.txt redirected to ${target}, which is not allowed`, cause: 'moved-off-host' };
            continue;
          }
          if (st >= 200 && st < 300) { r.row.class = 'ok'; const txt = body.toString('utf8'); return { group: groupFor(parseRobots(txt), AGENT_TOKEN), sitemaps: sitemapsOf(txt) }; }
          if (st >= 500) { r.row.class = 'robots-unavailable'; return { unavailable: 'robots-unavailable', detail: `robots.txt http ${st}`, cause: 'server-error' }; }
          r.row.class = st === 404 || st === 410 ? 'not-found' : 'http-error';
          return { group: null }; // 4xx (429 too): no rules
        }
        return { group: null };
      })();
      this.robots.set(origin, { p, own, logged: false });
    }
    const entry = this.robots.get(origin);
    const out = await entry.p;
    // the robots requests appear once, in the attempts of the first fetch that needed them
    if (!entry.logged) { entry.logged = true; for (const a of entry.own) attempts.push({ ...a, robots: true }); }
    if (out.group?.crawlDelay) this.crawlDelay.set(hostKey(u.hostname), Math.min(out.group.crawlDelay, 10));
    return out;
  }

  /** Fetch one address. `prior` carries validators, the previous content hash and the
   *  previous class (lastStatus). Returns { result, attempts } where result has class,
   *  status, finalUrl, hash, contentType… */
  async fetch(url, prior = {}) {
    const attempts = [];
    let current = url;
    const visited = [];
    for (let hop = 0; hop < 6; hop++) {
      let u;
      try { u = new URL(current); } catch { return this._done(url, attempts, { class: 'http-error', error: 'bad url' }); }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return this._done(url, attempts, { class: 'refused-address', detail: `scheme ${u.protocol}`, finalUrl: current });
      if (hop > 0 && this.allowHop && !this.allowHop(current)) return this._done(url, attempts, { class: 'moved-off-host', detail: `redirected to ${current}`, status: attempts[attempts.length - 1]?.status ?? null, finalUrl: current, movedFrom: url });
      const rb = await this.robotsFor(u, attempts);
      if (rb.unavailable) return this._done(url, attempts, { class: rb.unavailable, detail: rb.detail, cause: rb.cause, finalUrl: current });
      if (rb.group && !isAllowed(rb.group, u.pathname + u.search)) {
        attempts.push({ url: current, attempt: 1, class: 'blocked', status: null, ms: 0, bytes: 0, error: 'robots.txt' });
        return this._done(url, attempts, { class: 'blocked', detail: 'robots', finalUrl: current });
      }
      const headers = {};
      if (hop === 0 && prior.contentHash && this.cache.has(prior.contentHash)) {
        if (prior.etag) headers['if-none-match'] = prior.etag;
        if (prior.lastModified) headers['if-modified-since'] = prior.lastModified;
      }
      const r = await this._try(current, headers, attempts, { textOnly: true });
      if (!r.out) return this._done(url, attempts, { class: r.cls, error: r.error, finalUrl: current });
      const { res, body, skipped } = r.out;
      const st = res.status;
      const last = r.row;
      if (st >= 300 && st < 400 && st !== 304) {
        const loc = res.headers.get('location');
        last.class = 'moved';
        if (!loc) return this._done(url, attempts, { class: 'http-error', status: st, finalUrl: current });
        visited.push(current);
        current = new URL(loc, current).toString();
        if (visited.includes(current)) return this._done(url, attempts, { class: 'http-error', status: st, error: 'redirect loop', finalUrl: current });
        continue;
      }
      const finalUrl = current;
      const etag = res.headers.get('etag');
      const lastModified = res.headers.get('last-modified');
      if (st === 304) {
        last.class = 'not-modified';
        // unchanged: a page that needed a browser, or was not text, still is
        const cls = ['needs-browser', 'unsupported-type'].includes(prior.lastStatus) ? prior.lastStatus : 'not-modified';
        return this._done(url, attempts, { class: cls, status: st, finalUrl, hash: prior.contentHash, etag: etag || prior.etag, lastModified: lastModified || prior.lastModified, fromCache: true });
      }
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (st === 404 || st === 410) { last.class = 'not-found'; return this._done(url, attempts, { class: 'not-found', status: st, finalUrl }); }
      const head = body.subarray(0, 20000).toString('utf8');
      if ([401, 403, 429, 451].includes(st) || res.headers.get('cf-mitigated') || ((st === 503 || st === 202) && CHALLENGE_RE.test(head))) {
        last.class = 'blocked';
        return this._done(url, attempts, { class: 'blocked', status: st, detail: res.headers.get('cf-mitigated') ? 'challenge' : `http ${st}`, finalUrl });
      }
      if (st >= 500) { last.class = 'server-error'; return this._done(url, attempts, { class: 'server-error', status: st, finalUrl }); }
      if (st >= 400) { last.class = 'http-error'; return this._done(url, attempts, { class: 'http-error', status: st, finalUrl }); }
      const isHtml = /html|xml/.test(ctype) || (!ctype && /<html|<!doctype/i.test(head));
      const isText = /^text\/plain/.test(ctype);
      if (skipped || (!isHtml && !isText)) {
        last.class = 'unsupported-type';
        return this._done(url, attempts, { class: 'unsupported-type', status: st, finalUrl, hash: skipped ? null : sha256(body), contentType: ctype, etag, lastModified });
      }
      const hash = sha256(body);
      const decoded = decodeBody(body, ctype);
      if (isHtml && CHALLENGE_RE.test(decoded.slice(0, 20000)) && decoded.length < 60000) {
        last.class = 'blocked';
        return this._done(url, attempts, { class: 'blocked', status: st, detail: 'challenge page', finalUrl });
      }
      const text = isHtml ? htmlToText(decoded) : decoded;
      this.cache.put(hash, body, text);
      let cls = materiallyMoved(url, finalUrl) ? 'moved' : 'ok';
      if (isHtml && looksScriptRendered(decoded, text)) cls = 'needs-browser';
      last.class = cls;
      return this._done(url, attempts, { class: cls, status: st, finalUrl, hash, etag, lastModified, contentType: ctype, truncated: body.length > this.maxBytes, movedFrom: visited.length ? url : null });
    }
    return this._done(url, attempts, { class: 'http-error', error: 'too many redirects', finalUrl: current });
  }

  _done(url, attempts, result) {
    for (const a of attempts) if (!a.class) a.class = result.class;
    // a host that asked us to wait (Retry-After) is not due again before then
    try {
      const off = this.backoff.get(hostKey(new URL(url).hostname));
      if (off?.until) result.notBefore = off.until;
    } catch { /* bad url */ }
    this.log(url, result.class);
    return { result: { url, ...result }, attempts };
  }
}

/**
 * Can this machine reach the internet? Requests each canary address (any HTTP answer
 * counts) and passes when at least half answer. Canaries are fixed, well-known addresses,
 * so they skip the address guard. Returns { ok, results: [{ url, ok, status?, error? }] }.
 */
export async function checkCanaries(urls, timeoutMs = 10000) {
  const results = await Promise.all(urls.map(async (url) => {
    try {
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': USER_AGENT } });
      await dropBody(res);
      return { url, ok: true, status: res.status };
    } catch (err) {
      return { url, ok: false, error: String(err?.cause?.code || err?.code || err?.message || err).slice(0, 120) };
    }
  }));
  const up = results.filter((r) => r.ok).length;
  return { ok: urls.length > 0 && up * 2 >= urls.length, results };
}

/**
 * Watches network-class failures (no such domain, connection errors, timeouts;
 * robots-unavailable from one of them too). A normal run has about 3% (2026-12-16: 68 of
 * 2,578).
 *   record(result, host) returns a reason to abort, else null:
 *   - the share over the last `window` addresses reaches `maxShare`;
 *   - the last `streak` results (10) were all network-class failures, timeouts included, on
 *     at least `hosts` (3) different hosts (so one slow host timing out ten times is not
 *     enough): the network went away part way through a run.
 *   finish() judges a run too small to fill the window (a --limit or --host run, or a --due
 *   run with few addresses): a reason when the share over all of it reaches `maxShare` and
 *   the failures came from at least `hosts` hosts (or from every host of a run on fewer),
 *   else null. So a --host run against a host that cannot be reached is recorded as failed
 *   and changes nothing; full and due runs judge such a host's links.
 */
export class NetWatch {
  constructor({ window = 50, maxShare = 0.6, streak = 10, hosts = 3 } = {}) {
    Object.assign(this, { window, maxShare, streak, hosts });
    this.recent = [];
    this.trail = []; // [host] of the current run of network failures (timeouts included)
    this.failedHosts = new Set();
    this.hostsSeen = new Set();
    this.seen = 0;
    this.failed = 0;
  }
  static isNetworkClass(result) {
    return NETWORK_CLASSES.has(result.class) || (result.class === 'robots-unavailable' && NETWORK_CLASSES.has(result.cause));
  }
  record(result, host = null) {
    const bad = NetWatch.isNetworkClass(result);
    this.seen++;
    this.hostsSeen.add(host ?? result.url ?? this.seen);
    if (bad) { this.failed++; this.failedHosts.add(host ?? result.url ?? this.seen); }
    // a timeout counts like a refused connection (decision N); one slow host cannot make a
    // streak, which needs several hosts
    if (bad) this.trail.push(host ?? result.url ?? this.seen); else this.trail = [];
    if (this.trail.length >= this.streak && new Set(this.trail.slice(-this.streak)).size >= this.hosts) {
      return `the last ${this.streak} addresses, on ${new Set(this.trail.slice(-this.streak)).size} hosts, all failed to connect or timed out`;
    }
    this.recent.push(bad);
    if (this.recent.length > this.window) this.recent.shift();
    if (this.recent.length < this.window) return null;
    const share = this.recent.filter(Boolean).length / this.recent.length;
    return share >= this.maxShare ? `${Math.round(share * 100)}% of the last ${this.window} addresses failed with a network-class error` : null;
  }
  finish() {
    if (!this.seen || this.seen >= this.window) return null;
    const share = this.failed / this.seen;
    if (share < this.maxShare || this.failedHosts.size < Math.min(this.hosts, this.hostsSeen.size)) return null;
    return `${this.failed} of the ${this.seen} addresses of this run, on ${this.failedHosts.size} hosts, failed with a network-class error`;
  }
}
