// Passenger demand: land-use survey from OpenStreetMap vector tiles (OpenMapTiles schema via OpenFreeMap),
// aggregation into 200 m cells, time-of-day trip generation and a journey planner over the bus network.
// Demand is SIMULATED from map features (buildings, land use, points of interest) — not real census data.
import { decodeTile } from './mvt.js';
import { lonLatToTile, tilePxToLonLat, pointInRing, ringArea, fastDist } from './geo.js';
import { S, emit } from './state.js';

const Z = 14;
const CELL = 200; // metres
export const D = {
  cells: new Map(), list: [], tiles: new Set(), pending: new Set(), lat0: null,
  version: 0, loading: 0, failed: 0, tileUrl: null,
  totals: { pop: 0, jobs: 0, edu: 0, retail: 0, health: 0, rail: 0, leisure: 0 },
};

async function tileTemplate() {
  if (D.tileUrl) return D.tileUrl;
  const res = await fetch('https://tiles.openfreemap.org/planet');
  const tj = await res.json();
  D.tileUrl = tj.tiles[0];
  return D.tileUrl;
}

function cellKeyFor(lon, lat) {
  if (D.lat0 == null) D.lat0 = lat;
  const dLat = CELL / 111320, dLon = CELL / (111320 * Math.cos(D.lat0 * Math.PI / 180));
  D.dLon = dLon; D.dLat = dLat;
  return [Math.floor(lon / dLon), Math.floor(lat / dLat), dLon, dLat];
}
function cellAt(lon, lat) {
  const [ix, iy, dLon, dLat] = cellKeyFor(lon, lat);
  const k = ix + ':' + iy;
  let c = D.cells.get(k);
  if (!c) {
    c = { k, ix, iy, p: [(ix + 0.5) * dLon, (iy + 0.5) * dLat], box: [ix * dLon, iy * dLat, (ix + 1) * dLon, (iy + 1) * dLat], sx: 0, sy: 0, sw: 0, pop: 0, jobs: 0, edu: 0, retail: 0, health: 0, rail: 0, leisure: 0, acc: [], names: [] };
    D.cells.set(k, c);
  }
  return c;
}

const LANDUSE = { residential: 'home', commercial: 'com', retail: 'ret', industrial: 'ind', school: 'edu', college: 'edu', university: 'edu', kindergarten: 'edu', hospital: 'hos', railway: 'ind', garages: 'none', cemetery: 'none', military: 'ind', quarry: 'ind' };

function poiWeights(cls, sub) {
  // returns partial cell attributes for a point of interest
  if (cls === 'school') return sub === 'kindergarten' ? { edu: 50 } : { edu: 550, jobs: 50 };
  if (cls === 'college') return sub === 'university' ? { edu: 4000, jobs: 600 } : { edu: 1400, jobs: 150 };
  if (cls === 'hospital') return sub === 'hospital' ? { health: 1600, jobs: 1200 } : { health: 120, jobs: 15 };
  if (cls === 'doctors' || cls === 'dentist' || cls === 'pharmacy') return { health: 60, jobs: 8 };
  if (cls === 'railway') return sub === 'station' ? { rail: 2200 } : sub === 'subway' ? { rail: 1400 } : sub === 'halt' ? { rail: 300 } : sub === 'tram_stop' ? { rail: 150 } : {};
  if (cls === 'bus' && sub === 'bus_station') return { rail: 300 };
  if (cls === 'grocery' || sub === 'supermarket') return { retail: 450, jobs: 40 };
  if (sub === 'mall' || sub === 'department_store') return { retail: 2500, jobs: 300 };
  if (cls === 'shop' || cls === 'clothing_store' || cls === 'furniture' || cls === 'alcohol_shop' || cls === 'bakery' || cls === 'butcher') return { retail: 28, jobs: 4 };
  if (cls === 'town_hall') return { jobs: 150, leisure: 40 };
  if (cls === 'library') return { leisure: 120 };
  if (cls === 'cinema' || cls === 'theatre' || cls === 'art_gallery' || cls === 'museum') return { leisure: 350 };
  if (cls === 'stadium') return { leisure: 600 };
  if (cls === 'restaurant' || cls === 'cafe' || cls === 'fast_food' || cls === 'bar' || cls === 'beer' || cls === 'ice_cream') return { leisure: 35, jobs: 6 };
  if (cls === 'place_of_worship') return { leisure: 40 };
  if (cls === 'sports' || cls === 'swimming') return { leisure: 120 };
  if (cls === 'post' || cls === 'bank') return { retail: 30, jobs: 6 };
  return {};
}

