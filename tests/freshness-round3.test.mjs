// Data-freshness verifier: one test per finding fixed in the third review round (decisions
// K to P). Pure functions only: no network, no state.
// Run: npm run test:freshness
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as txt from '../scripts/freshness/lib/text.mjs';
import * as ver from '../scripts/freshness/lib/verify.mjs';
import * as fet from '../scripts/freshness/lib/fetcher.mjs';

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
  // with no exact line carrying a price, a close line may confirm
  const close = verdict(f, html('<p>Botox (Luminous members) $5/unit</p><p>Botox $6/unit</p>'));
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
