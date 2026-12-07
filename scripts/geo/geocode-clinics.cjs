#!/usr/bin/env node
// Looks up map coordinates for every US clinic that has a street address.
//
//   npm run geo:clinics            look up addresses that have no coordinates yet
//   npm run geo:clinics -- --all   look up every address again
//
// Source: the US Census Bureau batch geocoder (free, no key). It only receives
// public business addresses. A match is kept only when it is in the state the
// address names, and an inexact match only when it lands in the address's ZIP.
// Anything else is written to scripts/geo/unmatched.csv for a hand pin in
// manual-pins.json. Nothing is estimated: without a confident match there is
// no pin. Coordinates are stored by address (see src/lib/address-key.ts).
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..', '..');
const sourceRoot = path.join(root, 'src') + path.sep;
const OUTPUT = path.join(root, 'src/data/geo/clinic-coordinates.json');
const UNMATCHED = path.join(__dirname, 'unmatched.csv');
const MANUAL = path.join(__dirname, 'manual-pins.json');
const ENDPOINT = 'https://geocoding.geo.census.gov/geocoder/locations/addressbatch';
const BATCH = 500;

// Load the site's TypeScript data modules the way the tests do.
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  return originalLoad.call(this, request.startsWith('@/') ? path.join(sourceRoot, request.slice(2)) : request, parent, isMain);
};
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  fileName: filename,
}).outputText, filename);
const load = relative => require(path.join(sourceRoot, relative));

const STATES = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE',
  'District of Columbia': 'DC', 'Washington DC': 'DC', 'Washington, DC': 'DC', 'Washington D.C.': 'DC', Florida: 'FL', Georgia: 'GA',
  Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME',
  Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT',
  Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY',
  'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI',
  'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA',
  Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY',
};
const ABBREVIATIONS = new Set(Object.values(STATES));

/**
 * "2425 West Loop S #200, Houston, TX 77027" -> street, city, state and ZIP for
 * the geocoder. When the text names no state, the city and state come from the
 * listing and `assumed` is set, which holds the match to a stricter bar.
 */