function processTile(z, tx, ty, layers) {
  const lat = tilePxToLonLat(z, tx, ty + 0.5, 0, 0, 1)[1];
  const tileMetres = (40075016.686 * Math.cos(lat * Math.PI / 180)) / 2 ** z;
  const lu = layers.landuse, bl = layers.building, poi = layers.poi;
  const extent = (bl || lu || poi)?.extent || 4096;
  const m2PerPx2 = (tileMetres / extent) ** 2;
  const inTile = (x, y) => x >= 0 && y >= 0 && x < extent && y < extent;
  // land-use polygons with bbox
  const zones = [];
  for (const f of lu?.features || []) {
    const kind = LANDUSE[f.props.class]; if (!kind || f.type !== 3) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of f.rings) for (const [x, y] of r) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    zones.push({ kind, rings: f.rings, bb: [x0, y0, x1, y1] });
  }
  const zoneAt = (x, y) => {
    for (const zn of zones) {
      if (x < zn.bb[0] || y < zn.bb[1] || x > zn.bb[2] || y > zn.bb[3]) continue;
      let inside = false; for (const r of zn.rings) if (pointInRing(x, y, r)) inside = !inside;
      if (inside) return zn.kind;
    }
    return null;
  };
  // buildings
  for (const f of bl?.features || []) {
    if (f.type !== 3) continue;
    const levels = Math.max(1, Math.round((f.props.render_height || 6) / 3.1));
    // determine exterior winding: the sign shared by most rings
    const areas = f.rings.map(ringArea);
    const pos = areas.filter(a => a > 0).length;
    const extSign = pos >= areas.length - pos ? 1 : -1;
    f.rings.forEach((r, i) => {
      const a = areas[i] * extSign; if (a <= 0) return;
      let cx = 0, cy = 0; for (const [x, y] of r) { cx += x; cy += y; } cx /= r.length; cy /= r.length;
      if (!inTile(cx, cy)) return;
      const foot = a * m2PerPx2; if (foot < 25) return; // sheds/garages
      const floor = foot * levels;
      const zone = zoneAt(cx, cy) || (foot < 320 ? 'home' : foot > 2500 ? 'com' : 'mixed');
      const [lon, la] = tilePxToLonLat(z, tx, ty, cx, cy, extent);
      const c = cellAt(lon, la);
      c.sx += lon * floor; c.sy += la * floor; c.sw += floor;
      switch (zone) {
        case 'home': c.pop += floor / 40; break;
        case 'com': c.jobs += floor / 28; c.retail += floor / 400; break;
        case 'ret': c.jobs += floor / 45; c.retail += floor / 60; break;
        case 'ind': c.jobs += floor / 75; break;
        case 'edu': c.jobs += floor / 200; break;
        case 'hos': c.jobs += floor / 60; c.health += floor / 300; break;
        case 'mixed': c.pop += floor / 80; c.jobs += floor / 60; break;
        default: break;
      }
    });
  }
  for (const f of poi?.features || []) {
    const pt = f.rings[0]?.[0]; if (!pt || !inTile(pt[0], pt[1])) continue;
    const w = poiWeights(f.props.class, f.props.subclass);
    if (!Object.keys(w).length) continue;
    const [lon, la] = tilePxToLonLat(z, tx, ty, pt[0], pt[1], extent);
    const c = cellAt(lon, la);
    for (const k in w) c[k] += w[k];
    if (f.props.name && (w.rail || w.edu > 400 || w.health > 500 || w.retail > 400) && c.names.length < 3) c.names.push(f.props.name);
  }
}

