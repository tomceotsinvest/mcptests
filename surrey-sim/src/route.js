// Route geometry: Cobham & Stoke d'Abernon → Wimbledon (up New Guildford Line, then the South West Main Line).
// Source data: OpenStreetMap (© OpenStreetMap contributors, ODbL) + EU-DEM elevation, preprocessed by tools/*.py
// into data/route.json. Local metres: OSM X = east, Y = north. World: x = X, z = -Y, y = height above sea level.
import * as THREE from 'three';

export const R = {};          // raw data
export const STATIONS = [];   // { name, short, s0, s1, stop, side: +1 right / -1 left, z }
export let LENGTH = 0;
const STEP = 5;
let PX, PZ, PY, YAW, N;

const smoothArr = (a, w) => { const n = a.length, c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + a[i]; return Float64Array.from(a, (_, i) => { const lo = Math.max(0, i - w), hi = Math.min(n, i + w + 1); return (c[hi] - c[lo]) / (hi - lo); }); };

export async function loadRoute(url = 'data/route.json') {
  Object.assign(R, await (await fetch(url)).json());
  N = R.path.length; LENGTH = (N - 1) * STEP;
  // light smoothing of the OSM node polyline (removes node-to-node kinks, keeps curves)
  PX = smoothArr(smoothArr(R.path.map(p => p[0]), 3), 3);
  PZ = smoothArr(smoothArr(R.path.map(p => -p[1]), 3), 3);
  PY = Float64Array.from(R.railZ);
  YAW = new Float64Array(N);
  for (let k = 0; k < N; k++) { const a = Math.max(0, k - 1), b = Math.min(N - 1, k + 1); YAW[k] = Math.atan2(-(PX[b] - PX[a]), -(PZ[b] - PZ[a])); }
  for (let k = 1; k < N; k++) { while (YAW[k] - YAW[k - 1] > Math.PI) YAW[k] -= 2 * Math.PI; while (YAW[k] - YAW[k - 1] < -Math.PI) YAW[k] += 2 * Math.PI; }
  buildSpeedProfile();
  const SHORT = { "Cobham & Stoke d'Abernon": 'Cobham', 'Hinchley Wood': 'Hinchley Wd' };
  const CRS = { "Cobham & Stoke d'Abernon": 'CSD', Oxshott: 'OXS', Claygate: 'CLA', 'Hinchley Wood': 'HYW', Surbiton: 'SUR', Berrylands: 'BRS', 'New Malden': 'NEM', 'Raynes Park': 'RAY', Wimbledon: 'WIM' };
  // 8-car trains (~164 m) need about 176 m of platform before the stop marker. Where the OSM outline of our
  // platform is shorter, it is lengthened at the country end (assumption: these stations take 8-car 455s).
  const NEED = 176;
  for (const st of R.stationInfo) if (st.s1 - st.s0 < NEED) {
    const pl = R.platforms.find(p => Math.abs(p.s0 - st.s0) < 0.5 && Math.abs(p.s1 - st.s1) < 0.5);
    st.s0 = st.s1 - NEED; if (pl) { pl.len0 = pl.s1 - pl.s0; pl.s0 = st.s0; pl.extended = true; }
  }
  for (const st of R.stationInfo) STATIONS.push({ name: st.name, short: SHORT[st.name] || st.name, code: CRS[st.name] || st.name.slice(0, 3).toUpperCase(), s0: st.s0, s1: st.s1, stop: st.stop, side: st.side === 'L' ? -1 : 1, mid: (st.s0 + st.s1) / 2 });
  buildSpatial();
  clipBuildingsToTracks();
  prepTerrain();
  buildDistField();
  return R;
}

