// Road routing (Valhalla bus costing, OSRM car fallback), route cache, and pattern building
// (geometry + per-vertex speed caps + junction positions + stop positions along the path).
import { decodePolyline, encodePolyline, cumulative, fastDist, bearing, along } from './geo.js';

const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
const CACHE_KEY = 'bns.routecache.v2';
const MAX_CACHE = 400;

let mem = new Map();
try { mem = new Map(JSON.parse(localStorage.getItem(CACHE_KEY) || '[]')); } catch { /* ignore */ }
let saveTimer = null;
function persistCache() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    while (mem.size > MAX_CACHE) mem.delete(mem.keys().next().value);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify([...mem])); } catch { /* quota */ }
  }, 800);
}

// Throttle requests: the public routing servers are shared resources.
let queue = Promise.resolve();
let lastReq = 0;
function throttled(fn) {
  const p = queue.then(async () => {
    const wait = Math.max(0, lastReq + 350 - Date.now());
    if (wait) await new Promise(r => setTimeout(r, wait));
    lastReq = Date.now();
    return fn();
  });
  queue = p.catch(() => {});
  return p;
}

export const routingStatus = { engine: 'Valhalla (bus)', requests: 0, cacheHits: 0, lastError: null };

/**
 * nodes: [{p:[lon,lat], stop:true|false}] in travel order. The first and last are always stops/endpoints.
 * Returns raw: {enc, cruise:[m/s per segment], marks:[vertex index per node], junctions:[vertex idx], engine}
 */
export async function routeNodes(nodes) {
  const key = nodes.map(n => (n.stop ? 's' : 'w') + n.p[0].toFixed(5) + ',' + n.p[1].toFixed(5)).join('|');
  if (mem.has(key)) { routingStatus.cacheHits++; const v = mem.get(key); mem.delete(key); mem.set(key, v); return v; }
  let raw;
  try { raw = await throttled(() => valhalla(nodes)); routingStatus.lastError = null; }
  catch (e) {
    console.warn('Valhalla failed, trying OSRM', e);
    routingStatus.lastError = String(e.message || e);
    raw = await throttled(() => osrm(nodes));
  }
  routingStatus.requests++;
  mem.set(key, raw); persistCache();
  return raw;
}

async function valhalla(nodes) {
  const n = nodes.length;
  const body = {
    locations: nodes.map((nd, i) => ({
      lat: +nd.p[1].toFixed(6), lon: +nd.p[0].toFixed(6),
      type: i === 0 || i === n - 1 ? 'break' : nd.stop ? 'break_through' : 'through',
      radius: 12, minimum_reachability: 30,
    })),
    costing: 'bus',
    costing_options: { bus: { use_ferry: 0, use_living_streets: 0.1, service_penalty: 30 } },
    directions_type: 'maneuvers',
    units: 'kilometers',
  };
  const res = await fetch(VALHALLA + '?json=' + encodeURIComponent(JSON.stringify(body)));
  const js = await res.json();
  if (!res.ok || !js.trip) throw new Error(js.error || 'Valhalla error ' + res.status);
  const coords = [], cruise = [], junctions = [], legEnds = [0];
  for (const leg of js.trip.legs) {
    const shape = decodePolyline(leg.shape, 6);
    const base = coords.length ? coords.length - 1 : 0;
    const segSpeed = new Array(Math.max(0, shape.length - 1)).fill(13);
    for (const m of leg.maneuvers) {
      const sp = m.time > 0 ? (m.length * 1000) / m.time : 10;
      for (let k = m.begin_shape_index; k < m.end_shape_index; k++) segSpeed[k] = sp;
      // turns, roundabouts, merges are potential stop/give-way points
      if ((m.type >= 10 && m.type <= 15) || m.type === 25 || m.type === 26) junctions.push(base + m.begin_shape_index);
    }
    coords.push(...(coords.length ? shape.slice(1) : shape));
    cruise.push(...segSpeed);
    legEnds.push(coords.length - 1);
  }
  // Map node -> vertex index. Valhalla creates legs only at break/break_through locations.
  const marks = []; let li = 0;
  nodes.forEach((nd, i) => {
    if (i === 0 || i === n - 1 || nd.stop) marks.push(legEnds[li++]);
    else marks.push(-1);
  });
  return finish(coords, cruise, marks, junctions, 'valhalla');
}

