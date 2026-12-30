'use client';

import { useEffect, useRef } from 'react';
import { Map as MapLibre, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import Supercluster from 'supercluster';
import { trackFinder } from '@/lib/posthog-analytics';
import { hasPrice, priceCount, type FinderListing, type ServiceKey } from '@/lib/find/types';

// The map draws its tiles in a web worker. The site serves the library's worker file itself
// (src/app/find/worker): the library's own default address does not survive bundling.
setWorkerUrl('/find/worker');

// OpenFreeMap serves OpenStreetMap data with no key and no per-view fee.
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const USA: [[number, number], [number, number]] = [[-125, 24.5], [-66.5, 49.5]];
const MAX_ZOOM = 17;
const SITE_ZOOM = 19;
// Twice the library's flying speed: coast to coast in under two seconds.
const SPEED = 2.4;

export interface Box { west: number; south: number; east: number; north: number; zoom: number }
/** Where to point the camera. A new object moves it; `jump` skips the flight there. */
export interface MapView { bounds?: [[number, number], [number, number]]; center?: [number, number]; zoom?: number; jump?: boolean }

const PIN = 'flex h-9 lg:h-7 cursor-pointer items-center whitespace-nowrap rounded-full border px-2.5 text-[13px] font-bold tracking-tight shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 ';
const LOOKS = {
  city: 'border-white bg-blue-800 text-white hover:bg-blue-600',
  registry: 'border-slate-600 bg-white text-slate-800 hover:bg-gray-100',
  office: 'border-white bg-teal-800 text-white hover:bg-teal-600',
  verified: 'border-gray-300 bg-white text-gray-900 hover:border-gray-900',
  quote: 'border-dashed border-gray-500 bg-white text-gray-600 hover:border-gray-900 hover:text-gray-900',
  hovered: 'border-gray-900 bg-gray-900 text-white',
  selected: 'border-blue-600 bg-blue-600 text-white ring-4 ring-blue-600/25',
};
const CLUSTER = 'flex h-11 min-w-[2.75rem] lg:h-9 lg:min-w-[2.25rem] cursor-pointer items-center justify-center rounded-full border-2 border-white bg-blue-600 px-2 text-sm font-bold text-white shadow-md hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400';
const YOU = 'h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow ring-8 ring-blue-600/20';

const category: Record<ServiceKey, string> = {
  dexa: 'DEXA', hormone: 'Hormone', 'weight-loss': 'Weight loss', 'med-spa': 'Med spa',
};

function markerText(listing: FinderListing, mixed: boolean) {
  if (!mixed) return listing.price?.short ?? (hasPrice(listing)
    ? priceCount(listing) === 1 ? '1 fee' : priceCount(listing) + ' fees'
    : 'Quote');
  return listing.alternatives?.length ? `${listing.alternatives.length + 1} types` : category[listing.service];
}

export interface PlaceMarker {
  key: string;
  name: string;
  pin: [number, number];
  marker: string;
  description: string;
  style: 'city' | 'office' | 'registry' | 'verified' | 'quote';
}
type Location = FinderListing | PlaceMarker;

function label(l: Location, mixed: boolean): [string, string] {
  if ('marker' in l) return [l.description, l.marker];
  return [`${l.name}, ${category[l.service]}: ${l.price?.short ?? (hasPrice(l) ? 'verified fees' : 'no verified price')}`, markerText(l, mixed)];
}

interface Props {
  world?: boolean;
  unit?: 'areas' | 'records' | 'clinics';
  mixed: boolean;
  listings: Location[];               // the ones with a pin
  selected: string | null;
  hovered: string | null;
  you: [number, number] | null;
  view: MapView;
  inset: number;                     // pixels of the map's bottom edge that the list covers
  onSelect: (key: string | null) => void;
  onView: (box: Box, byHand: boolean) => void;
}

export default function ClinicMap({ world = false, unit = 'clinics', mixed, listings, selected, hovered, you, view, inset, onSelect, onView }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const clusters = useRef<Supercluster<{ key: string }> | null>(null);
  const byKey = useRef<Record<string, Location>>({});
  const markers = useRef<Record<string, Marker>>({});
  const draw = useRef(() => {});
  // The map's handlers are attached once; they read the latest props from here.
  const props = useRef({ unit, mixed, selected, hovered, inset, onSelect, onView });
  props.current = { unit, mixed, selected, hovered, inset, onSelect, onView };

  useEffect(() => {
    const instance = new MapLibre({
      container: container.current!,
      style: STYLE,
      bounds: world ? [[-118, -25], [130, 49]] : USA,
      renderWorldCopies: !world,
      fitBoundsOptions: { padding: 24 },
      minZoom: world ? -1 : 0.75,
      maxZoom: world ? SITE_ZOOM : MAX_ZOOM,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
    });
    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.current = instance;

    const button = (className: string, label: string, text: string, onClick: (event: MouseEvent) => void) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = className;
      element.textContent = text;
      // A press on a pin is not a press on the map behind it.
      element.addEventListener('click', (event) => { event.stopPropagation(); onClick(event); });
      return { element, label };
    };

    draw.current = () => {
      const index = clusters.current;
      if (!index) return;
      const bounds = instance.getBounds();
      const live: Record<string, true> = {};
      for (const feature of index.getClusters([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()], Math.floor(instance.getZoom()))) {
        const [lng, lat] = feature.geometry.coordinates;
        const group = 'cluster_id' in feature.properties ? feature.properties : null;
        const listing = group ? null : byKey.current[feature.properties.key];
        const id = group ? 'c' + group.cluster_id : feature.properties.key;
        // At street level a counted marker can represent independent suites.
        // Keep the real coordinates and let each tap open the next clinic.
        const zoom = group ? index.getClusterExpansionZoom(group.cluster_id) : 0;
        const closeKeys = group && props.current.unit === 'clinics' && zoom > (world ? SITE_ZOOM : MAX_ZOOM)
          ? index.getLeaves(group.cluster_id, group.point_count).map(l => l.properties.key)
          : null;
        // The main finder mixes domestic listings and international offices.
        // Only international offices use this interaction on either map.
        const shared = closeKeys && (world || closeKeys.every(key => key.startsWith('intl-'))) ? closeKeys : null;
        live[id] = true;
        if (!markers.current[id]) {
          const made = group
            ? button(CLUSTER, `${group.point_count} ${props.current.unit} here. Zoom in.`, String(group.point_count), (event) => {
              if (shared) {
                const current = shared.indexOf(props.current.selected ?? '');
                props.current.onSelect(shared[(current + 1) % shared.length]);
              } else if (zoom > (world ? SITE_ZOOM : MAX_ZOOM)) props.current.onSelect(index.getLeaves(group.cluster_id, 1)[0].properties.key);
              else instance.flyTo({ center: [lng, lat], zoom, speed: SPEED }, { originalEvent: event });
            })
            : button(PIN, ...label(listing!, props.current.mixed), () => props.current.onSelect(id));
          markers.current[id] = new Marker({ element: made.element }).setLngLat([lng, lat]).addTo(instance);
          // After addTo, which gives every marker the same generic label.
          made.element.setAttribute('aria-label', made.label);
        }
        if (shared) {
          const element = markers.current[id].getElement();
          const current = shared.indexOf(props.current.selected ?? '');
          const next = byKey.current[shared[(current + 1) % shared.length]];
          element.textContent = current < 0 ? String(shared.length) : (current + 1) + '/' + shared.length + ' ›';
          element.setAttribute('aria-label', shared.length + ' clinics here. Open ' + next.name + '. Tap again for the next clinic.');
          element.title = 'Open ' + next.name;
          element.dataset.shared = 'clinics';
        }
        if (listing) {
          const element = markers.current[id].getElement();
          const look = id === props.current.selected ? 'selected' : id === props.current.hovered ? 'hovered' :
            'marker' in listing ? listing.style : hasPrice(listing) ? 'verified' : 'quote';
          const was = element.dataset.look as keyof typeof LOOKS | undefined;
          if (was !== look) {
            // classList, not className: the map library keeps its own classes on the marker.
            if (was) element.classList.remove(...LOOKS[was].split(' '));
            element.classList.add(...LOOKS[look].split(' '));
            element.dataset.look = look;
            element.style.zIndex = look === 'selected' ? '3' : look === 'hovered' ? '2' : '';
          }
        }
      }
      for (const id of Object.keys(markers.current)) {
        if (!live[id]) {
          markers.current[id].remove();
          delete markers.current[id];
        }
      }
    };

    let frame = 0;
    const report = (event?: { originalEvent?: unknown }) => {
      const bounds = instance.getBounds();
      props.current.onView(
        { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth(), zoom: instance.getZoom() },
        Boolean(event?.originalEvent),
      );
    };
    instance.on('move', () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw.current(); });
    });
    instance.on('moveend', report);
    instance.once('load', () => {
      if (map.current !== instance) return;
      report();
      if (!world) trackFinder('finder_rendered');
    });
    instance.on('click', () => props.current.onSelect(null));

    return () => {
      cancelAnimationFrame(frame);
      draw.current = () => {};
      instance.remove();
      map.current = null;
      markers.current = {};
    };
  }, [world]);

  useEffect(() => {
    // Clinics too close to tell apart share one counted marker, at every zoom.
    const index = new Supercluster<{ key: string }>({ radius: 54, maxZoom: 20 });
    index.load(listings.map((listing) => ({
      type: 'Feature' as const,
      properties: { key: listing.key },
      geometry: { type: 'Point' as const, coordinates: [listing.pin![1], listing.pin![0]] },
    })));
    clusters.current = index;
    byKey.current = Object.fromEntries(listings.map((listing) => [listing.key, listing]));
    for (const marker of Object.values(markers.current)) marker.remove();
    markers.current = {};
    draw.current();
  }, [listings, mixed, world, unit]);

  useEffect(() => {
    draw.current();
  }, [selected, hovered]);

  // Bring the selected clinic into the part of the map the list does not cover,
  // close enough that its pin stands apart from its neighbours.
  useEffect(() => {
    const instance = map.current;
    const index = clusters.current;
    const pin = selected ? byKey.current[selected]?.pin : undefined;
    if (!instance || !index || !pin) return;
    const [lat, lng] = pin;
    const alone = (zoom: number) => index
      .getClusters([lng - 1e-4, lat - 1e-4, lng + 1e-4, lat + 1e-4], Math.floor(zoom))
      .some((feature) => feature.properties.key === selected);
    // From far out, go to street level; otherwise only as close as it takes.
    let zoom = instance.getZoom() < 9 ? 12 : instance.getZoom();
    while (zoom < (world ? SITE_ZOOM : 16) && !alone(zoom)) zoom = Math.floor(zoom) + 1;
    const { x, y } = instance.project([lng, lat]);
    const { clientWidth, clientHeight } = instance.getContainer();
    const inSight = x > 48 && x < clientWidth - 48 && y > 48 && y < clientHeight - props.current.inset - 48;
    if (!inSight || zoom > instance.getZoom()) instance.flyTo({ center: [lng, lat], zoom, offset: [0, -props.current.inset / 2], speed: SPEED });
  }, [selected, world]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    // A world pin or direct link can open a city and select a clinic together.
    // Do not pan back to the city after focusing its individual site.
    const focus = props.current.selected;
    if (world && focus && byKey.current[focus]?.pin) return;
    // On short screens a fixed padding plus the open list can exceed the
    // entire map, so leave room for visible pins before fitting a city.
    const height = instance.getContainer().clientHeight;
    const bottom = Math.min(props.current.inset, Math.max(0, height - 96));
    const gap = Math.min(48, Math.floor((height - bottom) / 4));
    // Keep the bottom marker above the map attribution even with the list open.
    const cityBottom = bottom + Math.floor(gap * 1.5);
    const motion = view.jump ? { duration: 0 } : { speed: SPEED };
    const padding = world
      ? { top: Math.min(gap, 27), bottom: Math.min(cityBottom, 53), left: 32, right: 32 }
      : { top: gap * 1.5, bottom: cityBottom, left: 54, right: 54 };
    if (view.bounds) instance.fitBounds(view.bounds, { padding, maxZoom: 13, ...motion });
    else if (view.center) instance.flyTo({ center: [view.center[1], view.center[0]], zoom: view.zoom ?? 11, offset: [0, -bottom / 2], ...motion });
    // The default phone map used to crop both coasts and put southern cities under the sheet.
    else instance.fitBounds(USA, { padding: { top: gap * 1.3, bottom: bottom + gap / 2, left: 22, right: 22 }, duration: 0 });
  }, [view, world]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !you) return;
    const element = document.createElement('div');
    element.className = YOU;
    const marker = new Marker({ element }).setLngLat([you[1], you[0]]).addTo(instance);
    element.setAttribute('aria-label', 'Your location');
    return () => { marker.remove(); };
  }, [you]);

  return <div ref={container} className="h-full w-full" role="region" aria-label="Map of clinics" />;
}
