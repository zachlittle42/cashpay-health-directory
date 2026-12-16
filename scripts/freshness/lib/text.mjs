// Pure text functions: HTML to text, normalisation, quote matching, amounts,
// price fingerprints. No I/O. Tested by tests/freshness.test.mjs.
import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// HTML -> normalised text
// ---------------------------------------------------------------------------

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  minus: '−', euro: '€', pound: '£', yen: '¥', won: '₩', cent: '¢', copy: '©', reg: '®',
  trade: '™', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•',
  middot: '·', times: '×', thinsp: ' ', ensp: ' ', emsp: ' ', shy: '', zwj: '', zwnj: '',
};

// Accented letters: &aacute; &Ntilde; &uuml; &ccedil; ... built from combining marks.
const MARKS = { acute: '\u0301', grave: '\u0300', circ: '\u0302', uml: '\u0308', tilde: '\u0303', cedil: '\u0327', ring: '\u030a' };
for (const base of 'aeiouyncAEIOUYNC') for (const [name, mark] of Object.entries(MARKS)) {
  const ch = (base + mark).normalize('NFC');
  if (ch.length === 1) ENTITIES[base + name] = ch;
}
Object.assign(ENTITIES, { szlig: 'ß', aelig: 'æ', oslash: 'ø', iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', deg: '°', laquo: '«', raquo: '»', sbquo: '‚', bdquo: '„', frac12: '½' });

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    const v = ENTITIES[e] ?? ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const BLOCK_TAGS = new Set(['p', 'div', 'br', 'li', 'ul', 'ol', 'tr', 'table', 'thead', 'tbody', 'tfoot',
  'section', 'article', 'header', 'footer', 'nav', 'aside', 'main', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'blockquote', 'pre', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'form', 'hr', 'caption', 'option', 'label']);
const CELL_TAGS = new Set(['td', 'th']);
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const STRUCK_TAGS = new Set(['del', 's', 'strike']);

// Markers inside the text this module writes (and the snapshot cache stores). Struck-through
// text sits between STRUCK_OPEN and STRUCK_CLOSE: kept for a reader, never matched. Prices
// read from embedded data (JSON-LD offers, page data, image alt text) follow a DATA_MARK line.
export const STRUCK_OPEN = '\uE000';
export const STRUCK_CLOSE = '\uE001';
export const DATA_MARK = '\uE010';
export const HIDDEN_MARK = '\uE011';
const IN_OPEN = '\u0001';
const IN_CLOSE = '\u0002';
const MARKERS = /[\u0000-\u0002\uE000\uE001\uE010\uE011]/g;

const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

/** The attributes of a tag as a Map (names lower case, a boolean attribute's value ''),
 *  read name by name: a word inside a quoted value is never taken for an attribute. */
const ATTR_RE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
function parseAttrs(attrs) {
  const out = new Map();
  for (const m of String(attrs || '').matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    if (!out.has(name)) out.set(name, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}
function attr(attrs, name) {
  return parseAttrs(attrs).get(name) ?? null;
}
/** Hidden by its own markup: the boolean `hidden` attribute, aria-hidden="true", an inline
 *  display:none or visibility:hidden; and textarea. */
function isHidden(tag, attrs) {
  if (tag === 'textarea') return true;
  const a = parseAttrs(attrs);
  // React and Next.js stream a page's body in <div hidden id="S:0"> and move it into place
  // as soon as it loads: what a reader sees, not a hidden panel
  if (tag === 'div' && /^S:\d+$/.test(a.get('id') || '')) return false;
  if (a.has('hidden')) return true;
  if (String(a.get('aria-hidden') ?? '').trim().toLowerCase() === 'true') return true;
  const style = a.get('style');
  return !!style && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(style);
}
function isStruck(tag, attrs) {
  if (STRUCK_TAGS.has(tag)) return true;
  const style = attr(attrs, 'style');
  return !!style && /text-decoration(?:-line)?\s*:[^;]*line-through/i.test(style);
}
function tagText(tag, closing) {
  if (BLOCK_TAGS.has(tag)) return '\n';
  if (CELL_TAGS.has(tag)) return ' | ';
  if (tag === 'wbr') return '';
  if (VOID_TAGS.has(tag)) return IN_CLOSE + IN_OPEN;
  return closing ? IN_CLOSE : IN_OPEN;
}

/** Markup to text with markers: { visible, hidden }. Hidden elements go to `hidden`;
 *  struck elements are marked; block tags become newlines (but a table row stays one
 *  line); cells become " | "; inline tags become IN_OPEN / IN_CLOSE. */
function markup(s) {
  let out = '';
  let hid = '';
  let last = 0;
  let hide = null; // { tag, depth } of the hidden element being read
  const struck = []; // open struck elements, innermost last
  let rows = 0; // open table rows
  const text = (t) => decodeEntities(decodeEntities(t)).replace(MARKERS, ''); // twice: some sites double-encode (&amp;iacute;)
  const tagOut = (tag, closing) => {
    if (tag === 'tr') { rows = Math.max(0, rows + (closing ? -1 : 1)); return '\n'; }
    if (tag === 'table' || tag === 'tbody' || tag === 'thead' || tag === 'tfoot') rows = 0; // rows whose </tr> was left out
    const t = tagText(tag, closing);
    return t === '\n' && rows > 0 && tag !== 'table' ? ' ' : t;
  };
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(s))) {
    const chunk = text(s.slice(last, m.index));
    if (hide) hid += chunk; else out += chunk;
    last = TAG_RE.lastIndex;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3] || '';
    const leaf = VOID_TAGS.has(tag) || /\/\s*$/.test(attrs);
    if (hide) {
      if (tag === hide.tag && !leaf) { if (closing) { if (--hide.depth === 0) { hide = null; hid += '\n'; out += tagText(tag, true); continue; } } else hide.depth++; }
      hid += tagText(tag, closing);
      continue;
    }
    if (!closing && !leaf && isHidden(tag, attrs)) { hide = { tag, depth: 1 }; out += tagText(tag, false); hid += '\n'; continue; }
    if (!closing && !leaf && isStruck(tag, attrs)) {
      out += tagOut(tag, false) + (struck.length ? '' : STRUCK_OPEN);
      struck.push({ tag, depth: 1 });
      continue;
    }
    const top = struck[struck.length - 1];
    if (top && tag === top.tag && !leaf) {
      if (!closing) top.depth++;
      else if (--top.depth === 0) { struck.pop(); out += (struck.length ? '' : STRUCK_CLOSE) + tagOut(tag, true); continue; }
    }
    out += tagOut(tag, closing);
  }
  const rest = text(s.slice(last));
  if (hide) hid += rest; else out += rest;
  if (struck.length) out += STRUCK_CLOSE;
  return { visible: out, hidden: hid };
}

/** Inline tag boundaries: nothing ("<b>$</b>99" reads "$99", per-character spans of
 *  "$1,599.99" stay one number), except a space between two digits ("$1<sup>99</sup>",
 *  "<span>$175</span><span>60 min</span>" read "$1 99" and "$175 60 min", never "$199" or
 *  "$17560") and between two letters where one element ends and the next begins
 *  ("<b>Flex Pack</b><span>Four tests</span>"). */
function resolveInline(s) {
  return s.replace(/[\u0001\u0002]+/g, (m, off, str) => {
    const prev = str[off - 1] || '';
    const next = str[off + m.length] || '';
    if (/\d/.test(prev) && /\d/.test(next)) return ' ';
    if (/\u0002[\u0001\u0002]*\u0001/.test(m) && /[\p{L}\p{N}]/u.test(prev) && /[\p{L}\p{N}]/u.test(next)) return ' ';
    return '';
  });
}

/** A struck region that spans lines is closed at each line end and reopened on the next. */
function balanceStruck(s) {
  let out = '';
  let open = false;
  for (const ch of s) {
    if (ch === STRUCK_OPEN) open = true;
    else if (ch === STRUCK_CLOSE) open = false;
    else if (ch === '\n' && open) { out += STRUCK_CLOSE + '\n' + STRUCK_OPEN; continue; }
    out += ch;
  }
  return out;
}

const cleanLines = (s) => s
  .split('\n')
  .map((line) => line
    .replace(/[ \t\r\f\v\u00a0\u2000-\u200b\u202f\u205f\u3000]+/g, ' ')
    .replace(/\uE000[\s|]*\uE001/g, ' ')
    .replace(/(\s*\|\s*)+/g, ' | ')
    .replace(/^[ |]+|[ |]+$/g, '').trim())
  .filter((line) => line && line !== STRUCK_OPEN + STRUCK_CLOSE)
  .join('\n');

/**
 * Visible text of an HTML document, one block per line (a table row is one line, its
 * cells joined by " | "). Scripts, styles, templates, comments and SVG are dropped.
 * Struck-through text (del, s, strike, inline line-through) is kept between STRUCK_OPEN
 * and STRUCK_CLOSE: shown to a reader as ~~text~~, never matched. After the visible text
 * come two layers that never support a fact: prices in embedded data (a DATA_MARK line, see
 * structuredLines) and the text of hidden elements (hidden attribute, inline display:none
 * or visibility:hidden, textarea; a HIDDEN_MARK line).
 */
export function htmlToText(html) {
  if (!html) return '';
  let s = String(html).replace(MARKERS, '');
  const data = structuredLines(s);
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|template|svg|iframe|object|head)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<![^>]*>|<\?[^>]*>/g, ' ');
  const { visible, hidden } = markup(s);
  const text = cleanLines(balanceStruck(resolveInline(visible)));
  const hid = cleanLines(liveText(resolveInline(hidden)));
  let out = text;
  if (data.length) out += `\n${DATA_MARK}\n${data.join('\n')}`;
  if (hid) out += `\n${HIDDEN_MARK}\n${hid}`;
  return out;
}

