'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ArrowUpDown, ChevronDown, ExternalLink, Globe2, List as ListIcon, LocateFixed, Map as MapIcon, MapPin, Star } from 'lucide-react';
import { checkedItems, hasPrice, priceCount, FILTERS, SERVICES, type City, type FinderData, type FinderFilter, type FinderListing, type Listing, type ServiceKey } from '@/lib/find/types';
import { trackFinder } from '@/lib/posthog-analytics';
import { QuoteTopic, useQuote } from '@/components/quote/QuoteProvider';
import RequestQuoteButton from '@/components/quote/RequestQuoteButton';
import { NotVerified, Verified } from '@/components/Verified';
import type { MappedOffice } from '@/lib/find/international';
import type { Box, MapView, PlaceMarker } from './ClinicMap';
import { combineFeeds, verifiedListings, type ViewData } from './combine';
import { finderPath, readFinderQuery } from './finder-query';

// The map library only runs in a browser, and only this page needs it.
const ClinicMap = dynamic(() => import('./ClinicMap'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-gray-100" />,
});

const serviceInfo = (key: ServiceKey) => SERVICES.find((s) => s.key === key)!;
// On a phone the list is a sheet over the map, at one of three heights.
type Sheet = 'peek' | 'half' | 'full';
// Closed, the sheet is as tall as its title and the hand-off offer. These are its open heights.
const OPEN = { half: '55%', full: 'calc(100% - 0.5rem)' };
const PAGE = 40;

