// Export every checkable fact on the site as rows (one JSON object per fact).
// Reads the TypeScript stores the way tests/destination-journeys.test.mjs does:
// transpile in memory with the repo's own `typescript`, then evaluate. No network.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { extractAmounts } from './text.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

export const KINDS = ['clinic-price', 'dossier-source', 'guide-ledger', 'guide-number', 'guide-link'];

export function factId(...parts) {
  return 'f_' + crypto.createHash('sha1').update(parts.join('␟')).digest('hex').slice(0, 12);
}

/** Canonical fetch address: no fragment, trimmed. */
export function canonicalUrl(u) {
  try {
    const url = new URL(String(u).trim());
    url.hash = '';
    return url.toString();
  } catch { return null; }
}

export function loadTs(file, root) {
  const src = fs.readFileSync(file, 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (spec) => {
    if (spec.startsWith('./') || spec.startsWith('../')) {
      let p = path.resolve(path.dirname(file), spec);
      if (!p.endsWith('.ts')) p += '.ts';
      return loadTs(p, root);
    }
    if (spec.startsWith('@/')) return loadTs(path.join(root, 'src', spec.slice(2) + '.ts'), root);
    return require(spec);
  };
  new Function('require', 'module', 'exports', out)(localRequire, mod, mod.exports);
  return mod.exports;
}

// ---------------------------------------------------------------------------
// Clinic price rows
// ---------------------------------------------------------------------------

export function clinicPriceFacts(root) {
  const dir = path.join(root, 'src/data/pricing');
  const facts = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('-pricing.ts')).sort()) {
    const mod = loadTs(path.join(dir, f), root);
    const store = f.replace(/\.ts$/, '');
    for (const rows of Object.values(mod)) {
      if (!Array.isArray(rows)) continue;
      for (const r of rows) {
        if (!r || !r.citation) continue;
        const url = canonicalUrl(r.citation.url);
        facts.push({
          id: factId('clinic-price', r.clinicId, r.serviceKey, r.display, r.priceType, r.citation.url, (r.places || []).join(',')),
          kind: 'clinic-price',
          entity: r.clinicId,
          publishedIn: `src/data/pricing/${f}`,
          family: store,
          url,
          words: r.citation.quote || null,
          value: r.display,
          amounts: amountValues(r.citation.quote || r.display),
          readOn: r.asOf || null,
          row: r,
        });
      }
    }
  }
  return facts;
}

/** Numeric values a fact's words carry: currency amounts. Each item is the list of
 *  candidate readings of one written amount. */
export function amountValues(text) {
  return extractAmounts(text).map((a) => a.values);
}

// ---------------------------------------------------------------------------
// Dossier sources (address only)
// ---------------------------------------------------------------------------

export function dossierSourceFacts(root) {
  const { DOSSIERS } = loadTs(path.join(root, 'src/lib/destinations/dossiers/index.ts'), root);
  const facts = [];
  for (const [slug, d] of Object.entries(DOSSIERS)) {
    for (const s of d.sources || []) {
      const url = canonicalUrl(s.url);
      facts.push({
        id: factId('dossier-source', slug, s.id, s.url),
        kind: 'dossier-source',
        entity: `${slug}:${s.id}`,
        publishedIn: `src/lib/destinations/dossiers/${slug}.ts`,
        family: 'dossiers',
        dossier: slug,
        url,
        words: null,
        value: s.label,
        amounts: [],
        readOn: s.date || null,
        sourceKind: s.kind,
      });
    }
  }
  return facts;
}

