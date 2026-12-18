// SQLite state, kept outside the repository. Path: $VS_FRESHNESS_STATE, default
// ~/.vitalityscout/freshness.sqlite. Uses node:sqlite (Node 22.13+), no dependency.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function statePath() {
  return process.env.VS_FRESHNESS_STATE || path.join(os.homedir(), '.vitalityscout', 'freshness.sqlite');
}
export function stateDir() { return path.dirname(statePath()); }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sources (
  url TEXT PRIMARY KEY,
  host TEXT NOT NULL,
  last_fetch INTEGER,
  last_status TEXT,
  http_status INTEGER,
  final_url TEXT,
  etag TEXT,
  last_modified TEXT,
  content_hash TEXT,
  price_fp_hash TEXT,
  price_fp TEXT,
  last_ok INTEGER,
  last_changed INTEGER,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  failing_since INTEGER,
  not_before INTEGER,
  content_type TEXT,
  text_hash TEXT
);
CREATE TABLE IF NOT EXISTS facts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  entity TEXT,
  published_in TEXT,
  url TEXT NOT NULL,
  last_verdict TEXT,
  last_reason TEXT,
  last_checked INTEGER,
  last_confirmed INTEGER,
  first_seen_missing INTEGER,
  fact_json TEXT,
  retired INTEGER,
  last_found_on TEXT
);
CREATE INDEX IF NOT EXISTS facts_url ON facts(url);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  finished INTEGER,
  mode TEXT,
  counts_json TEXT,
  status TEXT
);
CREATE TABLE IF NOT EXISTS attempts (
  run_id TEXT NOT NULL,
  url TEXT NOT NULL,
  ts INTEGER NOT NULL,
  attempt INTEGER,
  class TEXT,
  http_status INTEGER,
  ms INTEGER,
  bytes INTEGER,
  error TEXT
);
CREATE INDEX IF NOT EXISTS attempts_run ON attempts(run_id);
`;

/** Columns added after the first state was written: added to an existing database. */
const ADDED = [['facts', 'retired', 'INTEGER'], ['sources', 'failing_since', 'INTEGER'], ['sources', 'not_before', 'INTEGER'],
  ['sources', 'content_type', 'TEXT'], ['sources', 'text_hash', 'TEXT'], ['runs', 'status', 'TEXT'], ['facts', 'last_found_on', 'TEXT']];

export function openState(file = statePath()) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  // wait for a writer instead of failing at once with "database is locked"
  db.exec('PRAGMA busy_timeout = 10000;');
  db.exec('PRAGMA journal_mode=WAL;');
  db.exec(SCHEMA);
  for (const [table, col, type] of ADDED) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
  return db;
}

/** A lock older than this is stale even if its process id is alive (the id was reused). */
export const LOCK_MAX_AGE_MS = 6 * 3600000;

export class LockHeld extends Error {}

/**
 * Take the run lock: a file beside the state holding { pid, host, started }. One run at a
 * time. A lock whose process is gone (on this machine), or older than LOCK_MAX_AGE_MS, was
 * left by a crashed run and is taken over. Throws LockHeld when another run holds it.
 * Returns release(), which removes the lock if it is still ours.
 */
export function acquireLock(file = `${statePath()}.lock`, { now = Date.now(), pid = process.pid, host = os.hostname() } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = JSON.stringify({ pid, host, started: now });
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, mine, { flag: 'wx' });
      const release = () => { try { if (fs.readFileSync(file, 'utf8') === mine) fs.unlinkSync(file); } catch { /* gone */ } };
      return release;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let held = null;
      try { held = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* unreadable: stale */ }
      const alive = held && held.host === host ? pidAlive(held.pid) : !!held;
      const fresh = held && now - Number(held.started) < LOCK_MAX_AGE_MS;
      if (alive && fresh) throw new LockHeld(`another run holds ${file} (pid ${held.pid} on ${held.host}, since ${new Date(Number(held.started)).toISOString()})`);
      try { fs.unlinkSync(file); } catch { /* raced */ }
    }
  }
  throw new LockHeld(`could not take ${file}`);
}

function pidAlive(pid) {
  try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

const toRow = (r) => r && Object.fromEntries(Object.entries(r));

export function getSource(db, url) {
  return toRow(db.prepare('SELECT * FROM sources WHERE url = ?').get(url));
}
export function allSources(db) {
  return db.prepare('SELECT * FROM sources').all().map(toRow);
}
/** Facts still exported (retired ones left out). */
export function allFacts(db) {
  return db.prepare('SELECT * FROM facts WHERE retired IS NULL').all().map(toRow);
}

/** Mark as retired every fact whose id the export no longer yields (its row was removed or
 *  its id changed), so it drops out of the oldest list and the due selection. A fact that
 *  comes back is un-retired when it is next saved. Returns how many were newly retired. */
export function retireFacts(db, exportedIds, now) {
  const st = db.prepare('UPDATE facts SET retired = ? WHERE id = ?');
  let n = 0;
  for (const { id } of db.prepare('SELECT id FROM facts WHERE retired IS NULL').all()) {
    if (!exportedIds.has(id)) { st.run(now, id); n++; }
  }
  return n;
}

const FAIL = new Set(['timeout', 'server-error', 'network-error', 'dns-failure', 'not-found', 'http-error', 'blocked', 'robots-unavailable', 'deferred', 'refused-address']);
const READ_CLASSES = new Set(['ok', 'moved', 'not-modified', 'needs-browser', 'unsupported-type']);
/** Classes that can make a link dead: the server said the page is gone, or the name does
 *  not exist. Timeouts, temporary DNS failures, 5xx, 429 and blocks never count. */
export const GONE_CLASSES = new Set(['not-found', 'dns-failure']);

/** Start of the current run of gone-class failures: kept while the address keeps failing
 *  (other failures leave it alone), cleared once the page is read. */
export function nextFailingSince(prev, cls, now) {
  if (GONE_CLASSES.has(cls)) return prev?.failing_since ?? now;
  if (READ_CLASSES.has(cls)) return null;
  return prev?.failing_since ?? null;
}

/**
 * r: fetch result. fp: price fingerprint or null. extra.textHash: hash of the page's text
 * (versioned), so a page counts as changed when its words change, not when a nonce or a
 * token in its bytes rotates.
 */
export function saveSource(db, url, host, r, fp, now, { textHash = null } = {}) {
  const prev = getSource(db, url) || {};
  const readable = READ_CLASSES.has(r.class);
  const contentHash = r.hash || prev.content_hash || null;
  const sameVersion = (a, b) => a && b && a.split(':')[0] === b.split(':')[0];
  const changed = textHash && sameVersion(textHash, prev.text_hash) && textHash !== prev.text_hash ? now : prev.last_changed ?? null;
  db.prepare(`INSERT INTO sources (url, host, last_fetch, last_status, http_status, final_url, etag, last_modified, content_hash, price_fp_hash, price_fp, last_ok, last_changed, consecutive_failures, failing_since, not_before, content_type, text_hash)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(url) DO UPDATE SET host=excluded.host, last_fetch=excluded.last_fetch, last_status=excluded.last_status, http_status=excluded.http_status,
      final_url=excluded.final_url, etag=excluded.etag, last_modified=excluded.last_modified, content_hash=excluded.content_hash,
      price_fp_hash=excluded.price_fp_hash, price_fp=excluded.price_fp, last_ok=excluded.last_ok, last_changed=excluded.last_changed,
      consecutive_failures=excluded.consecutive_failures, failing_since=excluded.failing_since, not_before=excluded.not_before,
      content_type=excluded.content_type, text_hash=excluded.text_hash`).run(
    url, host, now, r.class, r.status ?? null, r.finalUrl ?? null,
    readable ? (r.etag ?? null) : prev.etag ?? null,
    readable ? (r.lastModified ?? null) : prev.last_modified ?? null,
    contentHash,
    fp ? fp.hash : prev.price_fp_hash ?? null,
    fp ? JSON.stringify(fp.entries) : prev.price_fp ?? null,
    readable ? now : prev.last_ok ?? null,
    changed,
    FAIL.has(r.class) ? (prev.consecutive_failures || 0) + 1 : 0,
    nextFailingSince(prev, r.class, now),
    r.notBefore ?? null,
    r.contentType != null && r.class !== 'not-modified' ? r.contentType : prev.content_type ?? null,
    textHash ?? prev.text_hash ?? null,
  );
  return prev;
}

export function saveFact(db, fact, v, now) {
  const prev = toRow(db.prepare('SELECT * FROM facts WHERE id = ?').get(fact.id)) || {};
  const ok = ['confirmed', 'value-found', 'alive'].includes(v.verdict);
  const missing = ['changed-candidate', 'needs-reading', 'number-gone', 'page-moved', 'words-gone', 'not-found', 'dead', 'moved-to-home', 'moved-off-site'].includes(v.verdict);
  const firstMissing = missing ? prev.first_seen_missing ?? now : ok ? null : prev.first_seen_missing ?? null;
  // the page a multi-source fact (a guide number) was last found on: an unread page later
  // does not make it "went missing" (combineGuideRole)
  const foundOn = v.verdict === 'value-found' && v.via ? v.via : prev.last_found_on ?? null;
  db.prepare(`INSERT INTO facts (id, kind, entity, published_in, url, last_verdict, last_reason, last_checked, last_confirmed, first_seen_missing, fact_json, last_found_on)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, entity=excluded.entity, published_in=excluded.published_in, url=excluded.url,
      last_verdict=excluded.last_verdict, last_reason=excluded.last_reason, last_checked=excluded.last_checked,
      last_confirmed=excluded.last_confirmed, first_seen_missing=excluded.first_seen_missing, fact_json=excluded.fact_json, retired=NULL,
      last_found_on=excluded.last_found_on`).run(
    fact.id, fact.kind, fact.entity ?? null, fact.publishedIn ?? null, fact.url,
    v.verdict + (v.match ? `:${v.match}` : ''), v.reason ?? null, now,
    ok ? now : prev.last_confirmed ?? null, firstMissing, JSON.stringify(fact), foundOn,
  );
  return prev;
}

/** What the state remembers of a fact for its next verdict: { foundOn, confirmed }. */
export function factMemory(db, id) {
  const r = db.prepare('SELECT last_found_on, last_confirmed FROM facts WHERE id = ?').get(id);
  return { foundOn: r?.last_found_on ?? null, confirmed: !!r?.last_confirmed };
}

export function logAttempts(db, runId, attempts, now) {
  const st = db.prepare('INSERT INTO attempts (run_id, url, ts, attempt, class, http_status, ms, bytes, error) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const a of attempts) st.run(runId, a.url, now, a.attempt ?? null, a.class ?? null, a.status ?? null, a.ms ?? null, a.bytes ?? null, a.error ?? null);
}