const CHIP = 'inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ';
const chip = (on: boolean) => CHIP + (on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400');
const SELECT = 'h-11 appearance-none rounded-full border border-gray-300 bg-white pr-8 text-[13px] font-semibold text-gray-900 hover:border-gray-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300';

const money = (amount: number) => '$' + (Number.isInteger(amount) ? amount : amount.toFixed(2));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const inBox = (box: Box, point?: [number, number]) =>
  Boolean(point && point[0] >= box.south && point[0] <= box.north && point[1] >= box.west && point[1] <= box.east);

/** Straight-line miles between two [latitude, longitude] points. */
function miles(a: [number, number], b: [number, number]) {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

function Card({ listing, mixed, active, away, onPick, onHover }: {
  listing: FinderListing;
  mixed: boolean;
  active: boolean;
  away?: number;
  onPick: (key: string | null) => void;
  onHover: (key: string | null) => void;
}) {
  const { enabled } = useQuote();
  const [choice, setChoice] = useState<ServiceKey>();
  const [showAll, setShowAll] = useState(false);
  const l = listing.alternatives?.find((offer) => offer.service === choice) ?? listing;
  const service = serviceInfo(l.service);
  const items = checkedItems(l);
  const rows: Listing['more'] = [
    ...(l.price ? [{ label: l.price.what, price: l.price.label, source: l.price.source, asOf: l.price.asOf, note: l.price.note }] : []),
    ...items,
  ];
  const feeOnly = !l.price && items.length > 0;
  // The directory's own figure is sometimes a sentence; only a short one fits beside the name.
  const estimate = /\d/.test(l.estimate) && l.estimate.length <= 24 ? l.estimate : '';

  return (
    <li
      id={'find-' + listing.key}
      onMouseEnter={() => onHover(listing.key)}
      onMouseLeave={() => onHover(null)}
      className={`rounded-xl border bg-white ${active ? 'border-blue-600 ring-4 ring-blue-600/15' : 'border-gray-200 hover:border-gray-300'}`}
    >
      {mixed && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3 text-xs font-semibold text-blue-800">
          {listing.alternatives?.length ? [listing, ...listing.alternatives].map((item) => (
            <button key={item.service} type="button" aria-label={serviceInfo(item.service).label} aria-pressed={item.service === l.service}
              onClick={() => { setChoice(item.service); setShowAll(false); }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
              {hasPrice(item) && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600" />}
              {serviceInfo(item.service).label}
              {hasPrice(item) && <span className="text-emerald-800">{plural(priceCount(item), 'price')}</span>}
            </button>
          )) : service.label}
        </div>
      )}
      <button
        type="button"
        aria-expanded={active}
        onClick={() => onPick(active ? null : listing.key)}
        className="block w-full rounded-xl px-4 pb-2.5 pt-3.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-[15px] font-bold leading-snug text-gray-900">{l.name}</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-gray-600">{l.address || `${l.city}, ${l.state}`}</span>
          </span>
          <span className="max-w-[42%] shrink-0 break-words text-right">
            {l.price ? (
              <>
                <span className="block text-lg font-bold leading-6 tracking-tight text-gray-900">{l.price.short}</span>
                <span className="block max-w-[9rem] text-xs text-gray-600">{l.price.what}</span>
              </>
            ) : feeOnly ? (
              <span className="block text-sm font-semibold leading-6 text-emerald-800">{plural(items.length, 'fee')}</span>
            ) : (
              <>
                <span className="block text-sm font-semibold leading-6 text-gray-700">Quote</span>
                <span className="block text-xs text-gray-500">price not verified</span>
              </>
            )}
          </span>
        </span>
        <span className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-gray-600">
          {l.price
            ? <Verified className="rounded-full bg-emerald-50 px-2 py-0.5">Price verified {l.price.asOf}</Verified>
            : feeOnly ? <Verified>Price verified by item</Verified>
            : estimate && <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-600">Est. {estimate}</span>}
          {/* Street matches are approximate. Provider pins have a separate label. */}
          {l.pinSource === 'clinic' ? <span>Clinic map pin</span>
            : l.pin ? <Verified>Street matched</Verified> : <NotVerified>Location not verified</NotVerified>}
          {l.treatment && <span>{l.treatment}</span>}
          {l.price?.note && <span>{l.price.note}</span>}
          {l.rating !== undefined && (
            <span className="inline-flex items-center gap-1">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              {l.rating}{l.reviews ? ` (${l.reviews})` : ''}
            </span>
          )}
          {away !== undefined && <span>{away < 10 ? away.toFixed(1) : Math.round(away)} mi away</span>}
          {l.tags.map((tag) => <span key={tag}>{tag}</span>)}
        </span>
        {feeOnly && !active && (
          <span className="mt-2 block rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[13px] leading-5 text-emerald-950">
            <span className="flex flex-wrap justify-between gap-x-2">
              <span className="min-w-0 break-words">{items[0].label}</span>
              <strong>{items[0].price}</strong>
            </span>
            {items[0].note && <span className="block text-xs leading-5">{items[0].note}</span>}
            {items.length > 1 && <span className="text-xs font-semibold">View {items.length} fees</span>}
          </span>
        )}
        {!active && l.price && items.length > 0 && <span className="mt-1.5 block text-xs font-medium text-blue-700">View {rows.length} prices</span>}
        {l.terms && <span className="mt-2 block text-[13px] leading-5 text-gray-700">{l.terms.note}</span>}
      </button>

      {active && (
        <div className="mx-4 mb-3 border-t border-gray-100 pt-2.5 text-[13px] text-gray-700">
          {l.treatments?.length ? (
            <p className="mb-2 leading-5"><span className="font-semibold text-gray-900">Listed services</span> · {l.treatments.join(' · ')}</p>
          ) : null}
          {rows.length > 0 && (
            <>
              <p className="font-semibold text-gray-900">Verified prices for {service.label.toLowerCase().replace('dexa', 'DEXA')}</p>
              {feeOnly && <p className="mt-1 text-xs leading-5">Each fee covers the named item only. Ask for a total before booking.</p>}
              <dl className="divide-y divide-gray-100">
                {(showAll ? rows : rows.slice(0, 5)).map((row, index) => (
                  <div key={index} className="py-2">
                    <dt className="break-words font-medium text-gray-800">{row.label}</dt>
                    <dd>
                      <div className="flex flex-wrap items-center justify-between gap-x-3">
                        <strong className="break-words text-base text-gray-950">{row.price}</strong>
                        <a className="inline-flex min-h-10 items-center text-xs font-medium text-blue-700 underline underline-offset-2"
                          target="_blank" rel="noopener noreferrer" href={row.source}>Clinic source · {row.asOf}</a>
                      </div>
                      {row.note && <p className="text-xs leading-5 text-gray-600">{row.note}</p>}
                    </dd>
                  </div>
                ))}
              </dl>
              {rows.length > 5 && (
                <button type="button" className="min-h-11 text-sm font-semibold text-blue-700 underline"
                  aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>
                  {showAll ? 'Show fewer fees' : 'Show all ' + rows.length + ' fees'}
                </button>
              )}
            </>
          )}
          {l.terms && (
            <div className="mt-1 flex flex-wrap gap-x-4 text-sm font-medium text-blue-700">
              <a className="inline-flex min-h-11 items-center underline" target="_blank" rel="noopener noreferrer" href={l.terms.url}>Clinic details</a>
              {l.terms.other && <a className="inline-flex min-h-11 items-center underline" target="_blank" rel="noopener noreferrer" href={l.terms.other.url}>{l.terms.other.label}</a>}
            </div>
          )}
          {l.price && <p className="mt-1 text-xs leading-5 text-gray-600">Ask about extra fees and confirm the total before booking.</p>}
          {!rows.length && (
            <p className="mt-2 text-xs leading-5 text-gray-600">
              {l.terms ? 'Ask the clinic to confirm your total.' : (
                <>We have not verified a price here yet. {/\d/.test(l.estimate) && <>The directory&rsquo;s estimate is {l.estimate}.</>}</>
              )}
              {enabled && ' Request a quote and we follow up by email.'}
            </p>
          )}
          {!l.pin && (
            <p className="mt-1 text-xs text-gray-500">
              {!l.address && l.tags.includes('Telehealth')
                ? 'Telehealth visits are available. We could not verify an in-person office here. Confirm online availability in your state.'
                : l.address
                  ? 'This address did not match a mapped street address. Confirm where to go with the clinic.'
                  : 'We have no street address for this clinic. Confirm where to go before visiting.'}
            </p>
          )}
          {l.pinSource && (
            <p className="mt-1 text-xs text-gray-500">
              {l.pinSource === 'clinic' ? 'Pin from the provider’s map.' : 'Census street match. Pin is approximate.'} Confirm the address before traveling.
            </p>
          )}
          {l.reviewSource && l.rating !== undefined && (
            <p className="mt-1 text-xs text-gray-500">Rating from {l.reviewSource}.</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3.5">
        <RequestQuoteButton
          placement="find_card"
          clinicId={l.id}
          clinicName={l.name}
          service={l.treatment ?? service.one}
          where={`${l.city}, ${l.state}`}
          className="min-h-11 px-3 py-1.5 text-[13px] font-semibold"
        />
        <a
          href={l.website}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-blue-700 hover:underline"
        >
          Website <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        {l.officeUrl && (
          <a href={l.officeUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-blue-700 hover:underline">
            Office details <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    </li>
  );
}

const EMPTY: MappedOffice[] = [];

export default function ClinicFinder({ abroad = EMPTY }: { abroad?: MappedOffice[] } = {}) {
  const [destination, setDestination] = useState('');
  const quote = useQuote();
  const [ready, setReady] = useState(false);
  const [service, setService] = useState<FinderFilter>('all');
  const [data, setData] = useState<Partial<Record<ServiceKey, FinderData>>>({});
  const [failures, setFailures] = useState<Partial<Record<ServiceKey, boolean>>>({});
  const [place, setPlace] = useState('');
  const [you, setYou] = useState<[number, number] | null>(null);
  const [nearest, setNearest] = useState(false);
  const [notice, setNotice] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [view, setView] = useState<MapView>({});
  const [sheet, setSheet] = useState<Sheet>('peek');
  const [peek, setPeek] = useState(168);
  const [wide, setWide] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const offer = useRef<HTMLDivElement>(null);
  const requested = useRef<Partial<Record<ServiceKey, boolean>>>({});
  const reveal = useRef(false);
  // A link straight to a city opens the map there, without flying in from the whole country.
  const linked = useRef(false);
  const grip = useRef<{ y: number; height: number; moved: boolean } | null>(null);

  const load = useCallback((key: ServiceKey) => {
    if (requested.current[key]) return;
    requested.current[key] = true;
    fetch(`/find/data/${key}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((json: FinderData) => setData((all) => ({ ...all, [key]: json })))
      .catch(() => {
        requested.current[key] = false;
        setFailures((prior) => ({ ...prior, [key]: true }));
      });
  }, []);

  // Start from the address bar, so a city page can link straight to its map.
  useEffect(() => {
    const { service: wanted, place: city, verifiedOnly: pricedOnly } = readFinderQuery(window.location.search);
    setService(wanted);
    setVerifiedOnly(pricedOnly);
    if (city) {
      linked.current = true;
      setPlace(city);
    }
    setReady(true);
    // The chosen service first; the rest follow, for the counts on the other tabs.
    if (wanted !== 'all') load(wanted);
    SERVICES.forEach((s) => load(s.key));
    const media = window.matchMedia('(min-width: 1024px)');
    const measure = () => setWide(media.matches);
    measure();
    media.addEventListener('change', measure);
    return () => media.removeEventListener('change', measure);
  }, [load]);

  const svc = FILTERS.find((s) => s.key === service)!;
  const all = useMemo(() => combineFeeds(data), [data]);
  const failed = SERVICES.some(({ key }) => (service === 'all' || service === key) && failures[key]);
  const complete = SERVICES.every(({ key }) => data[key]);
  const retry = () => {
    setFailures({});
    SERVICES.forEach(({ key }) => load(key));
  };
  const current = useMemo<ViewData | undefined>(() => {
    if (service === 'all') return all;
    const feed = data[service];
    if (!feed) return;
    return { cities: feed.cities, listings: feed.listings.map((listing) => ({ ...listing, service })) };
  }, [all, service, data]);
  const city = current?.cities.find((c) => c.place === place) ?? all?.cities.find((c) => c.place === place);
  const abroadCity = abroad.find(o => o.area === destination);
  const where = abroadCity ? `${abroadCity.city}, ${abroadCity.nation}` : city ? `${city.name}, ${city.state}` : undefined;

  // Only publish a city slug once it is matched to the selected directory.
  useEffect(() => {
    if (!ready || (place && (!current || (!city && !complete)))) return;
    const link = finderPath(service, city, verifiedOnly);
    const anchor = window.location.hash === '#verified' ? '#verified' : '';
    window.history.replaceState(null, '', link + anchor);
  }, [ready, service, place, current, city, verifiedOnly, complete]);

  // Choosing a city, or a service while in one, points the map at its clinics.
  useEffect(() => {
    if (!current || !place) return;
    // A partial response must never erase a deep link to another directory.
    if (!city && !complete) return;
    const jump = linked.current;
    linked.current = false;
    const target = city;
    if (!target) {
      setPlace('');
      return;
    }
    const pins = current.listings.filter((l) => l.place === place && l.pin).map((l) => l.pin as [number, number]);
    if (pins.length) {
      const lats = pins.map((pin) => pin[0]);
      const lngs = pins.map((pin) => pin[1]);
      setView({ bounds: [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], jump });
    } else if (target.center) {
      setView({ center: target.center, zoom: 11, jump });
    }
  }, [current, place, city, complete]);

  const listings = useMemo(() => {
    const rows = current?.listings ?? [];
    if (!verifiedOnly) return rows;
    return verifiedListings(rows);
  }, [current, verifiedOnly]);
  const pinned = useMemo(() => listings.filter((l) => l.pin && (!place || l.place === place)), [listings, place]);
  const international = useMemo(() => service === 'all' && !place
    ? abroad.filter(o => (!verifiedOnly || o.priced) && (!destination || o.area === destination)) : [],
    [abroad, destination, service, place, verifiedOnly]);
  const mapped = useMemo(() => {
    const extra: PlaceMarker[] = international.map(o => ({
      key: o.key, name: o.name, pin: o.pin, marker: o.priced ? 'Fees' : 'Quote',
      description: `${o.name}, ${o.city}, ${o.nation}. ${o.services}`, style: o.priced ? 'verified' : 'quote',
    }));
    return destination ? extra : [...pinned, ...extra];
  }, [pinned, international, destination]);
  const destinations = useMemo(() => abroad.filter((o, i) => abroad.findIndex(a => a.area === o.area) === i)
    .sort((a, b) => a.nation.localeCompare(b.nation) || a.city.localeCompare(b.city)), [abroad]);
  const nearby = international.filter(o => destination || o.key === selected || (box && box.zoom >= 5 && inBox(box, o.pin)));
  // Clinics per city, under the current filter.
  const counts = useMemo(() => {
    const perCity: Record<string, number> = {};
    for (const l of listings) perCity[l.place] = (perCity[l.place] ?? 0) + 1;
    return perCity;
  }, [listings]);

  // In a city: its clinics. Otherwise: the clinics in the part of the map on screen.
  const matches = useMemo(() => {
    if (destination) return [];
    if (place) return listings.filter((l) => l.place === place);
    if (!box || !current) return [];
    const centers: Record<string, [number, number] | undefined> = {};
    for (const c of current.cities) centers[c.place] = c.center;
    // A clinic without a pin is listed when its city is on screen.
    return listings.filter((l) => (l.pin ? inBox(box, l.pin) : box.zoom >= 8 && inBox(box, centers[l.place])));
  }, [listings, place, box, current, destination]);

  // Zoomed out, a list of every clinic helps nobody: offer the cities instead.
  const overview = !destination && !place && (!box || box.zoom < 7 || matches.length > 60);
  const cities = useMemo(() => {
    const listed = (current?.cities ?? []).filter((c) => counts[c.place]);
    const onScreen = box && box.zoom >= 5 ? listed.filter((c) => inBox(box, c.center)) : [];
    return (onScreen.length ? onScreen : listed).sort((a, b) => counts[b.place] - counts[a.place]);
  }, [current, box, counts]);

  // Prices compare only within a group (one scan, Botox per unit). This is the group most clinics here price.
  const common = useMemo(() => {
    if (service === 'all') return null;
    const groups: Record<string, number[]> = {};
    for (const l of matches) {
      if (l.price?.group) (groups[l.price.group] = groups[l.price.group] ?? []).push(l.price.amount);
    }
    const best = Object.entries(groups).sort((a, b) => b[1].length - a[1].length)[0];
    if (!best) return null;
    const amounts = best[1].sort((a, b) => a - b);
    const mid = Math.floor(amounts.length / 2);
    return {
      what: best[0],
      n: amounts.length,
      low: amounts[0],
      high: amounts[amounts.length - 1],
      median: amounts.length % 2 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2,
    };
  }, [matches, service]);
  // A typical price needs at least three clinics pricing the same thing.
  const typical = common && common.n >= 3 ? common : null;

  const cards = useMemo(() => {
    const from = nearest ? you : null;
    const away = (l: Listing) => (from && l.pin ? miles(from, l.pin) : Infinity);
    // By price: the common group first, then the other groups, then clinics without a verified price.
    const rank = (l: Listing) => (!l.price ? hasPrice(l) ? 2 : 3 : l.price.group === common?.what ? 0 : 1);
    return matches.slice().sort((a, b) => (from ? away(a) - away(b) : 0)
      || (service === 'all' ? a.service.localeCompare(b.service) : 0)
      || rank(a) - rank(b)
      || (a.price?.group ?? '').localeCompare(b.price?.group ?? '')
      || (a.price?.amount ?? Infinity) - (b.price?.amount ?? Infinity)
      || Number(!a.pin) - Number(!b.pin)
      || a.name.localeCompare(b.name));
  }, [matches, nearest, you, common, service]);

  const picked = selected ? listings.find((l) => l.key === selected) : undefined;
  const visible = overview ? [] : cards.slice(0, shown);
  // A clinic picked on the map is shown even when the list would not include it.
  const list = picked && !visible.includes(picked) ? [picked, ...visible] : visible;
  const priced = matches.reduce((n, l) => n + priceCount(l)
    + (l.alternatives?.reduce((total, alt) => total + priceCount(alt), 0) ?? 0), 0);
  const placed = matches.filter((l) => l.pin).length;

  const count = (key: FinderFilter) => {
    if (destination) return key === 'all' ? international.length : null;
    const set = key === 'all' ? all : data[key];
    if (!set) return null;
    const extras = key === 'all' ? international.filter(o => !box || box.zoom < 7 || inBox(box, o.pin)).length : 0;
    return extras + set.listings.filter((l) => (place || l.pin) && (!verifiedOnly || hasPrice(l))
      && (place ? l.place === place : !box || box.zoom < 7 || inBox(box, l.pin))).length;
  };

  const onView = useCallback((next: Box, byHand: boolean) => {
    setBox(next);
    // Opening a card recenters the map. Keep the expanded list intact when
    // that happens. A manual pan starts a new search of the visible area.
    if (byHand) {
      setShown(PAGE);
      setPlace('');
      setDestination('');
    }
  }, []);

  const pickOnMap = useCallback((key: string | null) => {
    setSelected(key);
    if (key) {
      trackFinder('finder_pin_selected');
      reveal.current = true;
      setSheet((height) => (height === 'peek' ? 'half' : height));
    }
  }, []);

  // Bring the card for a clinic picked on the map to the top of the list.
  useEffect(() => {
    if (!reveal.current) return;
    reveal.current = false;
    const card = selected ? document.getElementById('find-' + selected) : null;
    if (card && panel.current) panel.current.scrollTo({ top: card.offsetTop - (header.current?.offsetHeight ?? 0) - 8 });
  }, [selected]);

  useEffect(() => {
    if (sheet === 'peek') panel.current?.scrollTo({ top: 0 });
  }, [sheet]);

  const locate = () => {
    if (!navigator.geolocation) {
      setNotice('This browser does not share a location. Pick a city instead.');
      return;
    }
    setNotice('Finding where you are…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const here: [number, number] = [coords.latitude, coords.longitude];
        setDestination('');
        setYou(here);
        setNearest(true);
        setPlace('');
        setSelected(null);
        setNotice('');
        setView({ center: here, zoom: 10.5 });
      },
      () => {
        setNearest(false);
        setNotice('We could not get your location. Pick a city instead.');
      },
      { maximumAge: 600000, timeout: 10000 },
    );
  };

  const togglePrices = () => {
    trackFinder('finder_filtered');
    setVerifiedOnly(!verifiedOnly);
    setSelected(null);
    setHovered(null);
    setShown(PAGE);
    panel.current?.scrollTo({ top: 0 });
  };

  const choose = (next: { service?: FinderFilter; place?: string }) => {
    if ((next.service && next.service !== service) || (next.place !== undefined && next.place !== place)) {
      trackFinder('finder_filtered');
    }
    if (destination && next.service && next.service !== 'all') setView({});
    if (next.place !== undefined || (next.service && next.service !== 'all')) setDestination('');
    if (next.service) setService(next.service);
    if (next.place !== undefined) {
      setPlace(next.place);
      if (!next.place) setView({});
    }
    setHovered(null);
    panel.current?.scrollTo({ top: 0 });
    setSelected(null);
    setNotice('');
    setShown(PAGE);
    if (next.place === '') setSheet('peek');
    if (next.place) setSheet((height) => (height === 'peek' ? 'half' : height));
  };

  function chooseCity(value: string) {
    if (!value.startsWith('intl:')) { choose({ place: value }); return; }
    const area = value.slice(5);
    const rows = abroad.filter(o => o.area === area);
    if (!rows.length) return;
    choose({ place: '', service: 'all' });
    setDestination(area);
    setSheet('half');
    const lat = rows.map(o => o.pin[0]), lon = rows.map(o => o.pin[1]);
    if (rows.length === 1) setView({ center: rows[0].pin, zoom: 13, jump: true });
    else setView({ bounds: [[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], jump: true });
  }

  // The closed sheet shows its title and the hand-off offer, however the title wraps.
  useEffect(() => {
    const measure = () => setPeek((header.current?.offsetHeight ?? 0) + (offer.current?.offsetHeight ?? 0));
    const observer = new ResizeObserver(measure);
    if (header.current) observer.observe(header.current);
    if (offer.current) observer.observe(offer.current);
    return () => observer.disconnect();
  }, [quote.enabled]);
  const tall = (height: Sheet) => (height === 'peek' ? peek + 'px' : OPEN[height]);

  // Dragging the top of the sheet resizes it; a tap opens or closes it.
  const settle = (next: Sheet) => {
    stage.current?.style.setProperty('--sheet', tall(next));
    setSheet(next);
  };
  const toggle = () => settle(sheet === 'peek' ? 'full' : 'peek');
  const onGripDown = (event: PointerEvent<HTMLDivElement>) => {
    if (wide || !panel.current || (event.target as Element).closest('button')) return;
    grip.current = { y: event.clientY, height: panel.current.offsetHeight, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onGripMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = grip.current;
    if (!start || !panel.current) return;
    const lift = start.y - event.clientY;
    if (Math.abs(lift) > 6) start.moved = true;
    if (!start.moved) return;
    panel.current.style.transition = 'none';
    stage.current?.style.setProperty('--sheet', Math.max(96, start.height + lift) + 'px');
  };
  const onGripUp = () => {
    const start = grip.current;
    const element = panel.current;
    grip.current = null;
    if (!start || !element) return;
    element.style.transition = '';
    if (!start.moved) return toggle();
    const share = element.offsetHeight / (stage.current?.clientHeight || 1);
    settle(share > 0.78 ? 'full' : share > 0.3 ? 'half' : 'peek');
  };

  const states = useMemo(() => {
    const groups: Record<string, City[]> = {};
    for (const c of current?.cities ?? []) {
      if (counts[c.place] || c.place === place) (groups[c.state] = groups[c.state] ?? []).push(c);
    }
    if (city && !groups[city.state]?.some((c) => c.place === city.place)) {
      (groups[city.state] = groups[city.state] ?? []).push(city);
    }
    return Object.entries(groups);
  }, [current, counts, place, city]);

  const heading = where ? `${svc.many} in ${where}` : overview ? `${svc.many} on the map` : `${svc.many} in this area`;
  const collapsed = !wide && sheet === 'peek';
  const summary = !current ? (failed ? (collapsed ? 'Clinics could not load. Open List to retry.' : 'Clinics could not load.') : 'Loading clinics…')
    : failed ? 'Some clinics could not load. Open the list to retry.'
    : destination || (nearby.length && !matches.length) ? `${plural(nearby.length, 'international clinic')} · Select a clinic for details.`
    : overview ? `${mapped.length.toLocaleString('en-US')} mapped clinics in ${new Set([...pinned.map(l => l.place), ...international.map(o => o.area)]).size} cities. Pick a city or zoom in.`
    : nearby.length ? `${plural(placed, 'US location')} · ${plural(nearby.length, 'international location')}`
    : `${plural(matches.length, 'clinic')} · ${plural(priced, 'verified price')} · ${plural(placed, 'mapped location')}${nearest && you ? ' · nearest first' : ''}`;
  // How much of the map's bottom edge the sheet covers, for centring a pin above it.
  const inset = wide ? 0 : sheet === 'peek' ? peek : Math.round((stage.current?.clientHeight ?? 700) * 0.55);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <QuoteTopic service={svc.one} where={where} />

      {/* Where, then what. One row on a wide screen; on a narrow one the city gets a row of its own. */}
      <div className="shrink-0 border-b border-gray-200 bg-white sm:flex sm:items-center lg:block xl:flex xl:px-4">
        <div className="flex min-w-0 items-center gap-2 px-3 pt-2 sm:flex-1 sm:py-2 sm:pr-0 lg:pb-0 xl:flex-none xl:px-0 xl:py-2.5">
          <label className="relative min-w-0 flex-1 sm:max-w-xs xl:flex-none">
            <span className="sr-only">City</span>
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-600 max-[374px]:hidden sm:max-[820px]:hidden" aria-hidden="true" />
            <select value={destination ? 'intl:' + destination : city ? place : ''} onChange={event => chooseCity(event.target.value)} className={`${SELECT} w-full pl-8 max-[374px]:pl-3 sm:max-[820px]:pl-3`}>
              <option value="">All cities</option>
              {service === 'all' && destinations.length > 0 && <optgroup label="International">
                {destinations.map(o => <option key={o.area} value={'intl:' + o.area}>{o.city}, {o.nation}</option>)}
              </optgroup>}
              {states.map(([state, list]) => (
                <optgroup key={state} label={state}>
                  {list.map((c) => <option key={c.place} value={c.place}>{c.name} ({counts[c.place] ?? 0})</option>)}
                </optgroup>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" aria-hidden="true" />
          </label>
          <button type="button" onClick={locate} className={chip(false) + ' max-[374px]:gap-1 max-[374px]:px-2 sm:max-[820px]:px-2'}>
            <LocateFixed className="h-4 w-4 text-blue-600" aria-hidden="true" />
            Near me
          </button>
          <Link href="/find/international" prefetch={false} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-semibold text-blue-700 hover:underline">
            <Globe2 className="hidden h-4 w-4 min-[390px]:block sm:max-[820px]:hidden" aria-hidden="true" /> Abroad
          </Link>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 sm:w-[56%] lg:w-full lg:flex-wrap xl:min-w-0 xl:flex-1 xl:px-2">
          <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-gray-200 max-xl:hidden" />
          <label className="relative min-w-0 flex-1 lg:hidden">
            <span className="sr-only">Service</span>
            <select value={service} onChange={(event) => choose({ service: event.target.value as FinderFilter })} className={`${SELECT} w-full pl-3 text-blue-700`}>
              {FILTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-600" aria-hidden="true" />
          </label>
          {FILTERS.map((s) => (
            <button key={s.key} type="button" aria-pressed={s.key === service} onClick={() => choose({ service: s.key })} className={chip(s.key === service) + ' max-lg:hidden lg:px-2.5'}>
              {s.label}
              {count(s.key) !== null && <span className={`font-medium ${s.key === service ? 'text-blue-100' : 'text-gray-500'}`}>{count(s.key)?.toLocaleString('en-US')}</span>}
            </button>
          ))}
          <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-gray-200 max-lg:hidden" />
          <button type="button" aria-pressed={verifiedOnly} onClick={togglePrices} className={chip(verifiedOnly) + ' max-lg:px-2.5'}>
            <span>Verified prices<span className="max-lg:sr-only"> only</span></span>
          </button>
          <label className="relative ml-auto shrink-0">
            <span className="sr-only">Sort</span>
            <select
              value={nearest ? 'near' : 'price'}
              onChange={(event) => {
                if (event.target.value === 'price') setNearest(false);
                else if (you) setNearest(true);
                else locate();
              }}
              className={`${SELECT} pl-3.5 max-lg:w-11 max-lg:p-0 max-lg:text-transparent`}
            >
              <option className="text-gray-900" value="price">{service === 'all' ? 'By type' : 'Price by service'}</option>
              <option className="text-gray-900" value="near">Nearest first</option>
            </select>
            <ArrowUpDown className="pointer-events-none absolute inset-0 m-auto h-4 w-4 text-gray-700 lg:hidden" aria-hidden="true" />
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500 max-lg:hidden" aria-hidden="true" />
          </label>
        </div>
      </div>

      {/* --sheet is the phone list's height; the map's credit line sits just above it. */}
      <div ref={stage} style={{ '--sheet': tall(sheet) } as CSSProperties} className="relative min-h-0 flex-1 overflow-hidden lg:flex">
        <section
          ref={panel}
          aria-label="Clinics"
          className={`z-10 flex flex-col overscroll-contain bg-white motion-reduce:transition-none max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:h-[var(--sheet)] max-lg:rounded-t-2xl max-lg:shadow-[0_-10px_30px_rgba(17,24,39,0.16)] max-lg:transition-[height] max-lg:duration-300 lg:relative lg:w-[27rem] lg:shrink-0 lg:border-r lg:border-gray-200 ${sheet === 'peek' ? 'max-lg:overflow-hidden lg:overflow-y-auto' : 'overflow-y-auto'}`}
        >
          <div
            ref={header}
            onPointerDown={onGripDown}
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            onPointerCancel={onGripUp}
            className="sticky top-0 z-10 shrink-0 bg-white px-4 pb-3 pt-2 max-lg:cursor-grab max-lg:touch-none max-lg:rounded-t-2xl lg:pt-5"
          >
            <span aria-hidden="true" className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-gray-300 lg:hidden" />
            <h1 className="pr-20 text-base font-bold tracking-tight text-gray-900 lg:pr-0 lg:text-xl">{heading}</h1>
            <p className="mt-0.5 text-[13px] text-gray-600" role="status">{collapsed && notice ? notice : summary}</p>
            <button
              type="button"
              aria-controls="finder-results"
              aria-expanded={sheet !== 'peek'}
              aria-label={sheet === 'peek' ? 'Show the list' : 'Show the map'}
              onClick={toggle}
              className="absolute right-3 top-1 inline-flex min-h-11 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-3 text-sm font-semibold text-blue-800 focus-visible:ring-2 focus-visible:ring-blue-400 lg:hidden"
            >
              {sheet === 'peek' ? <><ListIcon aria-hidden="true" className="h-4 w-4" /> List</> : <><MapIcon aria-hidden="true" className="h-4 w-4" /> Map</>}
            </button>
          </div>

          {quote.enabled && (
            <div ref={offer} className={`shrink-0 bg-white px-3 pb-3 lg:sticky lg:bottom-0 lg:order-last lg:mt-auto lg:border-t lg:border-gray-200 lg:px-4 lg:pt-3 ${sheet === 'peek' ? '[@media(max-height:660px)_and_(max-width:1023px)]:hidden' : 'order-last'}`}>
              <div className="flex items-center gap-3 rounded-2xl bg-gray-900 p-3 lg:pl-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">Rather hand it off?</p>
                  <p className="text-xs text-gray-300">
                    <span className="sm:hidden">We email you options.</span>
                    <span className="max-sm:hidden">Tell us what you need and where. We reply by email with options.</span>
                  </p>
                </div>
                <RequestQuoteButton placement="find_handoff" service={svc.one} where={where} className="shrink-0 px-3.5 py-2 text-sm font-semibold" />
              </div>
            </div>
          )}

          <div id="finder-results" className={`shrink-0 grow px-3 pb-4 lg:px-4 ${sheet === 'peek' ? 'max-lg:hidden' : ''}`}>
            {notice && <p role="status" className="mb-3 rounded-lg bg-blue-50 px-3 py-2 text-[13px] text-blue-900">{notice}</p>}

            {failed && (
              <div className="rounded-xl border border-gray-200 p-4 text-sm text-gray-700">
                <p>{current ? 'Some clinic types are missing from these results.' : 'The clinic list did not load.'}</p>
                <button type="button" onClick={retry} className="mt-2 font-semibold text-blue-700 hover:underline">Try again</button>
              </div>
            )}
            {!current && !failed && (
              <div aria-hidden="true" className="space-y-2.5">
                {[0, 1, 2].map((row) => <div key={row} className="h-24 animate-pulse rounded-xl bg-gray-100" />)}
              </div>
            )}

            {current && !overview && typical && (
              <div className="mb-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Published prices for {typical.what}</p>
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                  <span className="text-2xl font-bold tracking-tight text-gray-900">{money(typical.median)}</span>
                  <span className="text-[13px] text-gray-600">median of {typical.n} verified prices · {money(typical.low)} to {money(typical.high)}</span>
                </p>
                <p className="mt-1 text-xs text-gray-600">{service === 'dexa' ? 'Ask if the scan price covers the report and review.' : 'Check what each price includes and ask about extra fees.'}</p>
              </div>
            )}

            {nearby.length > 0 && (
              <ul className="mb-3 space-y-2.5">
                {nearby.map(o => <li key={o.key} id={'find-' + o.key}
                  className={'rounded-2xl border p-4 ' + (selected === o.key ? 'border-blue-600 bg-blue-50' : 'border-gray-200')}>
                  <div className="text-xs font-semibold text-teal-800">{o.city}, {o.nation}{o.registered && ' · Registry matched'}</div>
                  <button className="min-h-11 text-left text-base font-bold text-gray-900" onClick={() => pickOnMap(o.key)}>{o.name}</button>
                  <p className="text-sm text-gray-600">{o.address}</p>
                  <p className="mt-2 text-sm font-medium text-gray-800">{o.services}</p>
                  <Link prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-blue-700 hover:underline"
                    href={`/find/international?city=${o.area}&site=${o.key.slice(5)}`}>
                    {o.priced ? 'View services, fees and sources' : 'View services and sources'} →
                  </Link>
                </li>)}
              </ul>
            )}

            {list.length > 0 && (
              <ul className="space-y-2.5">
                {list.map((l) => (
                  <Card
                    key={l.key}
                    listing={l}
                    mixed={service === 'all'}
                    active={l.key === selected}
                    away={you && l.pin ? miles(you, l.pin) : undefined}
                    onPick={(key) => {
                      if (key) trackFinder('finder_list_selected');
                      setSelected(key);
                    }}
                    onHover={setHovered}
                  />
                ))}
              </ul>
            )}

            {current && overview && (!nearby.length || matches.length > 0) && (
              <ul className={`grid grid-cols-2 gap-2 ${list.length ? 'mt-4' : ''}`}>
                {cities.map((c) => (
                  <li key={c.place}>
                    <button
                      type="button"
                      onClick={() => choose({ place: c.place })}
                      className="flex w-full items-baseline justify-between gap-2 rounded-xl border border-gray-200 px-3 py-2.5 text-left hover:border-blue-300 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-gray-900">{c.name}</span>
                        <span className="block truncate text-xs text-gray-500">{c.state}</span>
                      </span>
                      <span className="text-sm font-semibold text-blue-700">{counts[c.place]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {current && (!overview || !cities.length) && list.length === 0 && !nearby.length && (
              <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-600">
                No {svc.many.toLowerCase().replace('dexa', 'DEXA')} listed here{verifiedOnly ? ' with a verified price' : ''}. Zoom out or pick another city.
                {service !== 'all' && <button type="button" onClick={() => choose({ service: 'all' })} className="mx-auto mt-2 block min-h-11 font-semibold text-blue-700 underline">Show all types</button>}
                {verifiedOnly && <button type="button" onClick={togglePrices} className="mx-auto mt-2 block min-h-11 font-semibold text-blue-700 underline">Include unverified prices</button>}
              </p>
            )}

            {current && !overview && cards.length > shown && (
              <button
                type="button"
                onClick={() => setShown(shown + PAGE)}
                className="mt-3 w-full rounded-xl border border-gray-300 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Show {Math.min(PAGE, cards.length - shown)} more
              </button>
            )}

            {city?.page && svc.directory && (
              <p className="mt-4 text-[13px]">
                <Link href={`${svc.directory}/${city.place}`} className="font-semibold text-blue-700 hover:underline">
                  Read the full {city.name} guide: every clinic, what it offers and how prices compare
                </Link>
              </p>
            )}
            {current && (
              <p className="mt-3 text-[13px]">
                <a href="#verified" className="font-semibold text-blue-700 hover:underline">What &ldquo;verified&rdquo; means</a>
              </p>
            )}
          </div>
        </section>

        <div className="absolute inset-0 lg:relative lg:inset-auto lg:min-w-0 lg:flex-1 max-lg:[&_.maplibregl-ctrl-bottom-right]:bottom-[calc(var(--sheet)+0.25rem)] max-lg:[&_.maplibregl-ctrl-top-right]:hidden">
          <ClinicMap mixed={service === 'all'} listings={mapped} selected={selected} hovered={hovered} you={you} view={view} inset={inset} onSelect={pickOnMap} onView={onView} />
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white/95 px-2.5 py-1.5 text-xs text-gray-700 shadow">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-3 w-5 rounded-full border border-gray-400 bg-white" />
              {service === 'all' ? 'Has verified pricing' : 'Price verified'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-3 w-5 rounded-full border border-dashed border-gray-500 bg-white" />
              {service === 'all' ? 'Ask for price' : 'Price not verified'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