// ---- path queries ----------------------------------------------------------
export function pathAt(s, o = {}) {
  const f = THREE.MathUtils.clamp(s / STEP, 0, N - 1.001), k = Math.floor(f), t = f - k;
  o.x = PX[k] + (PX[k + 1] - PX[k]) * t; o.z = PZ[k] + (PZ[k + 1] - PZ[k]) * t; o.y = PY[k] + (PY[k + 1] - PY[k]) * t;
  o.yaw = YAW[k] + (YAW[k + 1] - YAW[k]) * t;
  const k0 = Math.max(0, k - 4), k1 = Math.min(N - 1, k + 5);
  o.curv = (YAW[k1] - YAW[k0]) / ((k1 - k0) * STEP);     // +ve = turning left
  o.grade = (PY[k1] - PY[k0]) / ((k1 - k0) * STEP);
  o.rx = Math.cos(o.yaw); o.rz = -Math.sin(o.yaw);      // unit vector to the right of travel
  o.fx = -Math.sin(o.yaw); o.fz = -Math.cos(o.yaw);     // forward
  return o;
}
const _p = {};
// world position of a point at distance s, lateral u (right +), height dy above rail
export function worldAt(s, u = 0, dy = 0, v = new THREE.Vector3()) { pathAt(s, _p); return v.set(_p.x + _p.rx * u, _p.y + dy, _p.z + _p.rz * u); }
export function railY(s) { const f = THREE.MathUtils.clamp(s / STEP, 0, N - 1.001), k = Math.floor(f); return PY[k] + (PY[k + 1] - PY[k]) * (f - k); }
export function speedLimitAt(s) { const k = THREE.MathUtils.clamp(Math.round(s / STEP), 0, N - 1); return SPD[k]; }
// Line speed: OSM maxspeed where tagged; on curves additionally limited to what ~1.5 m/s² of
// (cant + cant deficiency) allows, rounded down to 5 mph. Short higher-speed islands are removed.
let SPD;
function buildSpeedProfile() {
  const osm = s => { for (const [a, b, v] of R.speed) if (s >= a && s < b) return v; return 75; };
  const raw = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    let c = 0; for (let j = Math.max(1, k - 8); j <= Math.min(N - 2, k + 8); j++) c = Math.max(c, Math.abs(YAW[j + 1] - YAW[j - 1]) / (2 * STEP));
    const lc = c > 1e-5 ? Math.floor(Math.sqrt(1.5 / c) * 2.23694 / 5) * 5 : 999;
    raw[k] = Math.min(osm(k * STEP), lc);
  }
  SPD = new Float32Array(N);
  for (let k = 0; k < N; k++) { let m = 999; for (let j = Math.max(0, k - 30); j <= Math.min(N - 1, k + 30); j++) m = Math.min(m, raw[j]); SPD[k] = m; }
  // remove short (<350 m) higher islands
  for (let pass = 0; pass < 3; pass++) { let k = 0; while (k < N) { let e = k; while (e + 1 < N && SPD[e + 1] === SPD[k]) e++; if ((e - k + 1) * STEP < 350 && k > 0 && e < N - 1) { const lo = Math.min(SPD[k - 1], SPD[e + 1]); if (lo < SPD[k]) for (let j = k; j <= e; j++) SPD[j] = lo; } k = e + 1; } }
}
export function stationAt(s, margin = 0) { return STATIONS.find(st => s > st.s0 - margin && s < st.s1 + margin); }

