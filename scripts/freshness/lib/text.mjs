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

/** Visible text of an HTML document, one block per line. Scripts, styles, templates,
 *  comments and SVG are dropped. Inline tags become nothing (so "<b>$</b>99" reads "$99");
 *  block tags become newlines; table cells become " | ". */
export function htmlToText(html) {
  if (!html) return '';
  let s = String(html);
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|template|svg|iframe|object|head)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = s.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g, (m, tag) => {
    const t = tag.toLowerCase();
    if (BLOCK_TAGS.has(t)) return '\n';
    if (CELL_TAGS.has(t)) return ' | ';
    return '';
  });
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(decodeEntities(s)); // twice: some sites double-encode (&amp;iacute;)
  return s
    .split('\n')
    .map((line) => line.replace(/[ \t\r\f\v  -​  　]+/g, ' ').replace(/(\s*\|\s*)+/g, ' | ').replace(/^[ |]+|[ |]+$/g, '').trim())
    .filter(Boolean)
    .join('\n');
}

/** Title of an HTML document, if any. */
export function htmlTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || '');
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : '';
}

/** True when the page's readable text is too thin to hold facts and the HTML looks like a
 *  script-rendered shell (needs a browser). */
export function looksScriptRendered(html, text) {
  const words = (text.match(/[\p{L}\p{N}]+/gu) || []).length;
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
  const endsDigit = /\d$/.test(needle);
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

/** Split stored supporting words into fragments a page must each contain. Ledger evidence
 *  joins separate spans with "...", "…", " / " or "; ". */
export function fragments(words) {
  return String(words || '')
    .split(/\s*(?:\.\.\.|…)\s*|\s+\/\s+|;\s+/)
    .map((f) => f.trim())
    .filter((f) => squash(f).length >= 2);
}

/** Prepared page: normalised and squashed forms plus a numeric index. Build once per page. */
export function preparePage(text) {
  const n = norm(text);
  const sq = n.replace(/ /g, '');
  let lines = null;
  return {
    text, norm: n, squash: sq, bare: bare(text), numbers: numberIndex(text),
    get lines() { return (lines ??= String(text).split('\n').map((l) => ({ raw: l, norm: norm(l) }))); },
  };
}

/** Do the stored words appear on the page? Returns how they matched, or null.
 *  'exact': case, spacing, markdown and table pipes ignored. 'punctuation': punctuation
 *  ignored too (not between digits). Every fragment must be found, digit-bounded so "$299"
 *  never matches "$2990". */
export function wordsMatch(words, page) {
  const frags = fragments(words);
  if (!frags.length) return null;
  if (frags.every((f) => containsBounded(page.norm, norm(f)) || containsBounded(page.squash, squash(f)))) return 'exact';
  if (frags.every((f) => { const b = bare(f); return b.length >= 2 && containsBounded(page.bare, b); })) return 'punctuation';
  return null;
}

export function wordsOnPage(words, page) {
  return wordsMatch(words, page) !== null;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'per', 'our', 'your', 'from', 'only', 'each', 'all', 'are', 'you', 'this', 'that', 'now', 'just', 'starting', 'start', 'starts', 'price', 'prices', 'regular', 'regularly', 'reg', 'usd', 'month', 'week', 'mo', 'off', 'save', 'was', 'new']);

