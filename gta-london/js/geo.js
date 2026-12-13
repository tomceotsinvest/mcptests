'use strict';
// ===== geometry helpers, river, parks, rails, landmarks =====
(function () {
const G = window.G;
G.dps = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; G._t = t; G._px = ax + dx * t; G._py = ay + dy * t; return Math.hypot(px - G._px, py - G._py); };
G.pip = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
G.segInt = (ax, ay, bx, by, cx, cy, dx, dy) => { const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy; const den = rx * sy - ry * sx; if (Math.abs(den) < 1e-9) return null; const qx = cx - ax, qy = cy - ay; return [(qx * sy - qy * sx) / den, (qx * ry - qy * rx) / den]; };
G.PolyIndex = class {
  constructor(polys, cell = 128) { this.c = cell; this.segs = []; this.h = new Map(); polys.forEach((pl, pi) => { for (let i = 0; i < pl.length - 1; i++) { const s = [pl[i][0], pl[i][1], pl[i + 1][0], pl[i + 1][1], pi, i]; const k = this.segs.push(s) - 1; const c = this.c; const x0 = Math.floor(Math.min(s[0], s[2]) / c), x1 = Math.floor(Math.max(s[0], s[2]) / c), y0 = Math.floor(Math.min(s[1], s[3]) / c), y1 = Math.floor(Math.max(s[1], s[3]) / c); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const key = x * 4096 + y; let a = this.h.get(key); if (!a) this.h.set(key, a = []); a.push(k); } } }); }
  dist(x, y, max = 300) { let best = max, bs = -1, bt = 0, bx = 0, by = 0; const c = this.c; const x0 = Math.floor((x - max) / c), x1 = Math.floor((x + max) / c), y0 = Math.floor((y - max) / c), y1 = Math.floor((y + max) / c); for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const a = this.h.get(cx * 4096 + cy); if (!a) continue; for (let i = 0; i < a.length; i++) { const s = this.segs[a[i]]; const d = G.dps(x, y, s[0], s[1], s[2], s[3]); if (d < best) { best = d; bs = a[i]; bt = G._t; bx = G._px; by = G._py; } } } this.seg = bs >= 0 ? this.segs[bs] : null; this.t = bt; this.nx = bx; this.ny = by; return best; }
};
G.smooth = (pts, n = 8) => { const o = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; o.push([0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3), 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]); } } o.push(pts[pts.length - 1]); return o; };
G.polyLen = pts => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };
G.pairs = a => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
G.bbox = poly => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of poly) { if (q[0] < x0) x0 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[0] > x1) x1 = q[0]; if (q[1] > y1) y1 = q[1]; } return { x0, y0, x1, y1 }; };
G.polyArea = p => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(a / 2); };
G.centroid = p => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };
// polyline sampler: cumulative lengths + position/tangent at distance
G.Path = class { constructor(pts) { this.p = pts; const c = [0]; let d = 0; for (let i = 1; i < pts.length; i++) { d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); c.push(d); } this.cum = c; this.len = d; }
  seg(d) { const c = this.cum; let lo = 1, hi = c.length - 1; if (d <= 0) return 1; if (d >= this.len) return hi; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < d) lo = m + 1; else hi = m; } return lo; }
  at(d, off = 0) { d = d < 0 ? 0 : d > this.len ? this.len : d; const i = this.seg(d), a = this.p[i - 1], b = this.p[i]; const L = (this.cum[i] - this.cum[i - 1]) || 1, t = (d - this.cum[i - 1]) / L; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; return [a[0] + (b[0] - a[0]) * t - uy * off, a[1] + (b[1] - a[1]) * t + ux * off, Math.atan2(uy, ux), i - 1]; }
  // offset polyline between d0..d1 (positive offset = right of travel direction in screen coords)
  offset(o, d0 = 0, d1 = this.len) { const p = this.p, out = [], dir = []; if (d1 - d0 < 0.5) return out; const s0 = this.at(d0, o); out.push(s0); dir.push([Math.cos(s0[2]), Math.sin(s0[2])]);
    for (let i = 1; i < p.length - 1; i++) { if (this.cum[i] <= d0 || this.cum[i] >= d1) continue; const a = p[i - 1], b = p[i], c = p[i + 1]; const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1; let nx = -((b[1] - a[1]) / l1 + (c[1] - b[1]) / l2), ny = (b[0] - a[0]) / l1 + (c[0] - b[0]) / l2; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl; const dot = Math.max(0.35, ((-(b[1] - a[1]) / l1) * nx + ((b[0] - a[0]) / l1) * ny)); out.push([b[0] + nx * o / dot, b[1] + ny * o / dot]); dir.push([(b[0] - a[0]) / l1, (b[1] - a[1]) / l1]); }
    const e1 = this.at(d1, o); out.push(e1); dir.push([Math.cos(e1[2]), Math.sin(e1[2])]);
    // drop points where a tight bend would fold the offset line back on itself
    const q = [out[0]]; for (let i = 1; i < out.length; i++) { const a = q[q.length - 1], b = out[i], d = dir[i]; if (i < out.length - 1 && (b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1] < 0) continue; q.push(b); } return q; }
  near(x, y) { let bd = 1e18, bs = 0; const p = this.p; for (let i = 1; i < p.length; i++) { const d = G.dps(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]); if (d < bd) { bd = d; bs = this.cum[i - 1] + G._t * (this.cum[i] - this.cum[i - 1]); } } return [bs, bd]; } };