/** Survey all z14 tiles covering the bbox [w,s,e,n]. Max ~120 tiles per call. */
export async function surveyBBox(bbox, onProgress) {
  const url = await tileTemplate();
  const [x0, y1] = lonLatToTile(bbox[0], bbox[1], Z), [x1, y0] = lonLatToTile(bbox[2], bbox[3], Z);
  const todo = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const k = `${x}/${y}`; if (!D.tiles.has(k) && !D.pending.has(k)) todo.push([x, y, k]);
  }
  if (todo.length > 140) { // keep it bounded: take tiles nearest the centre
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    todo.sort((a, b) => (a[0] - cx) ** 2 + (a[1] - cy) ** 2 - ((b[0] - cx) ** 2 + (b[1] - cy) ** 2));
    todo.length = 140;
  }
  if (!todo.length) return 0;
  todo.forEach(t => D.pending.add(t[2]));
  D.loading += todo.length; emit('survey');
  const want = new Set(['building', 'landuse', 'poi']);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const [x, y, k] = todo[i++];
      try {
        const res = await fetch(url.replace('{z}', Z).replace('{x}', x).replace('{y}', y));
        if (res.ok) {
          const buf = await res.arrayBuffer();
          processTile(Z, x, y, decodeTile(buf, want));
          D.tiles.add(k);
        } else D.failed++;
      } catch (e) { D.failed++; console.warn('tile', k, e); }
      D.pending.delete(k); D.loading--;
      onProgress?.(); if (D.loading % 6 === 0) emit('survey');
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  finalizeCells();
  S.net.demand.tiles = [...D.tiles];
  S.net.demand.lat0 = D.lat0;
  emit('survey');
  return todo.length;
}

export function resetDemand() {
  D.cells.clear(); D.list = []; D.tiles.clear(); D.pending.clear(); D.lat0 = null; D.version++;
  planCache.clear();
}

export async function restoreSurvey(tiles, lat0) {
  if (lat0 != null) D.lat0 = lat0;
  if (!tiles?.length) return;
  // re-survey bounding box of saved tiles
  const xs = tiles.map(k => +k.split('/')[0]), ys = tiles.map(k => +k.split('/')[1]);
  const n = 2 ** Z;
  const lon = x => (x / n) * 360 - 180;
  const lat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  await surveyBBox([lon(Math.min(...xs)) + 1e-6, lat(Math.max(...ys) + 1) + 1e-6, lon(Math.max(...xs) + 1) - 1e-6, lat(Math.min(...ys)) - 1e-6]);
}

function finalizeCells() {
  for (const c of D.cells.values()) if (c.sw > 0) c.p = [c.sx / c.sw, c.sy / c.sw]; // activity-weighted centroid
  D.list = [...D.cells.values()].filter(c => c.pop + c.jobs + c.edu + c.retail + c.health + c.rail + c.leisure > 0.5);
  const T = { pop: 0, jobs: 0, edu: 0, retail: 0, health: 0, rail: 0, leisure: 0 };
  for (const c of D.list) for (const k in T) T[k] += c[k];
  D.totals = T;
  D.version++;
  buildSamplers();
  updateCatchment();
}

// ---------------- Catchment ----------------
export const WALK_MAX = 650;   // metres, max access walk
export const COVER_DIST = 400; // metres, standard coverage definition
export function updateCatchment() {
  const stops = S.net.stops.filter(s => servedStops.has(s.id));
  const grid = new Map(); const G = 0.006;
  for (const s of stops) { const k = Math.floor(s.p[0] / G) + ':' + Math.floor(s.p[1] / G); (grid.get(k) || grid.set(k, []).get(k)).push(s); }
  let coveredPop = 0, coveredJobs = 0;
  for (const c of D.list) {
    c.acc = [];
    const gx = Math.floor(c.p[0] / G), gy = Math.floor(c.p[1] / G);
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      for (const s of grid.get((gx + dx) + ':' + (gy + dy)) || []) {
        const d = fastDist(c.p, s.p) * 1.25; // walking detour factor
        if (d <= WALK_MAX) c.acc.push({ id: s.id, d });
      }
    }
    c.acc.sort((a, b) => a.d - b.d); if (c.acc.length > 6) c.acc.length = 6;
    c.cov = c.acc.length && c.acc[0].d / 1.25 <= COVER_DIST;
    if (c.cov) { coveredPop += c.pop; coveredJobs += c.jobs; }
  }
  D.coveredPop = coveredPop; D.coveredJobs = coveredJobs;
  planCache.clear();
  emit('catchment');
}