/** Item words of a quote: its words of 3+ letters, minus amounts and filler. */
export function itemWords(words) {
  const stripped = String(words || '').replace(/[$€£₩฿₺¥₡]\s?[\d.,]+/g, ' ');
  return [...new Set(norm(stripped).split(/[^\p{L}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

/** The page line that still names the same item (60% of its item words, at least two)
 *  and carries a currency amount on it or the next line. Null when there is none. */
export function sameItemLine(words, page) {
  const toks = itemWords(words);
  if (toks.length < 2) return null;
  const L = page.lines;
  for (let i = 0; i < L.length; i++) {
    const ln = L[i].norm;
    let hit = 0;
    for (const t of toks) if (ln.includes(t)) hit++;
    if (hit / toks.length < 0.6) continue;
    if (extractAmounts(L[i].raw).length) return L[i].raw.slice(0, 300);
    if (L[i + 1] && extractAmounts(L[i + 1].raw).length) return (L[i].raw + ' | ' + L[i + 1].raw).slice(0, 300);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Numbers and currency amounts
// ---------------------------------------------------------------------------

const CUR_PREFIX = String.raw`(?:US\$|USD|C\$|CA\$|A\$|AU\$|R\$|MX\$|COP\s?\$|COL\$|\$|€|£|₩|฿|₺|¥|₡|EUR|GBP|COP|MXN|THB|KRW|TRY|CRC|TL)`;
const CUR_SUFFIX = String.raw`(?:USD|EUR|GBP|COP|MXN|THB|KRW|TRY|CRC|TL|won|baht|pesos|euros|dollars|원|만원|€|₺|₩|฿)`;
const NUM = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const MULT = String.raw`(?:\s?(?:k|K|m|M|million|mil|bn|billion|만)(?![\p{L}]))?`;
const AMOUNT_RE = new RegExp(
  String.raw`(${CUR_PREFIX})\s?(${NUM})(${MULT})(?![\d])|(?<![\d.,])(${NUM})(${MULT})\s?(${CUR_SUFFIX})(?![\p{L}])`,
  'giu',
);

const CODE = {
  'US$': 'USD', USD: 'USD', $: 'USD', dollars: 'USD', 'C$': 'CAD', 'CA$': 'CAD', 'A$': 'AUD', 'AU$': 'AUD',
  'R$': 'BRL', 'MX$': 'MXN', '€': 'EUR', EUR: 'EUR', euros: 'EUR', '£': 'GBP', GBP: 'GBP', '₩': 'KRW', KRW: 'KRW',
  won: 'KRW', '원': 'KRW', '만원': 'KRW', '฿': 'THB', THB: 'THB', baht: 'THB', '₺': 'TRY', TRY: 'TRY', TL: 'TRY',
  '¥': 'JPY', '₡': 'CRC', CRC: 'CRC', COP: 'COP', 'COP$': 'COP', 'COL$': 'COP', MXN: 'MXN', pesos: 'MXN',
};

function multiplier(m) {
  const t = (m || '').trim().toLowerCase();
  if (!t) return 1;
  if (t === 'k') return 1e3;
  if (t === 'm' || t === 'million' || t === 'mil') return 1e6;
  if (t === 'bn' || t === 'billion') return 1e9;
  if (t === '만') return 1e4;
  return 1;
}

/** Every value a written number could mean: "1.200" is 1200 or 1.2; "1,200.50" is 1200.5. */
export function parseNumCandidates(raw) {
  const s = String(raw).replace(/\s/g, '');
  const out = new Set();
  const hasC = s.includes(','), hasD = s.includes('.');
  if (hasC && hasD) {
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const th = dec === ',' ? '.' : ',';
    out.add(Number(s.split(th).join('').replace(dec, '.')));
  } else if (hasC || hasD) {
    const sep = hasC ? ',' : '.';
    const parts = s.split(sep);
    if (parts.slice(1).every((p) => p.length === 3)) out.add(Number(parts.join('')));
    if (parts.length === 2 && parts[1].length <= 2) out.add(Number(parts[0] + '.' + parts[1]));
    if (parts.length === 2 && parts[1].length === 3) {
      out.add(Number(parts[0] + '.' + parts[1]));
      // a crawler glued the next word's digit onto a price: "$114.952 scans" is $114.95
      if (sep === '.') out.add(Number(parts[0] + '.' + parts[1].slice(0, 2)));
    }
  } else {
    out.add(Number(s));
  }
  return [...out].filter((n) => Number.isFinite(n));
}

function round2(n) { return Math.round(n * 100) / 100; }

/** Currency amounts in a text: [{raw, currency, values:[...], index}]. */
export function extractAmounts(text) {
  const res = [];
  const s = String(text || '');
  AMOUNT_RE.lastIndex = 0;
  let m;
  while ((m = AMOUNT_RE.exec(s))) {
    const cur = m[1] ?? m[6];
    const num = m[2] ?? m[4];
    const mult = multiplier(m[3] ?? m[5]);
    const key = cur.replace(/\s/g, '');
    const values = parseNumCandidates(num).map((v) => round2(v * mult));
    if (!values.length) continue;
    res.push({ raw: m[0].trim(), currency: CODE[key] || CODE[key.toUpperCase()] || key.toUpperCase(), values, index: m.index });
  }
  return res;
}

/** Plain numbers (no currency needed) with at least `minDigits` digits, for fallback checks. */
export function extractNumbers(text, minDigits = 3) {
  const res = [];
  const re = /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d])/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const digits = m[1].replace(/\D/g, '').length;
    if (digits < minDigits) continue;
    if (/^(19|20)\d\d$/.test(m[1])) continue; // years
    res.push({ raw: m[1], values: parseNumCandidates(m[1]) });
  }
  return res;
}

/** Numeric index of a page: values written as currency amounts, and all plain numbers. */
export function numberIndex(text) {
  const currency = new Set();
  const plain = new Set();
  for (const a of extractAmounts(text)) for (const v of a.values) currency.add(v);
  const re = /(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s?(?:k|K|million|만)(?![\p{L}]))?(?![\d])/gu;
  let m;
  const s = String(text || '');
  while ((m = re.exec(s))) {
    const mult = multiplier(m[2]);
    for (const v of parseNumCandidates(m[1])) { plain.add(round2(v)); if (mult !== 1) plain.add(round2(v * mult)); }
  }
  return { currency, plain };
}

/** Is this amount on the page? `strict` (the fact wrote it with a currency): only a
 *  currency-marked amount on the page counts. Otherwise a bare number counts too, when it
 *  is at least 100 (small bare numbers match by accident). */
export function amountOnPage(values, page, strict = true) {
  return values.some((v) => page.numbers.currency.has(v) || (!strict && v >= 100 && page.numbers.plain.has(v)));
}

// ---------------------------------------------------------------------------
// Price fingerprint
// ---------------------------------------------------------------------------

/** Sorted set of "few words of context | amount" for every currency amount on the page.
 *  Two snapshots with the same fingerprint have the same prices, whatever else changed. */
export function priceFingerprint(text) {
  const lines = String(text || '').split('\n');
  const set = new Set();
  for (const line of lines) {
    for (const a of extractAmounts(line)) {
      const before = norm(line.slice(0, a.index)).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(-3).join(' ');
      set.add(`${before}|${a.currency} ${a.values[0]}`);
    }
  }
  const entries = [...set].sort();
  const hash = entries.length ? crypto.createHash('sha256').update(entries.join('\n')).digest('hex').slice(0, 16) : null;
  return { hash, entries };
}

/** Lines of page text that carry a currency amount (input for the extraction step). */
export function priceLines(text, max = 60) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (extractAmounts(line).length) out.push(line.length > 300 ? line.slice(0, 300) + '…' : line);
    if (out.length >= max) break;
  }
  return out;
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
