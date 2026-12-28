// Which hosts are a clinic's own site (version 2 of the corrections tool, part A): a reading
// may quote another page of the clinic's site (sourceUrl), and fetch-page fetches only such
// pages. No network.
//
// A clinic's website is read from scripts/ingest/id_map.json (the id-minting file that
// mint_ids.py --check guards: a website for every clinic id) and
// scripts/ingest/pricing/destination-id-map.json (the destination clinics). Finder branches
// use their own 12-hex registry in src/data/geo/finder-locations.json. When no registry
// can be read, or a clinic id has no website, only the stored address's host and the host it
// now lands on are allowed (fail closed).
import fs from 'node:fs';
import path from 'node:path';
import { hostKey } from './fetcher.mjs';

/** Hosts that are never a clinic's site. */
const SELF_HOSTS = /(^|\.)(vitalityscout\.com|cashpay-health-directory\.vercel\.app)$/i;
export const ID_MAP_FILES = ['scripts/ingest/id_map.json', 'scripts/ingest/pricing/destination-id-map.json'];

/** The host key of an address ("www." and the bare host are one), or null. */
export function hostKeyOf(url) {
  try {
    const u = new URL(String(url));
    return /^https?:$/.test(u.protocol) && u.hostname ? hostKey(u.hostname) : null;
  } catch { return null; }
}

/** clinicId -> Set of host keys of its listed website. { sites, files (read), problems }. */
export function clinicSites(root) {
  const sites = new Map();
  const files = [];
  const problems = [];
  for (const rel of ID_MAP_FILES) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { problems.push(`${rel}: ${e.message}`); continue; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) { problems.push(`${rel}: not an object of clinic ids`); continue; }
    files.push(rel);
    for (const [id, entry] of Object.entries(data)) {
      if (!/^c_[0-9a-f]{10}$/.test(id) || !entry || typeof entry.website !== 'string') continue;
      const h = hostKeyOf(entry.website);
      if (!h || SELF_HOSTS.test(h)) continue;
      if (!sites.has(id)) sites.set(id, new Set());
      sites.get(id).add(h);
    }
  }
  const finder = 'src/data/geo/finder-locations.json';
  const branchFile = path.join(root, finder);
  if (fs.existsSync(branchFile)) {
    try {
      const { locations } = JSON.parse(fs.readFileSync(branchFile, 'utf8'));
      if (!Array.isArray(locations)) throw new Error('missing locations array');
      files.push(finder);
      const branchHosts = new Map();
      for (const r of locations) {
        if (!/^c_[0-9a-f]{12}$/.test(r?.id) || typeof r.website !== 'string') continue;
        const host = hostKeyOf(r.website);
        if (!host || SELF_HOSTS.test(host)) continue;
        if (branchHosts.has(r.id)) throw new Error('duplicate finder ID');
        branchHosts.set(r.id, host);
      }
      for (const [id, host] of branchHosts) sites.set(id, new Set([host]));
    } catch (e) { problems.push('finder location registry: ' + e.message); }
  }
  return { sites, files, problems };
}

/**
 * Hosts shared by several clinic ids: cited by their rows or listed as their website.
 * rows: stored rows ({ clinicId, citation: { url } }). Returns Map host -> Set of clinic ids,
 * for the hosts with more than one.
 */
export function sharedHosts(rows, sites) {
  const by = new Map();
  const add = (h, id) => { if (!h) return; if (!by.has(h)) by.set(h, new Set()); by.get(h).add(id); };
  for (const r of rows) add(hostKeyOf(r?.citation?.url), r?.clinicId);
  for (const [id, hs] of sites || []) for (const h of hs) add(h, id);
  return new Map([...by].filter(([, ids]) => ids.size > 1));
}

/**
 * The hosts a fact's reading may quote from, each with why: { host -> 'stored' | 'website' |
 * 'final' }. stored: the host of the row's address; website: the clinic's listed website;
 * final: a host the stored address now lands on (the run's final address, the verifier's
 * sources.final_url). A host allowed for more than one reason keeps the first of these.
 */
export function allowedHosts(row, { sites = new Map(), finalUrls = [] } = {}) {
  const out = new Map();
  const add = (h, why) => { if (h && !SELF_HOSTS.test(h) && !out.has(h)) out.set(h, why); };
  add(hostKeyOf(row?.citation?.url), 'stored');
  for (const h of sites.get(row?.clinicId) || []) add(h, 'website');
  for (const u of finalUrls) add(hostKeyOf(u), 'final');
  return out;
}

/** A path as compared between rows: lower case, no trailing slash, no query or fragment. */
export function pathKey(url) {
  try { return new URL(String(url)).pathname.toLowerCase().replace(/\/+$/, '') || '/'; } catch { return null; }
}
