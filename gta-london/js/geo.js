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
// round the corners of a polyline except at "keep" indices
G.roundPoly = (pts, keep, r = 70) => { const o = [pts[0]]; for (let i = 1; i < pts.length - 1; i++) { if (keep.has(i)) { o.push(pts[i]); continue; } const a = pts[i - 1], b = pts[i], c = pts[i + 1]; const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]); const rr = Math.min(r, l1 * 0.45, l2 * 0.45); const p = [b[0] + (a[0] - b[0]) / l1 * rr, b[1] + (a[1] - b[1]) / l1 * rr], q = [b[0] + (c[0] - b[0]) / l2 * rr, b[1] + (c[1] - b[1]) / l2 * rr]; for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; o.push([u * u * p[0] + 2 * u * t * b[0] + t * t * q[0], u * u * p[1] + 2 * u * t * b[1] + t * t * q[1]]); } } o.push(pts[pts.length - 1]); return o; };
G.polyLen = pts => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };

// --- river (OpenStreetMap Thames centreline, see tools/build_map.py)
const O = G.OSM, pairs = a => { const o = []; for (let i = 0; i < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
const rp = pairs(O.thames);
G.river = { pts: rp, idx: new G.PolyIndex([rp], 128), hw: G.RIVER_HW };
G.riverDist = (x, y, m = 400) => G.river.idx.dist(x, y, m);
// --- other water: docks, lakes, reservoirs (polygons) and canals (polylines)
const bbox = poly => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; poly.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }); return { x0, y0, x1, y1 }; };
G.waters = O.water.map(w => { const poly = pairs(w.p); return Object.assign({ n: w.n, poly }, bbox(poly)); });
G.canals = O.canals.map(pairs); G.canalIdx = new G.PolyIndex(G.canals, 128); G.CANAL_HW = 9;
G.waterAt = (x, y) => { for (const w of G.waters) if (x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1 && G.pip(w.poly, x, y)) return w; return null; };
// --- parks: OSM polygons; hand-drawn fallbacks only where OSM has none
const osmParks = O.parks.map(p => { const poly = pairs(p.p); return Object.assign({ n: p.n, k: p.k, poly, lake: null }, bbox(poly)); });
const covered = (x, y) => osmParks.some(p => x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1 && G.pip(p.poly, x, y));
// --- parks
const handParks = G.PARKS.map(p => { let poly; if (p.ell) { const c = G.ll(p.ell[0], p.ell[1]), rx = p.ell[3] * 44444, ry = p.ell[2] * 71375; poly = []; for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; poly.push([c[0] + Math.cos(a) * rx, c[1] + Math.sin(a) * ry]); } } else poly = p.p.map(q => G.ll(q[0], q[1])); const xs = poly.map(q => q[0]), ys = poly.map(q => q[1]); let lake = null; if (p.lake) { const c = G.ll(p.lake[0], p.lake[1]); lake = { x: c[0], y: c[1], rx: p.lake[2], ry: p.lake[3] }; } return { n: p.n, poly, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), lake }; });
G.parks = osmParks.concat(handParks.filter(p => { const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2; if (covered(cx, cy)) return false; p.lake = null; return true; }));
G.parkAt = (x, y) => { for (const p of G.parks) if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1 && G.pip(p.poly, x, y)) return p; return null; };
// --- districts
G.dists = G.DIST.map(d => { const c = G.ll(d[1], d[2]); return { n: d[0], x: c[0], y: c[1], sty: d[3], ped: d[4], trf: d[5], blk: d[6] }; });
G.districtAt = (x, y) => { let b = null, bd = 1e12; for (const d of G.dists) { const q = (d.x - x) ** 2 + (d.y - y) ** 2; if (q < bd) { bd = q; b = d; } } return b; };
// --- stations: a reduced, well-spaced network (key interchanges + termini)
G.KEEP_STN = ['PAD', 'NHG', 'SKN', 'VIC', 'WES', 'CHX', 'WAT', 'PIC', 'OXC', 'BAK', 'TCR', 'EUS', 'KXG', 'CAM', 'BNK', 'LST', 'LBG', 'THL', 'ELE', 'CWF', 'STR', 'GRW', 'CLJ', 'BRX'];
G.STN = G.STN.filter(s => G.KEEP_STN.includes(s.id));
G.stn = {}; G.STN.forEach(s => { const c = G.ll(s.ll[0], s.ll[1]); s.x = c[0]; s.y = c[1]; s.lines = []; G.stn[s.id] = s; });
// --- landmarks
G.lms = G.LM.map(l => { const c = G.ll(l.ll[0], l.ll[1]); const o = Object.assign({}, l, { x: c[0], y: c[1] }); o.x0 = c[0] - l.w / 2; o.x1 = c[0] + l.w / 2; o.y0 = c[1] - l.h / 2; o.y1 = c[1] + l.h / 2; return o; });
G.lmById = {}; G.lms.forEach(l => G.lmById[l.id] = l);
// --- lines: alignments routed along OpenStreetMap track geometry (tools/build_map.py)
G.lines = G.LINES.map(L0 => {
  const L = Object.assign({}, L0, { s: L0.s.slice() });
  if (L.id === 'JUB') L.s.splice(L.s.indexOf('CNW') + 1, 0, 'CWF');
  const ss = L.s.filter(id => G.stn[id]); if (ss.length < 2) return null; L.s = ss;
  const src = G.OSM.lines[L.id]; if (!src) return null;
  const M = G.MODE[L.t]; const line = Object.assign({}, L, { k: M.k, mode: M });
  const poly = pairs(src.p), tf = src.t.slice();
  // tube: short surface glimpses are covered ways -> treat as tunnel; Underground never drawn on streets unless a real open section
  const fixRuns = (want, minLen) => { let i = 0; while (i < tf.length) { if (tf[i] !== want) { i++; continue; } let j = i, len = 0; while (j + 1 < tf.length && tf[j + 1] === want) { len += Math.hypot(poly[j + 1][0] - poly[j][0], poly[j + 1][1] - poly[j][1]); j++; } if (len < minLen) for (let k = i; k <= j; k++) tf[k] = want ? 0 : 1; i = j + 1; } };
  if (L.t === 'tube') fixRuns(0, 700); else fixRuns(1, 40);
  line.poly = poly; let d = 0; const cum = [0];
  for (let i = 1; i < poly.length; i++) { d += Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]); cum.push(d); }
  line.cum = cum; line.len = d;
  line.tunAt = i => !!(tf[Math.max(0, Math.min(tf.length - 1, i))] && tf[Math.min(tf.length - 1, i + 1)]);
  // stops: sequential nearest search so a line passing a station twice snaps correctly
  const seq = L.loop ? ss.concat([ss[0]]) : ss; let from = 0;
  line.stops = seq.map((id, n) => { const st = G.stn[id]; let k = from, bd = 1e12; const to = n === 0 ? Math.min(poly.length, 400) : poly.length; for (let j = from; j < to; j++) { const q = Math.hypot(poly[j][0] - st.x, poly[j][1] - st.y); if (q < bd - 1e-6) { bd = q; k = j; } else if (q > bd + 1500 && bd < 300) break; } from = k + 1; return { id, pi: k, d: cum[k] * line.k }; });
  line.D = d * line.k; if (L.loop) line.stops.pop();
  line.stops.forEach(s => { if (!G.stn[s.id].lines.includes(line)) G.stn[s.id].lines.push(line); });
  line.surf = []; let run = null; for (let i = 0; i < poly.length - 1; i++) { if (line.tunAt(i)) { run = null; continue; } if (!run) { run = [poly[i]]; line.surf.push(run); } run.push(poly[i + 1]); }
  line.pos = (ru) => { let dd = ru / line.k; if (L.loop) dd = ((dd % line.len) + line.len) % line.len; dd = G.clamp(dd, 0, line.len); const c = line.cum; let lo = 1, hi = c.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < dd) lo = m + 1; else hi = m; } const i = lo; const t = (dd - c[i - 1]) / ((c[i] - c[i - 1]) || 1); const a = poly[i - 1], b = poly[i]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0]), line.tunAt(i - 1)]; };
  return line;
}).filter(Boolean);
// surface rail corridors (OSM): polyline, tracks per point, level per point (0 grade, 1 viaduct/bridge, 2 cutting)
G.railPolys = G.OSM.rail.map(r => { const p = pairs(r.p); const hw = r.t.map(t => 7 + t * 4.5); return Object.assign({ p, t: r.t, e: r.e, hw }, bbox(p)); });
G.railIdx = new G.PolyIndex(G.railPolys.map(r => r.p), 128);
G.lineById = {}; G.lines.forEach(l => G.lineById[l.id] = l);
})();
