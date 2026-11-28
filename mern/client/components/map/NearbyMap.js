'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import L from 'leaflet';
import { Circle, CircleMarker, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet';

import { KIND_STYLE } from '@/lib/mapKinds';


function Fit({ center, radiusKm }) {
  const map = useMap();
  useEffect(() => { map.fitBounds(L.latLng(center.lat, center.lng).toBounds(radiusKm * 2000 * 1.1)); }, [map, center.lat, center.lng, radiusKm]);
  return null;
}

function FocusOn({ item }) {
  const map = useMap();
  useEffect(() => { if (item) map.flyTo([item.lat, item.lng], Math.max(map.getZoom(), 15), { duration: 0.5 }); }, [map, item]);
  return null;
}

const CLUSTER_PX = 44; // pins closer than this on screen are grouped
const SPREAD_ZOOM = 16; // from here on, show every pin (offset) instead of grouping

/** Groups pins by screen distance at the current zoom; recomputed on zoom. */
function useClusters(placed) {
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  return useMemo(() => {
    if (zoom >= SPREAD_ZOOM) return placed.map((it) => ({ items: [it], lat: it.plat, lng: it.plng }));
    const groups = [];
    for (const it of placed) {
      const p = map.project([it.lat, it.lng], zoom);
      const g = groups.find((x) => x.p.distanceTo(p) < CLUSTER_PX);
      if (g) g.items.push(it); else groups.push({ p, items: [it] });
    }
    return groups.map((g) => (g.items.length === 1
      ? { items: g.items, lat: g.items[0].plat, lng: g.items[0].plng }
      : { items: g.items, lat: g.items.reduce((a, i) => a + i.lat, 0) / g.items.length, lng: g.items.reduce((a, i) => a + i.lng, 0) / g.items.length }));
  }, [map, placed, zoom]);
}

/** A count bubble ringed with the colours of what's inside, e.g. 3 sale + 1 event. */
function clusterIcon(items) {
  const counts = {};
  for (const it of items) counts[it.kind] = (counts[it.kind] ?? 0) + 1;
  let at = 0;
  const stops = Object.entries(counts).map(([k, n]) => {
    const c = (KIND_STYLE[k] ?? KIND_STYLE.news).color;
    const from = at; at += (n / items.length) * 360;
    return `${c} ${from}deg ${at}deg`;
  });
  const size = items.length > 20 ? 46 : items.length > 5 ? 40 : 34;
  return L.divIcon({
    className: 'nb-cluster',
    html: `<span style="--ring:conic-gradient(${stops.join(',')});--size:${size}px">${items.length}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function Pin({ it }) {
  const st = KIND_STYLE[it.kind] ?? KIND_STYLE.news;
  return (
    <CircleMarker center={[it.plat, it.plng]} radius={it.kind === 'alert' ? 11 : 8}
      pathOptions={{ color: '#fff', weight: 2, fillColor: st.color, fillOpacity: 1 }}>
      <Popup>
        <div className="map-pop">
          <span className="map-pop-kind" style={{ color: st.color }}>{st.label}</span>
          <strong>{it.title}</strong>
          {it.subtitle && <span>{typeof it.subtitle === 'string' && !/^\d{4}-/.test(it.subtitle) ? it.subtitle : new Date(it.subtitle).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>}
          <span>{it.distanceKm} km away</span>
          <Link href={it.link}>Open</Link>
        </div>
      </Popup>
    </CircleMarker>
  );
}

function Pins({ placed }) {
  const map = useMap();
  const clusters = useClusters(placed);
  return clusters.map((c) => (c.items.length === 1
    ? <Pin key={`${c.items[0].kind}-${c.items[0].id}`} it={c.items[0]} />
    : (
      <Marker key={c.items.map((i) => i.id).join('|')} position={[c.lat, c.lng]} icon={clusterIcon(c.items)}
        title={`${c.items.length} items here. Select to zoom in.`}
        eventHandlers={{ click: () => map.flyTo([c.lat, c.lng], Math.min(map.getZoom() + 2, SPREAD_ZOOM), { duration: 0.4 }) }} />
    )));
}

/** All pins are approximate (~500 m grid) locations; several items can share one spot, so pins are offset slightly. */
export default function NearbyMap({ center, radiusKm, items, focus, height = 560 }) {
  const placed = useMemo(() => { const seen = new Map(); return items.map((it) => {
    const k = `${it.lat},${it.lng}`;
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    const angle = n * 2.4; const r = n ? 0.0006 * Math.sqrt(n) : 0;
    return { ...it, plat: it.lat + Math.sin(angle) * r, plng: it.lng + Math.cos(angle) * r };
  }); }, [items]);
  return (
    <div className="area-map" style={{ height }}>
      <MapContainer center={[center.lat, center.lng]} zoom={14} style={{ height: '100%', width: '100%' }}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' maxZoom={19} />
        <Circle center={[center.lat, center.lng]} radius={radiusKm * 1000} pathOptions={{ color: '#1f4d3a', weight: 1.5, fillOpacity: 0.04, dashArray: '6 6' }} />
        <Pins placed={placed} />
        <Fit center={center} radiusKm={radiusKm} />
        <FocusOn item={focus} />
      </MapContainer>
    </div>
  );
}
