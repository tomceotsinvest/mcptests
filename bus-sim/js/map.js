// MapLibre map: base styles, network layers, overlays, bus rendering and road snapping.
/* global maplibregl */
import { S, emit, stop as getStop, route as getRoute } from './state.js';
import { SIM, isLHT, waitingAt } from './sim.js';
import { D } from './demand.js';
import { bphAt } from './schedule.js';
import { projectOnSegment, bearing, cumulative, fastDist } from './geo.js';
import { dayType, hourOf } from './state.js';

export const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
  detail: 'https://tiles.openfreemap.org/styles/liberty',
};
export let map;
export const M = { style: 'light', overlays: new Set(), selection: null, draft: null, hoverId: null, follow: false };

const EMPTY = { type: 'FeatureCollection', features: [] };
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'raceway', 'busway', 'bus_guideway']);

export function initMap(container, center = [-0.3963, 51.6565], zoom = 13) {
  map = new maplibregl.Map({
    container, style: STYLES[M.style], center, zoom, hash: false,
    attributionControl: false, maxPitch: 60, dragRotate: true, fadeDuration: 0,
  });
  map.addControl(new maplibregl.AttributionControl({
    compact: false,
    customAttribution: 'Routing <a href="https://valhalla.github.io/valhalla/" target="_blank">Valhalla</a> (FOSSGIS) · <a href="https://project-osrm.org/" target="_blank">OSRM</a> · Search <a href="https://photon.komoot.io" target="_blank">Photon</a>',
  }), 'bottom-right');
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  map.on('style.load', addNetworkLayers);
  return map;
}

export function setBaseStyle(name) {
  if (M.style === name) return;
  M.style = name;
  map.setStyle(STYLES[name], { diff: false });
}