async function osrm(nodes) {
  const pts = nodes.map(n => n.p[0].toFixed(6) + ',' + n.p[1].toFixed(6)).join(';');
  const res = await fetch(`${OSRM}${pts}?overview=full&geometries=polyline6&annotations=distance,duration&steps=true&continue_straight=true`);
  const js = await res.json();
  if (js.code !== 'Ok') throw new Error('Routing failed: ' + (js.message || js.code));
  const r = js.routes[0];
  const coords = decodePolyline(r.geometry, 6);
  const cruise = [], legEnds = [0], junctions = [];
  for (const leg of r.legs) {
    const a = leg.annotation;
    for (let k = 0; k < a.distance.length; k++) cruise.push(a.duration[k] > 0 ? a.distance[k] / a.duration[k] : 10);
    legEnds.push(cruise.length);
    for (const st of leg.steps) if (/turn|roundabout|rotary|merge|fork|end of road/.test(st.maneuver.type)) {
      const loc = st.maneuver.location; let best = 0, bd = Infinity;
      for (let k = Math.max(0, legEnds[legEnds.length - 2]); k <= legEnds[legEnds.length - 1]; k++) { const d = fastDist(loc, coords[k]); if (d < bd) { bd = d; best = k; } }
      junctions.push(best);
    }
  }
  const marks = nodes.map((nd, i) => (i === 0 || i === nodes.length - 1 || nd.stop ? legEnds[i] : -1));
  return finish(coords, cruise, marks, junctions, 'osrm');
}

function finish(coords, cruise, marks, junctions, engine) {
  // Clean duplicates
  const c2 = [coords[0]], cr2 = [], remap = [0];
  for (let i = 1; i < coords.length; i++) {
    if (fastDist(coords[i], c2[c2.length - 1]) < 0.3) { remap.push(c2.length - 1); continue; }
    remap.push(c2.length); c2.push(coords[i]); cr2.push(cruise[i - 1] ?? 10);
  }
  return {
    enc: encodePolyline(c2, 6),
    cruise: cr2.map(v => Math.round(Math.min(30, Math.max(2.5, v)) * 10) / 10),
    marks: marks.map(m => (m < 0 ? -1 : remap[Math.min(m, remap.length - 1)])),
    junctions: [...new Set(junctions.map(j => remap[Math.min(j, remap.length - 1)]))],
    engine,
  };
}

// ---------------- Pattern building ----------------
const LAT_ACC = 2.0;   // m/s² comfortable lateral acceleration for a bus
export const DECEL = 1.1; // m/s² service braking
export const ACCEL = 1.0; // m/s²

/**
 * Build a runtime pattern from raw route data.
 * stopIds: ids of stops in order, aligned with the stop nodes (marks >= 0 that are stops)
 */
export function buildPattern(raw, stopIds, key) {
  const coords = decodePolyline(raw.enc, 6);
  const cum = cumulative(coords);
  const n = coords.length;
  const cruise = Float32Array.from(raw.cruise.length === n - 1 ? raw.cruise : new Array(n - 1).fill(12));
  // Valhalla speeds are averages incl. intersection delays; free-flow is a little higher.
  for (let i = 0; i < cruise.length; i++) cruise[i] = Math.min(31, cruise[i] * 1.25);
  const caps = new Float32Array(n);
  const pts = coords.map(c => c);
  for (let i = 0; i < n; i++) {
    let v = Math.min(cruise[i - 1] ?? 99, cruise[i] ?? 99);
    if (i > 0 && i < n - 1) {
      const a = along(coords, cum, Math.max(0, cum[i] - 10), i).p;
      const b = along(coords, cum, Math.min(cum[n - 1], cum[i] + 10), i).p;
      const r = circumradius(a, pts[i], b);
      v = Math.min(v, Math.max(2.2, Math.sqrt(LAT_ACC * r)));
    }
    caps[i] = v;
  }
  caps[0] = Math.min(caps[0], 6); caps[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) caps[i] = Math.min(caps[i], Math.sqrt(caps[i + 1] ** 2 + 2 * DECEL * (cum[i + 1] - cum[i])));
  const stopMarks = raw.marks.filter(m => m >= 0);
  const stops = stopIds.map((id, k) => ({ id, s: cum[stopMarks[k] ?? (k === 0 ? 0 : n - 1)] }));
  const junctions = raw.junctions.map(j => cum[j]).filter(s => s > 15 && s < cum[n - 1] - 15).sort((a, b) => a - b);
  // de-duplicate junctions closer than 40 m
  const jx = []; for (const s of junctions) if (!jx.length || s - jx[jx.length - 1] > 40) jx.push(s);
  const idx = new Map(); stops.forEach((st, k) => { if (!idx.has(st.id)) idx.set(st.id, []); idx.get(st.id).push(k); });
  const p = { key, coords, cum, length: cum[n - 1], cruise, caps, stops, junctions: jx, idx, engine: raw.engine, rtCache: new Map() };
  p.brgs = coords.map((c, i) => bearing(coords[Math.max(0, i - 1)], coords[Math.min(n - 1, i + 1)]));
  return p;
}