function parseAddress(address, clinic) {
  const parts = address.replace(/,?\s*(?:United States|USA)\s*$/i, '').split(',').map(part => part.trim()).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  const zip = (last.match(/\b(\d{5})(?:-\d{4})?$/) || [])[1] || '';
  const beforeZip = last.replace(/\s*\d{5}(?:-\d{4})?$/, '').trim();
  let state, city, assumed = false;
  if (ABBREVIATIONS.has(beforeZip.toUpperCase()) || STATES[beforeZip]) {
    state = STATES[beforeZip] || beforeZip.toUpperCase();
    parts.pop();
    city = parts.length > 1 ? parts.pop() : '';
  } else if (/^(.+)\s+([A-Z]{2})$/.test(beforeZip) && ABBREVIATIONS.has(RegExp.$2)) {
    city = RegExp.$1; state = RegExp.$2;
    parts.pop();
  } else {
    assumed = true;
    state = STATES[clinic.state];
    // The Census matcher files Manhattan under "New York".
    city = clinic.city === 'New York City' ? 'New York' : clinic.city;
  }
  // The first part that starts with a house number, without the unit: the unit
  // confuses the matcher and does not move the pin.
  const street = (parts.find(part => /^\d/.test(part)) || '')
    .replace(/[\s,]+(?:#\s*[\w-]+|(?:suite|ste|unit|bldg|building|rm|room|fl|floor)\b\.?\s*#?\s*[\w-]*|\d+(?:st|nd|rd|th)\s+floor).*$/i, '')
    .replace(/^(\d+)-[A-Za-z]\b/, '$1')
    .replace(/\bIH[- ]?(\d+)\b|\bI-(\d+)\b/i, (_, a, b) => 'Interstate ' + (a || b))
    .replace(/\bUS[- ](\d+)\b/i, 'US Highway $1')
    .replace(/\bFarm to Market(?: Road| Rd)? (\d+)\b/i, 'FM $1')
    .trim();
  if (!street || !city || !state) return null;
  return { street, city, state, zip, assumed };
}

const csvField = value => '"' + String(value).replace(/"/g, '""') + '"';
function parseCsvLine(line) {
  const fields = [];
  let field = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { fields.push(field); field = ''; }
    else field += char;
  }
  fields.push(field);
  return fields;
}

async function geocodeBatch(rows) {
  const form = new FormData();
  const csv = rows.map((row, index) => [index, row.street, row.city, row.state, row.zip].map(csvField).join(',')).join('\n');
  form.append('addressFile', new Blob([csv], { type: 'text/csv' }), 'addresses.csv');
  form.append('benchmark', 'Public_AR_Current');
  const response = await fetch(ENDPOINT, { method: 'POST', body: form });
  if (!response.ok) throw new Error('Census geocoder answered ' + response.status);
  const results = new Map();
  for (const line of (await response.text()).split('\n')) {
    if (!line.trim()) continue;
    // row number, input address, Match | No_Match | Tie, Exact | Non_Exact, matched address, "lng,lat", line id, side
    const [index, , status, quality, matched = '', point = ''] = parseCsvLine(line);
    const [lng, lat] = point.split(',').map(Number);
    const [matchedZip, matchedState] = matched.split(',').map(part => part.trim()).reverse();
    results.set(Number(index), { status, exact: quality === 'Exact', lat, lng, matchedState, matchedZip });
  }
  return results;
}

/** Why a Census answer is not good enough to pin, or '' when it is. */
function rejection(row, hit) {
  if (!hit || hit.status === 'No_Match') return 'no match';
  if (hit.status === 'Tie') return 'more than one match';
  if (hit.matchedState !== row.state || !(hit.lat > 17 && hit.lat < 72 && hit.lng > -180 && hit.lng < -64)) return 'matched outside ' + row.state;
  // An inexact match is only trusted when it lands in the ZIP the address gives.
  if (!hit.exact && (!row.zip || hit.matchedZip !== row.zip)) return 'inexact match';
  if (row.assumed && !hit.exact) return 'inexact match';
  return '';
}

async function main() {
  const everything = process.argv.includes('--all');
  const { addressKey } = load('lib/address-key.ts');
  const listings = [
    ...load('data/dexa-clinics-index.ts').allDexaClinics,
    ...load('data/hormone-clinics-index.ts').allHormoneClinics,
    ...load('data/weightloss-clinics-index.ts').allWeightLossClinics,
    ...load('data/medspa-clinics-index.ts').allMedspaClinics,
  ];
  const withAddress = listings.filter(listing => listing.address && listing.address.trim());
  const wanted = new Set(withAddress.map(listing => addressKey(listing.address)));
  const previous = !everything && fs.existsSync(OUTPUT) ? JSON.parse(fs.readFileSync(OUTPUT, 'utf8')).coordinates : {};
  const manual = fs.existsSync(MANUAL) ? JSON.parse(fs.readFileSync(MANUAL, 'utf8')).pins : {};
  // Keep earlier results for addresses still listed; hand pins always win.
  const coordinates = Object.fromEntries(Object.entries(previous).filter(([key]) => wanted.has(key)));
  for (const [address, pin] of Object.entries(manual)) if (wanted.has(addressKey(address))) coordinates[addressKey(address)] = [pin.lat, pin.lng];

  const unmatched = [];
  const queue = [];
  const queued = new Set();
  for (const listing of withAddress) {
    const key = addressKey(listing.address);
    if (coordinates[key] || queued.has(key)) continue;
    queued.add(key);
    const parsed = parseAddress(listing.address, listing);
    const row = { key, name: listing.name, city: listing.city, listedState: listing.state, address: listing.address, ...parsed };
    if (parsed) queue.push(row);
    else unmatched.push([row, 'no street number, city or state to look up']);
  }

  for (let start = 0; start < queue.length; start += BATCH) {
    const rows = queue.slice(start, start + BATCH);
    const results = await geocodeBatch(rows);
    rows.forEach((row, index) => {
      const hit = results.get(index);
      const reason = rejection(row, hit);
      if (reason) unmatched.push([row, reason]);
      else coordinates[row.key] = [Number(hit.lat.toFixed(5)), Number(hit.lng.toFixed(5))];
    });
    console.log('looked up ' + Math.min(start + BATCH, queue.length) + ' of ' + queue.length + ' addresses');
  }

  const sorted = Object.fromEntries(Object.entries(coordinates).sort(([a], [b]) => a.localeCompare(b)));
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  // One address per line, so a change to the data reads as a change to those addresses.
  const source = 'US Census Bureau geocoder (Public_AR_Current), plus hand pins in scripts/geo/manual-pins.json. Keys are addressKey(address); values are [latitude, longitude].';
  const lines = Object.entries(sorted).map(([key, [lat, lng]]) => '  ' + JSON.stringify(key) + ': [' + lat + ', ' + lng + ']');
  fs.writeFileSync(OUTPUT, '{\n "source": ' + JSON.stringify(source) + ',\n "coordinates": {\n' + lines.join(',\n') + '\n }\n}\n');
  fs.writeFileSync(UNMATCHED, ['name,city,state,address,reason', ...unmatched
    .sort(([a], [b]) => (a.listedState + a.city + a.name).localeCompare(b.listedState + b.city + b.name))
    .map(([row, reason]) => [row.name, row.city, row.listedState, row.address, reason].map(csvField).join(','))].join('\n') + '\n');
  const pinned = withAddress.filter(listing => sorted[addressKey(listing.address)]).length;
  console.log(listings.length + ' listings: ' + pinned + ' have coordinates, ' + (withAddress.length - pinned) + ' have an address that did not match (scripts/geo/unmatched.csv), ' + (listings.length - withAddress.length) + ' list no street address');
}

main().catch(error => { console.error(error.message); process.exit(1); });