// ---------------------------------------------------------------- icons
function canvasImage(w, h, draw) {
  const r = 2, c = document.createElement('canvas'); c.width = w * r; c.height = h * r;
  const g = c.getContext('2d'); g.scale(r, r); draw(g);
  return { image: g.getImageData(0, 0, w * r, h * r), pixelRatio: r };
}
function busIcon(color) {
  // a bus seen from above, nose pointing up (north)
  return canvasImage(18, 30, g => {
    g.fillStyle = '#ffffff'; roundRect(g, 1, 1, 16, 28, 5); g.fill();
    g.fillStyle = color; roundRect(g, 2.6, 2.6, 12.8, 24.8, 3.6); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.92)'; // windscreen
    g.beginPath(); g.moveTo(4.2, 7.5); g.lineTo(13.8, 7.5); g.lineTo(12.6, 4.4); g.lineTo(5.4, 4.4); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(4.2, 11, 9.6, 1.2); g.fillRect(4.2, 16, 9.6, 1.2); g.fillRect(4.2, 21, 9.6, 1.2);
  });
}
function depotIcon(dark) {
  return canvasImage(26, 26, g => {
    g.fillStyle = dark ? '#f2f2f2' : '#1d1d1f'; roundRect(g, 1, 1, 24, 24, 5); g.fill();
    g.strokeStyle = dark ? '#1d1d1f' : '#ffffff'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(6, 19); g.lineTo(6, 10); g.lineTo(13, 6); g.lineTo(20, 10); g.lineTo(20, 19); g.stroke();
    g.beginPath(); g.moveTo(9.5, 19); g.lineTo(9.5, 13); g.lineTo(16.5, 13); g.lineTo(16.5, 19); g.stroke();
  });
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
export function ensureBusIcons() {
  if (!map?.isStyleLoaded()) return;
  const colors = new Set(S.net.routes.map(r => r.color)); colors.add('#777777');
  for (const c of colors) { const id = 'bus-' + c; if (!map.hasImage(id)) { const im = busIcon(c); map.addImage(id, im.image, { pixelRatio: im.pixelRatio }); } }
}

// ---------------------------------------------------------------- layers
const isDark = () => M.style === 'dark';
function addNetworkLayers() {
  const dark = isDark();
  const ink = dark ? '#f4f4f5' : '#18181b', paper = dark ? '#18181b' : '#ffffff';
  if (!map.hasImage('depot')) { const im = depotIcon(dark); map.addImage('depot', im.image, { pixelRatio: im.pixelRatio }); }
  ensureBusIcons();
  for (const id of ['cells', 'routes', 'segments', 'draft', 'draftnodes', 'stops', 'depots', 'buses', 'focus']) map.addSource(id, { type: 'geojson', data: EMPTY });
  const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  // overlays (below labels)
  map.addLayer({ id: 'ov-demand', type: 'fill', source: 'cells', layout: { visibility: 'none' }, paint: {
    'fill-color': ['interpolate', ['linear'], ['get', 'w'], 0, 'rgba(198,219,239,0)', 25, '#deebf7', 150, '#9ecae1', 400, '#4292c6', 900, '#2171b5', 2000, '#08306b'],
    'fill-opacity': 0.58, 'fill-outline-color': 'rgba(255,255,255,0.25)',
  } }, firstSymbol);
  map.addLayer({ id: 'ov-coverage', type: 'fill', source: 'cells', filter: ['>', ['get', 'pop'], 3], layout: { visibility: 'none' }, paint: {
    'fill-color': ['case', ['get', 'cov'], '#16a34a', '#dc2626'],
    'fill-opacity': ['interpolate', ['linear'], ['get', 'pop'], 3, 0.1, 150, 0.55],
  } }, firstSymbol);
  map.addLayer({ id: 'routes-casing', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
    'line-color': paper, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 9], 'line-offset': ['get', 'off'],
    'line-opacity': ['case', ['get', 'dim'], 0.3, 0.9],
  } });
  map.addLayer({ id: 'routes-line', type: 'line', source: 'routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: {
    'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.6, 16, 5.5], 'line-offset': ['get', 'off'],
    'line-opacity': ['case', ['get', 'dim'], 0.25, 0.95],
  } });
  map.addLayer({ id: 'routes-arrows', type: 'symbol', source: 'routes', minzoom: 14, layout: {
    'symbol-placement': 'line', 'symbol-spacing': 140, 'text-field': '›', 'text-size': 16, 'text-keep-upright': false,
    'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true, 'text-offset': [0, -0.08], 'text-rotation-alignment': 'map',
  }, paint: { 'text-color': '#ffffff', 'text-opacity': ['case', ['get', 'dim'], 0, 0.9] } });
  map.addLayer({ id: 'ov-segments', type: 'line', source: 'segments', layout: { 'line-cap': 'round', visibility: 'none' }, paint: {
    'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': 0.9,
  } });
  map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', paint: { 'line-color': ink, 'line-width': 2, 'line-dasharray': [2, 2], 'line-opacity': 0.6 } });
  map.addLayer({ id: 'draft-nodes', type: 'circle', source: 'draftnodes', paint: {
    'circle-radius': ['case', ['==', ['get', 'kind'], 'w'], 4.5, 0], 'circle-color': '#f59e0b', 'circle-stroke-color': paper, 'circle-stroke-width': 2,
  } });
  map.addLayer({ id: 'stops-circle', type: 'circle', source: 'stops', paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'served'], 2.5, 2], 15, ['+', 5, ['min', 9, ['*', 0.35, ['get', 'wait']]]]],
    'circle-color': ['case', ['get', 'sel'], '#f59e0b', ['>', ['get', 'wait'], 12], '#ef4444', paper],
    'circle-stroke-color': ['case', ['get', 'served'], ink, dark ? '#71717a' : '#a1a1aa'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 15, 2],
  } });
  map.addLayer({ id: 'stops-label', type: 'symbol', source: 'stops', minzoom: 15, layout: {
    'text-field': ['get', 'name'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true,
  }, paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'depots', type: 'symbol', source: 'depots', layout: {
    'icon-image': 'depot', 'icon-allow-overlap': true, 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Bold'],
    'text-offset': [0, 1.5], 'text-anchor': 'top', 'text-optional': true,
  }, paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.6 } });
  map.addLayer({ id: 'focus', type: 'circle', source: 'focus', paint: { 'circle-radius': 16, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#f59e0b', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'buses', type: 'symbol', source: 'buses', layout: {
    'icon-image': ['concat', 'bus-', ['get', 'color']], 'icon-rotate': ['get', 'brg'], 'icon-rotation-alignment': 'map',
    'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.55, 14, 0.85, 17, 1.2],
    'icon-offset': ['literal', [isLHT() ? -7 : 7, 0]],
    'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'sort'],
    'text-field': ['step', ['zoom'], '', 14, ['get', 'num']], 'text-size': 10, 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': false,
    'text-offset': [0, -1.9], 'text-optional': true,
  }, paint: { 'text-color': ink, 'text-halo-color': paper, 'text-halo-width': 1.4 } });
  for (const o of M.overlays) setOverlay(o, true);
  refreshAll();
  emit('map-ready');
}