G.tracePath = (c, pts) => { c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); };

const O = G.OSM, pairs = G.pairs, bbox = G.bbox; G.oname = i => i >= 0 ? O.names[i] : '';
// --- the Thames: riverbank polygon rings (fill even-odd) + centreline for boats
G.river = { rings: O.thames.map(pairs), pts: pairs(O.thames_c), hw: 0 };
G.river.idx = new G.PolyIndex([G.river.pts], 256); G.river.bank = new G.PolyIndex(G.river.rings.map(r => r.concat([r[0]])), 128);
G.river.rings.forEach(r => Object.assign(r, bbox(r)));
G.inRiver = (x, y) => { let c = false; for (const r of G.river.rings) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && G.pip(r, x, y)) c = !c; return c; };
G.riverDist = (x, y, m = 400) => G.river.idx.dist(x, y, m);
G.RIVER_HW = 0; // the river is a real polygon now
// --- other water: docks, lakes, ponds (polygons) and canals (polylines)
G.waters = O.areas.filter(a => a.k === 'water').map(w => { const poly = pairs(w.p); return Object.assign({ n: G.oname(w.n), poly }, bbox(poly)); });
G.canals = O.canals.map(pairs); G.canalIdx = new G.PolyIndex(G.canals, 128); G.CANAL_HW = 48; // Regent's Canal ~12 m wide
G.waterAt = (x, y) => { if (G.inRiver(x, y)) return G.river; for (const w of G.waters) if (x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1 && G.pip(w.poly, x, y)) return w; return null; };
// --- green & open space (OSM)
const GREEN = { park: 1, garden: 1, grass: 1, pitch: 1, play: 1, wood: 1 };
G.parks = O.areas.filter(a => GREEN[a.k]).map(p => { const poly = pairs(p.p); return Object.assign({ n: G.oname(p.n), k: p.k, poly, a: p.a, lake: null }, bbox(poly)); });
G.parkAt = (x, y) => { for (const p of G.parks) if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1 && G.pip(p.poly, x, y)) return p; return null; };
G.areas = O.areas.filter(a => a.k === 'paved' || a.k === 'parking' || a.k === 'cons').map(p => { const poly = pairs(p.p); return Object.assign({ n: G.oname(p.n), k: p.k, poly, a: p.a }, bbox(p.p.length ? poly : [[0, 0]])); });
// --- districts
G.dists = G.DIST.map(d => { const c = G.ll(d[1], d[2]); return { n: d[0], x: c[0], y: c[1], sty: d[3], ped: d[4], trf: d[5] }; });
G.districtAt = (x, y) => { let b = null, bd = 1e18; for (const d of G.dists) { const q = (d.x - x) ** 2 + (d.y - y) ** 2; if (q < bd) { bd = q; b = d; } } return b; };
// --- stations and lines: ONE source (tools/network.json -> G.OSM.net) for map, signs, displays, trains and planner
const NET = O.net;
G.STN = NET.stations.filter(s => !s.portal).map(s => ({ id: s.id, n: s.n, ll: s.ll, nr: !!s.nr }));
G.portals = {}; NET.stations.filter(s => s.portal).forEach(s => { const c = G.ll(s.ll[0], s.ll[1]); G.portals[s.id] = { id: s.id, n: '', x: c[0], y: c[1], portal: 1, lines: [] }; });
G.stn = {}; G.STN.forEach(s => { const c = G.ll(s.ll[0], s.ll[1]); s.x = c[0]; s.y = c[1]; s.lines = []; G.stn[s.id] = s; });
G.stnOrPortal = id => G.stn[id] || G.portals[id];
// --- landmarks (positions; footprints matched to OSM buildings in world.js)
G.lms = G.LM.map(l => { const c = G.ll(l.ll[0], l.ll[1]); return Object.assign({}, l, { x: c[0], y: c[1], w: 0, h: 0, x0: c[0], y0: c[1], x1: c[0], y1: c[1] }); });
G.lmById = {}; G.lms.forEach(l => G.lmById[l.id] = l);
const LV = { T: -2, C: -1, G: 0, E: 1 };
G.lines = NET.lines.map(L0 => {
  const src = O.lines[L0.id]; if (!src) return null;
  const M = G.MODE[L0.t === 'tl' ? 'nr' : L0.t];
  const L = { id: L0.id, n: L0.name, c: L0.col, t: L0.t === 'tl' ? 'nr' : L0.t, stock: L0.stock, plat: L0.plat, dest: L0.dest, s: L0.s.slice(), mode: M, k: 1 };
  const mkDir = d => { const pts = pairs(d.p); const lv = d.v.split('').map(ch => LV[ch]); // deep-level tube is never on the surface in this area
    if (L.plat === 'deep' || L.plat === 'modern' && L.t === 'tube') for (let i = 0; i < lv.length; i++) lv[i] = -2;
    if (L.t === 'elz') for (let i = 0; i < lv.length; i++) lv[i] = -2;
    // close tiny surface glimpses (covered ways) / tiny tunnels (over-bridges)
    for (let i = 0, n = lv.length; i < n;) { let j = i; while (j + 1 < n && lv[j + 1] === lv[i]) j++; let len = 0; for (let k = i; k < j; k++) len += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]); const prev = i > 0 ? lv[i - 1] : null, next = j + 1 < n ? lv[j + 1] : null; if (prev !== null && prev === next && len < (lv[i] === -2 ? 120 : 400)) for (let k = i; k <= j; k++) lv[k] = prev; i = j + 1; }
    const path = new G.Path(pts); path.lv = lv; return path; };
  const F = mkDir(src.f), B = mkDir(src.b); L.poly = F.p; L.cum = F.cum; L.len = F.len; L.F = F; L.B = B; L.lv = F.lv;
  // stops: sequential nearest search along each direction's path
  const snap = (path) => { let from = 0; return L.s.map(id => { const st = G.stnOrPortal(id); let k = from, bd = 1e18; for (let j = from; j < path.p.length; j++) { const q = Math.hypot(path.p[j][0] - st.x, path.p[j][1] - st.y); if (q < bd - 1e-6) { bd = q; k = j; } else if (q > bd + 4000 && bd < 1600) break; } from = k + 1; return { pi: k, d: path.cum[k], off: bd }; }); };
  const sf = snap(F), sb = snap(B);
  L.stops = L.s.map((id, i) => ({ id, pi: sf[i].pi, d: sf[i].d, dB: sb[i].d, portal: !!G.portals[id] }));
  L.D = F.len; L.loop = 0;
  L.stops.forEach(s => { const st = G.stnOrPortal(s.id); if (!st.lines.includes(L)) st.lines.push(L); });
  // map forward distance s -> point on the track used in direction dir (dir<0 runs on the 'b' track)
  const fToB = s => { const st = L.stops; if (s <= st[0].d) return st[0].dB + (s - st[0].d); for (let i = 1; i < st.length; i++) if (s <= st[i].d) { const f = (s - st[i - 1].d) / ((st[i].d - st[i - 1].d) || 1); return st[i - 1].dB + f * (st[i].dB - st[i - 1].dB); } const l = st[st.length - 1]; return l.dB + (s - l.d); };
  L.pos = (s, dir = 1) => { const path = dir < 0 ? B : F; const d = dir < 0 ? fToB(s) : s; const p = path.at(d); const i = p[3]; const lv = path.lv[Math.min(path.lv.length - 1, i + 1)] === path.lv[i] ? path.lv[i] : Math.max(path.lv[i], path.lv[Math.min(path.lv.length - 1, i + 1)]); return [p[0], p[1], dir < 0 ? p[2] + Math.PI : p[2], lv === -2, lv]; };
  L.tunAt = i => L.lv[Math.max(0, Math.min(L.lv.length - 1, i))] === -2;
  // surface runs (for maps)
  L.surf = []; let run = null; for (let i = 0; i < F.p.length - 1; i++) { if (F.lv[i] === -2) { run = null; continue; } if (!run) { run = [F.p[i]]; L.surf.push(run); } run.push(F.p[i + 1]); }
  return L;
}).filter(Boolean);
G.lineById = {}; G.lines.forEach(l => G.lineById[l.id] = l);
// --- surface rail tracks (every OSM track; v: 1 viaduct/bridge, 0 grade, -1 cutting) + platforms + train sheds
G.tracks = O.tracks.map(t => { const p = pairs(t.p); return Object.assign({ p, v: t.v, k: t.k, sv: t.sv, path: new G.Path(p) }, bbox(p)); });
G.trackIdx = new G.PolyIndex(G.tracks.map(t => t.p), 128);
G.plats = O.plats.map(q => { const p = pairs(q.p); return Object.assign({ p, area: !!q.a, ref: q.r }, bbox(p)); });
G.sheds = O.sheds.map(q => { const p = pairs(q.p); return Object.assign({ p, n: G.oname(q.n) }, bbox(p)); });
// compatibility for map drawing
G.railPolys = G.tracks.map(t => ({ p: t.p, e: t.p.map(() => t.v === 1 ? 1 : 0), t: t.p.map(() => 1), hw: t.p.map(() => 14), x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1 }));
G.railIdx = G.trackIdx;
})();
