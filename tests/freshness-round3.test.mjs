// Data-freshness verifier: one test per finding fixed in the third review round (decisions
// K to P). Pure functions only: no network, no state.
// Run: npm run test:freshness
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as txt from '../scripts/freshness/lib/text.mjs';
import * as ver from '../scripts/freshness/lib/verify.mjs';
import * as fet from '../scripts/freshness/lib/fetcher.mjs';
import * as rep from '../scripts/freshness/lib/report.mjs';
import * as st from '../scripts/freshness/lib/state.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const OK = { class: 'ok' };
const html = (body) => txt.preparePage(txt.htmlToText(`<html><body>${body}</body></html>`));
/** A clinic-price fact as the export writes it: the stored quote and its row. */
const cp = (words, r) => ({ kind: 'clinic-price', words, amounts: txt.extractAmounts(txt.norm(words)).map((a) => a.values), row: { priceType: 'standard', currency: 'USD', ...r } });
const usd = (label, n, over = {}) => ({ serviceLabel: label, display: `$${n}`, low: n, high: n, ...over });
const verdict = (f, p, ctx) => ver.verdictFor(f, OK, p, ctx);
const has = (p, n) => p.lines.some((L) => L.amounts.some((a) => a.value === n));

// ---------------------------------------------------------------------------
// K: exact item lines decide before close ones
// ---------------------------------------------------------------------------

test('R2-2: a close line at the stored price never outranks the item\'s exact line at another price', () => {
  const f = cp('$6/unit', usd('Botox (Radiance member rate, per unit)', 6, { display: '$6/unit', unit: 'unit' }));
  const p = html('<p>Botox (Radiance members) $5/unit</p><p>Botox (Luminous members) $6/unit</p>');
  const v = verdict(f, p);
  assert.notEqual(v.verdict, 'confirmed');
  assert.equal(v.verdict, 'changed-candidate');
  assert.deepEqual(v.candidate.amounts, [5]);
  // the exact line at the stored price still confirms
  const ok = verdict(f, html('<p>Botox (Radiance members) $6/unit</p><p>Botox (Luminous members) $5/unit</p>'));
  assert.deepEqual([ok.verdict, ok.match], ['confirmed', 'item-line']);
  // with no exact line carrying a price, a close line may confirm (when no other close line
  // names the item at another price: NF-1 below)
  const close = verdict(f, html('<p>Botox $6/unit</p><p>Filler $650/syringe</p>'));
  assert.deepEqual([close.verdict, close.match], ['confirmed', 'item-line']);
  // an exact line that shows only a struck price also keeps a close line from confirming
  const struck = verdict(f, html('<p>Botox (Radiance members) <s>$6</s> call us</p><p>Botox (Luminous members) $6/unit</p>'));
  assert.notEqual(struck.verdict, 'confirmed');
});

// ---------------------------------------------------------------------------
// L: a quote word that sibling items share does not identify the item
// ---------------------------------------------------------------------------

const radiance = cp('TOX: $6 PER UNIT', usd('Botox/Dysport (Radiance member tox rate, per unit)', 6, { display: '$6/unit', unit: 'unit' }));
const luminous = cp('TOX: $5 PER UNIT', usd('Botox/Dysport (Luminous member tox rate, per unit)', 5, { display: '$5/unit', unit: 'unit' }));

test('R2-1 (a): a quote whose identifying words are all in another stored row\'s label is amount-only', () => {
  // Radiance's tox line is gone; Luminous now charges Radiance's old $6
  const p = html('<div><h3>Radiance</h3><p>$295/month</p></div><div><h3>Luminous</h3><p>$195/month</p><p>TOX: $6 PER UNIT</p></div>');
  const v = verdict(radiance, p, { siblings: [radiance, luminous] });
  assert.notEqual(v.verdict, 'confirmed');
  assert.equal(v.quote, 'amount-only');
  assert.deepEqual(v.quoteShared, ['siblings']);
  // a word the siblings do not share still identifies the item
  const own = cp('Radiance TOX: $6 PER UNIT', radiance.row);
  const w = verdict(own, html('<p>Radiance TOX: $6 PER UNIT</p><p>Luminous TOX: $5 PER UNIT</p>'), { siblings: [own, luminous] });
  assert.deepEqual([w.verdict, w.match, w.quote], ['confirmed', 'exact', 'item']);
  // a sibling that is the same row (same label and price) tells nothing apart
  const twin = cp('Botox $12 per unit', usd('Botox', 12, { display: '$12/unit', unit: 'unit' }));
  const t = verdict(twin, html('<p>Botox $12 per unit</p>'), { siblings: [twin, { ...twin, words: 'Botox $12' }] });
  assert.deepEqual([t.verdict, t.match], ['confirmed', 'exact']);
});