/** Stops that are served by at least one route (set by sim when network changes). */
export const servedStops = new Set();

// ---------------- Trip generation ----------------
const P = (arr) => { const s = arr.reduce((a, b) => a + b, 0); return arr.map(v => v / s); };
export const PURPOSES = [
  { k: 'work', share: 0.30, attr: 'jobs', days: { wk: 1, sa: 0.35, su: 0.2 },
    out: P([0, 0, 0, 0, 0.2, 1.5, 6, 14, 12, 5, 2.5, 2, 2, 1.5, 1.5, 1.5, 1.2, 0.8, 0.5, 0.3, 0.3, 0.3, 0.6, 0.2]),
    back: P([0.2, 0, 0, 0, 0, 0, 0.3, 0.5, 0.6, 0.8, 1, 1.5, 2, 2, 2.5, 4, 9, 13, 9, 4, 2, 1.2, 1.2, 0.8]) },
  { k: 'edu', share: 0.17, attr: 'edu', days: { wk: 1, sa: 0.03, su: 0 },
    out: P([0, 0, 0, 0, 0, 0, 0.5, 9, 16, 4, 2, 1, 1, 0.8, 0.4, 0.2, 0.1, 0, 0, 0, 0, 0, 0, 0]),
    back: P([0, 0, 0, 0, 0, 0, 0, 0, 0, 0.2, 0.4, 0.8, 1.6, 1.5, 3, 15, 8, 3, 1.5, 0.8, 0.4, 0.2, 0, 0]) },
  { k: 'shop', share: 0.22, attr: 'retail', days: { wk: 1, sa: 1.5, su: 0.9 },
    out: P([0, 0, 0, 0, 0, 0, 0.1, 0.6, 2, 6, 9, 10, 10, 9, 8, 7, 6, 5, 4, 3, 1.5, 0.6, 0.1, 0]),
    back: P([0, 0, 0, 0, 0, 0, 0, 0.1, 0.4, 1.5, 4, 7, 9, 10, 10, 10, 9, 8, 6, 4, 2.5, 1.2, 0.4, 0.1]) },
  { k: 'health', share: 0.06, attr: 'health', days: { wk: 1, sa: 0.4, su: 0.35 },
    out: P([0.2, 0.1, 0.1, 0.1, 0.1, 0.2, 1, 4, 8, 9, 9, 8, 6, 7, 7, 6, 4, 2, 1.5, 1.5, 1, 0.6, 0.4, 0.3]),
    back: P([0.3, 0.2, 0.1, 0.1, 0.1, 0.1, 0.5, 1.5, 3, 5, 7, 8, 8, 7, 7, 7, 7, 6, 3, 2, 1.5, 1, 0.6, 0.4]) },
  { k: 'rail', share: 0.08, attr: 'rail', days: { wk: 1, sa: 0.6, su: 0.45 },
    out: P([0.1, 0, 0, 0, 0.2, 2, 8, 14, 10, 4, 2.5, 2.5, 2.5, 2.5, 2.5, 3, 3, 3, 2.5, 2, 1.5, 1, 0.6, 0.2]),
    back: P([0.6, 0.2, 0, 0, 0, 0.2, 0.6, 1.5, 2, 2, 2, 2, 2.5, 2.5, 3, 4, 7, 11, 10, 6, 4, 3, 2, 1.2]) },
  { k: 'leisure', share: 0.17, attr: 'leisure', days: { wk: 1, sa: 1.4, su: 1.3 },
    out: P([0.3, 0.1, 0, 0, 0, 0, 0.2, 0.5, 1, 2, 3.5, 4.5, 5, 5, 4.5, 4.5, 5, 6, 8, 8, 5, 3, 1.5, 0.8]),
    back: P([1.5, 0.8, 0.3, 0.1, 0, 0, 0, 0.2, 0.4, 0.8, 1.5, 3, 4, 4.5, 4.5, 5, 5, 5, 5, 5, 6, 7, 7, 5]) },
];
export const TRIP_RATE = 0.75; // candidate public-transport trips per resident per day (simulation parameter)