// ---------------------------------------------------------------------------
// Embedded data: prices a page carries outside its visible text
// ---------------------------------------------------------------------------

const PRICE_KEYS = new Set(['price', 'lowPrice', 'highPrice']);

/** "name | CUR value" lines for the prices in a document's embedded data: schema.org
 *  offers in JSON-LD (price, lowPrice, highPrice with priceCurrency), "price" keys in other
 *  page data when the value carries a currency (a symbol in the string, or a decimal value
 *  with a currency key beside it, or on a page whose JSON-LD offers use one currency only;
 *  a bare integer may be in cents and is skipped), and image alt text that
 *  holds an amount. Never visible text: a separate layer that never confirms. */
export function structuredLines(html) {
  const out = [];
  const add = (name, cur, price) => {
    const p = String(price ?? '').trim();
    if (!p) return;
    let line = null;
    if (extractAmounts(p).length) line = p;
    else if (cur && /^\d+(?:\.\d+)?$/.test(p)) line = `${String(cur).toUpperCase()} ${p}`;
    if (!line) return;
    const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    out.push(`${n ? n + ' | ' : ''}${line}`.replace(MARKERS, ''));
  };
  const ldCurrencies = new Set();
  const walk = (node, ctx, depth) => {
    if (depth > 40 || node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) walk(x, ctx, depth + 1); return; }
    const name = (typeof node.name === 'string' && node.name) || (typeof node.itemOffered?.name === 'string' && node.itemOffered.name) || ctx.name;
    const cur = (typeof node.priceCurrency === 'string' && node.priceCurrency) || ctx.cur;
    if (typeof node.priceCurrency === 'string') ldCurrencies.add(node.priceCurrency.toUpperCase());
    for (const k of PRICE_KEYS) if (node[k] != null && typeof node[k] !== 'object') add(name, cur, node[k]);
    for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object') walk(v, { name, cur }, depth + 1);
  };
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter((m) => /"(?:price|lowPrice|highPrice)"\s*:/.test(m[2]));
  const other = [];
  for (const m of scripts) {
    if (/application\/ld\+json/i.test(m[1])) {
      try { walk(JSON.parse(m[2].trim()), {}, 0); continue; } catch { /* scanned below */ }
    }
    other.push(m[2]);
  }
  // page data with no currency key takes the page's one JSON-LD currency, if it has one
  const pageCur = ldCurrencies.size === 1 ? [...ldCurrencies][0] : null;
  for (const body of other) {
    if (out.length >= 400) break;
    const re = /"(price|lowPrice|highPrice)"\s*:\s*(?:"([^"\\]{1,60})"|(\d+(?:\.\d+)?))/g;
    let p;
    while ((p = re.exec(body)) && out.length < 400) {
      const around = body.slice(Math.max(0, p.index - 400), p.index + 300);
      const cur = /"(?:priceCurrency|currency|currencyCode)"\s*:\s*"([A-Za-z]{3})"/.exec(around)?.[1] || pageCur;
      const before = body.slice(Math.max(0, p.index - 400), p.index);
      const names = [...before.matchAll(/"(?:name|title)"\s*:\s*"([^"\\]{1,160})"/g)];
      const value = p[2] ?? p[3];
      if (p[3] !== undefined && !value.includes('.')) continue; // a bare integer may be cents
      add(names.length ? names[names.length - 1][1] : '', cur, value);
    }
  }
  const imgs = /<img\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let m;
  while ((m = imgs.exec(html)) && out.length < 400) {
    const alt = attr(m[1], 'alt');
    // the whole alt text: a promotion image lists many prices, and the one looked for may be late
    if (alt && extractAmounts(decodeEntities(alt)).length) out.push(`[image] ${decodeEntities(alt).replace(/\s+/g, ' ').trim().slice(0, 4000)}`.replace(MARKERS, ''));
  }
  return [...new Set(out)];
}