test('R2-1 (b): a quote whose identifying words are on another priced line of the page is amount-only', () => {
  // the tiers re-priced: Radiance $5, Luminous $6; the stored Radiance quote is on Luminous' card
  const p = html('<div><h3>Radiance</h3><p>$295/month</p><p>TOX: $5 PER UNIT</p></div><div><h3>Luminous</h3><p>$195/month</p><p>TOX: $6 PER UNIT</p></div>');
  const v = verdict(radiance, p);
  assert.notEqual(v.verdict, 'confirmed');
  assert.equal(v.quote, 'amount-only');
  assert.deepEqual(v.quoteShared, ['page']);
  // provider rows: Davis' "Annual Visit $325" now stands on Stafford's card
  const davis = cp('Annual Visit $325', usd('Annual Visit (Jennifer Davis, MD)', 325, { display: '$325/visit' }));
  const d = verdict(davis, html('<table><tr><td>Jennifer Davis, MD</td><td>Annual Visit $350</td></tr><tr><td>Taylor Stafford, DNP</td><td>Annual Visit $325</td></tr></table>'));
  assert.notEqual(d.verdict, 'confirmed');
  assert.equal(d.quote, 'amount-only');
  // a crown quote with no "per", on the Zirconia line
  const emax = cp('Crown $450', usd('eMax Crown', 450));
  assert.notEqual(verdict(emax, html('<p>eMax Crown $500</p><p>Zirconia Crown $450</p>')).verdict, 'confirmed');
  // a quote whose words stand on no other priced line still confirms
  const ok = verdict(cp('Botox $12 per unit', usd('Botox', 12, { display: '$12/unit', unit: 'unit' })), html('<p>Botox $12 per unit</p><p>Filler $600</p>'));
  assert.deepEqual([ok.verdict, ok.match, ok.quote], ['confirmed', 'exact', 'item']);
});

// ---------------------------------------------------------------------------
// M: attributes read as attributes
// ---------------------------------------------------------------------------

test('R2: a word "hidden" inside another attribute\'s value never hides an element', () => {
  const p = html('<astro-island uid="Z2" props="{&quot;faq&quot;:&quot;detect hidden blood in the stool&quot;}"><h3>Complete 8 STD Test</h3><p>only $249</p></astro-island>');
  assert.ok(has(p, 249), 'the island is visible');
  for (const el of ['<div class="x hidden y">', '<div data-state="hidden">', '<div title="hidden gem">', '<div aria-hidden="false">', '<div data-x=\'style="display:none"\'>']) {
    assert.ok(has(html(`${el}<p>Botox $10</p></div>`), 10), el);
  }
  for (const el of ['<div hidden>', '<div hidden="">', '<div aria-hidden="true">', '<div style="display: none">', '<div style="color:red;visibility:hidden">']) {
    const q = html(`${el}<p>Botox $10</p></div><p>Facial $90</p>`);
    assert.ok(!has(q, 10), el);
    assert.ok(q.hidden.amounts.some((a) => a.value === 10), el);
  }
  // the React streaming container stays visible
  assert.ok(has(html('<div hidden id="S:0"><p>Med+ $74 a month</p></div>'), 74));
});

// ---------------------------------------------------------------------------
// N: timeouts count toward the outage streak
// ---------------------------------------------------------------------------

test('R2-6: ten straight timeouts on three or more hosts abort the run', () => {
  const w = new fet.NetWatch();
  let why = null;
  for (let i = 0; i < 20 && !why; i++) why = w.record(i < 5 ? { class: 'ok' } : { class: i % 2 ? 'timeout' : 'network-error' }, `h${i % 4}.example`);
  assert.match(why || '', /the last 10 addresses, on 4 hosts/);
  const t = new fet.NetWatch();
  why = null;
  for (let i = 0; i < 12 && !why; i++) why = t.record({ class: 'timeout' }, `h${i % 3}.example`);
  assert.match(why || '', /the last 10 addresses, on 3 hosts/);
  // one slow host is not an outage
  const one = new fet.NetWatch();
  for (let i = 0; i < 12; i++) assert.equal(one.record({ class: 'timeout' }, 'slow.example'), null);
});

// ---------------------------------------------------------------------------
// O: an amount-only quote is "still on the page" only on the item's line
// ---------------------------------------------------------------------------

test('R2-4: an amount-only quote found on another item\'s line does not demote a same-item new price', () => {
  const v = verdict(cp('$600', usd('Sculptra', 600)), html('<p>Kybella $600</p><p>Sculptra $750</p>'));
  assert.equal(v.verdict, 'changed-candidate');
  assert.deepEqual(v.candidate.amounts, [750]);
  // the stored amount on a line of this item is still "the stored quote on the page"
  const t = verdict(cp('$5,899', usd('Gastric Bypass in Tijuana', 5899)), html('<p>Gastric Bypass from $5,899</p><p>Gastric Sleeve $4,299</p>'));
  assert.deepEqual([t.verdict, t.match], ['number-present', 'quote']);
});

