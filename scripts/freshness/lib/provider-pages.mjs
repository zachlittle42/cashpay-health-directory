// The watchlist of pricing pages for the provider listings (scripts/freshness/provider-pages.json):
// from the saved page of a listing's url, the links to its own site whose path or link text
// names prices. Pure; tested. The command that fetches and writes the file is
// `freshness.mjs provider-pages`; the export only reads the file.
import { decodeEntities } from './text.mjs';
import { siteOf } from './verify.mjs';
import { PROVIDER_PAGES_MAX } from './export.mjs';

/** Words that name a page of prices, in a path segment or in link text (English, Spanish,
 *  Turkish, Portuguese). "price list" is two words in text and one segment in a path. */
const PRICE_WORD = /^(?:pricing|prices?|pricelist|price-list|costs?|fees?|rates|plans|memberships?|packages?|precios?|tarifas?|fiyat\p{L}*|pre[cç]os?)$/u;
/** Path segments that hold a price word and name no prices (a fertility clinic's success
 *  rates), anywhere in the segment ("bariatric-surgery-success-rates" too). */
const NOT_PRICES = /(?:^|[-_])(?:success|pregnancy|birth|interest)[-_]rates?(?:$|[-_])/;
/** Pages that are not a page of prices even when they name one: sign-in, cart and checkout
 *  (a GET there can change a shop's state), posts and questions. A whole path segment. */
const NOT_A_PRICE_PAGE = /^(?:log-?in|sign-?in|signin|member_login|account|my-account|cart|basket|checkout|blogs?|news|posts?|boards?|faqs?)$/;
/** "articles" names a post only as the first segment: "/prices/article/price-list" is a page
 *  of prices on some sites. */
const FIRST_NOT_A_PRICE_PAGE = /^articles?$/;
/** Queries that act on a shop (add to cart, a coupon, a checkout step). */
const ACTION_QUERY = /(?:^|[?&])(?:add-to-cart|add_to_cart|coupon|quantity|checkout)=/i;
const ASSET = /\.(?:pdf|jpe?g|png|gif|svg|webp|ico|css|js|json|xml|zip|mp4|mp3|woff2?|ttf|docx?|xlsx?)$/i;
/** Link text longer than this is a card or a paragraph, not a link's name. */
const MAX_TEXT = 80;

/** Words of a path or a text, lower case. */
const pathWords = (pathname) => {
  let p = pathname;
  try { p = decodeURIComponent(pathname); } catch { /* keep it encoded */ }
  // a segment as a whole ("price-list") and its words ("price", "list")
  const segs = p.toLowerCase().split('/').filter(Boolean).map((s) => s.replace(/\.\w+$/, ''));
  return [...segs, ...segs.flatMap((s) => s.split(/[^\p{L}]+/u))].filter(Boolean);
};
const textWords = (t) => String(t).toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
const namesPrices = (words) => words.some((w) => PRICE_WORD.test(w));
const pathNamesPrices = (pathname) => {
  const words = pathWords(pathname);
  const segs = pathname.toLowerCase().split('/').filter(Boolean);
  return !segs.some((s) => NOT_PRICES.test(s)) && namesPrices(words);
};
const textNamesPrices = (t) => t.length <= MAX_TEXT && !NOT_PRICES.test(t.toLowerCase().trim().replace(/\s+/g, '-')) && !/\b(?:success|pregnancy|birth|interest)\s+rates?\b/i.test(t)
  && (namesPrices(textWords(t)) || /\bprice\s+list\b/i.test(t));

/** The same page, as compared here: host without "www.", path without a trailing slash, query. */
export function samePageKey(u) {
  try {
    const x = new URL(u);
    return `${x.hostname.toLowerCase().replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '') || '/'}${x.search}`;
  } catch { return null; }
}

/** Links of an HTML page: [{ url, text }] in document order (http and https only, no
 *  fragment), resolved against base. Text: the anchor's words, else its aria-label or title. */
export function linksOf(html, base) {
  const src = String(html || '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ');
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let m;
  while ((m = re.exec(src))) {
    const attr = (name) => {
      const a = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(m[1]);
      return a ? decodeEntities(a[1] ?? a[2] ?? a[3] ?? '').trim() : '';
    };
    const href = attr('href');
    if (!href || /^(?:#|mailto:|tel:|javascript:|data:)/i.test(href)) continue;
    let u;
    try { u = new URL(href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) continue;
    u.hash = '';
    const inner = decodeEntities(m[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
    out.push({ url: u.toString(), text: inner || attr('aria-label') || attr('title') });
  }
  return out;
}

/**
 * The pricing pages of a listing, from the HTML of its page: links to the listing's own site
 * (the registrable domain of siteUrl, the listing's url) whose path or link text names prices
 * (PRICE_WORD), never the listing's own page (exclude: its url and where it landed), nor a
 * file (PDF, image), nor a sign-in, cart, checkout, blog, article or FAQ page, nor a link
 * whose query acts on a shop (add-to-cart, coupon). Ranked: a match in the path before a
 * match only in the text, then the shorter path, then the address. At most max.
 * html: the page; base: the address the page was read at (relative links resolve against it).
 */
export function pickPricingPages(html, base, { siteUrl = base, exclude = [], max = PROVIDER_PAGES_MAX } = {}) {
  let site;
  try { site = siteOf(new URL(siteUrl).hostname); } catch { return []; }
  const skip = new Set([siteUrl, base, ...exclude].map(samePageKey).filter(Boolean));
  const best = new Map(); // page key -> candidate
  for (const l of linksOf(html, base)) {
    const u = new URL(l.url);
    if (siteOf(u.hostname) !== site || ASSET.test(u.pathname) || ACTION_QUERY.test(u.search)) continue;
    const segs = u.pathname.toLowerCase().split('/').filter(Boolean).map((g) => g.replace(/\.\w+$/, ''));
    if (segs.some((g) => NOT_A_PRICE_PAGE.test(g)) || FIRST_NOT_A_PRICE_PAGE.test(segs[0] || '')) continue;
    const key = samePageKey(l.url);
    if (skip.has(key)) continue;
    const inPath = pathNamesPrices(u.pathname);
    const inText = textNamesPrices(l.text);
    if (!inPath && !inText) continue;
    const c = { url: l.url, rank: inPath ? 0 : 1, len: (u.pathname + u.search).length };
    const prev = best.get(key);
    if (!prev || c.rank < prev.rank || (c.rank === prev.rank && c.url < prev.url)) best.set(key, c);
  }
  return [...best.values()]
    .sort((a, b) => a.rank - b.rank || a.len - b.len || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0))
    .slice(0, max)
    .map((c) => c.url);
}

/**
 * The watchlist from what was read: listings [{ id, slug, url }]; found: slug -> pages picked
 * from a page read now ([] when none named prices); previous: the file as it stood. A listing
 * whose page could not be read keeps its previous entry; a slug with no listing is dropped.
 * Returns an object keyed by slug (sorted): { id, pages }.
 */
export function mergeProviderPages(listings, found, previous = {}) {
  const out = {};
  for (const l of [...listings].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))) {
    if (found.has(l.slug)) out[l.slug] = { id: l.id, pages: found.get(l.slug) };
    else if (previous[l.slug]) out[l.slug] = { id: l.id, pages: [...(previous[l.slug].pages || [])] };
  }
  return out;
}