// ---------------------------------------------------------------- data refresh
const src = id => map?.getSource(id);
export function refreshAll() { refreshRoutes(); refreshStops(); refreshDepots(); refreshCells(); refreshSegments(); refreshDraft(); refreshBuses(); }

export function refreshRoutes() {
  const s = src('routes'); if (!s) return;
  ensureBusIcons();
  const feats = []; const selRoute = M.selection?.type === 'route' ? M.selection.id : M.selection?.type === 'bus' ? SIM.buses.get(M.selection.id)?.block.route : null;
  const side = isLHT() ? -1 : 1;
  for (const r of S.net.routes) {
    const rt = SIM.rt.get(r.id); if (!rt?.patterns) continue;
    for (const [dir, p] of Object.entries(rt.patterns)) {
      const twoWay = r.kind === 'bi';
      feats.push({ type: 'Feature', properties: { id: r.id, dir, color: r.color, off: twoWay ? side * 2.5 : 0, dim: !!selRoute && selRoute !== r.id }, geometry: { type: 'LineString', coordinates: p.coords } });
    }
  }
  s.setData({ type: 'FeatureCollection', features: feats });
}

export function refreshStops() {
  const s = src('stops'); if (!s) return;
  const sel = M.selection?.type === 'stop' ? M.selection.id : null;
  const served = new Set(); for (const rt of SIM.rt.values()) for (const p of Object.values(rt.patterns || {})) for (const st of p.stops) served.add(st.id);
  s.setData({ type: 'FeatureCollection', features: S.net.stops.map(st => ({ type: 'Feature', id: idNum(st.id), properties: { id: st.id, name: st.name, wait: waitingAt(st.id), sel: st.id === sel, served: served.has(st.id) }, geometry: { type: 'Point', coordinates: st.p } })) });
}
const idNum = id => parseInt(String(id).slice(1), 10) || 0;

export function refreshDepots() {
  const s = src('depots'); if (!s) return;
  s.setData({ type: 'FeatureCollection', features: S.net.depots.map(d => ({ type: 'Feature', properties: { id: d.id, label: d.name }, geometry: { type: 'Point', coordinates: d.p } })) });
}

export function refreshCells() {
  const s = src('cells'); if (!s) return;
  s.setData({ type: 'FeatureCollection', features: D.list.map(c => {
    const [w, so, e, n] = c.box;
    return { type: 'Feature', properties: {
      w: c.pop + c.jobs * 0.9 + c.edu * 0.6 + c.retail * 0.5 + c.health * 0.5 + c.rail * 0.8 + c.leisure * 0.4, pop: c.pop, cov: !!c.cov,
    }, geometry: { type: 'Polygon', coordinates: [[[w, so], [e, so], [e, n], [w, n], [w, so]]] } };
  }) });
}