// ---- spatial hash of track samples (our line + every other OSM track) ---------
// each sample: x, z (world), y (rail top), line id, bridge flag; used for terrain carving and (s,u) lookup.
const CELL = 30; const grid = new Map(); export const LINES = [];
const ck = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
function addSample(smp) { const k = ck(smp.x, smp.z); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(smp); }
function buildSpatial() {
  // our line
  LINES.push({ id: 0, ours: true, bridge: false });
  for (let k = 0; k < N; k++) addSample({ x: PX[k], z: PZ[k], y: PY[k], s: k * STEP, line: 0, k, bridge: R.railBridges.some(([a, b]) => k * STEP > a && k * STEP < b) });
  // other tracks: resampled every ~4 m with interpolated heights
  for (const t of R.tracks) {
    if (t.main) continue;
    const pts = [], id = LINES.length;
    for (let i = 0; i < t.pts.length - 1; i++) {
      const [ax, ay] = t.pts[i], [bx, by] = t.pts[i + 1], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 4));
      for (let j = 0; j < n; j++) { const f = j / n; pts.push({ x: ax + (bx - ax) * f, z: -(ay + (by - ay) * f), y: t.z[i] + (t.z[i + 1] - t.z[i]) * f }); }
    }
    const l = t.pts.at(-1); pts.push({ x: l[0], z: -l[1], y: t.z.at(-1) });
    LINES.push({ id, ours: false, bridge: t.bridge, svc: t.svc, pts, osm: t.id });
    pts.forEach((p, i) => addSample({ ...p, line: id, k: i, bridge: t.bridge }));
  }
}
// nearest track sample(s) to a world point; returns { d, y, line, bridge, s?, u? } using segment projection
export function nearestTrack(x, z, maxD = 90, skipBridges = false, onlyLine = -1) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), r = Math.ceil(maxD / CELL);
  let best = null, bd = maxD * maxD;
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
    const a = grid.get(`${cx + i},${cz + j}`); if (!a) continue;
    for (const p of a) { if (skipBridges && p.bridge) continue; if (onlyLine >= 0 && p.line !== onlyLine) continue; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p; } }
  }
  if (!best) return null;
  // refine against the neighbouring segment
  const line = LINES[best.line], arr = line.ours ? null : line.pts;
  const get = k => line.ours ? { x: PX[k], z: PZ[k], y: PY[k] } : arr[k];
  const nmax = line.ours ? N : arr.length;
  let res = { d: Math.sqrt(bd), y: best.y, line: best.line, bridge: best.bridge, k: best.k, t: 0 };
  for (const k2 of [best.k - 1, best.k]) {
    if (k2 < 0 || k2 + 1 >= nmax) continue;
    const A = get(k2), B = get(k2 + 1), dx = B.x - A.x, dz = B.z - A.z, ll = dx * dx + dz * dz || 1;
    const t = THREE.MathUtils.clamp(((x - A.x) * dx + (z - A.z) * dz) / ll, 0, 1), qx = A.x + dx * t, qz = A.z + dz * t, d = Math.hypot(x - qx, z - qz);
    if (d <= res.d + 1e-6) { const cr = dx * (z - A.z) - dz * (x - A.x); res = { d, y: A.y + (B.y - A.y) * t, line: best.line, bridge: best.bridge, k: k2, t, side: cr > 0 ? 1 : -1 }; }
  }
  if (line.ours) { res.s = (res.k + res.t) * STEP; res.u = res.d * (res.side || 1); }
  return res;
}
// (s, u) of a world point relative to our line
export function project(x, z) { const r = nearestTrackOurs(x, z); return r; }
function nearestTrackOurs(x, z) {
  // coarse search over our samples via the hash, falling back to a scan
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = -1, bd = Infinity;
  for (let r = 1; r < 40 && best < 0; r += 3) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
    const a = grid.get(`${cx + i},${cz + j}`); if (!a) continue;
    for (const p of a) if (p.line === 0) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p.k; } }
  }
  if (best < 0) return { s: 0, u: 1e9 };
  let res = { s: best * STEP, u: Math.sqrt(bd) };
  for (const k2 of [best - 1, best]) {
    if (k2 < 0 || k2 + 1 >= N) continue;
    const dx = PX[k2 + 1] - PX[k2], dz = PZ[k2 + 1] - PZ[k2], ll = dx * dx + dz * dz;
    const t = THREE.MathUtils.clamp(((x - PX[k2]) * dx + (z - PZ[k2]) * dz) / ll, 0, 1), qx = PX[k2] + dx * t, qz = PZ[k2] + dz * t;
    const d = Math.hypot(x - qx, z - qz);
    if (d <= Math.abs(res.u) + 1e-6) { const cr = dx * (z - PZ[k2]) - dz * (x - PX[k2]); res = { s: (k2 + t) * STEP, u: cr > 0 ? d : -d }; }
  }
  return res;
}

