const { test } = require('node:test');
const assert = require('node:assert/strict');
const supplement = require('../src/data/geo/finder-locations.json');

test('map additions are attributed physical branches with valid quote IDs, no inferred prices or ratings', () => {
  const ids = new Set(), places = new Set();
  assert.match(supplement.checked, /^\d{4}-\d\d-\d\d$/);
  for (const row of supplement.locations) {
    assert.ok(['med-spa', 'hormone', 'weight-loss', 'dexa'].includes(row.service));
    assert.match(row.id, /^c_[a-f0-9]{6,16}$/);
    assert.ok(!ids.has(row.id));
    ids.add(row.id);
    assert.match(row.place, /^[a-z-]+\/[a-z0-9-]+$/);
    assert.ok(row.city && row.state && row.name);
    assert.match(row.address, /\b[A-Z]{2} \d{5}(-\d{4})?$/);
    const key = [row.service, row.address.toLowerCase().replace(/\W/g,'')].join('/');
    assert.ok(!places.has(key));
    places.add(key);
    const [lat,lon] = row.pin;
    assert.ok(Number.isFinite(lat) && lat > 17 && lat < 72);
    assert.ok(Number.isFinite(lon) && lon > -180 && lon < -64);
    assert.ok(['clinic','Census'].includes(row.pinSource) || row.pinSource.startsWith('https://'));
    for (const url of [row.website, row.source, row.pinSource].filter(v=>v && !['clinic','Census'].includes(v))) {
      const parsed = new URL(url);
      assert.equal(parsed.protocol, 'https:');
      assert.equal(parsed.username + parsed.password, '');
    }
    for (const field of ['rating', 'price', 'priceRange', 'reviews', 'phone', 'email']) assert.equal(row[field], undefined);
  }
});