// ---------------------------------------------------------------------------
// P: visible evidence before hidden evidence
// ---------------------------------------------------------------------------

test('R3: a price visible on the page is not classed as found only in hidden text', () => {
  const f = cp('Reg. $99', usd('Thyroid Panel with TSH', 99));
  const p = html('<h3>Thyroid Panel with TSH Blood Test</h3><p>Last Updated: 12/01/2026</p><p>$99</p><span style="display:none">Reg. $99</span><p>Lipid Panel $49</p>');
  const v = verdict(f, p);
  assert.equal(v.verdict, 'number-present');
  assert.notEqual(v.match, 'hidden');
  // a price only in hidden text is still number-present:hidden
  const h = verdict(f, html('<h3>Thyroid Panel with TSH Blood Test</h3><span style="display:none">Reg. $99</span><p>Lipid Panel $49</p>'));
  assert.deepEqual([h.verdict, h.match], ['number-present', 'hidden']);
});

// ---------------------------------------------------------------------------
// Second pass: confirmations that could still be wrong
// ---------------------------------------------------------------------------

test('R2-1: a demoted quote does not confirm through a close line when another close line names the item at another price', () => {
  // providers swapped; the page names them only in headings
  const davis = cp('Annual Visit $325', usd('Annual Visit (Jennifer Davis, MD)', 325, { display: '$325/visit', unit: 'visit' }));
  const v = verdict(davis, html('<h3>Jennifer Davis, MD</h3><p>Annual Visit $350</p><h3>Taylor Stafford, DNP</h3><p>Annual Visit $325</p>'));
  assert.notEqual(v.verdict, 'confirmed');
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'item-lines-disagree']);
});

test('NF-1: tiers named only in headings: a close line at the stored price is not enough when another one differs', () => {
  const acrylic = cp('Implant full mouth $19,200', usd('Implant full mouth (acrylic bridges)', 19200, { display: '$19,200 full-mouth', unit: 'package' }));
  const zirconia = cp('Implant full mouth $27,200', usd('Implant full mouth (zirconia bridges)', 27200, { display: '$27,200 full-mouth', unit: 'package' }));
  const p = html('<h3>Acrylic bridges</h3><p>Implant full mouth $21,000</p><h3>Zirconia bridges</h3><p>Implant full mouth $19,200</p>');
  assert.notEqual(verdict(acrylic, p, { siblings: [acrylic, zirconia] }).verdict, 'confirmed');
  // member and non-member headings over the same item
  const std = cp('$12 per unit', usd('Botox (standard rate)', 12, { display: '$12/unit', unit: 'unit' }));
  assert.notEqual(verdict(std, html('<h3>Members</h3><p>Botox $12 per unit</p><h3>Non-members</h3><p>Botox $14 per unit</p>')).verdict, 'confirmed');
  // the tier's card names it without "Membership": it is the item's line, at another price
  const gold = cp('Gold Membership $199/mo', usd('Gold Membership', 199, { display: '$199/month', unit: 'month' }));
  assert.notEqual(verdict(gold, html('<div><h3>Gold</h3><p>$249/mo</p></div><div><h3>Platinum</h3><p>Gold Membership $199/mo upgrade credit</p></div>')).verdict, 'confirmed');
  // a single close line at the stored price still confirms
  const ok = verdict(std, html('<p>Botox $12 per unit</p><p>Filler $650 per syringe</p>'));
  assert.deepEqual([ok.verdict, ok.match], ['confirmed', 'item-line']);
});

test('NF-2: exact lines that disagree do not confirm, and a dose is one word with its decimals', () => {
  assert.deepEqual([...txt.termSet('Semaglutide 0.50mg')], ['semaglutide', '0p5mg']);
  assert.notDeepEqual([...txt.termSet('Semaglutide 0.50mg')], [...txt.termSet('Semaglutide 1.50mg')]);
  assert.deepEqual([...txt.termSet('Tirzepatide 2.5 mg')], ['tirzepatide', '2p5mg']);
  const sema = cp('$75.00', usd('Semaglutide 0.50mg', 75, { display: '$75 (0.50mg)' }));
  const v = verdict(sema, html('<table><tr><td>Semaglutide 0.50mg</td><td>$85.00</td></tr><tr><td>Semaglutide 1.50mg</td><td>$75.00</td></tr></table>'));
  assert.deepEqual([v.verdict, v.candidate?.amounts], ['changed-candidate', [85]]);
  const tirz = cp('$299', usd('Tirzepatide 2.5mg', 299, { display: '$299/month' }));
  assert.notEqual(verdict(tirz, html('<p>Tirzepatide 2.5mg $349</p><p>Tirzepatide 7.5mg $299</p>')).verdict, 'confirmed');
  // the member line still at the stored price, the item's other exact line at a new one
  const botox = cp('Botox $10/unit', usd('Botox', 10, { display: '$10/unit', unit: 'unit' }));
  const member = { ...cp('Botox $10/unit', usd('Botox', 10, { display: '$10/unit', unit: 'unit', priceType: 'member' })) };
  const b = verdict(botox, html('<h3>Members</h3><p>Botox $10/unit</p><h3>Everyone else</h3><p>Botox: $13/unit</p>'), { siblings: [botox, member] });
  assert.deepEqual([b.verdict, b.reason], ['needs-reading', 'item-lines-disagree']);
});