// Some OSM footprints span the railway (e.g. "Surbiton Station" is one outline covering the booking hall, the
// subway under the tracks and the far-side entrance). Cut the track corridor out of any footprint that contains
// track, keeping the parts either side, so trains never run through a wall.
function clipBuildingsToTracks() {
  const inPoly = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const clip = (poly, keep) => { // Sutherland–Hodgman against one half-plane in (s,u)
    const out = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], ka = keep(a), kb = keep(b);
      if (ka) out.push(a); if (ka !== kb) { const fa = ka ? keep.f(a) : keep.f(a), fb = keep.f(b), t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
    return out; };
  const area = q => { let A = 0; for (let i = 0; i < q.length; i++) { const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % q.length]; A += x1 * y2 - x2 * y1; } return Math.abs(A / 2); };
  const out = [], P = {}; let cut = 0;
  for (const b of R.buildings) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of b.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const near = [];
    for (let cx = Math.floor((x0 - 40) / CELL); cx <= Math.floor((x1 + 40) / CELL); cx++) for (let cz = Math.floor((-y1 - 40) / CELL); cz <= Math.floor((-y0 + 40) / CELL); cz++) { const a = grid.get(`${cx},${cz}`); if (a) for (const q of a) if (!q.bridge) near.push(q); }
    if (!near.some(q => inPoly(q.x, -q.z, b.p))) { out.push(b); continue; }
    const su = b.p.map(([x, y]) => { const r = project(x, -y); return [r.s, r.u]; });
    const sMin = Math.min(...su.map(v => v[0])) - 3, sMax = Math.max(...su.map(v => v[0])) + 3;
    let uMin = Infinity, uMax = -Infinity;
    for (const q of near) { const r = project(q.x, q.z); if (r.s >= sMin && r.s <= sMax) { uMin = Math.min(uMin, r.u); uMax = Math.max(uMax, r.u); } }
    if (!isFinite(uMin)) { out.push(b); continue; }
    const lo = uMin - 3.3, hi = uMax + 3.3; cut++;
    const below = Object.assign(v => v[1] <= lo, { f: v => lo - v[1] }), above = Object.assign(v => v[1] >= hi, { f: v => v[1] - hi });
    for (const keep of [below, above]) {
      const piece = clip(su, keep); if (piece.length < 3) continue;
      const xy = piece.map(([sv, uv]) => { pathAt(sv, P); return [P.x + P.rx * uv, -(P.z + P.rz * uv)]; });
      if (area(xy) > 25) out.push({ ...b, p: xy });
    }
  }
  R.buildings = out; R.buildingsCut = cut;
}