/** Build per-segment (stop→stop) overlay: service frequency or crowding. */
export function refreshSegments() {
  const s = src('segments'); if (!s) return;
  const mode = M.overlays.has('crowding') ? 'crowding' : M.overlays.has('frequency') ? 'frequency' : null;
  if (!mode) { s.setData(EMPTY); return; }
  const t = S.net.clock.t, h = hourOf(t), dt = dayType(t);
  const segs = new Map();
  for (const r of S.net.routes) {
    const rt = SIM.rt.get(r.id); if (!rt?.patterns || rt.status !== 'ready') continue;
    const bph = bphAt(r, h, dt);
    for (const p of Object.values(rt.patterns)) {
      for (let i = 0; i < p.stops.length - 1; i++) {
        const k = p.stops[i].id + '>' + p.stops[i + 1].id;
        let e = segs.get(k);
        if (!e) { e = { bph: 0, coords: slice(p, p.stops[i].s, p.stops[i + 1].s) }; segs.set(k, e); }
        e.bph += bph;
      }
    }
  }
  const feats = [];
  const side = isLHT() ? -1 : 1;
  for (const [k, e] of segs) {
    let color, width;
    if (mode === 'frequency') {
      const b = e.bph; width = 2 + Math.min(14, b * 0.9);
      color = b === 0 ? '#a1a1aa' : b < 2 ? '#fde68a' : b < 4 ? '#fbbf24' : b < 6 ? '#f97316' : b < 10 ? '#dc2626' : '#7f1d1d';
    } else {
      const L = SIM.stats?.segLoad.get(k); const lf = L && t - L.t < 2 * 3600 ? L.sum / L.n : null; const mx = L ? L.max : 0;
      width = 5; color = lf == null ? '#a1a1aa' : mx >= 0.98 ? '#7f1d1d' : lf > 0.8 ? '#dc2626' : lf > 0.55 ? '#f97316' : lf > 0.3 ? '#facc15' : '#22c55e';
    }
    if (e.coords.length > 1) feats.push({ type: 'Feature', properties: { color, width, k }, geometry: { type: 'LineString', coordinates: e.coords } });
  }
  void side;
  s.setData({ type: 'FeatureCollection', features: feats });
}
function slice(p, s0, s1) {
  const out = []; const { coords, cum } = p;
  for (let i = 0; i < coords.length - 1; i++) {
    if (cum[i + 1] < s0) continue; if (cum[i] > s1) break;
    const a = coords[i], b = coords[i + 1], L = cum[i + 1] - cum[i] || 1;
    if (!out.length) { const t = Math.max(0, (s0 - cum[i]) / L); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    if (cum[i + 1] <= s1) out.push(b); else { const t = (s1 - cum[i]) / L; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); break; }
  }
  return out;
}

export function refreshDraft() {
  const s = src('draft'), n = src('draftnodes'); if (!s) return;
  const r = M.draft ? getRoute(M.draft.routeId) : null;
  if (!r) { s.setData(EMPTY); n.setData(EMPTY); return; }
  const pts = r.nodes.map(nd => nd.s ? getStop(nd.s)?.p : nd.w).filter(Boolean);
  const rt = SIM.rt.get(r.id);
  s.setData(rt?.patterns?.out && rt.status !== 'routing' ? EMPTY : { type: 'FeatureCollection', features: pts.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } }] : [] });
  n.setData({ type: 'FeatureCollection', features: r.nodes.map((nd, i) => ({ type: 'Feature', properties: { kind: nd.s ? 's' : 'w', i }, geometry: { type: 'Point', coordinates: nd.s ? getStop(nd.s)?.p || [0, 0] : nd.w } })) });
}

export function refreshBuses() {
  const s = src('buses'); if (!s) return;
  const feats = [];
  const selBus = M.selection?.type === 'bus' ? M.selection.id : null;
  const selRoute = M.selection?.type === 'route' ? M.selection.id : null;
  for (const b of SIM.buses.values()) {
    const r = getRoute(b.block.route);
    const inService = b.phase === 'service' || b.phase === 'dwell' || b.phase === 'layover';
    feats.push({ type: 'Feature', properties: { id: b.id, brg: b.brg, color: inService && r ? r.color : '#777777', num: r ? r.num : '', sort: b.id === selBus ? 9 : selRoute && r?.id === selRoute ? 5 : 1 }, geometry: { type: 'Point', coordinates: b.pos } });
  }
  s.setData({ type: 'FeatureCollection', features: feats });
  const f = src('focus');
  if (f) {
    let p = null;
    if (selBus && SIM.buses.get(selBus)) p = SIM.buses.get(selBus).pos;
    f.setData(p ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }] } : EMPTY);
    if (p && M.follow) map.easeTo({ center: p, duration: 0 });
  }
}

