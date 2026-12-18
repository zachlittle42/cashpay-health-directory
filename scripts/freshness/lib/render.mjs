// Headless Chrome for fetch-page --render (version 2 of the corrections tool, part A): the
// DOM of a page whose prices are drawn by scripts, after the page's own scripts ran. Chrome is
// called as a program and driven over its DevTools pipe (--remote-debugging-pipe); nothing is
// installed.
//
// Every request the page makes (the page itself, its scripts, styles, data, frames, workers) is
// paused by Chrome (the Fetch domain) and goes out only when the caller's onRequest allows it:
// the caller checks robots.txt, keeps the delay between requests to the host and records each
// one. A request the caller refuses fails. So Chrome asks the host nothing the caller has not
// allowed, one request at a time, and an orphaned Chrome (its caller killed) can send nothing:
// its paused requests wait for an answer that never comes, and Chrome exits when the pipe closes.
// The page may not move the browser to another address (a script's location.replace, a
// redirect, history.pushState): such a render is refused, never saved under the address asked.
// Host names other than the clinic's fail to resolve (--host-resolver-rules) and WebSocket
// connections (and WebTransport, peer connections) are taken away before the page's scripts
// run, as the Fetch domain cannot pause them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const MAC = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];
const ON_PATH = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];

const isExecutable = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };

/** The browser to run: VS_CHROME (which must be an executable file), else the usual macOS
 *  places (/Applications, ~/Applications), else Chrome or Chromium on PATH. Null: none. */
export function findBrowser(env = process.env, { home = os.homedir() } = {}) {
  if (env.VS_CHROME !== undefined) return isExecutable(env.VS_CHROME) ? env.VS_CHROME : null;
  for (const f of [...MAC, ...MAC.map((m) => path.join(home, m))]) if (isExecutable(f)) return f;
  for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const n of ON_PATH) if (isExecutable(path.join(dir, n))) return path.join(dir, n);
  }
  return null;
}

/** "Google Chrome 159.0.8154.59", or null. */
export function browserVersion(bin) {
  try {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 15000 });
    return r.status === 0 ? String(r.stdout).trim().slice(0, 100) || null : null;
  } catch { return null; }
}

/** The command-line arguments of one render. host: the only host name Chrome may resolve
 *  (with and without "www."). The page is opened over the pipe, not on the command line. */
