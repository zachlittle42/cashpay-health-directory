// Export every checkable fact on the site as rows (one JSON object per fact).
// Reads the TypeScript stores the way tests/destination-journeys.test.mjs does:
// transpile in memory with the repo's own `typescript`, then evaluate. No network.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { extractAmounts, norm } from './text.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

export const KINDS = ['clinic-price', 'dossier-source', 'guide-ledger', 'guide-number', 'guide-link', 'provider-link', 'provider-number'];
/** The kinds of the hand-typed provider listings (src/lib/providers-*.ts). */
export const PROVIDER_KINDS = new Set(['provider-link', 'provider-number']);

/** A store that cannot be exported as it should. The command exits non-zero on it. */
export class ExportError extends Error {
  constructor(problems) {
    const list = [].concat(problems);
    super(`export failed:\n- ${list.slice(0, 20).join('\n- ')}${list.length > 20 ? `\n- … and ${list.length - 20} more` : ''}`);
    this.name = 'ExportError';
    this.problems = list;
  }
}

/** Least number of facts of a kind a healthy export yields (export-floors.json, next to
 *  freshness.mjs). Lower a floor on purpose, in the same commit that removes the rows. */
export const FLOORS = JSON.parse(fs.readFileSync(new URL('../export-floors.json', import.meta.url), 'utf8'));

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

const isWebUrl = (u) => /^https?:$/.test(safeUrl(u)?.protocol || '');
function safeUrl(u) { try { return new URL(String(u).trim()); } catch { return null; } }

/** Fields every price row must carry (citation.url and citation.quote included). */
export const PRICE_REQUIRED = ['clinicId', 'serviceKey', 'display', 'priceType'];