function circumradius(a, b, c) {
  const ab = fastDist(a, b), bc = fastDist(b, c), ca = fastDist(c, a);
  const s = (ab + bc + ca) / 2;
  const area = Math.sqrt(Math.max(0, s * (s - ab) * (s - bc) * (s - ca)));
  if (area < 1e-3) return 1e4;
  return (ab * bc * ca) / (4 * area);
}

/** Speed limit (m/s) at position s on pattern, using segment cruise and braking to next vertex cap. */
export function speedLimitAt(p, s, hint) {
  const { cum, caps, cruise } = p;
  let i = hint ?? 0;
  const n = cum.length;
  while (i < n - 2 && cum[i + 1] <= s) i++;
  while (i > 0 && cum[i] > s) i--;
  const brake = Math.sqrt(caps[i + 1] ** 2 + 2 * DECEL * Math.max(0, cum[i + 1] - s));
  return { v: Math.min(cruise[i] ?? 10, brake), i };
}

/**
 * Estimate run time profile: seconds from departure to each stop, with speedFactor (traffic),
 * stopping at every stop with a nominal dwell, and an allowance for junction delays.
 */
export function runtimeProfile(p, factor = 1, dwell = 9) {
  const k = Math.round(factor * 100);
  if (p.rtCache.has(k)) return p.rtCache.get(k);
  const out = new Float32Array(p.stops.length);
  let s = 0, v = 0, t = 0, hint = 0, si = 1, ji = 0;
  const dt = 0.5;
  const L = p.length;
  let guard = 0;
  while (s < L - 0.5 && guard++ < 2e6) {
    const target = si < p.stops.length ? p.stops[si].s : L;
    const lim = speedLimitAt(p, s, hint); hint = lim.i;
    const vStop = Math.sqrt(2 * DECEL * Math.max(0, target - s - 0.3));
    const vt = Math.min(lim.v * factor, vStop);
    v = v < vt ? Math.min(vt, v + ACCEL * dt) : vt;
    s += Math.max(v, 0.25) * dt; t += dt;
    while (ji < p.junctions.length && p.junctions[ji] <= s) { t += 6 / factor; ji++; } // expected junction delay
    if (s >= target - 0.5 && si < p.stops.length) {
      out[si] = t; s = target; v = 0;
      if (si < p.stops.length - 1) t += dwell;
      si++;
    }
  }
  for (; si < p.stops.length; si++) out[si] = t;
  p.rtCache.set(k, out);
  return out;
}

/** Deadhead (non-stop) run time in seconds. */
export function deadheadTime(p, factor = 1) {
  const key = 'dh' + Math.round(factor * 100);
  if (p.rtCache.has(key)) return p.rtCache.get(key);
  let s = 0, v = 0, t = 0, hint = 0; const dt = 1;
  while (s < p.length - 0.5) {
    const lim = speedLimitAt(p, s, hint); hint = lim.i;
    const vt = Math.min(lim.v * factor, Math.sqrt(2 * DECEL * Math.max(0, p.length - s)));
    v = v < vt ? Math.min(vt, v + ACCEL * dt) : vt;
    s += Math.max(v, 0.5) * dt; t += dt;
  }
  t += p.junctions.length * 8;
  p.rtCache.set(key, t);
  return t;
}

// ---------------- Geocoding ----------------
export async function searchPlaces(q) {
  const url = 'https://photon.komoot.io/api/?limit=7&q=' + encodeURIComponent(q);
  const res = await fetch(url);
  const js = await res.json();
  return js.features.map(f => {
    const p = f.properties;
    const label = [p.name, p.city !== p.name ? p.city : null, p.state, p.country].filter(Boolean).join(', ');
    return { label, type: p.osm_value || p.type, center: f.geometry.coordinates, extent: p.extent };
  });
}
