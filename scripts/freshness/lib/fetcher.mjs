// Polite fetcher: robots.txt, one request at a time per host with a pause, a global
// limit on parallel requests, timeouts, two retries, conditional requests, and a
// content-addressed snapshot cache. Downloaded bytes are data: they are stored
// gzipped under the cache directory and never executed.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseRobots, groupFor, isAllowed } from './robots.mjs';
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
  'dns-failure': 'domain name does not resolve',
  'server-error': '5xx after retries',
  'network-error': 'connection refused or reset, TLS failure',
  'http-error': 'other 4xx',
  'unsupported-type': 'not HTML or text (PDF, image); reachable, but words cannot be checked',
};

export const READABLE = new Set(['ok', 'not-modified', 'moved']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function errorClass(err) {
  const code = err?.cause?.code || err?.code || '';
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError' || /TIMEOUT/i.test(code)) return 'timeout';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_NONAME') return 'dns-failure';
  return 'network-error';
}

function charsetOf(contentType, head) {
  const m = /charset=([\w-]+)/i.exec(contentType || '') || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  return m ? m[1].toLowerCase() : 'utf-8';
}

function decode(buf, contentType) {
  const cs = charsetOf(contentType, buf.subarray(0, 4096).toString('latin1'));
  try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

/** Text of stored bytes (HTML assumed; charset from the page's meta tag, else UTF-8). */
export function textFromRaw(buf, contentType = '') {
  const decoded = decode(buf, contentType);
  return /<html|<body|<div|<p[\s>]/i.test(decoded.slice(0, 200000)) ? htmlToText(decoded) : decoded;
}

const CHALLENGE_RE = /<title>\s*(just a moment|attention required|access denied|security check|ddos-guard|please wait|verifying you are human|are you a robot|pardon our interruption)|cf-browser-verification|challenge-platform|_incapsula_resource|px-captcha|captcha-delivery/i;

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

export class Fetcher {
  constructor({ cache, concurrency = 8, hostDelayMs = 2000, timeoutMs = 20000, retries = 2, maxBytes = 6e6, log = () => {} } = {}) {
    Object.assign(this, { cache, concurrency, hostDelayMs, timeoutMs, retries, maxBytes, log });
    this.robots = new Map(); // origin -> Promise<group|null>
    this.active = 0;
    this.waiters = [];
    this.hostNext = new Map(); // host -> earliest next request time
    this.hostChains = new Map(); // host -> promise chain (serialises requests per host)
  }

  async _acquire() {
    if (this.active < this.concurrency) { this.active++; return; }
    await new Promise((r) => this.waiters.push(r));
    this.active++;
  }
  _release() { this.active--; const w = this.waiters.shift(); if (w) w(); }

  /** Run fn with the host's lock held and the pause respected. */
  _onHost(host, fn) {
    const prev = this.hostChains.get(host) || Promise.resolve();
    const next = prev.then(async () => {
      const wait = (this.hostNext.get(host) || 0) - Date.now();
      if (wait > 0) await sleep(wait);
      await this._acquire();
      try { return await fn(); } finally {
        this._release();
        const delay = Math.max(this.hostDelayMs, (this.crawlDelay?.get(host) || 0) * 1000);
        this.hostNext.set(host, Date.now() + delay);
      }
    });
    this.hostChains.set(host, next.catch(() => {}));
    return next;
  }

  async _request(url, headers) {
    const ctl = AbortSignal.timeout(this.timeoutMs);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: ctl,
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'accept-language': 'en-US,en;q=0.8,*;q=0.5',
        ...headers,
      },
    });
    const body = res.status >= 300 && res.status < 400 ? Buffer.alloc(0) : await readBody(res, this.maxBytes);
    return { res, body };
  }

  /** robots group for an origin, fetched once per run (through the host lock). */
  async robotsFor(u) {
    const origin = u.origin;
    if (!this.robots.has(origin)) {
      const p = this._onHost(u.hostname, async () => {
        try {
          let target = `${origin}/robots.txt`;
          for (let hop = 0; hop < 5; hop++) {
            const { res, body } = await this._request(target, {});
            if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { target = new URL(res.headers.get('location'), target).toString(); continue; }
            if (res.status >= 200 && res.status < 300) return groupFor(parseRobots(body.toString('utf8')), AGENT_TOKEN);
            return null; // 4xx/5xx: no rules
          }
        } catch { /* unreachable robots: the page fetch will report the failure */ }
        return null;
      });
      this.robots.set(origin, p);
    }
    const g = await this.robots.get(origin);
    if (g?.crawlDelay) { this.crawlDelay ??= new Map(); this.crawlDelay.set(u.hostname, Math.min(g.crawlDelay, 10)); }
    return g;
  }

  /** Fetch one address. `prior` carries validators and the previous content hash.
   *  Returns { result, attempts } where result has class, status, finalUrl, hash, text… */
  async fetch(url, prior = {}) {
    const attempts = [];
    let current = url;
    const visited = [];
    for (let hop = 0; hop < 6; hop++) {
      let u;
      try { u = new URL(current); } catch { return this._done(url, attempts, { class: 'http-error', error: 'bad url' }); }
      const group = await this.robotsFor(u);
      if (group && !isAllowed(group, u.pathname + u.search)) {
        attempts.push({ url: current, attempt: 1, class: 'blocked', status: null, ms: 0, bytes: 0, error: 'robots.txt' });
        return this._done(url, attempts, { class: 'blocked', detail: 'robots', finalUrl: current });
      }
      const headers = {};
      if (hop === 0 && prior.contentHash && this.cache.has(prior.contentHash)) {
        if (prior.etag) headers['if-none-match'] = prior.etag;
        if (prior.lastModified) headers['if-modified-since'] = prior.lastModified;
      }
      let out = null;
      for (let attempt = 1; attempt <= this.retries + 1; attempt++) {
        const t0 = Date.now();
        try {
          out = await this._onHost(u.hostname, () => this._request(current, headers));
          const st = out.res.status;
          const row = { url: current, attempt, status: st, ms: Date.now() - t0, bytes: out.body.length, class: null, error: null };
          attempts.push(row);
          if (st >= 500 && !(out.res.headers.get('cf-mitigated')) && attempt <= this.retries) { row.class = 'server-error'; out = null; await sleep(3000 * attempt); continue; }
          break;
        } catch (err) {
          const cls = errorClass(err);
          attempts.push({ url: current, attempt, status: null, ms: Date.now() - t0, bytes: 0, class: cls, error: String(err?.cause?.code || err?.message || err).slice(0, 200) });
          out = null;
          if (cls === 'dns-failure' || attempt > this.retries) return this._done(url, attempts, { class: cls, finalUrl: current });
          await sleep(3000 * attempt);
        }
      }
      if (!out) return this._done(url, attempts, { class: 'server-error', finalUrl: current });
      const { res, body } = out;
      const st = res.status;
      const last = attempts[attempts.length - 1];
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
        return this._done(url, attempts, { class: 'not-modified', status: st, finalUrl, hash: prior.contentHash, etag: etag || prior.etag, lastModified: lastModified || prior.lastModified, fromCache: true });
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
      const hash = sha256(body);
      if (!isHtml && !isText) {
        last.class = 'unsupported-type';
        return this._done(url, attempts, { class: 'unsupported-type', status: st, finalUrl, hash, contentType: ctype, etag, lastModified });
      }
      const decoded = decode(body, ctype);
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
    this.log(url, result.class);
    return { result: { url, ...result }, attempts };
  }
}