test('NF-3: names that start with a digit keep it ("3-on-6"), so the sibling rule sees them', () => {
  assert.deepEqual([...txt.itemTerms('3-on-6 full mouth')], ['3on6', 'full', 'mouth']);
  assert.deepEqual([...txt.itemTerms('10x10 area')], ['10x10']);
  const acr = cp('3-on-6 full mouth $19,200', usd('3-on-6 full mouth (acrylic bridges)', 19200, { display: '$19,200 full-mouth', unit: 'package' }));
  const zir = cp('3-on-6 full mouth $27,200', usd('3-on-6 full mouth (zirconia bridges)', 27200, { display: '$27,200 full-mouth', unit: 'package' }));
  const v = verdict(acr, html('<h3>Acrylic bridges</h3><p>3-on-6 full mouth $21,000</p><h3>Zirconia bridges</h3><p>3-on-6 full mouth $19,200</p>'), { siblings: [acr, zir] });
  assert.notEqual(v.verdict, 'confirmed');
  assert.ok(v.quoteShared?.includes('siblings'));
});

test('NF-4: a line that carries the stored price beside another price does not confirm', () => {
  const hf = cp('$199', usd('HydraFacial', 199));
  const v = verdict(hf, html('<table><tr><th>Service</th><th>Member</th><th>Non-member</th></tr><tr><td>HydraFacial</td><td>$199</td><td>$249</td></tr></table>'));
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'several-prices']);
  // a pack's price per item beside its total is the same price
  const pack = cp('$370', usd('2 x DEXA Scans', 370, { display: '$370 (2 scans)' }));
  const p = verdict(pack, html('<table><tr><td>2 x DEXA Scans</td><td>$370</td><td>$185/scan</td></tr><tr><td>3 x DEXA Scans</td><td>$540</td><td>$180/scan</td></tr></table>'));
  assert.equal(p.verdict, 'confirmed');
});

test('NF-5: a line at the stored number in another unit does not confirm', () => {
  const bu = cp('$12', usd('Botox', 12, { display: '$12/unit', unit: 'unit' }));
  const v = verdict(bu, html('<p>Botox $12 per area</p><p>Filler $650 per syringe</p>'));
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'different-unit']);
  assert.notEqual(verdict(bu, html('<p>Botox $14 per unit</p><p>Botox $12 per area</p>')).verdict, 'confirmed');
});

test('NF-6: a quote read across two blocks confirms only when they read as one card', () => {
  const sema = cp('Semaglutide $299/month', usd('Semaglutide program', 299, { display: '$299/month', unit: 'month' }));
  const v = verdict(sema, html('<ul><li>Tirzepatide</li><li>Semaglutide</li></ul><p>$299/month Membership</p><h3>Semaglutide program</h3><p>Call for pricing</p>'));
  assert.notEqual(v.verdict, 'confirmed');
  // a card: the name, the price, a description under it
  const card = verdict(sema, html('<h3>Semaglutide</h3><p>$299/month</p><p>Weekly injections and check-ins with a clinician.</p>'));
  assert.deepEqual([card.verdict, card.match], ['confirmed', 'exact']);
});

test('NF-7: an exact line priced only in another currency keeps a close line from confirming', () => {
  const rad = cp('$6/unit', usd('Botox (Radiance members)', 6, { display: '$6/unit', unit: 'unit' }));
  const v = verdict(rad, html('<p>Botox (Radiance members) MXN 100/unit</p><p>Botox (Luminous members) $6/unit</p>'));
  assert.notEqual(v.verdict, 'confirmed');
});

test('NF-8: rows stored under variants of one address are siblings', () => {
  assert.equal(ver.pageKey('https://www.mediweightloss.com/pricing/?utm_source=g'), ver.pageKey('https://mediweightloss.com/pricing'));
  assert.equal(ver.pageKey('https://accessiblefamilyclinic.com/?page_id=32'), ver.pageKey('https://www.accessiblefamilyclinic.com/'));
  assert.notEqual(ver.pageKey('https://a.com/pricing'), ver.pageKey('https://a.com/other'));
  // the run groups siblings by that key
  const src = fs.readFileSync(new URL('../scripts/freshness/freshness.mjs', import.meta.url), 'utf8');
  assert.match(src, /siblingsByPage\.get\(pageKey\(url\)\)/);
});