const samplers = {};
function buildSampler(cells, w) {
  const items = [], cum = []; let tot = 0;
  for (const c of cells) { const v = w(c); if (v > 0.01) { tot += v; items.push(c); cum.push(tot); } }
  return { items, cum, tot };
}
function draw(s) {
  if (!s || !s.tot) return null;
  const r = Math.random() * s.tot; let lo = 0, hi = s.cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (s.cum[m] < r) lo = m + 1; else hi = m; }
  return s.items[lo];
}
function buildSamplers() {
  samplers.pop = buildSampler(D.list, c => c.pop);
  for (const p of PURPOSES) samplers[p.attr] = buildSampler(D.list, c => attrOf(c, p.attr));
}
const attrOf = (c, a) => a === 'leisure' ? c.leisure + 0.3 * c.retail : c[a];

/** Gravity-model destination: weight attr × distance decay, sampled by rejection over a local candidate set. */
function drawDest(origin, attr) {
  const s = samplers[attr]; if (!s || !s.items.length) return null;
  let tot = 0; const w = new Float64Array(s.items.length);
  for (let i = 0; i < s.items.length; i++) {
    const c = s.items[i]; if (c === origin) continue;
    const d = fastDist(origin.p, c.p);
    if (d < 350 || d > 16000) continue;
    const v = (attr === 'pop' ? c.pop : attrOf(c, attr)) * Math.exp(-d / 3200);
    tot += v; w[i] = tot;
  }
  if (!tot) return null;
  const r = Math.random() * tot; let lo = 0, hi = w.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (w[m] < r) lo = m + 1; else hi = m; }
  return s.items[lo];
}

/** Expected trips this purpose/direction in the next dtSec. */
export function* generateTrips(t, dtSec, dayT, hour, acc) {
  if (!D.list.length || !D.totals.pop) return;
  const h = Math.floor(hour) % 24;
  for (const p of PURPOSES) {
    const daily = D.totals.pop * TRIP_RATE * p.share * (p.days[dayT] ?? 1) / 2;
    for (const dir of ['out', 'back']) {
      const lam = daily * p[dir][h] * (dtSec / 3600);
      const key = p.k + dir;
      acc[key] = (acc[key] || 0) + lam;
      while (acc[key] >= 1) {
        acc[key] -= 1;
        let o, d;
        if (dir === 'out') { o = draw(samplers.pop); d = o && drawDest(o, p.attr); }
        else { o = draw(samplers[p.attr]); d = o && drawDest(o, 'pop'); }
        if (o && d) yield { o, d, purpose: p.k };
      }
    }
  }
}

// ---------------- Journey planner ----------------
// Graph: stop -> ride edges (aggregated over patterns serving a->b) + walking transfer edges.
export const G = { version: 0, edges: new Map(), patterns: [] };
const planCache = new Map();

/** patterns: [{key, route, stops:[ids], times:Float32Array}] */
export function buildGraph(patterns) {
  const edges = new Map();
  const add = (a, e) => { let l = edges.get(a); if (!l) edges.set(a, l = []); l.push(e); };
  const ride = new Map();
  for (const p of patterns) {
    const n = p.stops.length;
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
      const a = p.stops[i], b = p.stops[j]; if (a === b) continue;
      const k = a + '>' + b; const ivt = p.times[j] - p.times[i];
      let e = ride.get(k);
      if (!e) { e = { type: 'ride', a, b, ivt, pks: [], routes: new Set() }; ride.set(k, e); add(a, e); }
      e.ivt = Math.min(e.ivt, ivt); e.pks.push(p.key); e.routes.add(p.route);
    }
  }
  const st = S.net.stops.filter(s => edges.has(s.id) || patterns.some(p => p.stops.includes(s.id)));
  for (const a of st) for (const b of st) {
    if (a === b) continue; const d = fastDist(a.p, b.p) * 1.25;
    if (d < 380) add(a.id, { type: 'walk', a: a.id, b: b.id, d });
  }
  G.edges = edges; G.patterns = patterns; G.version++;
  planCache.clear();
}