export function clinicPriceFacts(root) {
  const dir = path.join(root, 'src/data/pricing');
  const facts = [];
  const problems = [];
  const files = fs.readdirSync(dir).filter((x) => x.endsWith('-pricing.ts')).sort();
  if (!files.length) problems.push('src/data/pricing has no *-pricing.ts store');
  for (const f of files) {
    const mod = loadTs(path.join(dir, f), root);
    const store = f.replace(/\.ts$/, '');
    let n = 0;
    for (const [name, rows] of Object.entries(mod)) {
      if (!Array.isArray(rows)) continue;
      rows.forEach((r, i) => {
        const where = `${f} ${name}[${i}]`;
        const missing = PRICE_REQUIRED.filter((k) => r?.[k] == null || r[k] === '');
        if (!r?.citation?.url) missing.push('citation.url');
        else if (!isWebUrl(r.citation.url)) missing.push('citation.url (not an http address)');
        if (!r?.citation?.quote) missing.push('citation.quote');
        if (missing.length) { problems.push(`${where}: missing ${missing.join(', ')}`); return; }
        n++;
        const url = canonicalUrl(r.citation.url);
        facts.push({
          // the label and the quote tell apart rows of one clinic that share a price and an address
          id: factId('clinic-price', r.clinicId, r.serviceKey, r.serviceLabel ?? '', r.display, r.priceType, r.unit ?? '', r.citation.url, (r.places || []).join(','), r.citation.quote),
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
      });
    }
    if (!n && !problems.some((p) => p.startsWith(f))) problems.push(`${f}: the store yielded no price rows`);
  }
  if (problems.length) throw new ExportError(problems);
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
  const problems = [];
  for (const [slug, d] of Object.entries(DOSSIERS || {})) {
    for (const [i, s] of (d.sources || []).entries()) {
      const missing = [];
      if (!s?.id) missing.push('id');
      if (!s?.url) missing.push('url'); else if (!isWebUrl(s.url)) missing.push('url (not an http address)');
      if (missing.length) { problems.push(`dossier ${slug} sources[${i}]: missing ${missing.join(', ')}`); continue; }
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
  if (!facts.length && !problems.length) problems.push('the dossier store yielded no sources');
  if (problems.length) throw new ExportError(problems);
  return facts;
}

// ---------------------------------------------------------------------------
// Guide fact ledgers (written by the guide batch; JSON array per guide)
// ---------------------------------------------------------------------------

/** Verbatim spans of a ledger row, or null. A row marks them either with `quotes` (an
 *  array of spans copied word for word from the page) or with `evidenceVerbatim: true`
 *  (its `evidence` is such a span; separate spans joined by " ... "). Anything else is a
 *  note, which the verifier does not match: it may be annotated, translated or paraphrased. */
export function ledgerQuotes(r) {
  if (Array.isArray(r.quotes)) {
    const q = r.quotes.filter((x) => typeof x === 'string' && x.trim());
    return q.length ? q : null;
  }
  if (r.evidenceVerbatim === true && typeof r.evidence === 'string' && r.evidence.trim()) return [r.evidence];
  return null;
}

/** Ledger facts from the directories given (each holds <slug>/ledger.json). A directory
 *  that is missing or holds no ledger, a ledger with no rows, or a row with no sourceUrl
 *  fails the export. Rows whose source is not a web address (a site rule) are skipped. */
export function ledgerFacts(ledgerDirs) {
  const facts = [];
  const problems = [];
  for (const dir of ledgerDirs) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { problems.push(`ledger directory not found: ${dir}`); continue; }
    let ledgers = 0;
    for (const slug of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, slug, 'ledger.json');
      if (!fs.existsSync(file)) continue;
      ledgers++;
      let data;
      try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { problems.push(`${file}: ${e.message}`); continue; }
      const rows = Array.isArray(data) ? data : Object.values(data).find(Array.isArray) || [];
      if (!rows.length) { problems.push(`${file}: no rows`); continue; }
      rows.forEach((r, i) => {
        if (!r?.sourceUrl) { problems.push(`${file} [${i}]: missing sourceUrl`); return; }
        const u = safeUrl(r.sourceUrl);
        if (!u || !/^https?:$/.test(u.protocol) || SELF_HOSTS.test(u.hostname)) return;
        const quotes = ledgerQuotes(r);
        facts.push({
          id: factId('guide-ledger', slug, r.sourceUrl, r.claim, r.value),
          kind: 'guide-ledger',
          entity: slug,
          publishedIn: `src/app/guides/${slug}`,
          family: guideFamily(slug),
          url: canonicalUrl(r.sourceUrl),
          // only verbatim spans are matched; notes stay in `evidence` for the reader
          words: quotes ? quotes.join(' ... ') : null,
          quotes,
          verbatim: !!quotes,
          evidence: r.evidence || null,
          value: r.value,
          claim: r.claim,
          amounts: [],
          readOn: r.readOn || null,
          ledgerFile: path.join(path.basename(dir), slug, 'ledger.json'),
        });
      });
    }
    if (!ledgers) problems.push(`no <slug>/ledger.json in ${dir}`);
  }
  if (problems.length) throw new ExportError(problems);
  return facts;
}

// ---------------------------------------------------------------------------
// Hand-typed guides: each outside link, and each typed number with the links that may
// support it (its own sentence's links first, the rest of its paragraph as alternatives)
// ---------------------------------------------------------------------------

const SELF_HOSTS = /(^|\.)(vitalityscout\.com|schema\.org|cashpay-health-directory\.vercel\.app|w3\.org|fonts\.googleapis\.com|fonts\.gstatic\.com)$/i;
const CONTEXT_TAGS = new Set(['p', 'li', 'tr', 'dd', 'dt', 'blockquote', 'figcaption', 'caption', 'h2', 'h3', 'h4', 'summary']);
/** Context tags that hold prose, split into sentences. A table row or an object literal is
 *  one unit: every link in it is a primary source for every number in it. */
const PROSE_TAGS = new Set(['p', 'li', 'dd', 'dt', 'blockquote', 'figcaption', 'caption', 'h2', 'h3', 'h4', 'summary']);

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

const SKIP_ATTRS = new Set(['className', 'href', 'rel', 'target', 'src']);
const SKIP_PROPS = /^(url|href|siteUrl|sourceUrl|link|src|@type|@context|@id|id|slug|className)$/;

const outsideUrl = (text) => {
  if (!/^https?:\/\/\S+$/.test(text)) return null;
  const url = canonicalUrl(text);
  const host = url ? new URL(url).hostname : '';
  return url && host && !SELF_HOSTS.test(host) ? url : null;
};

/** Text of a context node, in document order, with the outside links inside it placed at
 *  the offset of the text that follows them (an anchor's href sits at its anchor text).
 *  pieces map text offsets back to source positions: [{ at, src }]. */
function unitOf(node) {
  let text = '';
  const pieces = [];
  const links = [];
  let pending = [];
  let labelFor = []; // links waiting for their anchor text
  const addText = (raw, src) => {
    const lead = raw.length - raw.trimStart().length;
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!t) return;
    if (text) text += ' ';
    for (const url of pending) { const l = { url, at: text.length, label: '' }; links.push(l); labelFor.push(l); }
    pending = [];
    // the anchor text: the first piece of text after a link (for <a href>, its label)
    for (const l of labelFor) l.label = t.slice(0, 80);
    labelFor = [];
    pieces.push({ at: text.length, src: src + lead });
    text += t;
  };
  const visit = (n, textOn) => {
    if (ts.isJsxAttribute(n) && SKIP_ATTRS.has(n.name.getText())) textOn = false;
    if (ts.isPropertyAssignment(n) && SKIP_PROPS.test(n.name.getText().replace(/['"]/g, ''))) textOn = false;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const url = outsideUrl(n.text);
      if (url) pending.push(url);
      else if (textOn && !/^https?:\/\//.test(n.text)) addText(n.text, n.getStart() + 1);
    } else if (textOn && (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))) {
      addText(n.text, n.getStart() + 1);
    } else if (textOn && ts.isJsxText(n)) {
      addText(n.getText(), n.getStart());
    }
    ts.forEachChild(n, (c) => visit(c, textOn));
  };
  visit(node, true);
  for (const url of pending) links.push({ url, at: text.length, label: '' });
  return { text, pieces, links };
}

// A period after one of these, or after a single letter ("U.S.", "J. Smith"), ends no sentence.
const ABBREV = /(?:^|[\s(])(?:e\.g|i\.e|vs|etc|approx|incl|est|no|nos|dr|mr|mrs|ms|st|mt|jr|sr|inc|ltd|co|corp|dept|fig|al|ca|min|max|avg|u\.s|a\.m|p\.m|[a-z])\.$/i;

/** [start, end) of each sentence (or clause after a semicolon) of a prose text. */
export function sentenceSpans(text) {
  const spans = [];
  const re = /([.!?;])\s+(?=\S)/g;
  let start = 0;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + 1;
    if (m[1] === '.' && ABBREV.test(text.slice(Math.max(0, end - 12), end))) continue;
    if (m[1] !== ';' && /\p{Ll}/u.test(text[re.lastIndex])) continue; // lower-case continuation
    spans.push([start, end]);
    start = re.lastIndex;
  }
  spans.push([start, text.length]);
  return spans;
}

const GENERIC_LINK_WORDS = new Set(['www', 'http', 'https', 'html', 'index', 'page', 'pages', 'price', 'prices', 'pricing', 'cost', 'costs',
  'blog', 'news', 'product', 'products', 'procedures', 'services', 'service', 'treatments', 'treatment', 'health', 'care', 'clinic',
  'clinics', 'medical', 'group', 'center', 'centre', 'official', 'site', 'here', 'source', 'link', 'list', 'listing', 'with', 'from', 'this', 'that',
  'healthcare', 'cancer', 'hospital', 'insurance', 'doctor', 'doctors', 'dental', 'pharmacy', 'test', 'tests', 'scan']);
const linkTokens = (t) => (String(t).toLowerCase().match(/\p{L}{4,}/gu) || []).filter((w) => !GENERIC_LINK_WORDS.has(w));
/** The publisher word of a link: its host's first label ("mdsave" for www.mdsave.com). */
export function publisherOf(url) {
  const h = new URL(url).hostname.toLowerCase();
  const parts = h.split('.');
  const w = parts.at(/\.(?:co|com|org|net|gov|ac|edu|or|ne|go|gob)\.[a-z]{2}$/.test(h) ? -3 : -2) || '';
  return w.length >= 4 && !GENERIC_LINK_WORDS.has(w) ? w : null;
}
const pathTokens = (url) => linkTokens(decodeURIComponent(new URL(url).pathname).replace(/[-_/.]+/g, ' '));
/** Words that tie a link to a clause: its path and its anchor text (not its publisher:
 *  every link of a clinic's card names the clinic). */
function linkWords(l) {
  return new Set([...pathTokens(l.url), ...linkTokens(l.label || '')]);
}
/** "Its NuvaRing page shows…", "its 2026 cost page": a page of the card's own site that
 *  the given links are not (their paths hold none of the page's words, or they are home pages). */
function otherOwnPage(clause, urls) {
  const m = /\bits\b([^.;]{0,40}?)\bpage\b/i.exec(clause);
  if (!m) return false;
  const words = linkTokens(m[1]);
  return urls.every((u) => new URL(u).pathname.replace(/\/+$/, '') === '' || (words.length && !pathTokens(u).some((w) => words.includes(w))));
}
const has = (clause, w) => new RegExp(`(?:^|[^\\p{L}])${w}(?![\\p{L}])`, 'iu').test(clause);
/** The clause names the publisher, also written in words ("Function Health", "RadNet"). */
const names = (clause, p) => has(clause, p) || clause.toLowerCase().replace(/[^\p{L}]+/gu, '').includes(p);
/** How many of a link's words the clause holds. */
const linkScore = (clause, l) => [...linkWords(l)].filter((w) => has(clause, w)).length;

/** Facts in one guide source file. Exported for tests.
 *  guide-link: one per outside link. guide-number: one per currency amount typed in a
 *  paragraph, list item, table row or object literal that holds an outside link. Its
 *  `sources` list the links of its own sentence (role primary) and then the other links of
 *  that unit (role alternative); `url` is the first of them.
 *  In a table row or an object literal, the number's clause (sentence, or part between
 *  semicolons) picks its primary links: those whose publisher, path or anchor words it
 *  holds most. A clause that credits another publisher the guide links elsewhere ("MDsave
 *  lists…") takes that publisher's link; one that points at a page the guide does not link
 *  ("Its NuvaRing page…") is marked unpaired, with the card's links as alternatives.
 *  Every other currency amount of the visible text (in a unit with no outside link; metadata
 *  and JSON-LD left out) is a guide-number too, after those: its candidates are the file's
 *  outside links, role guide (guideFacts gives it every link of the guide). */
export function guideFactsFromSource(slug, fileRel, src) {
  const sf = ts.createSourceFile(fileRel, src, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
  const dm = /dateModified:\s*['"](\d{4}-\d{2}-\d{2})/.exec(src);
  const readOn = dm ? dm[1] : null;
  const family = guideFamily(slug);
  const links = new Map(); // url -> fact
  const contexts = new Set();
  const textContexts = new Set(); // units of text, with or without a link
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const url = outsideUrl(n.text);
      if (url) {
        if (!links.has(url)) {
          links.set(url, {
            id: factId('guide-link', slug, url), kind: 'guide-link', entity: slug, publishedIn: fileRel, family,
            url, words: null, value: null, amounts: [], readOn,
          });
        }
        contexts.add(contextNode(n));
      } else textContexts.add(contextNode(n));
    } else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n)) textContexts.add(contextNode(n));
    ts.forEachChild(n, visit);
  };
  visit(sf);

  // publisher word -> the guide's links on that publisher's site
  const guidePublishers = new Map();
  for (const url of links.keys()) {
    const p = publisherOf(url);
    if (p) { if (!guidePublishers.has(p)) guidePublishers.set(p, []); guidePublishers.get(p).push({ url, label: '' }); }
  }
  const numbers = [];
  const typed = new Set(); // source position of each typed number already exported
  // innermost units first, so a number in a nested unit gets that unit's links
  const units = [...contexts].sort((a, b) => (a.end - a.pos) - (b.end - b.pos) || a.pos - b.pos);
  for (const node of units) {
    const { text, pieces, links: ulinks } = unitOf(node);
    if (!text || !ulinks.length) continue;
    const prose = PROSE_TAGS.has(tagName(node));
    const spans = prose ? sentenceSpans(text) : [[0, text.length]];
    // clauses of a row or an object: its sentences and the parts between semicolons
    const clauses = sentenceSpans(text);
    const c0Of = (i) => (clauses.find(([s, e]) => i >= s && i < e) || [0])[0];
    const c1Of = (i) => (clauses.find(([s, e]) => i >= s && i < e) || [0, text.length])[1];
    const seenInSentence = new Map();
    for (const a of extractAmounts(text)) {
      const piece = pieces.filter((p) => p.at <= a.index).pop();
      const key = piece ? piece.src + (a.index - piece.at) : a.index;
      if (typed.has(key)) continue;
      typed.add(key);
      const [s0, s1] = spans.find(([s, e]) => a.index >= s && a.index < e) || [0, text.length];
      const sentence = text.slice(s0, s1);
      let primary = [...new Set(ulinks.filter((l) => l.at >= s0 && l.at < s1 || (s1 === text.length && l.at === s1)).map((l) => l.url))];
      let unpaired = false;
      if (!prose) {
        // a table row or an object literal: the number's own clause picks its links, by the
        // links' publisher, path and anchor words ("Loganville, Georgia" and .../georgia/...)
        const clause = text.slice(c0Of(a.index), c1Of(a.index));
        const scored = [...new Set(ulinks.map((l) => l.url))].map((url) => ({ url, score: Math.max(...ulinks.filter((l) => l.url === url).map((l) => linkScore(clause, l))) }));
        const best = Math.max(0, ...scored.map((x) => x.score));
        // a clause that credits another publisher of the guide ("MDsave lists…", "GoodRx
        // estimates…") belongs to that publisher's link, not to the card's
        const own = new Set(scored.map((x) => publisherOf(x.url)));
        // (a publisher whose name starts the card's own, "dexafit" for dexafitlv.com, is the card's)
        const named = [...guidePublishers.keys()].filter((p) => ![...own].some((o) => o && (o.startsWith(p) || p.startsWith(o))) && has(clause, p));
        if (named.length && ![...own].some((p) => p && names(clause, p))) {
          const theirs = named.flatMap((p) => guidePublishers.get(p));
          const top = Math.max(...theirs.map((l) => linkScore(clause, l)));
          primary = [...new Set(theirs.filter((l) => linkScore(clause, l) === top).map((l) => l.url))];
        } else if (best > 0) {
          primary = scored.filter((x) => x.score === best).map((x) => x.url);
        } else if (scored.length && otherOwnPage(clause, scored.map((x) => x.url))) {
          // "Its NuvaRing page shows…": a page of the card's site the guide does not link
          primary = [];
          unpaired = true;
        } else primary = scored.map((x) => x.url);
      }
      const others = [...new Set(ulinks.map((l) => l.url))].filter((u) => !primary.includes(u));
      const sources = [...primary.map((url) => ({ url, role: 'primary' })), ...others.map((url) => ({ url, role: 'alternative' }))];
      if (!sources.length) continue;
      const nth = (seenInSentence.get(`${s0}|${a.raw}`) || 0) + 1;
      seenInSentence.set(`${s0}|${a.raw}`, nth);
      numbers.push({
        id: factId('guide-number', slug, fileRel, norm(sentence), a.raw, String(nth)),
        kind: 'guide-number', entity: slug, publishedIn: fileRel, family,
        url: sources[0].url, sources, ...(unpaired ? { unpaired: true } : {}),
        words: null, value: a.raw, currency: a.currency, amounts: [a.values], readOn,
        context: sentence.length > 240 ? sentence.slice(0, 240) + '…' : sentence,
        // the words around the number in its sentence: what a page line near the amount
        // should share with it
        near: text.slice(Math.max(s0, a.index - 120), Math.min(s1, a.index + a.raw.length + 120)),
      });
    }
  }
  // every other amount of the visible text: in a unit that holds no outside link. Its
  // candidates are the guide's outside links, role guide (guideFacts widens them to every
  // file of the guide). Amounts in metadata and JSON-LD are left out.
  const meta = metaRanges(sf);
  const guideSources = [...links.keys()].map((url) => ({ url, role: 'guide' }));
  for (const node of [...textContexts].filter((u) => !contexts.has(u)).sort((a, b) => (a.end - a.pos) - (b.end - b.pos) || a.pos - b.pos)) {
    const { text, pieces } = unitOf(node);
    if (!text) continue;
    const spans = sentenceSpans(text);
    const seenInSentence = new Map();
    for (const a of extractAmounts(text)) {
      const piece = pieces.filter((p) => p.at <= a.index).pop();
      const key = piece ? piece.src + (a.index - piece.at) : a.index;
      if (typed.has(key)) continue;
      typed.add(key);
      if (meta.some(([m0, m1]) => key >= m0 && key < m1)) continue;
      const [s0, s1] = spans.find(([s, e]) => a.index >= s && a.index < e) || [0, text.length];
      const sentence = text.slice(s0, s1);
      const nth = (seenInSentence.get(`${s0}|${a.raw}`) || 0) + 1;
      seenInSentence.set(`${s0}|${a.raw}`, nth);
      numbers.push({
        id: factId('guide-number', slug, fileRel, norm(sentence), a.raw, String(nth)),
        kind: 'guide-number', entity: slug, publishedIn: fileRel, family,
        url: guideSources[0]?.url || '', sources: guideSources,
        words: null, value: a.raw, currency: a.currency, amounts: [a.values], readOn,
        context: sentence.length > 240 ? sentence.slice(0, 240) + '…' : sentence,
        near: text.slice(Math.max(s0, a.index - 120), Math.min(s1, a.index + a.raw.length + 120)),
        // where the amount starts in near: the guide-role word rule reads only its own clause
        at: a.index - Math.max(s0, a.index - 120),
      });
    }
  }
  return [...links.values(), ...numbers];
}

/** Source ranges of a page's metadata and JSON-LD: `metadata`, a variable whose name holds
 *  Schema, JsonLd or LD, and any object literal with an '@context'. */
function metaRanges(sf) {
  const ranges = [];
  const v = (n) => {
    if (ts.isVariableDeclaration(n) && /^(metadata|.*[Ss]chema.*|.*[Jj]son[Ll]d.*|.*LD)$/.test(n.name.getText())) ranges.push([n.pos, n.end]);
    else if (ts.isObjectLiteralExpression(n) && n.properties.some((p) => ts.isPropertyAssignment(p) && /^['"]@context['"]$/.test(p.name.getText()))) ranges.push([n.pos, n.end]);
    ts.forEachChild(n, v);
  };
  v(sf);
  return ranges;
}

/** A guide number whose candidates are all of role guide (none of its own unit). */
export const guideRoleOnly = (f) => f.kind === 'guide-number' && Array.isArray(f.sources) && f.sources.every((s) => s.role === 'guide');

export function guideFacts(root) {
  const dir = path.join(root, 'src/app/guides');
  const facts = [];
  const linkIds = new Set();
  for (const slug of fs.readdirSync(dir).sort()) {
    const gdir = path.join(dir, slug);
    if (!fs.statSync(gdir).isDirectory()) continue;
    const guideLinks = [];
    const guideOnly = [];
    for (const f of fs.readdirSync(gdir).filter((x) => /\.(tsx?|jsx?)$/.test(x)).sort()) {
      const rel = path.relative(root, path.join(gdir, f));
      for (const fact of guideFactsFromSource(slug, rel, fs.readFileSync(path.join(gdir, f), 'utf8'))) {
        // one guide-link per guide and address, whichever file of the guide links it
        if (fact.kind === 'guide-link') { if (linkIds.has(fact.id)) continue; linkIds.add(fact.id); guideLinks.push(fact.url); }
        if (guideRoleOnly(fact)) guideOnly.push(fact);
        facts.push(fact);
      }
    }
    // role guide: every outside link of the guide, whichever of its files holds it
    const sources = guideLinks.map((url) => ({ url, role: 'guide' }));
    for (const fact of guideOnly) { fact.sources = sources; fact.url = sources[0]?.url || ''; }
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Provider listings (src/lib/providers-*.ts, interface Provider in src/lib/types.ts): each
// listing's link, and each currency amount typed in its pricingDisplay or pricingNotes
// ---------------------------------------------------------------------------

/** The fields whose amounts are exported. pricingComparison (a U.S. comparison estimate, not
 *  the provider's price) and the editorial fields (description, ourTake, pros, cons,
 *  recoveryNotes: repeats of the price in prose) are left out on purpose. */
export const PROVIDER_PRICE_FIELDS = ['pricingDisplay', 'pricingNotes'];
/** The watchlist of pricing pages, written by `freshness.mjs provider-pages` (never by hand). */
export const PROVIDER_PAGES_FILE = 'scripts/freshness/provider-pages.json';
/** Most pricing pages a listing keeps in the watchlist. */
export const PROVIDER_PAGES_MAX = 3;

/** Every listing of src/lib/providers-*.ts once, in file order: [{ file, listing }]. A store
 *  exports the same objects under several names (an array, a combined array, a default
 *  object), so a listing is one object, whichever export holds it. Its slug is unique; its id
 *  is not always (one id can cover two listings of the same provider). */
export function providerListings(root) {
  const dir = path.join(root, 'src/lib');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const seen = new Set();
  for (const file of fs.readdirSync(dir).filter((f) => /^providers-.*\.ts$/.test(f)).sort()) {
    const walk = (v) => {
      if (Array.isArray(v)) { v.forEach(walk); return; }
      if (!v || typeof v !== 'object') return;
      if (typeof v.id === 'string' && typeof v.slug === 'string' && 'pricingDisplay' in v) {
        if (!seen.has(v)) { seen.add(v); out.push({ file, listing: v }); }
        return;
      }
      Object.values(v).forEach(walk);
    };
    walk(Object.values(loadTs(path.join(dir, file), root)));
  }
  return out;
}

/** The watchlist: slug -> { id, pages }, or {} when the file is missing, empty or unreadable
 *  (a warning; the provider amounts then have no 'pricing' pages, and the run goes on). */
export function loadProviderPages(root) {
  const file = path.join(root, PROVIDER_PAGES_FILE);
  if (!fs.existsSync(file)) return {};
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.warn(`warning: ${PROVIDER_PAGES_FILE} could not be read (${e.message}); provider amounts are checked without pricing pages. Rebuild it with: npm run freshness -- provider-pages`);
    return {};
  }
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

/**
 * provider-link: one per listing (its url). provider-number: one per currency amount typed in
 * the listing's pricingDisplay or pricingNotes, with its candidate pages (sources), in order:
 * role listing (the listing's url), role pricing (at most PROVIDER_PAGES_MAX pages of its site
 * from the watchlist, `pages`, keyed by slug) and role store (the pages cited by clinic-price
 * rows whose clinic id is the listing's id; clinicFacts: the exported clinic prices).
 * A listing whose url is not an http address yields nothing (providerSkipped counts it).
 */
export function providerFacts(root, { clinicFacts = [], pages = loadProviderPages(root), listings = providerListings(root) } = {}) {
  const storeUrls = new Map(); // clinic id -> cited addresses, in store order
  for (const f of clinicFacts) {
    if (f.kind !== 'clinic-price' || !f.url) continue;
    if (!storeUrls.has(f.entity)) storeUrls.set(f.entity, []);
    if (!storeUrls.get(f.entity).includes(f.url)) storeUrls.get(f.entity).push(f.url);
  }
  const facts = [];
  for (const { file, listing: p } of listings) {
    if (!isWebUrl(p.url)) continue;
    const url = canonicalUrl(p.url);
    const base = {
      entity: p.id, slug: p.slug, name: p.name, category: p.category, publishedIn: `src/lib/${file}`, file: `src/lib/${file}`,
      family: 'providers', lastVerified: p.lastVerified || null, readOn: p.lastVerified || null,
    };
    // the slug too: one id can cover two listings (and their identical fields)
    facts.push({ id: factId('provider-link', p.id, p.slug, url), kind: 'provider-link', ...base, url, words: null, value: null, amounts: [] });
    const sources = [{ url, role: 'listing' }];
    const add = (u, role) => { const c = canonicalUrl(u); if (c && isWebUrl(c) && !sources.some((s) => s.url === c)) sources.push({ url: c, role }); };
    for (const u of (pages[p.slug]?.pages || []).slice(0, PROVIDER_PAGES_MAX)) add(u, 'pricing');
    for (const u of storeUrls.get(p.id) || []) add(u, 'store');
    for (const field of PROVIDER_PRICE_FIELDS) {
      const text = typeof p[field] === 'string' ? p[field] : '';
      if (!text.trim()) continue;
      const spans = sentenceSpans(text);
      const seen = new Map();
      for (const a of extractAmounts(text)) {
        const nth = (seen.get(a.raw) || 0) + 1;
        seen.set(a.raw, nth);
        const [s0, s1] = spans.find(([s, e]) => a.index >= s && a.index < e) || [0, text.length];
        facts.push({
          id: factId('provider-number', p.id, p.slug, field, text, a.raw, String(nth)),
          kind: 'provider-number', ...base, field,
          url, sources: sources.map((s) => ({ ...s })),
          words: null, value: a.raw, currency: a.currency, amounts: [a.values],
          // the whole field, and the words around the amount in its sentence: what a page line
          // near the amount should share with it
          context: text,
          near: text.slice(Math.max(s0, a.index - 120), Math.min(s1, a.index + a.raw.length + 120)),
        });
      }
    }
  }
  return facts;
}

/** Listings skipped by providerFacts: their url is not an http address. */
export const providerSkipped = (listings) => listings.filter(({ listing }) => !isWebUrl(listing.url)).map(({ listing }) => listing.slug);

/** Facts of every store. Throws ExportError when a store yields no rows, a required field
 *  is missing, or a kind falls below its floor. Ledgers are read only from ledgerDirs;
 *  with none, no guide-ledger fact is exported (the report says ledgers were not checked).
 *  Ids are unique: a second identical fact gets the id with an ordinal (stable while the
 *  store's order is). */
export function exportAll(root, { ledgerDirs = [], floors = FLOORS } = {}) {
  const clinic = clinicPriceFacts(root);
  const facts = [
    ...clinic,
    ...dossierSourceFacts(root),
    ...ledgerFacts(ledgerDirs),
    ...guideFacts(root),
    ...providerFacts(root, { clinicFacts: clinic }),
  ];
  const problems = [];
  const count = {};
  for (const f of facts) count[f.kind] = (count[f.kind] || 0) + 1;
  for (const [kind, min] of Object.entries(floors || {})) {
    if ((count[kind] || 0) < min) problems.push(`${kind}: ${count[kind] || 0} facts, below the floor of ${min} in scripts/freshness/export-floors.json`);
  }
  if (problems.length) throw new ExportError(problems);
  const used = new Set();
  for (const f of facts) {
    if (used.has(f.id)) {
      let n = 1;
      while (used.has(factId(f.id, 'copy', String(n)))) n++;
      f.id = factId(f.id, 'copy', String(n));
    }
    used.add(f.id);
  }
  return facts;
}
