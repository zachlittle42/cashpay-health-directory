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
  consecutive_failures INTEGER NOT NULL DEFAULT 0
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
  retired INTEGER
);
CREATE INDEX IF NOT EXISTS facts_url ON facts(url);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  started INTEGER NOT NULL,
  finished INTEGER,
  mode TEXT,
  counts_json TEXT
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

export function openState(file = statePath()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL;');
  db.exec(SCHEMA);
  // state written before the column existed
  if (!db.prepare('PRAGMA table_info(facts)').all().some((c) => c.name === 'retired')) db.exec('ALTER TABLE facts ADD COLUMN retired INTEGER');
  return db;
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

const FAIL = new Set(['timeout', 'server-error', 'network-error', 'dns-failure', 'not-found', 'http-error', 'blocked']);

export function saveSource(db, url, host, r, fp, now) {
  const prev = getSource(db, url) || {};
  const readable = ['ok', 'moved', 'not-modified', 'needs-browser', 'unsupported-type'].includes(r.class);
  const contentHash = r.hash || prev.content_hash || null;
  const changed = r.hash && prev.content_hash && r.hash !== prev.content_hash ? now : prev.last_changed ?? null;
  db.prepare(`INSERT INTO sources (url, host, last_fetch, last_status, http_status, final_url, etag, last_modified, content_hash, price_fp_hash, price_fp, last_ok, last_changed, consecutive_failures)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(url) DO UPDATE SET host=excluded.host, last_fetch=excluded.last_fetch, last_status=excluded.last_status, http_status=excluded.http_status,
      final_url=excluded.final_url, etag=excluded.etag, last_modified=excluded.last_modified, content_hash=excluded.content_hash,
      price_fp_hash=excluded.price_fp_hash, price_fp=excluded.price_fp, last_ok=excluded.last_ok, last_changed=excluded.last_changed,
      consecutive_failures=excluded.consecutive_failures`).run(
    url, host, now, r.class, r.status ?? null, r.finalUrl ?? null,
    readable ? (r.etag ?? null) : prev.etag ?? null,
    readable ? (r.lastModified ?? null) : prev.last_modified ?? null,
    contentHash,
    fp ? fp.hash : prev.price_fp_hash ?? null,
    fp ? JSON.stringify(fp.entries) : prev.price_fp ?? null,
    readable ? now : prev.last_ok ?? null,
    changed,
    FAIL.has(r.class) ? (prev.consecutive_failures || 0) + 1 : 0,
  );
  return prev;
}

export function saveFact(db, fact, v, now) {
  const prev = toRow(db.prepare('SELECT * FROM facts WHERE id = ?').get(fact.id)) || {};
  const ok = ['confirmed', 'value-found', 'alive'].includes(v.verdict);
  const missing = ['changed-candidate', 'needs-reading', 'number-gone', 'page-moved', 'words-gone', 'not-found', 'dead'].includes(v.verdict);
  const firstMissing = missing ? prev.first_seen_missing ?? now : ok ? null : prev.first_seen_missing ?? null;
  db.prepare(`INSERT INTO facts (id, kind, entity, published_in, url, last_verdict, last_reason, last_checked, last_confirmed, first_seen_missing, fact_json)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, entity=excluded.entity, published_in=excluded.published_in, url=excluded.url,
      last_verdict=excluded.last_verdict, last_reason=excluded.last_reason, last_checked=excluded.last_checked,
      last_confirmed=excluded.last_confirmed, first_seen_missing=excluded.first_seen_missing, fact_json=excluded.fact_json, retired=NULL`).run(
    fact.id, fact.kind, fact.entity ?? null, fact.publishedIn ?? null, fact.url,
    v.verdict + (v.match ? `:${v.match}` : ''), v.reason ?? null, now,
    ok ? now : prev.last_confirmed ?? null, firstMissing, JSON.stringify(fact),
  );
  return prev;
}

export function logAttempts(db, runId, attempts, now) {
  const st = db.prepare('INSERT INTO attempts (run_id, url, ts, attempt, class, http_status, ms, bytes, error) VALUES (?,?,?,?,?,?,?,?,?)');
  for (const a of attempts) st.run(runId, a.url, now, a.attempt ?? null, a.class ?? null, a.status ?? null, a.ms ?? null, a.bytes ?? null, a.error ?? null);
}