test('f_e965dba32060: a regular-price row beside a "% off" regular price is a sale price, not confirmed', () => {
  const f = { ...cp('Sculptra® $949.00', usd('Sculptra (current price)', 949, { unit: 'vial' })), url: 'https://spa.example/shop' };
  const p = html('<p>Sculptra®</p><p>$949.00</p><span class="list-price-override">$1400.00</span><span>32% off</span><p>Juvéderm®</p><p>$650.00</p>');
  const v = verdict(f, p);
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'sale-price-beside']);
  // a struck regular price beside it, likewise
  assert.equal(verdict(f, html('<p>Sculptra® <s>$1,400</s> $949.00</p>')).reason, 'sale-price-beside');
  // an intro row may stand beside its regular price
  const intro = { ...f, row: { ...f.row, priceType: 'intro' } };
  assert.equal(verdict(intro, p).verdict, 'confirmed');
});

test('f_673549fa0ddf: a regular-price row on a page of specials is not confirmed', () => {
  const f = { ...cp('$195/Treatment*', usd('Vi Peel Chemical Peel', 195, { display: '$195/treatment', unit: 'treatment' })), url: 'https://medspa.example/specials' };
  const p = html('<h1>Specials</h1><p>Vi Peel Chemical Peel</p><p>$195/Treatment*</p><p>Lip Filler</p><p>$299/SYRINGE</p>');
  const v = verdict(f, p);
  assert.deepEqual([v.verdict, v.reason], ['needs-reading', 'sale-page']);
  assert.equal(verdict({ ...f, url: 'https://medspa.example/services' }, p).verdict, 'confirmed');
});

// ---------------------------------------------------------------------------
// Honest numbers (2026-12-17): a price fingerprint is compared only with one computed by
// the same code, and the report describes every fact, not only this run's
// ---------------------------------------------------------------------------

const ROOT3 = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vs-fp-'));
const PAGE = (prices, nonce = 'a') => Buffer.from(`<html><body><!-- ${nonce} --><h2>DEXA scan body composition</h2><p>${prices}</p><p>Book now</p></body></html>`);
/** A page saved at its last read: its bytes in the cache, and the source row pointing to it.
 *  Its stored fingerprint comes from an older text extraction ("scanbody", glued words). */
function savedPage(cache, buf) {
  const hash = txt.sha256(buf);
  cache.put(hash, buf, 'DEXA scanbody composition $179\nBook now');
  return { content_hash: hash, content_type: 'text/html; charset=utf-8', price_fp_hash: txt.priceFingerprint('dexa scanbody composition $179').hash };
}
/** This run's read of a page: the fetch result and the fingerprint of its text. */
function readNow(cache, buf, cls = 'ok') {
  const hash = txt.sha256(buf);
  const text = txt.htmlToText(buf.toString('utf8'));
  cache.put(hash, buf, text);
  return { result: { class: cls, hash }, fp: txt.priceFingerprint(text) };
}