export function chromeArgs({ userAgent, profile, host }) {
  const bare = String(host).replace(/^www\./, '');
  return [
    '--headless=new', '--remote-debugging-pipe',
    `--user-agent=${userAgent}`, `--user-data-dir=${profile}`,
    `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${bare} , EXCLUDE www.${bare}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--disable-client-side-phishing-detection',
    '--disable-domain-reliability', '--no-pings', '--mute-audio', '--disable-gpu', '--use-mock-keychain', '--password-store=basic',
    '--blink-settings=imagesEnabled=false',
    'about:blank',
  ];
}

/** Profiles of renders whose process is gone (killed before it could remove its profile),
 *  removed. A profile folder is named for the pid of the process that made it. */
export function removeStaleProfiles(dir) {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    const m = /^p(\d+)-/.exec(f);
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid === process.pid) continue;
    let alive = true;
    try { process.kill(pid, 0); } catch (e) { alive = e.code === 'EPERM'; }
    if (alive) continue;
    try { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); n++; } catch { /* in use */ }
  }
  return n;
}

// Connections the Fetch domain cannot pause (a WebSocket, WebTransport, a peer connection):
// their constructors are taken away in every page, frame and worker before its scripts run.
const NO_SOCKETS = "(() => { for (const k of ['WebSocket', 'WebTransport', 'RTCPeerConnection', 'webkitRTCPeerConnection']) { try { Object.defineProperty(globalThis, k, { value: undefined, configurable: false, writable: false }); } catch (e) {} } })();";

const sameAddress = (a, b) => {
  try { const x = new URL(a); const y = new URL(b); x.hash = ''; y.hash = ''; return x.href === y.href; } catch { return false; }
};

/**
 * Render one address and return its DOM.
 * o: { userAgent, host, profileDir (where the temporary profile is made; default the system's
 *   temporary folder), onRequest ({ url, resourceType, document }) -> Promise<{ allow, why }>,
 *   budgetMs (from the start of loading to the DOM taken), quietMs (no request for this long
 *   after the load event: the DOM is taken), killAfterMs, maxBytes }.
 * Returns { dom, href, navigatedTo, requests: [{ url, resourceType, allowed, why }], code,
 *   stderr, timedOut, truncated, error, args }.
 */
export async function renderPage(bin, url, o = {}) {
  const { userAgent, host, onRequest = async () => ({ allow: true }), budgetMs = 60000, quietMs = 2500, killAfterMs = 150000, maxBytes = 6e6 } = o;
  const root = o.profileDir || os.tmpdir();
  fs.mkdirSync(root, { recursive: true });
  const profile = fs.mkdtempSync(path.join(root, `p${process.pid}-`));
  const args = chromeArgs({ userAgent, profile, host });
  const requests = [];
  let navigatedTo = null;
  let stderr = '';
  let child;
  try {
    child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  } catch (e) {
    fs.rmSync(profile, { recursive: true, force: true });
    return { dom: '', href: null, navigatedTo, requests, code: null, stderr: String(e.message), timedOut: false, truncated: false, error: `the browser did not start: ${e.message}`, args };
  }
  child.stderr.on('data', (c) => { if (stderr.length < 4000) stderr += c.toString('utf8'); });
  const exited = new Promise((ok) => { child.on('close', (code) => ok(code)); child.on('error', (e) => { stderr += String(e.message); ok(null); }); });
  const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } } };
  const toChrome = child.stdio[3];
  const fromChrome = child.stdio[4];
  toChrome.on('error', () => {});
  fromChrome.on('error', () => {});

  // the DevTools protocol over the pipe: JSON messages ended by a NUL byte
  let nextId = 1;
  const waiting = new Map();
  const handlers = [];
  let inBuf = Buffer.alloc(0);
  let closed = false;
  fromChrome.on('data', (d) => {
    inBuf = Buffer.concat([inBuf, d]);
    let i;
    while ((i = inBuf.indexOf(0)) >= 0) {
      const raw = inBuf.subarray(0, i).toString('utf8');
      inBuf = inBuf.subarray(i + 1);
      let m;
      try { m = JSON.parse(raw); } catch { continue; }
      if (m.id && waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message || 'protocol error')); else w.ok(m.result || {}); } else if (m.method) for (const h of handlers) h(m);
    }
  });
  fromChrome.on('close', () => { closed = true; for (const w of waiting.values()) w.no(new Error('the browser closed its pipe')); waiting.clear(); });
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    if (closed) { no(new Error('the browser closed its pipe')); return; }
    const id = nextId++;
    waiting.set(id, { ok, no });
    toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });

  const killer = setTimeout(killGroup, killAfterMs);
  let timedOut = false;
  let error = null;
  let dom = '';
  let href = null;
  let truncated = false;
  try {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    let mainFrame = null;
    let loaded = false;
    let lastActivity = Date.now();
    let pending = 0;
    // paused requests are answered one at a time, in order
    let chain = Promise.resolve();
    const patterns = [{ urlPattern: '*', requestStage: 'Request' }];
    handlers.push((m) => {
      if (m.method === 'Fetch.requestPaused') {
        const p = m.params;
        lastActivity = Date.now();
        pending++;
        chain = chain.then(async () => {
          const u = p.request?.url || '';
          const document = p.resourceType === 'Document' && (!mainFrame || p.frameId === mainFrame);
          let verdict;
          if (document && !sameAddress(u, url)) {
            if (!navigatedTo) navigatedTo = u;
            verdict = { allow: false, why: 'the page moved the browser to another address' };
          } else {
            try { verdict = await onRequest({ url: u, resourceType: p.resourceType, document }); } catch (e) { verdict = { allow: false, why: String(e.message) }; }
          }
          requests.push({ url: u, resourceType: p.resourceType, allowed: !!verdict.allow, why: verdict.why ?? null });
          lastActivity = Date.now();
          if (verdict.allow) await send('Fetch.continueRequest', { requestId: p.requestId }, m.sessionId).catch(() => {});
          else await send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, m.sessionId).catch(() => {});
          lastActivity = Date.now();
          pending--;
        });
      } else if (m.method === 'Target.attachedToTarget') {
        // a worker or a frame in its own process: its requests are paused too before it runs
        const s = m.params.sessionId;
        (async () => {
          await send('Fetch.enable', { patterns }, s).catch(() => {});
          await send('Runtime.evaluate', { expression: NO_SOCKETS }, s).catch(() => {});
          await send('Page.addScriptToEvaluateOnNewDocument', { source: NO_SOCKETS }, s).catch(() => {});
          await send('Runtime.runIfWaitingForDebugger', {}, s).catch(() => {});
        })();
      } else if (m.method === 'Page.loadEventFired' && m.sessionId === sessionId) {
        loaded = true;
        lastActivity = Date.now();
      } else if (m.method === 'Page.frameNavigated' && m.sessionId === sessionId && !m.params.frame?.parentId) {
        if (mainFrame && m.params.frame.id === mainFrame && !sameAddress(m.params.frame.url, url) && !navigatedTo) navigatedTo = m.params.frame.url;
      } else if (m.method === 'Page.navigatedWithinDocument' && m.sessionId === sessionId && m.params.frameId === mainFrame) {
        if (!sameAddress(m.params.url, url) && !navigatedTo) navigatedTo = m.params.url;
      }
    });
    await send('Fetch.enable', { patterns }, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: NO_SOCKETS }, sessionId);
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
    const t0 = Date.now();
    const nav = await send('Page.navigate', { url }, sessionId);
    mainFrame = nav.frameId;
    if (nav.errorText) throw new Error(`the browser could not open the page: ${nav.errorText}`);
    for (;;) {
      if (closed) throw new Error('the browser exited');
      if (navigatedTo) break;
      const now = Date.now();
      if (now - t0 >= budgetMs) { timedOut = true; break; }
      if (loaded && !pending && now - lastActivity >= quietMs) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    // no request goes out after this point
    await send('Fetch.disable', {}, sessionId).catch(() => {});
    if (!navigatedTo) {
      const ev = await send('Runtime.evaluate', { expression: '({ href: location.href, html: document.documentElement ? document.documentElement.outerHTML : "" })', returnByValue: true }, sessionId);
      const v = ev.result?.value || {};
      href = typeof v.href === 'string' ? v.href : null;
      dom = typeof v.html === 'string' ? v.html : '';
      if (href && !sameAddress(href, url)) navigatedTo = href;
      if (Buffer.byteLength(dom) > maxBytes) { dom = Buffer.from(dom).subarray(0, maxBytes).toString('utf8'); truncated = true; }
    }
    await send('Browser.close').catch(() => {});
  } catch (e) {
    error = String(e.message);
  } finally {
    clearTimeout(killer);
    try { toChrome.end(); } catch { /* closed */ }
  }
  const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r('still running'), 5000))]);
  if (code === 'still running') killGroup();
  // the browser's helpers may outlive it a moment
  killGroup();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* a browser still closing */ }
  return { dom, href, navigatedTo, requests, code: code === 'still running' ? null : code, stderr: stderr.slice(0, 4000), timedOut, truncated, error, args, profile };
}