/** Ledger evidence that says it is not a verbatim span. */
export const PARAPHRASE_RE = /paraphrase|translat|summar|\[[a-z ]+\]|\be\.g\.|\(.*\b(page|table|list) (note|shows|says)\b/i;

// ---------------------------------------------------------------------------
// Guide fact ledgers (written by the guide batch; JSON array per guide)
// ---------------------------------------------------------------------------

export function ledgerFacts(ledgerDirs) {
  const facts = [];
  for (const dir of ledgerDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const slug of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, slug, 'ledger.json');
      if (!fs.existsSync(file)) continue;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const rows = Array.isArray(data) ? data : Object.values(data).find(Array.isArray) || [];
      for (const r of rows) {
        if (!r.sourceUrl) continue;
        try { if (SELF_HOSTS.test(new URL(r.sourceUrl).hostname)) continue; } catch { continue; }
        facts.push({
          id: factId('guide-ledger', slug, r.sourceUrl, r.claim, r.value),
          kind: 'guide-ledger',
          entity: slug,
          publishedIn: `src/app/guides/${slug}`,
          family: guideFamily(slug),
          url: canonicalUrl(r.sourceUrl),
          words: r.evidence || null,
          paraphrased: PARAPHRASE_RE.test(r.evidence || ''),
          value: r.value,
          claim: r.claim,
          amounts: [],
          readOn: r.readOn || null,
          ledgerFile: file,
        });
      }
    }
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Hand-typed guides: each outside link plus the numbers in its paragraph/row/object
// ---------------------------------------------------------------------------

const SELF_HOSTS = /(^|\.)(vitalityscout\.com|schema\.org|cashpay-health-directory\.vercel\.app|w3\.org|fonts\.googleapis\.com|fonts\.gstatic\.com)$/i;
const CONTEXT_TAGS = new Set(['p', 'li', 'tr', 'dd', 'dt', 'blockquote', 'figcaption', 'caption', 'h2', 'h3', 'h4', 'summary']);

export function guideFamily(slug) {
  if (/dexa|body-comp|bone-density/.test(slug)) return 'guides-dexa';
  if (/mexico|turkey|thailand|korea|colombia|costa-rica|algodones|tijuana|cancun|istanbul|bangkok|seoul|abroad|medical-tourism|panama|argentina|brazil|india|dominican|spain|portugal|poland|hungary|germany|malaysia|singapore|vietnam|philippines|guatemala|peru|ecuador|japan|taiwan|uae|dubai|greece|croatia|czech|jordan|israel|lithuania/.test(slug)) return 'guides-medical-tourism';
  if (/ozempic|wegovy|mounjaro|zepbound|semaglutide|tirzepatide|glp|telehealth|hims|ro-|-ro|online|trt|testosterone|birth-control|hrt|compounded|pharmacy|drug|medication|prescription|brand|vs-/.test(slug)) return 'guides-telehealth-medicine';
  if (/cost|price|prices|how-much/.test(slug)) return 'guides-us-procedure';
  return 'guides-other';
}

function tagName(node) {
  const open = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
  return open ? open.tagName.getText() : null;
}

function contextNode(node) {
  let n = node.parent;
  let td = null;
  while (n) {
    if (ts.isObjectLiteralExpression(n)) return n;
    const t = tagName(n);
    if (t === 'td' || t === 'th') td = td || n;
    if (t && CONTEXT_TAGS.has(t)) return n;
    if (t === 'table' || t === 'tbody') return td || n;
    if (ts.isFunctionLike(n) || ts.isSourceFile(n)) break;
    n = n.parent;
  }
  return td || node.parent;
}

function textOf(node) {
  const parts = [];
  const visit = (n) => {
    if (ts.isJsxAttribute(n)) {
      const name = n.name.getText();
      if (name === 'className' || name === 'href' || name === 'rel' || name === 'target' || name === 'src') return;
    }
    if (ts.isPropertyAssignment(n)) {
      const k = n.name.getText().replace(/['"]/g, '');
      if (/^(url|href|siteUrl|sourceUrl|link|src|@type|@context|@id|id|slug|className)$/.test(k)) return;
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      if (!/^https?:\/\//.test(n.text)) parts.push(n.text);
    } else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
      parts.push(n.text);
    } else if (ts.isJsxText(n)) {
      parts.push(n.getText());
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Facts in one guide source file. Exported for tests. */
export function guideFactsFromSource(slug, fileRel, src) {
  const sf = ts.createSourceFile(fileRel, src, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
  const dm = /dateModified:\s*['"](\d{4}-\d{2}-\d{2})/.exec(src);
  const readOn = dm ? dm[1] : null;
  const family = guideFamily(slug);
  const links = new Map(); // url -> fact
  const numbers = new Map(); // id -> fact
  const visit = (n) => {
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /^https?:\/\/\S+$/.test(n.text)) {
      const url = canonicalUrl(n.text);
      let host = '';
      try { host = new URL(url).hostname; } catch { /* ignore */ }
      if (url && host && !SELF_HOSTS.test(host)) {
        if (!links.has(url)) {
          links.set(url, {
            id: factId('guide-link', slug, url), kind: 'guide-link', entity: slug, publishedIn: fileRel, family,
            url, words: null, value: null, amounts: [], readOn,
          });
        }
        const ctx = textOf(contextNode(n));
        for (const a of extractAmounts(ctx)) {
          const id = factId('guide-number', slug, url, a.values.join('/'));
          if (numbers.has(id)) continue;
          numbers.set(id, {
            id, kind: 'guide-number', entity: slug, publishedIn: fileRel, family, url,
            words: null, value: a.raw, amounts: [a.values], readOn,
            context: ctx.length > 240 ? ctx.slice(0, 240) + '…' : ctx,
          });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...links.values(), ...numbers.values()];
}

export function guideFacts(root) {
  const dir = path.join(root, 'src/app/guides');
  const facts = [];
  for (const slug of fs.readdirSync(dir).sort()) {
    const gdir = path.join(dir, slug);
    if (!fs.statSync(gdir).isDirectory()) continue;
    for (const f of fs.readdirSync(gdir).filter((x) => /\.(tsx?|jsx?)$/.test(x)).sort()) {
      const rel = path.relative(root, path.join(gdir, f));
      facts.push(...guideFactsFromSource(slug, rel, fs.readFileSync(path.join(gdir, f), 'utf8')));
    }
  }
  return facts;
}

export function exportAll(root, { ledgerDirs = [] } = {}) {
  const facts = [
    ...clinicPriceFacts(root),
    ...dossierSourceFacts(root),
    ...ledgerFacts(ledgerDirs),
    ...guideFacts(root),
  ].filter((f) => f.url && /^https?:/.test(f.url));
  // stable ids must be unique
  const seen = new Map();
  for (const f of facts) {
    if (seen.has(f.id)) { f.id = factId(f.id, String(seen.get(f.id))); }
    seen.set(f.id, (seen.get(f.id) || 0) + 1);
  }
  return facts;
}