/** { visible, data, hidden }: the visible lines of a text (struck markers kept), its
 *  embedded-data lines and its hidden-element lines. */
export function splitText(text) {
  const parts = { visible: '', data: '', hidden: '' };
  let key = 'visible';
  const buf = { visible: [], data: [], hidden: [] };
  for (const line of String(text || '').split('\n')) {
    if (line === DATA_MARK) key = 'data';
    else if (line === HIDDEN_MARK) key = 'hidden';
    else buf[key].push(line);
  }
  for (const k of Object.keys(parts)) parts[k] = buf[k].join('\n');
  return parts;
}
/** Text without struck regions: what can support a fact. */
export function liveText(s) {
  return String(s || '').replace(/\uE000[^\uE001]*(?:\uE001|$)/g, ' ').replace(/[\uE000\uE001]/g, '');
}
/** Text for a reader: struck regions as ~~text~~. */
export function displayText(s) {
  return String(s || '').replace(/[\uE000\uE001]/g, '~~');
}

/** Title of an HTML document, if any. */
export function htmlTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || '');
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : '';
}

/** True when the page's readable text is too thin to hold facts and the HTML looks like a
 *  script-rendered shell (needs a browser). */
export function looksScriptRendered(html, text) {
  const words = (splitText(text).visible.match(/[\p{L}\p{N}]+/gu) || []).length;
  if (words >= 150) return false;
  const scripts = (String(html).match(/<script\b/gi) || []).length;
  const shell = /id=["'](root|app|__next|__nuxt|svelte)["']|enable javascript|requires javascript|javascript is (disabled|required)|ng-app|data-reactroot/i.test(html);
  return shell || scripts >= 3 || words < 40;
}

// ---------------------------------------------------------------------------
// Normalisation and quote matching (port of extract_prices.py _norm/verify_quote)
// ---------------------------------------------------------------------------

/** Same rules as scripts/ingest/pricing/extract_prices.py `_norm`, plus: table pipes are
 *  dropped (204 stored quotes were read from markdown tables) and a space between a
 *  currency symbol and a digit is removed. */
export function norm(s) {
  if (!s) return '';
  s = String(s).replace(/\\/g, '');
  s = s.replace(/[*_`>#|~]/g, ' '); // markdown emphasis, strike (~~), headings, table pipes
  s = s.replace(/[–—−‐‑‒]/g, '-');
  s = s.replace(/[  -​  　]/g, ' ');
  s = s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  s = s.replace(/([$€£₩฿₺¥₡])\s+(?=\d)/g, '$1');
  s = s.replace(/\s+/g, ' ');
  return s.trim().toLowerCase();
}

/** Normalised text with every space removed: insensitive to how tags and cells were spaced. */
export function squash(s) {
  return norm(s).replace(/ /g, '');
}

function containsBounded(hay, needle) {
  if (!needle) return false;
  const startsDigit = /^\d/.test(needle);
  // a needle ending in a digit, or in a digit and a period or comma ("$30."), must not run
  // into more digits on the page ("$30.99")
  const endsDigit = /\d[.,]?$/.test(needle);
  let i = hay.indexOf(needle);
  while (i !== -1) {
    const before = hay[i - 1];
    const after = hay[i + needle.length];
    const okBefore = !startsDigit || before === undefined || !/[\d.,]/.test(before) || (/[.,]/.test(before) && !/\d/.test(hay[i - 2] || ''));
    const okAfter = !endsDigit || after === undefined || !/\d/.test(after) && !(/[.,]/.test(after) && /\d/.test(hay[i + needle.length + 1] || ''));
    if (okBefore && okAfter) return true;
    i = hay.indexOf(needle, i + 1);
  }
  return false;
}

const PUNCT = /[.,;:!?'"()[\]{}\-]/g;

/** Squashed text without punctuation, except between two digits ("1,200", "2-3" stay).
 *  Lets a quote that a crawler stitched from two adjacent lines with ". " or ", " match the
 *  page as served, without letting "$14.95" match "$1495". */
export function bare(s) {
  const q = squash(s);
  return q.replace(PUNCT, (m, off) => (/\d/.test(q[off - 1] || '') && /\d/.test(q[off + 1] || '') ? m : ''));
}

/** Stored words without their markdown-struck parts (~~$59.00~~): struck text never
 *  supports a fact, so it is not looked for either. */
export function unstruck(words) {
  // "~~$59~~" is struck; "f****irst" is bold that ends and starts again inside a word
  return String(words || '').replace(/~~[^~]*~~/g, ' ').replace(/(?<=[\p{L}\p{N}])(?:\*\*|__){2}(?=[\p{L}\p{N}])/gu, '');
}

/** Spans of stored words that a page must each contain: the words are split only where
 *  they mark an omission ("...", "…"). " / " and "; " are part of a quote. */
export function fragments(words) {
  return String(words || '')
    .split(/\s*(?:\.\.\.|…)\s*/)
    .map((f) => f.trim())
    .filter((f) => squash(f).length >= 2);
}

/** Prepared page. Build once per page. Matching uses the live text only (struck regions,
 *  the data layer and hidden text left out). lines: one per visible line, with its live
 *  text, its words, its live amounts and its struck amounts; data: the embedded-data lines;
 *  hidden: the hidden-element text, prepared like a page. */
export function preparePage(text) {
  const { visible, data, hidden } = splitText(text);
  const live = liveText(visible);
  const n = norm(live);
  // a currency sign alone at the end of a line belongs to the number that opens the next
  // ("<span>$</span><div>19.99</div>")
  const join = (s) => s.replace(/([$€£₩฿₺¥₡])[ \uE000\uE001]*\n(?=[\uE000\uE001]*\d)/g, '$1');
  const mkLines = (s) => (s ? join(s).split('\n') : []).map((raw, i) => {
    const lv = liveText(raw);
    const struck = [...raw.matchAll(/([^]*)?/g)].map((m) => m[1]).join(' ');
    return { i, raw: displayText(raw), live: lv, norm: norm(lv), terms: termSet(lv), amounts: amountsIn(lv), struck: struck ? amountsIn(struck) : [] };
  });
  const lines = mkLines(visible);
  const dataLines = mkLines(data);
  let hid = null;
  return {
    text: live, norm: n, squash: n.replace(/ /g, ''), bare: bare(live),
    lines, amounts: lines.flatMap((l) => l.amounts),
    data: { lines: dataLines, amounts: dataLines.flatMap((l) => l.amounts) },
    // text of hidden elements: never support, but a stored price there is not a change
    get hidden() {
      if (!hid) {
        const hn = norm(hidden);
        const hl = mkLines(hidden);
        hid = { text: hidden, norm: hn, squash: hn.replace(/ /g, ''), bare: bare(hidden), lines: hl, amounts: hl.flatMap((l) => l.amounts) };
      }
      return hid;
    },
  };
}

/** Do the stored words appear in the page's live text? Returns how they matched, or null.
 *  'exact': case, spacing, markdown and table pipes ignored. 'punctuation': punctuation
 *  ignored too (not between digits). Every fragment must be found, digit-bounded so "$299"
 *  never matches "$2990". frags: the spans to look for (default: fragments(words)). */
export function wordsMatch(words, page, frags = fragments(unstruck(words))) {
  if (!frags.length) return null;
  if (frags.every((f) => containsBounded(page.norm, norm(f)) || containsBounded(page.squash, squash(f)))) return 'exact';
  if (frags.every((f) => { const b = bare(f); return b.length >= 2 && containsBounded(page.bare, b); })) return 'punctuation';
  return null;
}

export function wordsOnPage(words, page) {
  return wordsMatch(words, page) !== null;
}

// ---------------------------------------------------------------------------
// Item words
// ---------------------------------------------------------------------------

/** Words that name no item: filler, price talk, currency names. */
export const FILLER = new Set(('the and for with per our your from only each all are you this that now just starting start starts ' +
  'price prices pricing regular regularly reg usd eur mxn cad aud cop krw thb try gbp dollar dollars euro euros peso pesos won baht ' +
  'off save was new cost costs fee fees rate rates total plus includes included including include between about approx ' +
  'approximately around typically average low lowest special sale promo offer discount book today value get will can may ' +
  'also more less than out has have its any other select then via what when which who how not but into over under after ' +
  'before most much very here there their they them these those some such own same both few see view call info details ' +
  'learn flat base pay paid payment cash self pocket upfront range roughly up to as at by in on of or is be ' +
  'current charged billed renews inclusive desde hasta precio precios rango costo costos').split(' '));
/** Unit words: a quote that holds only these and amounts names no item. */
export const UNIT_WORDS = new Set(('unit units month months monthly mo week weeks weekly wk year years yearly yr annually quarter quarters quarterly qtr ' +
  'day days daily hour hours hr min mins minute minutes session sessions dose doses syringe syringes vial vials area areas each ' +
  'ml cc').split(' '));
/** Nouns too common on a price page to tell one item from another. */
export const GENERIC = new Set(('scan scans test tests visit visits treatment treatments service services program programs procedure ' +
  'procedures appointment appointments option options clinic clinics care health medical consultation consult injection injections ' +
  'shot shots therapy therapies').split(' '));

const stem = (w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/** Whole words of a text (lower case, accents and markdown removed, plural "s" dropped):
 *  tokens with 3+ letters, or letters and digits together ("b12", "5mg", "allon4"). */
export function termList(s) {
  const t = joinNames(String(s || '').replace(/[*_~`]+/g, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase());
  return (t.match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => /\p{L}/u.test(w) && ((w.match(/\p{L}/gu) || []).length >= 3 || /\d/.test(w)))
    .map(stem);
}
export function termSet(s) { return new Set(termList(s)); }
/** Names that split into nothing: "All-on-4", "All on 6", "all-on-four" are one word,
 *  "allon4"; "3 on 6" is "3on6"; "B-12" is "b12". A dose is one word with its decimal point
 *  kept as "p": "0.50mg" and "0.5 mg" are "0p5mg", "2.5mg" is "2p5mg", never "5mg". */
function joinNames(s) {
  return String(s).replace(/\b([a-z])-(\d{1,2})\b/gi, '$1$2').replace(/\b(\d)[\s-]*on[\s-]*(\d)\b/gi, '$1on$2').replace(/\ball[\s-]*on[\s-]*(\d{1,2}|four|six|x)\b/gi, (m, n) => `allon${{ four: '4', six: '6' }[n.toLowerCase()] || n.toLowerCase()}`)
    .replace(/(?<![\p{L}\d.,])\.(?=\d+\s?(?:mg|mcg|ml|iu)\b)/giu, '0.')
    .replace(/(?<![\d.,$€£₩฿₺¥₡])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+|,\d{1,2}(?!\d))?\s?(mg|mcg|ml|iu)\b/gi, (m, n, d, u) => `${String(Number(n.replace(/,/g, '') + (d || '').replace(',', '.'))).replace('.', 'p')}${u.toLowerCase()}`);
}

