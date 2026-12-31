'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronRight, Globe2, List, Map as MapIcon, MapPin } from 'lucide-react';
import { matching, searchOffices, normalize, treatments, type Area, type Office, type Point, type PublicRecord } from '@/lib/find/international';
import type { MapView, PlaceMarker } from './ClinicMap';
import RequestQuoteButton from '@/components/quote/RequestQuoteButton';
import { QuoteTopic } from '@/components/quote/QuoteProvider';

const MapCanvas = dynamic(() => import('./ClinicMap'), { ssr: false });
const num = (n: number) => n.toLocaleString('en-US');
const control = 'h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-800 focus-visible:outline-blue-600';
const action = 'inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-blue-700 underline-offset-4 hover:underline';
const small = 'text-xs leading-5 text-slate-600';

// A blocked graphics context must not take the list, filters or sources with it.
class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p className="p-6 text-sm text-slate-700">Map unavailable. You can still browse the full list below or beside the map.</p>
      : this.props.children;
  }
}

function Source({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className={action}>{children}<span aria-hidden>↗</span></a>;
}

function LocationSource({ office: o }: { office: Office }) {
  if (!o.pinSource) return null;
  if (o.seoulCode) return <>
    <Source href={o.pinSource}>Seoul hospital and clinic locations · {o.seoulCode}</Source>
    <span className="block">Seoul Metropolitan Government · 8 Dec 2026</span>
  </>;
  if (o.catalanCode) return <>
    <Source href={o.pinSource}>Catalonia dental register · {o.catalanCode}</Source>
    <span className="block">Generalitat de Catalunya. Departament de Salut · 30 Dec 2026</span>
  </>;
  const license = <Source href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Source>;
  if (o.entrance) return <>
    <Source href={o.pinSource}>UAECD · Placa Domiciliaria, Bogotá D.C.</Source>
    <span className="block">29 Nov 2026 · Converted to WGS84 · {license}</span>
  </>;
  if (o.pinSource.startsWith('https://acikveri.kadikoy.bel.tr/')) return <>
    <Source href={o.pinSource}>Kadıköy Belediyesi · Sağlık İşleri Müdürlüğü</Source>
    <span className="block" lang="tr">Kadıköy İlçesi Sağlık Kurum ve Kuruluşlarına İlişkin Bilgiler</span>
    <span className="block">11 Apr 2025 · {license}</span>
  </>;
  return <Source href={o.pinSource}>Location source</Source>;
}

function frame(points: Point[], city?: Area): MapView {
  if (!points.length) return { center: city?.center || [20, 5], zoom: city ? 10 : 0, jump: true };
  if (points.length === 1) return { center: points[0], zoom: city ? 13 : 7, jump: true };
  const lat = points.map(p => p[0]), lng = points.map(p => p[1]);
  return { bounds: [[Math.min(...lng), Math.min(...lat)], [Math.max(...lng), Math.max(...lat)]], jump: true };
}

interface Scope { country: string; city: string; registry: boolean; service: string; priced: boolean }
const initial: Scope = { country: '', city: '', registry: false, service: '', priced: false };

function readScope(areas: Area[], offices: Office[]): Scope {
  const q = new URLSearchParams(window.location.search);
  const registry = q.get('source') === 'registry';
  const allowed = areas.filter(a => registry ? a.registry : offices.some(o => o.area === a.key));
  const area = allowed.find(a => a.key === q.get('city'));
  const country = area?.country || allowed.find(a => a.country === q.get('country'))?.country || '';
  const service = window.history.state?.scoutService || '';
  return { country, city: area?.key || '', registry,
    service: !registry && Object.hasOwn(treatments, service) ? service : '', priced: !registry && q.get('prices') === '1' };
}

function RecordList({ place, choose, selected, select, rows, limit, more, links, query }: {
  links: Map<string, string>; query: string;
  place: Area; choose: (value: string) => void; selected: string; select: (key: string) => void;
  rows: PublicRecord[]; limit: number; more: () => void;
}) {
  const reg = place.registry!;
  return <>
    <div className="mb-3 rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-700">
      <strong>{reg.region}</strong> · {reg.name} · {reg.date}
      <p className="mt-1">A listing documents a registry entry. Confirm current status, services and fees directly.</p>
      <div className="flex flex-wrap gap-x-4"><Source href={reg.source}>Registry source</Source>
        {place.key === 'bogota' && <Source href="https://datosabiertos.bogota.gov.co/dataset/instituciones-prestadoras-de-salud-bogota">City coordinates</Source>}
        <Link className={action} href={`/destinations/${place.country}/directory/${place.region}`}>Regional directory</Link>
      </div>
    </div>
    <label className="mb-3 block"><span className="sr-only">Search registry</span>
      <input type="search" value={query} key={place.key} onChange={e => choose(e.target.value)} className={control} placeholder="Name, district or facility type" />
    </label>
    {rows.slice(0, limit).map((r, i) => (
      <article id={'row-' + r.id} key={r.id} className={card(selected === r.id)}>
        <div className="flex gap-2">
          {r.pin && <span className="font-bold text-blue-700">{i + 1}</span>}
          <h3 className="text-base font-semibold text-slate-900">{r.name}</h3>
        </div>
        <p className="mt-1 text-sm">{r.type} · {r.district}</p>
        {r.address && <p className={small}>{r.address}</p>}
        <p className={small}>Registry ID {r.id}</p>
        {links.has(r.id) && <div><Link className={action} prefetch={false}
          href={`/find/international?city=${place.key}&site=${links.get(r.id)}`}>View clinic services and sources →</Link></div>}
        {r.pin && <button className={action} onClick={() => select(r.id)}>Locate registry entry <MapPin className="h-4 w-4" /></button>}
      </article>
    ))}
    {!rows.length && <p className="p-4 text-sm">No matching records. Try a shorter name or a district.</p>}
    {rows.length > limit && <button className={control} onClick={more}>Show more records</button>}
  </>;
}

const card = (on: boolean) => 'mb-3 rounded-2xl border p-4 [overflow-wrap:anywhere] ' +
  (on ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-500' : 'border-slate-200 bg-white');

export default function InternationalFinder({ areas, offices }: { areas: Area[]; offices: Office[] }) {
  const [scope, setScope] = useState(initial);
  const [selected, setSelected] = useState('');
  const [listOnly, setListOnly] = useState(false);
  const [packet, setPacket] = useState<{ city: string; rows?: PublicRecord[] }>();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(30);
  const list = useRef<HTMLDivElement>(null);
  const { country, city, registry, service, priced } = scope;
  const place = areas.find(a => a.key === city);
  const countryAreas = areas.filter(a => a.country === country);
  const nation = countryAreas[0]?.nation;
  const mode = areas.filter(a => registry ? a.registry : offices.some(o => o.area === a.key));
  const choices = mode.filter(a => !country || a.country === country);
  const countries = mode.filter((a, i) => mode.findIndex(b => b.country === a.country) === i);
  const filtered = useMemo(() => searchOffices(matching(offices, country, city, service, priced, areas), areas, registry ? '' : query),
    [offices, country, city, service, priced, areas, registry, query]);
  const groups = useMemo(() => areas.filter(a => !country || a.country === country).map(a => ({
    area: a, count: registry ? a.registry?.count || 0 : filtered.filter(o => o.area === a.key).length,
  })).filter(g => g.count), [areas, country, filtered, registry]);
  const links = useMemo(() => new Map(offices.flatMap(o =>
    o.area === city && o.registryId ? [[o.registryId, o.id] as const] : [])), [offices, city]);
  const records = useMemo(() => {
    if (!registry || packet?.city !== city) return [];
    const needle = normalize(query);
    return (packet.rows || []).filter(r => !needle || normalize([r.name, r.type, r.district, r.address, r.id].join(' ')).includes(needle));
  }, [packet, city, query, registry]);

  function reset() {
    setSelected(''); setQuery(''); setLimit(30);
    list.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)');
    const showMap = () => { if (wide.matches) setListOnly(false); };
    wide.addEventListener('change', showMap);
    return () => wide.removeEventListener('change', showMap);
  }, []);

  useEffect(() => {
    const restore = () => {
      const next = readScope(areas, offices);
      setScope(next);
      reset();
      const id = new URLSearchParams(window.location.search).get('site');
      if (!next.city || !id) return;
      if (next.registry) {
        if (offices.some(o => o.registryId === id && o.area === next.city)) setQuery(id);
        return;
      }
      const match = matching(offices, next.country, next.city, next.service, next.priced, areas).find(o => o.id === id);
      if (!match) return;
      setSelected(match.id);
      requestAnimationFrame(() => {
        const row = document.getElementById('row-' + match.id), panel = list.current;
        if (row && panel) panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - 10;
      });
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [areas, offices]);

  function change(next: Scope) {
    const params = new URLSearchParams();
    if (next.registry) params.set('source', 'registry');
    if (next.country) params.set('country', next.country);
    if (next.city) params.set('city', next.city);
    // Keep the treatment filter out of URLs, referrers and page analytics.
    const state = { scoutService: next.service };
    if (next.priced) params.set('prices', '1');
    window.history.pushState(state, '', '/find/international' + (params.size ? '?' + params : ''));
    setScope(next); reset();
  }
  function openCity(a: Area, keepSearch = false) {
    change({ ...scope, country: a.country, city: a.key });
    // A city result can contain a matching clinic without a precise pin.
    // Keep that search visible locally, without writing it to history or URLs.
    if (keepSearch && !registry) setQuery(query);
  }
  function switchSource() {
    const next = areas.filter(a => !registry ? a.registry : offices.some(o => o.area === a.key));
    change({ ...initial, registry: !registry, city: next.some(a => a.key === city) ? city : '',
      country: next.some(a => a.country === country) ? country : '' });
  }

  useEffect(() => {
    if (!registry || !place?.registry) return;
    const controller = new AbortController();
    const expected = place.registry.count;
    setPacket(undefined);
    fetch('/find/international/records/' + place.key, { signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(rows => {
        if (!Array.isArray(rows) || rows.length !== expected) throw Error();
        if (!controller.signal.aborted) setPacket({ city: place.key, rows });
      }).catch(() => { if (!controller.signal.aborted) setPacket({ city: place.key }); });
    return () => controller.abort();
  }, [registry, place]);

  // At every zoom the Clinics layer clusters actual sites. Registry area buttons
  // navigate dated lists and must never be interpreted as individual clinic pins.
  const markers = useMemo<PlaceMarker[]>(() => {
    if (!place && registry) return groups.map(({ area: a, count }) => ({
      key: a.key, name: a.city, pin: a.center, marker: a.city + ' · ' + num(count),
      style: 'city', description: `Open ${a.city}, ${a.nation}, ${count} ${registry ? 'records' : 'clinics'}`,
    }));
    if (!place) return filtered.flatMap(o => o.pin ? [{
      key: o.id, name: o.name, pin: o.pin, marker: o.services.some(s => s.price) ? 'Fees' : 'Clinic',
      description: 'Open ' + o.name + ', ' + o.address + (o.entrance ? ', building entrance' : ''), style: 'office' as const,
    }] : []);
    const rows = registry ? records : filtered;
    return rows.flatMap((r, i) => r.pin ? [{
      key: r.id, name: r.name, pin: r.pin, marker: '#' + (i + 1),
      description: `${i + 1}. ${r.name}` + ('entrance' in r && r.entrance ? ', building entrance' : ''), style: registry ? 'registry' as const : 'office' as const,
    }] : []);
  }, [groups, place, filtered, records, registry]);
  const view = useMemo(() => frame(markers.map(r => r.pin), place), [markers, place]);
  const total = !place ? groups.reduce((n, g) => n + g.count, 0) : registry ? records.length : filtered.length;
  const busy = registry && place && packet?.city !== city;
  const failed = registry && place && !busy && !packet?.rows;

  function select(id: string | null) {
    if (!id) { setSelected(''); return; }
    if (!place) {
      if (registry) {
        const area = areas.find(a => a.key === id);
        if (area) openCity(area);
        return;
      }
      const office = filtered.find(o => o.id === id);
      const area = areas.find(a => a.key === office?.area);
      if (!area || !office) return;
      openCity(area);
    }
    const index = records.findIndex(r => r.id === id);
    if (index >= limit) setLimit(index + 30);
    setSelected(id); setListOnly(false);
    requestAnimationFrame(() => {
      const row = document.getElementById('row-' + id), panel = list.current;
      if (row && panel) panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - 10;
    });
  }

  const where = place ? place.city + ', ' + place.nation : nation;
  const chosen = treatments[service as keyof typeof treatments];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <QuoteTopic where={where} service={chosen} />
      <div className="border-b border-slate-200 px-3 py-2 sm:px-5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 text-base font-bold tracking-tight text-slate-900 sm:text-xl">
            <Globe2 className="h-5 w-5 text-blue-700" />International clinics
          </h1>
          <Link className="py-2 text-sm font-semibold text-blue-700" href="/find">US map</Link>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <select aria-label="Country" className={control + ' sm:max-w-[190px]'} value={country} onChange={e => {
            const key = e.target.value;
            const cities = mode.filter(a => a.country === key);
            change({ ...scope, country: key, city: cities.length === 1 ? cities[0].key : '' });
          }}>
            <option value="">All countries</option>
            {countries.map(a => <option key={a.country} value={a.country}>{a.nation}</option>)}
          </select>
          {/* Keep long native option labels inside the city control on mobile WebKit. */}
          <select aria-label="City or region" className={control + ' [contain:paint] sm:max-w-[190px]'} value={city} onChange={e => {
            const a = choices.find(c => c.key === e.target.value);
            if (a) openCity(a); else change({ ...scope, city: '' });
          }}>
            <option value="">All areas</option>
            {choices.map(a => <option value={a.key} key={a.key}>{a.city}</option>)}
          </select>
          {!registry && <select aria-label="Service" className={control + ' sm:max-w-[200px]'} value={service}
            onChange={e => change({ ...scope, service: e.target.value })}>
            <option value="">All services</option>
            {Object.entries(treatments).filter(([k]) => offices.some(o => o.services.some(s => s.key === k))).map(([key, label]) =>
              <option key={key} value={key}>{label}</option>)}
          </select>}
          {!registry && <button aria-pressed={priced} onClick={() => change({ ...scope, priced: !priced })}
            className={control + ' sm:w-auto ' + (priced ? '!border-blue-700 !bg-blue-700 !text-white' : '')}>Published fees</button>}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row-reverse">
        <div className={'relative min-h-0 bg-slate-100 lg:flex-1 max-lg:[&_.maplibregl-ctrl-top-right]:hidden ' + (listOnly ? 'hidden lg:block' : 'h-[36%] min-h-[140px] lg:h-auto')}>
          <MapBoundary>
            {!listOnly && <MapCanvas world mixed={false} listings={markers} unit={!registry ? 'clinics' : place ? 'records' : 'areas'}
              view={view} selected={selected || null} hovered={null} inset={0} you={null} onSelect={select} onView={() => {}} />}
          </MapBoundary>
        </div>
        <section className="flex min-h-0 flex-1 flex-col border-slate-200 bg-white lg:w-[26rem] lg:flex-none lg:border-r xl:w-[29rem]">
          <div className="border-y border-slate-200 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
                {['Clinics', 'Registries'].map((tab, i) => <button key={tab} onClick={() => { if (Boolean(i) !== registry) switchSource(); }}
                  className={'min-h-10 rounded-lg px-3 ' + (registry === Boolean(i) ? 'bg-white text-blue-800 shadow-sm' : 'text-slate-600')}
                  aria-pressed={registry === Boolean(i)}>{tab}</button>)}
              </div>
              <button className={action+' lg:hidden'} onClick={() => setListOnly(!listOnly)}>
                {listOnly ? <><MapIcon size={16} />Map</> : <><List size={16} />List</>}
              </button>
            </div>
            <p role="status" className="mt-1 text-[13px] font-medium text-slate-700">
              {busy ? 'Loading records…' : failed ? 'Registry unavailable' : <>
                {num(total)} {registry ? 'records' : total === 1 ? 'clinic' : 'clinics'} · {place
                  ? markers.length ? num(markers.length) + ' on map' : 'List only'
                  : registry
                    ? num(groups.reduce((n, g) => n + (g.area.registry?.mapped || 0), 0)) + ' with pins · ' + groups.length + ' areas'
                    : num(markers.length) + ' on map · ' + groups.length + ' cities'}
              </>}
            </p>
          </div>
          <div ref={list} className="min-h-0 flex-1 overflow-auto overscroll-contain px-3 py-3">
            {!registry && <label className="mb-3 block">
              <span className="sr-only">Search clinics</span>
              <input type="search" value={query} onChange={e => { setQuery(e.target.value); setSelected(''); }}
                placeholder="Clinic, city, address or treatment" className={control} />
            </label>}
            {!place && <>
              <p className={small + ' mb-3'}>{registry
                ? 'Choose an area to see public records and mapped sites. Registry entries can overlap clinic profiles. Confirm services with the provider.'
                : !markers.length && total ? 'These clinics have a confirmed address. Choose a city to see their details while we check exact map locations.'
                : 'Circles count mapped clinics. Choose a city to see all offices, including those with an address only.'}</p>
              {groups.map(({ area: a, count }) => <button key={a.key} onClick={() => openCity(a, true)}
                className="mb-2 flex min-h-16 w-full items-center gap-3 rounded-2xl border border-slate-200 px-4 py-3 text-left hover:border-blue-500">
                <span className="min-w-0 flex-1"><strong className="block text-slate-900">{a.city}</strong>
                  <span className={small}>{a.nation}{registry && a.registry?.region !== a.city ? ' · ' + a.registry?.region : ''}
                    {registry && a.registry?.mapped ? ' · ' + num(a.registry.mapped) + ' with pins' : ''}</span></span>
                <span className="text-sm font-semibold text-blue-800">{num(count)} {registry ? 'records' : count === 1 ? 'clinic' : 'clinics'}</span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </button>)}
            </>}
            {place && <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4">
              <h2 className="text-lg font-bold text-slate-900">{place.city}, {place.nation}</h2>
              <Link className={action} href={'/destinations/' + place.country}>Travel guide <ArrowRight size={14} /></Link>
            </div>}
            {place && registry && !busy && (failed
              ? <Link className={action} href={`/destinations/${place.country}/directory/${place.region}`}>Open the regional directory</Link>
              : <RecordList links={links} query={query} place={place} rows={records} selected={selected} select={select} limit={limit}
                  choose={q => { setSelected(''); setLimit(30); setQuery(q); }} more={() => setLimit(limit + 30)} />)}
            {place && !registry && <>
              <p className={small + ' mb-3'}>Sources confirm website details only. Ask the clinic about current fees, availability and qualifications.</p>
              {filtered.map((o, i) => <article key={o.id} id={'row-' + o.id} className={card(o.id === selected)}>
                <h3 className="flex gap-2 font-bold text-slate-900">
                  {o.pin && <span className="inline-flex h-7 min-w-7 justify-center rounded-full bg-teal-800 px-1 text-sm leading-7 text-white">{i+1}</span>}
                  {o.name}
                </h3>
                <p className="mt-2 text-sm text-slate-700">{o.address}</p>
                {o.entrance && <p className={small + ' mt-1'}>The pin marks the building entrance. Check the suite with the clinic.</p>}
                {o.locatorName && <p className={small + ' mt-1'}>In the clinic directory, look for <strong>{o.locatorName}</strong>.</p>}
                {o.registryId && place.registry && <Link className={action} prefetch={false}
                  href={`/find/international?source=registry&city=${place.key}&site=${encodeURIComponent(o.registryId)}`}>
                  Registry match · {o.registryId} →
                </Link>}
                <div className="flex flex-wrap gap-x-3">
                  <Source href={o.website}>{o.locatorName ? 'Clinic directory' : 'Clinic website'}</Source>
                  {o.pin ? <button onClick={() => select(o.id)} className={action}>Show {o.campus ? 'campus' : 'on map'} <MapPin size={15}/></button>
                    : <span className={small + ' py-3'}>Address only</span>}
                </div>
                {o.practice && <p className={small}>
                  {o.practice.role === 'owner-operator' ? 'The clinic names a practicing owner.' : 'The clinic names its clinical lead.'}{' '}
                  <Source href={o.practice.source}>View clinic profile</Source>
                </p>}
                {o.services.filter(s => (!service || s.key === service) && (!priced || s.price)).map(s =>
                  <div key={s.key + s.label} className="border-t border-slate-200 pt-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{treatments[s.key]}</p>
                    <Source href={s.url}>{s.label}</Source>
                    {s.price && s.priceUrl ? <div className="mb-2 rounded-xl bg-teal-50 px-3 pb-3">
                      <Source href={s.priceUrl}>{s.price}</Source>
                      <p className={small}>{s.note}</p>
                    </div> : <p className={small + ' pb-2'}>Confirm fees with the clinic.</p>}
                  </div>)}
                <p className={small}>Website reviewed {o.checked}{o.pinSource && <> · <LocationSource office={o} /></>}</p>
              </article>)}
              {filtered.length > 0 && <RequestQuoteButton placement="international_map" where={where} service={chosen}
                className="mb-3 min-h-11 w-full px-3 py-2 text-sm font-semibold">Request a quote in {place.city}</RequestQuoteButton>}
            </>}
            {!total && !registry && <div className="rounded-xl bg-slate-50 p-4 text-sm">
              No clinics match your search and filters. <button className={action} onClick={() => change({ ...scope, priced: false, service: '' })}>Reset filters</button>
            </div>}
            <p className={small + ' py-3'}>Area centers from <Source href="https://www.geonames.org/">GeoNames</Source> · <Source href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Source></p>
          </div>
        </section>
      </div>
    </div>
  );
}