test('fingerprint: a stored fingerprint of an older extraction, new bytes, same prices: compared, not changed', () => {
  const cache = new fet.SnapshotCache(fpDir());
  const prior = savedPage(cache, PAGE('$179'));
  const { result, fp } = readNow(cache, PAGE('$179', 'nonce-2'));
  assert.notEqual(result.hash, prior.content_hash);
  assert.notEqual(fp.hash, prior.price_fp_hash, 'the stored fingerprint is of another format');
  const t = rep.tallyPriceFp(rep.newPriceFpTally(), rep.comparePriceFingerprint(prior, result, fp, cache), 'https://dexa.example/', 1);
  assert.deepEqual([t.compared, t.changed, t.notComparable, t.changedPages], [1, 0, 0, []]);
  // the run compares through it, never with the stored fingerprint
  const src = fs.readFileSync(new URL('../scripts/freshness/freshness.mjs', import.meta.url), 'utf8');
  assert.match(src, /tallyPriceFp\(priceFp, comparePriceFingerprint\(prior, result, fp, cache\)/);
  assert.doesNotMatch(src, /prior\.price_fp_hash/);
});

test('fingerprint: a real price change is counted with the amounts gone and added', () => {
  const cache = new fet.SnapshotCache(fpDir());
  const prior = savedPage(cache, PAGE('$179'));
  const { result, fp } = readNow(cache, PAGE('$199'));
  const t = rep.tallyPriceFp(rep.newPriceFpTally(), rep.comparePriceFingerprint(prior, result, fp, cache), 'https://dexa.example/', 2);
  assert.deepEqual([t.compared, t.changed, t.notComparable], [1, 1, 0]);
  assert.deepEqual(t.changedPages, [{ url: 'https://dexa.example/', facts: 2, amountsGone: ['USD 179'], amountsAdded: ['USD 199'] }]);
  // at most 12 amounts a side, at most 100 pages
  const many = Array.from({ length: 20 }, (_, i) => `<p>Item ${i} $${100 + i}</p>`).join('');
  const big = readNow(cache, Buffer.from(`<html><body>${many}</body></html>`));
  const c = rep.comparePriceFingerprint(prior, big.result, big.fp, cache);
  assert.equal(c.amountsAdded.length, 12);
  const full = rep.newPriceFpTally();
  for (let i = 0; i < 105; i++) rep.tallyPriceFp(full, c, `https://p${i}.example/`, 1);
  assert.deepEqual([full.changed, full.changedPages.length], [105, 100]);
});

test('fingerprint: a page whose saved page is missing is not comparable, never changed', () => {
  const cache = new fet.SnapshotCache(fpDir());
  const prior = { content_hash: 'ab'.repeat(32), content_type: 'text/html', price_fp_hash: 'oldoldoldoldoldo' };
  const { result, fp } = readNow(cache, PAGE('$199'));
  const t = rep.tallyPriceFp(rep.newPriceFpTally(), rep.comparePriceFingerprint(prior, result, fp, cache), 'https://dexa.example/', 1);
  assert.deepEqual([t.compared, t.changed, t.notComparable], [0, 0, 1]);
  // a page read for the first time is not compared at all
  assert.equal(rep.comparePriceFingerprint({}, result, fp, cache), null);
});

test('fingerprint: the same bytes, or a 304, are unchanged prices', () => {
  const cache = new fet.SnapshotCache(fpDir());
  const prior = savedPage(cache, PAGE('$179'));
  const same = readNow(cache, PAGE('$179'));
  assert.equal(same.result.hash, prior.content_hash);
  assert.deepEqual(rep.comparePriceFingerprint(prior, same.result, same.fp, cache), { same: true });
  const t = rep.tallyPriceFp(rep.newPriceFpTally(), rep.comparePriceFingerprint({ ...prior, content_hash: 'cd'.repeat(32) }, { class: 'not-modified', hash: 'cd'.repeat(32) }, same.fp, cache), 'u', 1);
  assert.deepEqual([t.compared, t.changed, t.notComparable], [1, 0, 0]);
});

test('state block: counts every fact not retired, equal to direct counts over the database, also after a run that fetches nothing', () => {
  const dir = fpDir();
  const file = path.join(dir, 'freshness.sqlite');
  const db = st.openState(file);
  const now = Date.now();
  const H = 3600000;
  const src = (url, cls, at) => st.saveSource(db, url, new URL(url).hostname, { class: cls, hash: null }, null, at);
  src('https://a.example/p', 'ok', now);
  src('https://b.example/old', 'moved', now);
  src('https://c.example/gone', 'not-found', now - 30 * H); src('https://c.example/gone', 'not-found', now);
  src('https://d.example/x', 'not-found', now);
  for (const u of ['https://e.example/1', 'https://e.example/2', 'https://f.example/1', 'https://e.example/3']) src(u, 'blocked', now);
  src('https://g.example/', 'ok', now); src('https://h.example/', 'timeout', now); src('https://i.example/a.pdf', 'unsupported-type', now);
  src('https://x.example/', 'ok', now); src('https://l.example/dead', 'not-found', now);
  const fact = (id, kind, url, verdict, reason, extra = {}) => st.saveFact(db, { id, kind, url, entity: 'e', ...extra }, { verdict, reason }, now);
  const cpf = (id, url, verdict, reason) => fact(id, 'clinic-price', url, verdict, reason);
  cpf('c1', 'https://a.example/p', 'confirmed'); cpf('c2', 'https://a.example/p', 'confirmed');
  cpf('c3', 'https://b.example/old', 'page-moved'); cpf('c12', 'https://a.example/p', 'changed-candidate');
  cpf('c4', 'https://c.example/gone', 'no-verdict', 'not-found'); cpf('c5', 'https://d.example/x', 'no-verdict', 'not-found');
  cpf('c6', 'https://e.example/1', 'no-verdict', 'blocked'); cpf('c7', 'https://e.example/2', 'no-verdict', 'blocked'); cpf('c8', 'https://f.example/1', 'no-verdict', 'blocked');
  cpf('c9', 'https://g.example/', 'no-verdict', 'prices-not-in-html'); cpf('c10', 'https://h.example/', 'no-verdict', 'timeout');
  cpf('c11', 'https://i.example/a.pdf', 'no-verdict', 'unsupported-type');
  cpf('r1', 'https://e.example/3', 'no-verdict', 'blocked');
  db.prepare("UPDATE facts SET retired = ? WHERE id = 'r1'").run(now);
  db.prepare("UPDATE facts SET last_verdict = 'confirmed:item-line' WHERE id = 'c2'").run();
  fact('l1', 'guide-link', 'https://x.example/', 'alive', 'ok'); fact('l2', 'dossier-source', 'https://d.example/x', 'failing-once', 'not-found');
  fact('l3', 'guide-link', 'https://l.example/dead', 'dead', 'not-found'); fact('l4', 'guide-link', 'https://e.example/1', 'no-verdict', 'blocked');
  fact('g1', 'guide-number', 'https://x.example/', 'value-found', null, { sources: [{ url: 'https://x.example/', role: 'primary' }, { url: 'https://y.example/never', role: 'alternative' }] });
  db.close();

  // a run that fetches nothing: an offline run on a host no fact names
  const r = spawnSync(process.execPath, [path.join(ROOT3, 'scripts/freshness/freshness.mjs'), 'run', '--offline', '--host', 'none.invalid'], { encoding: 'utf8', env: { ...process.env, VS_FRESHNESS_STATE: file, VS_FRESHNESS_CACHE: path.join(dir, 'snapshots') }, timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const runDir = fs.readFileSync(path.join(dir, 'latest-run.txt'), 'utf8').trim();
  const report = JSON.parse(fs.readFileSync(path.join(runDir, 'report.json'), 'utf8'));
  assert.equal(report.sources.total, 0, 'nothing fetched');
  const s = report.state;
  const q = st.openState(file);
  const n = (sql, ...a) => q.prepare(sql).get(...a).n;
  const live = "retired IS NULL AND kind = 'clinic-price'";
  const nv = (reasons) => `${live} AND last_verdict = 'no-verdict' AND last_reason IN (${reasons.map((x) => `'${x}'`).join(',')})`;
  assert.equal(s.prices.rows, n(`SELECT count(*) n FROM facts WHERE ${live}`));
  assert.equal(s.prices.rows, 12, 'the retired fact is not counted');
  assert.equal(s.prices.byVerdict.confirmed, n(`SELECT count(*) n FROM facts WHERE ${live} AND last_verdict LIKE 'confirmed%'`));
  assert.equal(Object.values(s.prices.byVerdict).reduce((a, b) => a + b, 0), s.prices.rows);
  const mv = `${live} AND last_verdict = 'page-moved' AND coalesce(last_reason, '') != 'moved-to-home'`;
  assert.deepEqual(s.prices.movedPages, { pages: n(`SELECT count(DISTINCT url) n FROM facts WHERE ${mv}`), rows: n(`SELECT count(*) n FROM facts WHERE ${mv}`) });
  assert.deepEqual(s.prices.notFoundPages, { pages: n(`SELECT count(DISTINCT url) n FROM facts WHERE ${nv(['not-found', 'dns-failure'])}`), rows: n(`SELECT count(*) n FROM facts WHERE ${nv(['not-found', 'dns-failure'])}`) });
  assert.deepEqual(s.prices.goneForGoodPages, { pages: 1, rows: n(`SELECT count(*) n FROM facts f JOIN sources s ON s.url = f.url WHERE f.retired IS NULL AND f.kind = 'clinic-price' AND f.last_verdict = 'no-verdict' AND f.last_reason IN ('not-found', 'dns-failure') AND s.last_status IN ('not-found', 'dns-failure') AND s.last_fetch - s.failing_since >= ?`, 20 * H) });
  assert.deepEqual(s.prices.blocked, { hosts: n(`SELECT count(DISTINCT s.host) n FROM facts f JOIN sources s ON s.url = f.url WHERE f.retired IS NULL AND f.kind = 'clinic-price' AND f.last_reason = 'blocked'`), pages: 3, rows: n(`SELECT count(*) n FROM facts WHERE ${nv(['blocked'])}`) });
  assert.equal(s.prices.blocked.hosts, 2);
  assert.equal(s.prices.needsBrowser.rows, n(`SELECT count(*) n FROM facts WHERE ${nv(['needs-browser'])}`));
  assert.equal(s.prices.noPricesInHtml.rows, n(`SELECT count(*) n FROM facts WHERE ${nv(['prices-not-in-html'])}`));
  assert.equal(s.prices.failingToLoad.rows, n(`SELECT count(*) n FROM facts WHERE ${nv(['network-error', 'timeout', 'server-error', 'robots-unavailable', 'deferred'])}`));
  assert.deepEqual(s.prices.otherNoVerdict, { pages: 1, rows: 1, reasons: { 'unsupported-type': 1 } }, 'a reason not placed is counted by name');
  const lk = "retired IS NULL AND kind IN ('guide-link', 'dossier-source')";
  assert.deepEqual([s.links.total, s.links.alive, s.links.failingOnce, s.links.dead, s.links.noVerdict, s.links.other],
    [n(`SELECT count(*) n FROM facts WHERE ${lk}`), ...['alive', 'failing-once', 'dead', 'no-verdict'].map((v) => n(`SELECT count(*) n FROM facts WHERE ${lk} AND last_verdict = ?`, v)), 0]);
  assert.deepEqual(Object.keys(s.otherFacts), ['guide-number']);
  assert.deepEqual({ rows: s.otherFacts['guide-number'].rows, byVerdict: s.otherFacts['guide-number'].byVerdict }, { rows: 1, byVerdict: { 'value-found': 1 } });
  // addresses: each fact's, and a guide number's candidate pages; one was never fetched
  const addr = `SELECT url FROM facts WHERE retired IS NULL AND kind != 'guide-number' UNION SELECT json_extract(j.value, '$.url') FROM facts, json_each(facts.fact_json, '$.sources') j WHERE retired IS NULL AND kind = 'guide-number'`;
  assert.equal(s.sources.total, n(`SELECT count(*) n FROM (${addr})`));
  assert.equal(s.sources.neverFetched, n(`SELECT count(*) n FROM (${addr}) a WHERE a.url NOT IN (SELECT url FROM sources WHERE last_fetch IS NOT NULL)`));
  assert.equal(s.sources.neverFetched, 1);
  assert.equal(Object.values(s.sources.byStatus).reduce((a, b) => a + b, 0) + s.sources.neverFetched, s.sources.total);
  q.close();
  // the digest says it in words
  assert.match(fs.readFileSync(path.join(runDir, 'digest.md'), 'utf8'), /State after this run \(every fact, not only this run's\):\*\* 12 clinic prices/);
});

// ---------------------------------------------------------------------------
// Review of the honest numbers (2026-12-17): each count means one plain thing
// ---------------------------------------------------------------------------

test('fingerprint: other words beside the same amounts are counted apart from a page whose amounts changed', () => {
  const cache = new fet.SnapshotCache(fpDir());
  const prior = savedPage(cache, PAGE('Featured: Vitamin D panel $49'));
  const words = readNow(cache, PAGE('Featured: Lipid panel $49'));
  const real = readNow(cache, PAGE('Featured: Vitamin D panel $59'));
  const t = rep.newPriceFpTally();
  rep.tallyPriceFp(t, rep.comparePriceFingerprint(prior, words.result, words.fp, cache), 'https://a.example/', 1);
  rep.tallyPriceFp(t, rep.comparePriceFingerprint(prior, real.result, real.fp, cache), 'https://b.example/', 1);
  assert.deepEqual([t.compared, t.changed, t.amountsChanged], [2, 2, 1]);
  assert.deepEqual(t.changedPages.map((c) => [c.amountsGone, c.amountsAdded]), [[[], []], [['USD 49'], ['USD 59']]]);
  assert.match(rep.fpSentence({ pages: 2, ...t }), /2 show different price lines: 1 with an amount gone or new, 1 with the same amounts and other words beside them/);
});

test('state block: one site for www and the bare name; moved home, no amount in the HTML and link reasons apart', () => {
  const f = (id, kind, url, last_verdict, last_reason = null) => ({ id, kind, url, last_verdict, last_reason, fact_json: '{}' });
  const facts = [
    f('b1', 'clinic-price', 'https://clinic.example/a', 'no-verdict', 'blocked'),
    f('b2', 'clinic-price', 'https://www.clinic.example/b', 'no-verdict', 'blocked'),
    f('b3', 'clinic-price', 'https://WWW.Other.example/c', 'no-verdict', 'blocked'),
    f('m1', 'clinic-price', 'https://m.example/old', 'page-moved'),
    f('m2', 'clinic-price', 'https://m.example/old', 'page-moved'),
    f('h1', 'clinic-price', 'https://h.example/prices', 'page-moved', 'moved-to-home'),
    f('n1', 'clinic-price', 'https://n.example/', 'no-verdict', 'needs-browser'),
    f('p1', 'clinic-price', 'https://p.example/menu', 'no-verdict', 'prices-not-in-html'),
    f('p2', 'clinic-price', 'https://p.example/menu', 'no-verdict', 'prices-not-in-html'),
    f('l1', 'guide-link', 'https://x.example/a', 'moved-to-home', 'moved'),
    f('l2', 'dossier-source', 'https://x.example/b', 'moved-off-site', 'moved'),
    f('l3', 'guide-link', 'https://x.example/c', 'no-verdict', 'blocked'),
    f('l4', 'guide-link', 'https://x.example/d', 'no-verdict', 'timeout'),
    f('l5', 'guide-link', 'https://x.example/e', 'alive', 'ok'),
  ];
  const s = rep.stateBlock(facts, [], Date.now());
  assert.deepEqual(s.prices.blocked, { hosts: 2, pages: 3, rows: 3 });
  assert.deepEqual(s.prices.movedPages, { pages: 1, rows: 2 });
  assert.deepEqual(s.prices.movedToHomePages, { pages: 1, rows: 1 });
  assert.deepEqual(s.prices.needsBrowser, { pages: 1, rows: 1 });
  assert.deepEqual(s.prices.noPricesInHtml, { pages: 1, rows: 2 });
  assert.deepEqual([s.links.total, s.links.alive, s.links.movedToHome, s.links.movedOffSite, s.links.noVerdict, s.links.noVerdictByReason],
    [5, 1, 1, 1, 2, { blocked: 1, timeout: 1 }]);
  assert.match(rep.stateSentence(s), /to the site's home page 1 \(1\).*blocked 3 prices on 2 sites; need a browser 1 pages; no amount in the HTML 1 pages/);
});