const FILLER_S = new Set([...FILLER].map(stem));
const UNIT_S = new Set([...UNIT_WORDS].map(stem));
const GENERIC_S = new Set([...GENERIC].map(stem));
/** Words that can tell items apart: no filler, unit or generic word. */
export function itemTerms(s) {
  return new Set([...termSet(stripAmounts(s))].filter((w) => !FILLER_S.has(w) && !UNIT_S.has(w) && !GENERIC_S.has(w)));
}
/** Words that are neither filler nor unit (generic nouns kept). */
function contentTerms(set) {
  return [...set].filter((w) => !FILLER_S.has(w) && !UNIT_S.has(w));
}

/** Item words of a quote (kept for callers of the old name). */
export function itemWords(words) { return [...itemTerms(words)]; }

function stripAmounts(s) {
  const t = joinNames(String(s || '').replace(/[*_~`]+/g, ''));
  // numbers go, but not the digits of a word ("b12", "allon4"), nor those that start one
  // ("3on6", "10x10", a dose "0p5mg")
  return t.replace(new RegExp(AMOUNT_RE.source, 'giu'), ' ').replace(/(?<![\p{L}\d])\d[\d.,]*(?![\d.,])(?!(?:on|x|p)\d|(?:mg|mcg|ml|iu)\b)/gu, ' ');
}

// ---------------------------------------------------------------------------
// Numbers and currency amounts
// ---------------------------------------------------------------------------

const LETTER_CUR = String.raw`US\$|USD|C\$|CA\$|CAD|A\$|AU\$|AUD|R\$|MX\$|COP\s?\$|COL\$|EUR|GBP|COP|MXN|THB|KRW|TRY|CRC|TL`;
const CUR_PREFIX = String.raw`(?:(?<![\p{L}])(?:${LETTER_CUR})|\$|€|£|₩|฿|₺|¥|₡)`;
const CUR_CODES = String.raw`USD|EUR|GBP|COP|MXN|CAD|AUD|THB|KRW|TRY|CRC|TL`;
const CUR_SUFFIX = String.raw`(?:${CUR_CODES}|won|baht|pesos|euros|dollars|원|€|₺|₩|฿)`;
const NUM = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
// 만 (ten thousand) may be followed by 원: "50만원" is 500,000 won
const MULT = String.raw`(?:\s?(?:(?:k|m|million|mil|bn|billion)(?![\p{L}])|만(?=\s?원|(?![\p{L}]))))?`;
const END = String.raw`(?!\d|[.,]\d)`; // a clean right edge: no digit, no separator and digit
const AMOUNT_RE = new RegExp(
  String.raw`(${CUR_PREFIX})\s?(${NUM})(${MULT})${END}|(?<![\d.,])(${NUM})(${MULT})\s?(${CUR_SUFFIX})(?![\p{L}])`,
  'giu',
);
// the bare second end of a range after a prefixed amount: "$11,000-13,000", "₩1.89–2.23 million"
const RANGE_TAIL = new RegExp(String.raw`^\s?(?:-|–|—|to)\s?(${NUM})(${MULT})${END}(?!\s?(?:%|min|minute|hour|hr|mg|ml|cc|lb|kg|cm|mm|day|week|month|year|session|unit|syringe|vial)\b)`, 'iu');
// a currency code after a prefixed amount names its currency: "$1,500 MXN"
const CODE_TAIL = new RegExp(String.raw`^\s?(${CUR_CODES})(?![\p{L}])`, 'iu');

const CODE = {
  'US$': 'USD', USD: 'USD', $: 'USD', dollars: 'USD', 'C$': 'CAD', 'CA$': 'CAD', CAD: 'CAD', 'A$': 'AUD', 'AU$': 'AUD', AUD: 'AUD',
  'R$': 'BRL', 'MX$': 'MXN', '€': 'EUR', EUR: 'EUR', euros: 'EUR', '£': 'GBP', GBP: 'GBP', '₩': 'KRW', KRW: 'KRW',
  won: 'KRW', '원': 'KRW', '฿': 'THB', THB: 'THB', baht: 'THB', '₺': 'TRY', TRY: 'TRY', TL: 'TRY',
  '¥': 'JPY', '₡': 'CRC', CRC: 'CRC', COP: 'COP', 'COP$': 'COP', 'COL$': 'COP', MXN: 'MXN', pesos: 'MXN',
};
const codeOf = (k) => CODE[k] || CODE[k.toUpperCase()] || CODE[k.toLowerCase()] || k.toUpperCase();

function multiplier(m) {
  const t = (m || '').trim().toLowerCase();
  if (!t) return 1;
  if (t === 'k') return 1e3;
  if (t === 'm' || t === 'million' || t === 'mil') return 1e6;
  if (t === 'bn' || t === 'billion') return 1e9;
  if (t === '만') return 1e4;
  return 1;
}

/** The one value a written number has. A separator followed by exactly three digits groups
 *  thousands ("3,999" is 3999, "1.500.000" is 1500000, "1.200" is 1200); one followed by one
 *  or two digits is the decimal point; with both, the last one is the decimal point. */
export function parseNum(raw) {
  const s = String(raw).replace(/\s/g, '');
  const hasC = s.includes(','), hasD = s.includes('.');
  let v;
  if (hasC && hasD) {
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const th = dec === ',' ? '.' : ',';
    v = Number(s.split(th).join('').replace(dec, '.'));
  } else if (hasC || hasD) {
    const parts = s.split(hasC ? ',' : '.');
    if (parts.slice(1).every((p) => p.length === 3)) v = Number(parts.join(''));
    else if (parts.length === 2 && parts[1].length <= 2) v = Number(parts[0] + '.' + parts[1]);
    else v = NaN;
  } else v = Number(s);
  return Number.isFinite(v) ? v : null;
}
/** [value] of a written number (one reading only; kept for callers of the old name). */
export function parseNumCandidates(raw) {
  const v = parseNum(raw);
  return v === null ? [] : [v];
}

function round2(n) { return Math.round(n * 100) / 100; }

/** Currency amounts in a text: [{raw, currency, bare, value, values: [value], rangeEnd, index}].
 *  bare: written with a plain "$" (a dollar of unknown country). rangeEnd: the bare second
 *  end of a range ("$11,000-13,000"); a multiplier after it applies to both ends. A currency
 *  code after a prefixed amount ("$1,500 MXN") names its currency. */
export function extractAmounts(text) {
  const res = [];
  const s = String(text || '');
  const re = new RegExp(AMOUNT_RE.source, 'giu');
  let m;
  while ((m = re.exec(s))) {
    const cur = (m[1] ?? m[6]).replace(/\s/g, '');
    const num = parseNum(m[2] ?? m[4]);
    if (num === null) continue;
    let mult = multiplier(m[3] ?? m[5]);
    let currency = codeOf(cur);
    let bare = cur === '$';
    let rangeEnd = null;
    if (m[1] !== undefined) {
      let end = m.index + m[0].length;
      const r = RANGE_TAIL.exec(s.slice(end, end + 60));
      if (r) {
        const v2 = parseNum(r[1]);
        const mult2 = multiplier(r[2]);
        if (v2 !== null) {
          if (mult === 1 && mult2 !== 1 && num <= v2) mult = mult2;
          rangeEnd = round2(v2 * mult2);
          end += r[0].length;
        }
      }
      const c = CODE_TAIL.exec(s.slice(end, end + 8));
      if (c) { currency = codeOf(c[1]); bare = false; end += c[0].length; }
      re.lastIndex = Math.max(re.lastIndex, end);
    }
    let value = round2(num * mult);
    let index = m.index;
    let raw = m[0].trim();
    if (m[1] === undefined) {
      // a suffixed currency after a range ("1,500-2,000 USD", "3,000,000-5,000,000원"):
      // the bare number before the dash is the range's first end
      const lead = /(?<![\p{L}\d.,$€£₩])(\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?\s?(?:-|–|—|to)\s?$/u.exec(s.slice(Math.max(0, m.index - 30), m.index));
      const first = lead ? parseNum(lead[0].replace(/\s?(?:-|–|—|to)\s?$/, '')) : null;
      if (first !== null && first * mult < value) {
        rangeEnd = value;
        value = round2(first * mult);
        index = m.index - lead[0].length;
        raw = s.slice(index, m.index + m[0].length).trim();
      }
    }
    if (rangeEnd !== null && rangeEnd < value) rangeEnd = null;
    res.push({ raw, currency, bare, value, values: [value], rangeEnd, index });
  }
  return res;
}

/** Amounts of a text as single values, range ends included: [{value, currency, bare}]. */
export function amountsIn(text) {
  const out = [];
  for (const a of extractAmounts(norm(text))) {
    out.push({ value: a.value, currency: a.currency, bare: a.bare });
    if (a.rangeEnd !== null) out.push({ value: a.rangeEnd, currency: a.currency, bare: a.bare });
  }
  return out;
}

/** Plain numbers (no currency needed) with at least `minDigits` digits. */
export function extractNumbers(text, minDigits = 3) {
  const res = [];
  const re = /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d|[.,]\d)/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const digits = m[1].replace(/\D/g, '').length;
    if (digits < minDigits) continue;
    const v = parseNum(m[1]);
    if (v !== null) res.push({ raw: m[1], value: v, values: [v] });
  }
  return res;
}

/** Dollar-sign currencies: a page's plain "$" may be any of them. */
export const DOLLAR_CURRENCIES = new Set(['USD', 'CAD', 'AUD', 'MXN', 'COP', 'NZD', 'SGD', 'HKD', 'ARS', 'CLP']);

/** Does a page amount stand for the fact's amount? Same value; same currency, where a
 *  page's plain "$" counts for any dollar-sign currency (a fact's own "$" means USD). */
export function sameAmount(fact, onPage) {
  if (round2(fact.value) !== onPage.value) return false;
  if (onPage.currency === fact.currency) return true;
  return onPage.bare && DOLLAR_CURRENCIES.has(fact.currency);
}

/** Where a page carries the amount {value, currency}: 'text' (its live visible text),
 *  'structured-data' (its embedded data only), or null. */
export function findAmount(page, amt) {
  if (page.amounts.some((a) => sameAmount(amt, a))) return 'text';
  if (page.data.amounts.some((a) => sameAmount(amt, a))) return 'structured-data';
  return null;
}

// ---------------------------------------------------------------------------
// Price fingerprint
// ---------------------------------------------------------------------------

/** Sorted set of "few words of context | amount" for every currency amount on the page
 *  (struck amounts marked ~~, data-layer amounts included). Two snapshots with the same
 *  fingerprint have the same prices, whatever else changed. */
export function priceFingerprint(text) {
  const { visible, data } = splitText(text);
  const lines = [...displayText(visible).split('\n'), ...(data ? data.split('\n').map((l) => `[data] ${l}`) : [])];
  const set = new Set();
  for (const line of lines) {
    for (const a of extractAmounts(line)) {
      const before = norm(line.slice(0, a.index)).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(-3).join(' ');
      set.add(`${before}|${a.currency} ${a.value}`);
    }
  }
  const entries = [...set].sort();
  const hash = entries.length ? crypto.createHash('sha256').update(entries.join('\n')).digest('hex').slice(0, 16) : null;
  return { hash, entries };
}

/** Lines of page text that carry a currency amount, for a reader: struck text as ~~text~~,
 *  embedded-data lines marked [data]. */
export function priceLines(text, max = 60) {
  const { visible, data } = splitText(text);
  const out = [];
  const lines = [...displayText(visible).split('\n'), ...(data ? data.split('\n').map((l) => `[data] ${l}`) : [])];
  for (const line of lines) {
    if (extractAmounts(line).length) out.push(line.length > 300 ? line.slice(0, 300) + '…' : line);
    if (out.length >= max) break;
  }
  return out;
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