class Heap {
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

const WALK_SPEED = 1.3;
/** bphFn(routeId) -> buses per hour now. */
function dijkstra(sources, bphFn) {
  const lab = new Map(); const h = new Heap();
  for (const s of sources) { const c = (s.d / WALK_SPEED) * 1.8; if (!lab.has(s.id) || lab.get(s.id).cost > c) { lab.set(s.id, { cost: c, rides: 0, prev: null, e: null, walk0: s.d }); h.push([c, s.id]); } }
  while (h.size) {
    const [c, a] = h.pop(); const L = lab.get(a); if (c > L.cost + 1e-9) continue;
    for (const e of G.edges.get(a) || []) {
      let nc, rides = L.rides;
      if (e.type === 'ride') {
        let bph = 0; for (const r of e.routes) bph += bphFn(r);
        if (!bph) continue;
        const wait = Math.min(1800 / bph, 900);
        nc = c + wait * 1.5 + e.ivt + 90 + (L.rides ? 300 : 0);
        rides++;
        if (rides > 3) continue;
      } else {
        if (L.e?.type === 'walk' || !L.rides) continue; // only walk between rides
        nc = c + (e.d / WALK_SPEED) * 1.8;
      }
      const cur = lab.get(e.b);
      if (!cur || nc < cur.cost) { lab.set(e.b, { cost: nc, rides, prev: a, e }); h.push([nc, e.b]); }
    }
  }
  return lab;
}

/**
 * Plan from origin cell to destination cell. Returns {legs, cost, accessD, egressD, inVeh} or null.
 */
export function plan(o, d, hourKey, bphFn) {
  if (!o.acc.length || !d.acc.length) return null;
  const ck = o.k + '|' + hourKey + '|' + G.version;
  let lab = planCache.get(ck);
  if (!lab) { lab = dijkstra(o.acc, bphFn); planCache.set(ck, lab); if (planCache.size > 600) planCache.delete(planCache.keys().next().value); }
  let best = null;
  for (const eg of d.acc) {
    const L = lab.get(eg.id); if (!L || !L.rides) continue;
    const c = L.cost + (eg.d / WALK_SPEED) * 1.8;
    if (!best || c < best.cost) best = { cost: c, stop: eg.id, egressD: eg.d };
  }
  if (!best) return null;
  const legs = []; let cur = best.stop, accessD = 0, guard = 0;
  while (guard++ < 20) {
    const L = lab.get(cur);
    if (!L.e) { accessD = L.walk0; break; }
    legs.unshift(L.e.type === 'ride' ? { type: 'ride', from: L.e.a, to: L.e.b, pks: L.e.pks, ivt: L.e.ivt } : { type: 'walk', from: L.e.a, to: L.e.b, d: L.e.d });
    cur = L.prev;
  }
  return { legs, cost: best.cost, accessD, egressD: best.egressD, start: legs[0]?.from };
}

/** Mode choice: probability that a candidate trip uses the bus given generalised cost (s). */
export function busShare(genCost, directDist) {
  const tw = (directDist * 1.3) / WALK_SPEED;
  const walk = tw * (1.6 + tw / 1500);             // long walks are increasingly unattractive
  const other = 1800 + (directDist / 5) * 1.5;     // lift / taxi / cycle composite for people without a car to hand
  const tau = 500;
  const eb = Math.exp(-genCost / tau), ew = Math.exp(-walk / tau), eo = Math.exp(-other / tau);
  return eb / (eb + ew + eo);
}
