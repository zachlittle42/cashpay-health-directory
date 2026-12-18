// Headless Chrome for fetch-page --render (version 2 of the corrections tool, part A): the
// DOM of a page whose prices are drawn by scripts, after the page's own scripts ran. Chrome is
// called as a program (--dump-dom); nothing is installed. Its requests are confined to the
// clinic's host (--host-resolver-rules): every other host name fails to resolve, so a page
// that draws its prices from another host renders without them.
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
 *  (with and without "www."). */
export function chromeArgs(url, { userAgent, profile, host, timeBudgetMs = 10000 }) {
  const bare = String(host).replace(/^www\./, '');
  return [
    '--headless=new', '--dump-dom', `--virtual-time-budget=${timeBudgetMs}`,
    `--user-agent=${userAgent}`, `--user-data-dir=${profile}`,
    `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${bare} , EXCLUDE www.${bare}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--disable-client-side-phishing-detection',
    '--disable-domain-reliability', '--no-pings', '--mute-audio', '--disable-gpu', '--use-mock-keychain', '--password-store=basic',
    '--blink-settings=imagesEnabled=false',
    url,
  ];
}

/**
 * Render one address and return its DOM: { dom, code, stderr, args, timedOut, truncated }.
 * A fresh temporary profile is made and removed; the process is killed after killAfterMs;
 * stdout is cut at maxBytes.
 */
export function dumpDom(bin, url, { userAgent, host, timeBudgetMs = 10000, killAfterMs = 40000, maxBytes = 6e6 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-render-profile-'));
  const args = chromeArgs(url, { userAgent, profile, host, timeBudgetMs });
  return new Promise((resolve) => {
    const chunks = [];
    let n = 0;
    let truncated = false;
    let timedOut = false;
    let err = '';
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, killAfterMs);
    child.stdout.on('data', (c) => {
      if (truncated) return;
      n += c.length;
      if (n > maxBytes) { truncated = true; chunks.push(c.subarray(0, c.length - (n - maxBytes))); child.kill('SIGKILL'); return; }
      chunks.push(c);
    });
    child.stderr.on('data', (c) => { if (err.length < 4000) err += c.toString('utf8'); });
    let finished = false;
    const done = (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* a browser still closing */ }
      resolve({ dom: Buffer.concat(chunks).toString('utf8'), code, stderr: err.slice(0, 4000), args, timedOut, truncated, profile });
    };
    child.on('error', (e) => { err += String(e.message); done(null); });
    child.on('close', (code) => done(code));
  });
}