// ---- terrain ------------------------------------------------------------------
let TG; // { G, x0, y0, nx, ny, h: Float32Array }
export const ROADMODS = []; // { kind:'under'|'over', pts:[{x,z,y}], hw, bbox }
function prepTerrain() {
  const T = R.terrain, h = new Float32Array(T.h.length);
  for (let i = 0; i < h.length; i++) h[i] = T.h[i] > -9000 ? T.h[i] / 10 : NaN;
  // fill holes outside the sampled corridor by diffusion
  for (let it = 0; it < 60; it++) {
    let changed = 0;
    for (let j = 0; j < T.ny; j++) for (let i = 0; i < T.nx; i++) {
      const id = j * T.nx + i; if (!isNaN(h[id])) continue; let a = 0, c = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= T.nx || jj >= T.ny) continue; const v = h[jj * T.nx + ii]; if (!isNaN(v)) { a += v; c++; } }
      if (c) { h[id] = a / c; changed++; }
    }
    if (!changed) break;
  }
  for (let i = 0; i < h.length; i++) if (isNaN(h[i])) h[i] = 20;
  TG = { G: T.G, x0: T.x0, y0: T.y0, nx: T.nx, ny: T.ny, h };
}
export const terrainBounds = () => ({ x0: TG.x0, x1: TG.x0 + (TG.nx - 1) * TG.G, y0: TG.y0, y1: TG.y0 + (TG.ny - 1) * TG.G });
// natural ground (DEM) at world x,z
export function natural(x, z) {
  const fx = THREE.MathUtils.clamp((x - TG.x0) / TG.G, 0, TG.nx - 1.001), fy = THREE.MathUtils.clamp((-z - TG.y0) / TG.G, 0, TG.ny - 1.001);
  const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, n = TG.nx, H = TG.h;
  return H[j * n + i] * (1 - a) * (1 - b) + H[j * n + i + 1] * a * (1 - b) + H[(j + 1) * n + i] * (1 - a) * b + H[(j + 1) * n + i + 1] * a * b;
}
// ground with railway earthworks + road ramps/underpasses applied
export const CESS = 0.62;           // cess below rail top
export function ground(x, z, opts = {}) {
  let h = natural(x, z);
  const t = nearestTrack(x, z, 110, true);
  if (t) {
    const f = t.y - CESS, e = Math.max(0, t.d - 3.0);
    h = Math.min(Math.max(h, f - e * 0.62), f + e * 0.55); // embankment / cutting side slopes
    if (opts.out) opts.out.track = t;
  }
  if (opts.nomods) return h;
  for (const m of ROADMODS) {
    if (x < m.bx0 || x > m.bx1 || z < m.bz0 || z > m.bz1) continue;
    const q = roadQuery(m, x, z); if (!q) continue;
    if (m.kind === 'under') { if (q.d < m.hw + 0.6) h = Math.min(h, q.y); }
    else if (m.kind === 'over' && !(t && t.d < m.span)) { if (q.d < m.hw + 1.2) h = Math.max(h, q.y - 0.05); else h = Math.max(h, q.y - (q.d - m.hw - 1.2) * 0.6); }
  }
  return h;
}
export function roadQuery(m, x, z) {
  let best = null, bd = Infinity;
  for (let i = 0; i < m.pts.length - 1; i++) {
    const A = m.pts[i], B = m.pts[i + 1], dx = B.x - A.x, dz = B.z - A.z, ll = dx * dx + dz * dz || 1;
    const t = THREE.MathUtils.clamp(((x - A.x) * dx + (z - A.z) * dz) / ll, 0, 1), d = Math.hypot(x - A.x - dx * t, z - A.z - dz * t);
    if (d < bd) { bd = d; best = { d, y: A.y + (B.y - A.y) * t }; }
  }
  return bd < m.hw + 40 ? best : null;
}

// coarse unsigned distance-to-our-line field (8 m cells) for fast culling/placement decisions
let DF;
function buildDistField() {
  const b = terrainBounds(), C = 8, nx = Math.ceil((b.x1 - b.x0) / C) + 1, ny = Math.ceil((b.y1 - b.y0) / C) + 1;
  const d = new Float32Array(nx * ny).fill(1e4), sArr = new Float32Array(nx * ny), RAD = 720;
  for (let k = 0; k < N; k += 3) {
    const ci = Math.round((PX[k] - b.x0) / C), cj = Math.round((-PZ[k] - b.y0) / C), r = Math.ceil(RAD / C);
    for (let j = Math.max(0, cj - r); j <= Math.min(ny - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(nx - 1, ci + r); i++) {
      const dx = b.x0 + i * C - PX[k], dy = b.y0 + j * C + PZ[k], dd = dx * dx + dy * dy, id = j * nx + i;
      if (dd < d[id]) { d[id] = dd; sArr[id] = k * STEP; }
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]);
  DF = { b, C, nx, ny, d, s: sArr };
}
// approximate { d, s } (accurate to a few metres; use project() when exact lateral offset matters)
export function approxDist(x, z) {
  const i = Math.round((x - DF.b.x0) / DF.C), j = Math.round((-z - DF.b.y0) / DF.C);
  if (i < 0 || j < 0 || i >= DF.nx || j >= DF.ny) return { d: 1e4, s: 0 };
  const id = j * DF.nx + i; return { d: DF.d[id], s: DF.s[id] };
}