export function setOverlay(name, on) {
  if (on) M.overlays.add(name); else M.overlays.delete(name);
  if (!map?.getLayer('ov-demand')) return;
  map.setLayoutProperty('ov-demand', 'visibility', M.overlays.has('demand') ? 'visible' : 'none');
  map.setLayoutProperty('ov-coverage', 'visibility', M.overlays.has('coverage') ? 'visible' : 'none');
  map.setLayoutProperty('ov-segments', 'visibility', M.overlays.has('frequency') || M.overlays.has('crowding') ? 'visible' : 'none');
  if (name === 'frequency' && on) M.overlays.delete('crowding');
  if (name === 'crowding' && on) M.overlays.delete('frequency');
  refreshSegments();
}

// ---------------------------------------------------------------- picking & snapping
export function pick(point, layers, r = 6) {
  const box = [[point.x - r, point.y - r], [point.x + r, point.y + r]];
  const ls = layers.filter(l => map.getLayer(l));
  return ls.length ? map.queryRenderedFeatures(box, { layers: ls }) : [];
}

/**
 * Snap a screen point to the nearest drivable road rendered in the base map.
 * Returns {p:[lon,lat], brg, road, cls} or null.
 */
export function snapToRoad(point, radius = 28) {
  const box = [[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]];
  const feats = map.queryRenderedFeatures(box).filter(f => f.sourceLayer === 'transportation' && DRIVABLE.has(f.properties.class) && f.geometry.type.includes('LineString'));
  const ll = map.unproject(point); const P = [ll.lng, ll.lat];
  let best = null;
  for (const f of feats) {
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
      const r = projectOnSegment(P, line[i], line[i + 1]);
      const pr = map.project(r.p); const dpx = Math.hypot(pr.x - point.x, pr.y - point.y);
      if (!best || dpx < best.dpx) best = { dpx, p: r.p, brg: bearing(line[i], line[i + 1]), cls: f.properties.class };
    }
  }
  if (!best) return null;
  best.road = roadNameAt(best.p);
  return best;
}

export function roadNameAt(p, maxD = 40) {
  // Use source features (not only rendered labels) so names are found at any zoom.
  let feats = [];
  try { feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation_name' }); } catch { /* */ }
  let best = null, bd = maxD;
  for (const f of feats) {
    if (!f.properties.name) continue;
    const g = f.geometry;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1];
      if (Math.abs(a[1] - p[1]) > 0.002 && Math.abs(b[1] - p[1]) > 0.002) continue;
      const d = projectOnSegment(p, a, b).d; if (d < bd) { bd = d; best = f.properties.name; }
    }
  }
  return best;
}

export function nearbyPlaceName(p, maxD = 180) {
  let feats = [];
  try { feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' }); } catch { /* */ }
  let best = null, bs = Infinity;
  for (const f of feats) {
    const n = f.properties.name; if (!n || f.geometry.type !== 'Point') continue;
    const d = fastDist(p, f.geometry.coordinates); if (d > maxD) continue;
    const important = /railway|bus|college|school|hospital|town_hall|shop|grocery|library|stadium/.test(f.properties.class) ? 0.5 : 1;
    const score = d * important * (1 + (f.properties.rank || 20) / 40);
    if (score < bs) { bs = score; best = n; }
  }
  return best;
}

export function flyToFeature(p, zoom) { map.flyTo({ center: p, zoom: Math.max(map.getZoom(), zoom || 15), speed: 1.6 }); }
export function fitPoints(points) {
  if (!points.length) return;
  const b = new maplibregl.LngLatBounds(points[0], points[0]); points.forEach(p => b.extend(p));
  map.fitBounds(b, { padding: { top: 80, bottom: 60, left: 420, right: 420 }, maxZoom: 16, duration: 700 });
}
export { cumulative, fastDist };
