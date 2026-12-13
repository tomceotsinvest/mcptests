'use strict';
// ===== world raster, structures, buildings, props, collision =====
(function () {
const G = window.G, W = G.W, H = G.H, CS = G.CS, GW = W / CS, GH = H / CS;
const K = { PLOT: 0, ROAD: 1, PAVE: 2, WATER: 3, PARK: 4, RAIL: 5, RES: 6, BLD: 7, PLAZA: 8 }; G.K = K;
const wmul = (s, r) => { const a = s.split(',').map(x => x.split(':')); let t = 0; a.forEach(x => t += +x[1]); let v = r() * t; for (const x of a) { v -= +x[1]; if (v <= 0) return x[0]; } return 'plain'; };
G.buildWorld = function () {
  const rnd = G.rng(2024), kind = new Uint8Array(GW * GH); G.kind = kind; G.GW = GW; G.GH = GH;
  const at = (cx, cy) => (cx < 0 || cy < 0 || cx >= GW || cy >= GH) ? 9 : kind[cy * GW + cx];
  const stamp = (x0, y0, x1, y1, f) => { for (let cy = Math.max(0, Math.floor(y0 / CS)); cy <= Math.min(GH - 1, Math.floor(y1 / CS)); cy++) for (let cx = Math.max(0, Math.floor(x0 / CS)); cx <= Math.min(GW - 1, Math.floor(x1 / CS)); cx++) f(cx, cy, cx * CS + CS / 2, cy * CS + CS / 2); };
  // water: Thames, docks/lakes, canals (all OSM)
  const rp = G.river.pts, HW = G.RIVER_HW;
  for (let i = 0; i < rp.length - 1; i++) { const a = rp[i], b = rp[i + 1]; stamp(Math.min(a[0], b[0]) - HW - 14, Math.min(a[1], b[1]) - HW - 14, Math.max(a[0], b[0]) + HW + 14, Math.max(a[1], b[1]) + HW + 14, (cx, cy, x, y) => { if (G.dps(x, y, a[0], a[1], b[0], b[1]) < HW + 10) kind[cy * GW + cx] = K.WATER; }); }
  G.waters.forEach(w => stamp(w.x0 - CS, w.y0 - CS, w.x1 + CS, w.y1 + CS, (cx, cy, x, y) => { const h = CS / 2 + 3; if (G.pip(w.poly, x, y) || G.pip(w.poly, x - h, y - h) || G.pip(w.poly, x + h, y - h) || G.pip(w.poly, x - h, y + h) || G.pip(w.poly, x + h, y + h)) kind[cy * GW + cx] = K.WATER; }));
  G.canals.forEach(p => { for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], r = G.CANAL_HW; stamp(Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, (cx, cy, x, y) => { if (G.dps(x, y, a[0], a[1], b[0], b[1]) < r) kind[cy * GW + cx] = K.WATER; }); } });
  // parks
  G.parks.forEach(p => stamp(p.x0, p.y0, p.x1, p.y1, (cx, cy, x, y) => { if (kind[cy * GW + cx] === 0 && G.pip(p.poly, x, y)) kind[cy * GW + cx] = K.PARK; }));
  // rail corridors (reserved before roads/buildings; roads then cross on bridges or under viaducts)
  G.railPolys.forEach(r => { const p = r.p; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], h = Math.max(r.hw[i], r.hw[i + 1]) + 3; stamp(Math.min(a[0], b[0]) - h, Math.min(a[1], b[1]) - h, Math.max(a[0], b[0]) + h, Math.max(a[1], b[1]) + h, (cx, cy, x, y) => { if (G.dps(x, y, a[0], a[1], b[0], b[1]) < h && kind[cy * GW + cx] !== K.WATER) kind[cy * GW + cx] = K.RAIL; }); } });
  // roads
  G.buildRoads();
  const R = G.roads, N = R.nodes;
  R.edges.forEach(e => { const A = N[e.a], B = N[e.b], ext = e.w / 2 + e.pw; stamp(Math.min(A.x, B.x) - ext, Math.min(A.y, B.y) - ext, Math.max(A.x, B.x) + ext, Math.max(A.y, B.y) + ext, (cx, cy, x, y) => { const d = G.dps(x, y, A.x, A.y, B.x, B.y); const i = cy * GW + cx; if (d < e.w / 2) kind[i] = K.ROAD; else if (d < ext && kind[i] !== K.ROAD && (e.bridge || kind[i] !== K.WATER)) kind[i] = K.PAVE; }); });
  G.bridgeEdges = R.edges.filter(e => e.bridge);
  // nodes: junction discs
  N.forEach(n => { if (n.deg < 3 && !n.ring) return; const r = n.hw; stamp(n.x - r, n.y - r, n.x + r, n.y + r, (cx, cy, x, y) => { const i = cy * GW + cx; if (Math.hypot(x - n.x, y - n.y) < r - 2 && kind[i] !== K.WATER && kind[i] !== K.ROAD) kind[i] = K.PAVE; }); });
  // landmark footprints: shrink away from roads/rail/water so set-pieces never sit on infrastructure
  const bad = k => k === K.ROAD || k === K.PAVE || k === K.RAIL || k === K.WATER;
  G.lmFit = [];
  G.lms.forEach(l => { if (!l.w) return; let x0 = Math.ceil(l.x0 / CS), y0 = Math.ceil(l.y0 / CS), x1 = Math.floor(l.x1 / CS), y1 = Math.floor(l.y1 / CS);
    const cnt = (ax, ay, bx, by) => { let n = 0; for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) if (bad(at(x, y))) n++; return n; };
    for (let it = 0; it < 80 && x1 - x0 > 3 && y1 - y0 > 3; it++) { const sides = [cnt(x0, y0, x1, y0), cnt(x0, y1, x1, y1), cnt(x0, y0, x0, y1), cnt(x1, y0, x1, y1)]; const m = Math.max(...sides); if (!m) break; const i = sides.indexOf(m); if (i === 0) y0++; else if (i === 1) y1--; else if (i === 2) x0++; else x1--; }
    const left = cnt(x0, y0, x1, y1); const ow = l.w, oh = l.h; if (left || (x1 - x0 + 1) * CS < ow * 0.55 || (y1 - y0 + 1) * CS < oh * 0.55) { // relocate nearby at (up to) original size instead
      let best = null; for (const f of [1, 0.85, 0.7, 0.55]) { const cw = Math.max(4, Math.round(ow * f / CS)), ch = Math.max(4, Math.round(oh * f / CS)), bx = Math.round(l.x / CS - cw / 2), by = Math.round(l.y / CS - ch / 2); let bd = 1e9; for (let dy = -40; dy <= 40; dy += 1) for (let dx = -40; dx <= 40; dx += 1) { const d = dx * dx + dy * dy; if (d >= bd) continue; if (!cnt(bx + dx, by + dy, bx + dx + cw - 1, by + dy + ch - 1)) { bd = d; best = [bx + dx, by + dy, bx + dx + cw - 1, by + dy + ch - 1]; } } if (best) break; }
      if (!best) { G.lmFit.push([l.id, 'dropped']); l.w = 0; l.h = 0; return; } [x0, y0, x1, y1] = best; G.lmFit.push([l.id, 'moved']); }
    l.x0 = x0 * CS; l.y0 = y0 * CS; l.x1 = (x1 + 1) * CS; l.y1 = (y1 + 1) * CS; l.w = l.x1 - l.x0; l.h = l.y1 - l.y0; l.x = (l.x0 + l.x1) / 2; l.y = (l.y0 + l.y1) / 2; if (l.w < ow || l.h < oh) G.lmFit.push([l.id, Math.round(l.w) + 'x' + Math.round(l.h), 'from ' + ow + 'x' + oh]); });
  G.lms.forEach(l => { if (l.w) stamp(l.x0, l.y0, l.x1 - 1, l.y1 - 1, (cx, cy) => { const i = cy * GW + cx; if (kind[i] === 0 || kind[i] === K.PARK) kind[i] = K.RES; }); });
  // squares / circuses: set-pieces sit on the nearest open (non-road) ground
  G.rabts.forEach(r => { if (!bad(at(Math.floor(r.x / CS), Math.floor(r.y / CS)))) return; for (let d = CS; d < 220; d += CS) { let ok = null; for (let a = 0; a < 6.28 && !ok; a += 0.4) { const x = r.x + Math.cos(a) * d, y = r.y + Math.sin(a) * d; let fine = true; for (let q = -2; q <= 2 && fine; q++) for (let w = -2; w <= 2; w++) if (bad(at(Math.floor(x / CS) + q, Math.floor(y / CS) + w))) { fine = false; break; } if (fine) ok = [x, y]; } if (ok) { r.x = ok[0]; r.y = ok[1]; break; } } });
  // ---------- structures
  const blds = G.blds = []; const bh = G.bh = new Map(); const BC = 128;
  const addB = b => { b.id = blds.length; blds.push(b); for (let x = Math.floor(b.x / BC); x <= Math.floor((b.x + b.w) / BC); x++) for (let y = Math.floor(b.y / BC); y <= Math.floor((b.y + b.h) / BC); y++) { const k = x * 512 + y; let l = bh.get(k); if (!l) bh.set(k, l = []); l.push(b); } return b; };
  const free = (cx, cy, w, h, pad = 0) => { for (let y = cy - pad; y < cy + h + pad; y++) for (let x = cx - pad; x < cx + w + pad; x++) { const k = at(x, y); if (k !== 0 && k !== K.RES) return false; } return true; };
  const fillB = (cx, cy, w, h) => { for (let y = cy; y < cy + h; y++) for (let x = cx; x < cx + w; x++) kind[y * GW + x] = K.BLD; };
  const sideProbe = (x, y, w, h) => { // count adjacent road/pavement cells for each side (cell units)
    const r = { n: [], s: [], w: [], e: [] }; const ok = k => k === K.PAVE || k === K.ROAD;
    for (let i = 0; i < w; i++) { if (ok(at(x + i, y - 1))) r.n.push(i); if (ok(at(x + i, y + h))) r.s.push(i); } for (let j = 0; j < h; j++) { if (ok(at(x - 1, y + j))) r.w.push(j); if (ok(at(x + w, y + j))) r.e.push(j); } return r; };
  const doorFrom = (x, y, w, h, pr, prefer) => { // returns door {x,y,nx,ny} in world px or null
    let best = null, bl = 0; for (const s of ['n', 's', 'w', 'e']) { const l = pr[s].length; if (l > bl || (l === bl && l > 0 && rnd() < 0.5)) { bl = l; best = s; } }
    if (!best || bl < 2) return null; const arr = pr[best], m = arr[Math.floor(arr.length / 2)] + 0.5; const px = x * CS, py = y * CS, pw = w * CS, ph = h * CS;
    if (best === 'n') return { x: px + m * CS, y: py, nx: 0, ny: -1, side: 'n' }; if (best === 's') return { x: px + m * CS, y: py + ph, nx: 0, ny: 1, side: 's' };
    if (best === 'w') return { x: px, y: py + m * CS, nx: -1, ny: 0, side: 'w' }; return { x: px + pw, y: py + m * CS, nx: 1, ny: 0, side: 'e' }; };
  const carve = (door) => { let x = door.x + door.nx * 4, y = door.y + door.ny * 4; for (let i = 0; i < 70; i++) { const cx = Math.floor(x / CS), cy = Math.floor(y / CS), k = at(cx, cy); if (k === K.ROAD || k === K.PAVE) return true; if (k === K.WATER || k === 9) return false; for (let o = -1; o <= 1; o++) { const qx = cx + (door.ny ? o : 0), qy = cy + (door.nx ? o : 0); if (at(qx, qy) === K.PLOT || at(qx, qy) === K.PARK || at(qx, qy) === K.RES) kind[qy * GW + qx] = K.PAVE; } x += door.nx * CS; y += door.ny * CS; } return false; };
  // landmarks as structures
  G.lms.forEach(l => { if (!l.w) return; const b = addB({ x: l.x0, y: l.y0, w: l.w, h: l.h, lm: l.id, kind: l.st ? 'station' : 'landmark', name: l.n, ht: 40, st: l.st, col: '#999', seed: l.x });
    const cx = Math.round(l.x0 / CS), cy = Math.round(l.y0 / CS), cw = Math.round(l.w / CS), ch = Math.round(l.h / CS); fillB(cx, cy, cw, ch); if (l.st || l.id === 'bpal' || l.id === 'tol' || l.id === 'bps' || l.id === 'stp') { let d = doorFrom(cx, cy, cw, ch, sideProbe(cx, cy, cw, ch)); if (!d) { // nearest side to nearest road, carve
        const ne = G.nearEdge(l.x, l.y, 500); const s = ne ? { x: ne.x - l.x, y: ne.y - l.y } : { x: 0, y: 1 }; const hor = Math.abs(s.x) * l.h > Math.abs(s.y) * l.w; d = hor ? { x: s.x > 0 ? l.x1 : l.x0, y: l.y, nx: Math.sign(s.x), ny: 0, side: s.x > 0 ? 'e' : 'w' } : { x: l.x, y: s.y > 0 ? l.y1 : l.y0, nx: 0, ny: Math.sign(s.y), side: s.y > 0 ? 's' : 'n' }; carve(d); }
      b.door = d; } l.b = b; });
  // station kiosks
  G.stationList = Object.values(G.stn);
  G.stationList.forEach(s => {
    const lmB = G.lms.find(l => l.st === s.id && l.b); if (lmB) { s.b = lmB.b; s.door = lmB.b.door; s.big = true; lmB.b.stn = s.id; lmB.b.kind = 'station'; return; }
    const sizes = [[5, 4, 's'], [5, 4, 'n'], [4, 5, 'w'], [4, 5, 'e']]; let best = null, bd = 1e12; const cxs = Math.floor(s.x / CS), cys = Math.floor(s.y / CS);
    for (let R2 = 0; R2 < 2 && !best; R2++) { const rr = R2 ? 60 : 26; for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) { const d2 = dx * dx + dy * dy; if (d2 >= bd) continue; for (const [w, h, side] of sizes) { const x = cxs + dx, y = cys + dy; if (!free(x, y, w, h)) continue; const pr = sideProbe(x, y, w, h); if (pr[side].length >= 3) { bd = d2; best = { x, y, w, h, pr, side }; } } } }
    if (!best) { for (let r = 1; r < 90 && !best; r++) for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; if (free(cxs + dx, cys + dy, 5, 4)) { best = { x: cxs + dx, y: cys + dy, w: 5, h: 4, pr: sideProbe(cxs + dx, cys + dy, 5, 4), side: null, carve: 1 }; break; } } }
    const b = addB({ x: best.x * CS, y: best.y * CS, w: best.w * CS, h: best.h * CS, kind: 'station', stn: s.id, name: s.n + ' Station', ht: 14, col: '#5a5f6a', seed: s.x });
    fillB(best.x, best.y, best.w, best.h); let d = doorFrom(best.x, best.y, best.w, best.h, best.pr); if (!d) { d = { x: b.x + b.w / 2, y: b.y + b.h, nx: 0, ny: 1, side: 's' }; carve(d); } b.door = d; s.b = b; s.door = d;
  });
  // ---------- pack buildings
  const dgrid = new Uint8Array(Math.ceil(GW / 5) * Math.ceil(GH / 5)); const DW = Math.ceil(GW / 5); G.dists.forEach((_, i) => { });
  const dAt = (cx, cy) => { const k = (cy / 5 | 0) * DW + (cx / 5 | 0); if (!dgrid[k]) dgrid[k] = G.dists.indexOf(G.districtAt(cx * CS, cy * CS)) + 1; return G.dists[dgrid[k] - 1]; };
  G.distIdx = dAt;
  for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < GW; cx++) {
    if (kind[cy * GW + cx] !== 0) continue; const d = dAt(cx, cy), st = G.STY[d.sty]; const wmn = Math.min(st.w[0] / CS, 4), wmx = st.w[1] / CS, dmn = Math.min(st.d[0] / CS, 4), dmx = st.d[1] / CS;
    let run = 0; while (run < wmx * 1.6 && at(cx + run, cy) === 0) run++; if (run < wmn) continue;
    let w = Math.min(run, Math.round(wmn + rnd() * (wmx - wmn))); if (run - w < wmn) w = run;
    let dd = 999; for (let i = 0; i < w; i++) { let j = 0; while (j < dmx * 1.7 && at(cx + i, cy + j) === 0) j++; if (j < dd) dd = j; } if (dd < dmn) { if (dd >= 3 && w >= 3) { } else continue; }
    let h = Math.min(dd, Math.round(dmn + rnd() * (dmx - dmn))); if (dd - h < dmn) h = dd; if (h < 3) continue;
    const pr = sideProbe(cx, cy, w, h); const door = doorFrom(cx, cy, w, h, pr); const ht = st.ht[0] + rnd() * (st.ht[1] - st.ht[0]);
    const b = addB({ x: cx * CS, y: cy * CS, w: w * CS, h: h * CS, ht, col: st.pal[Math.floor(rnd() * st.pal.length)], roof: st.roof, sty: d.sty, dist: d.n, door, seed: Math.floor(rnd() * 1e6), kind: 'plain' });
    fillB(cx, cy, w, h);
  }
  // assign kinds
  blds.forEach(b => { if (b.kind !== 'plain' || !b.door) return; const st = G.STY[b.sty]; const k = wmul(st.k, rnd); b.kind = k; });
  const area = b => b.w * b.h; const nameFor = (k, r) => { const a = G.NAMES[k]; return a ? a[Math.floor(r() * a.length)] : k; };
  const setKind = (b, k, extra) => { b.kind = k; b.special = true; Object.assign(b, extra || {}); };
  const pickNear = (lat, lon, minA, ok) => { const c = G.ll(lat, lon); let best = null, bd = 1e12; blds.forEach(b => { if (!b.door || b.lm || b.stn || b.special) return; if (area(b) < minA) return; if (ok && !ok(b)) return; const q = Math.hypot(b.x + b.w / 2 - c[0], b.y + b.h / 2 - c[1]); if (q < bd) { bd = q; best = b; } }); return best; };
  const minA = { hospital: 6000, police: 3200, fire: 3600, cinema: 4000, museum: 5000, library: 3500, gym: 2400, dealer: 4500, mall: 8000, garage: 5000, warehouse: 4500, bank: 2200, super: 3000, hotel: 3000 };
  G.SPECIALS.forEach(s => { const b = pickNear(s[1], s[2], minA[s[0]] || 2500); if (b) setKind(b, s[0]); });
  G.propList = G.PROPS.map((p, i) => { const b = pickNear(p[1], p[2], p[0] === 'flats' ? 2200 : 1600, b => b.kind === 'plain' || b.kind === p[0] || true); if (b) setKind(b, p[0], { prop: { id: 'p' + i, name: p[3], price: p[4], rent: p[5] }, pname: p[3] }); return b ? { id: 'p' + i, name: p[3], price: p[4], rent: p[5], b, kind: p[0] } : null; }).filter(Boolean);
  blds.forEach(b => { if (b.lm || b.stn) return; if (b.kind === 'plain' || !b.door) { b.kind = 'plain'; return; } b.name = b.pname || nameFor(b.kind, rnd); if (b.kind === 'flats') b.name = (b.dist || 'London') + ' ' + G.NAMES.flats[Math.floor(rnd() * 5)]; b.hours = G.HOURS[b.kind] || [0, 24]; });
  // dead-end door on non-enterable
  // ---------- parks: paths, trees
  const trees = G.trees = [], P = G.props = { lamps: [], benches: [], bins: [], shelters: [], zebras: [], racks: [], boxes: [], posts: [], piers: [], billboards: [] };
  G.parks.forEach(p => { const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2; const c = [0, 0]; p.poly.forEach(q => { c[0] += q[0]; c[1] += q[1]; }); c[0] /= p.poly.length; c[1] /= p.poly.length; p.cx = c[0]; p.cy = c[1]; p.paths = []; const n = p.poly.length; const ent = []; for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 5))) ent.push(p.poly[i]); ent.forEach(q => { const m1 = [(q[0] + c[0]) / 2 + (rnd() - 0.5) * 30, (q[1] + c[1]) / 2 + (rnd() - 0.5) * 30]; p.paths.push(G.smooth([[q[0] * 0.92 + c[0] * 0.08, q[1] * 0.92 + c[1] * 0.08], m1, c.slice()], 6)); });
    const loop = p.poly.map(q => [q[0] * 0.8 + c[0] * 0.2, q[1] * 0.8 + c[1] * 0.2]); loop.push(loop[0]); if (p.x1 - p.x0 > 150 && p.y1 - p.y0 > 100) p.paths.push(G.smooth(loop, 4));
    p.pidx = new G.PolyIndex(p.paths, 64); const sp = 46; for (let y = p.y0; y < p.y1; y += sp) for (let x = p.x0; x < p.x1; x += sp) { const tx = x + rnd() * sp, ty = y + rnd() * sp; if (!G.pip(p.poly, tx, ty) || at(Math.floor(tx / CS), Math.floor(ty / CS)) !== K.PARK) continue; if (p.pidx.dist(tx, ty, 20) < 18) continue; if (p.lake && ((tx - p.lake.x) / (p.lake.rx + 14)) ** 2 + ((ty - p.lake.y) / (p.lake.ry + 14)) ** 2 < 1) continue; if (rnd() < 0.82) trees.push({ x: tx, y: ty, r: 11 + rnd() * 9, t: rnd() < 0.2 ? 1 : 0, s: rnd() }); }
    // benches on paths
    p.paths.forEach(pl => { for (let i = 2; i < pl.length - 2; i += 9) { const a = pl[i], b = pl[i + 1]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); P.benches.push({ x: a[0] - Math.sin(ang) * 9, y: a[1] + Math.cos(ang) * 9, a: ang }); } }); });
  // street furniture along edges
  R_props(rnd, at, trees, P);
  // bus-stop shelters are added later by transit; piers
  G.PIERS.forEach(pr => { const c = G.ll(pr[1], pr[2]); G.river.idx.dist(c[0], c[1], 400); P.piers.push({ n: pr[0], x: G.river.idx.nx, y: G.river.idx.ny, seg: G.river.idx.seg }); });
  // tree spatial hash
  G.th = new Map(); trees.forEach(t => { const k = Math.floor(t.x / 128) * 512 + Math.floor(t.y / 128); let l = G.th.get(k); if (!l) G.th.set(k, l = []); l.push(t); });
  console.log('world: buildings', blds.length, 'trees', trees.length, 'enterable', blds.filter(b => b.door && b.kind !== 'plain').length);
};
function R_props(rnd, at, trees, P) {
  const R = G.roads, N = R.nodes, K = G.K;
  const nearDoor = (x, y) => { for (let cx = Math.floor((x - 40) / 128); cx <= Math.floor((x + 40) / 128); cx++) for (let cy = Math.floor((y - 40) / 128); cy <= Math.floor((y + 40) / 128); cy++) { const l = G.bh.get(cx * 512 + cy); if (l) for (const b of l) if (b.door && Math.hypot(b.door.x + b.door.nx * 10 - x, b.door.y + b.door.ny * 10 - y) < 24) return true; } return false; };
  R.edges.forEach(e => { const A = N[e.a], B = N[e.b]; const cl = (n) => n.deg >= 3 ? n.hw + 10 : 14; const c0 = cl(A), c1 = cl(B); if (e.len < c0 + c1 + 20) return; const sty = G.STY[G.districtAt((A.x + B.x) / 2, (A.y + B.y) / 2).sty]; const lx = e.uy, ly = -e.ux; // left normal
    const off = e.w / 2 + e.pw * 0.55; const sp = e.cls === 'C' ? 110 : 85; let side = 1;
    for (let d = c0 + 14; d < e.len - c1 - 10; d += sp) { side = -side; const x = A.x + e.ux * d + lx * off * side, y = A.y + e.uy * d + ly * off * side; if (at(Math.floor(x / G.CS), Math.floor(y / G.CS)) !== K.PAVE) continue; P.lamps.push({ x, y, a: Math.atan2(-ly * side, -lx * side) }); }
    if (e.bridge) return;
    const treeP = ({ mayfair: .5, stucco: .6, pastel: .5, brick: .35, bloom: .6, gov: .35, camden: .2, oxford: .1, soho: .12, city: .15, dock: .4, south: .3, rail: .2, ware: .15, stone: .2 })[sty && G.STY && (G.districtAt((A.x + B.x) / 2, (A.y + B.y) / 2).sty)] || .2;
    for (let d = c0 + 30; d < e.len - c1 - 20; d += 38) { if (rnd() > treeP * 0.7) continue; const s2 = rnd() < 0.5 ? 1 : -1; const x = A.x + e.ux * d + lx * (e.w / 2 + e.pw * 0.5) * s2, y = A.y + e.uy * d + ly * (e.w / 2 + e.pw * 0.5) * s2; if (at(Math.floor(x / G.CS), Math.floor(y / G.CS)) !== K.PAVE || nearDoor(x, y)) continue; trees.push({ x, y, r: 9 + rnd() * 5, t: 0, s: rnd(), st: 1 }); }
    if (rnd() < 0.12 && e.len > 160) { const s2 = rnd() < .5 ? 1 : -1, d = e.len * (0.3 + rnd() * 0.4); const x = A.x + e.ux * d + lx * (e.w / 2 + e.pw * 0.8) * s2, y = A.y + e.uy * d + ly * (e.w / 2 + e.pw * 0.8) * s2; if (at(Math.floor(x / G.CS), Math.floor(y / G.CS)) === K.PAVE) P.benches.push({ x, y, a: Math.atan2(e.uy, e.ux) }); }
    if (rnd() < 0.05 && e.len > 140) { const s2 = rnd() < .5 ? 1 : -1, d = e.len * (0.3 + rnd() * 0.4); const x = A.x + e.ux * d + lx * (e.w / 2 + e.pw * 0.7) * s2, y = A.y + e.uy * d + ly * (e.w / 2 + e.pw * 0.7) * s2; if (at(Math.floor(x / G.CS), Math.floor(y / G.CS)) === K.PAVE && !nearDoor(x, y)) P.boxes.push({ x, y, a: Math.atan2(e.uy, e.ux), t: rnd() < .5 ? 'phone' : 'post' }); }
    // zebra near signalised ends
    [[A, 1], [B, -1]].forEach(([n, s]) => { if (n.deg >= 3 && !n.ring && e.len > c0 + c1 + 40 && (n.sig || rnd() < 0.25)) P.zebras.push({ e: e.id, n: n.id, d: (s === 1 ? n.hw + 8 : e.len - n.hw - 8) }); });
  });
  // bike rental racks
  [[51.5108,-0.1265],[51.5185,-0.0850],[51.5030,-0.1100],[51.5160,-0.1760],[51.4930,-0.1740],[51.5395,-0.1440],[51.5060,-0.0200],[51.4640,-0.1170],[51.5270,-0.0780],[51.5420,-0.0060],[51.5010,-0.1265]].forEach(p => { const c = G.ll(p[0], p[1]); const ne = G.nearEdge(c[0], c[1], 300, e => e.cls !== 'R' && !e.bridge); if (!ne) return; const e = ne.e; const lx = e.uy, ly = -e.ux; const s = ne.side > 0 ? -1 : 1; P.racks.push({ x: ne.x + lx * s * (e.w / 2 + e.pw * 0.55), y: ne.y + ly * s * (e.w / 2 + e.pw * 0.55), a: Math.atan2(e.uy, e.ux), n: 6 }); });
}
// ---------- collision
G.kindAt = (x, y) => { const cx = x / CS | 0, cy = y / CS | 0; return (cx < 0 || cy < 0 || cx >= GW || cy >= GH || x < 0 || y < 0) ? 9 : G.kind[cy * GW + cx]; };
G.onBridge = (x, y) => { for (const e of G.bridgeEdges) { const A = G.roads.nodes[e.a], B = G.roads.nodes[e.b]; if (G.dps(x, y, A.x, A.y, B.x, B.y) < e.w / 2 + e.pw) return true; } return false; };
G.bldsNear = (x, y, r, cb) => { const BC = 128; for (let cx = Math.floor((x - r) / BC); cx <= Math.floor((x + r) / BC); cx++) for (let cy = Math.floor((y - r) / BC); cy <= Math.floor((y + r) / BC); cy++) { const l = G.bh.get(cx * 512 + cy); if (l) for (const b of l) cb(b); } };
G.treesNear = (x, y, r, cb) => { for (let cx = Math.floor((x - r) / 128); cx <= Math.floor((x + r) / 128); cx++) for (let cy = Math.floor((y - r) / 128); cy <= Math.floor((y + r) / 128); cy++) { const l = G.th.get(cx * 512 + cy); if (l) for (const t of l) cb(t); } };
// push circle out of solids; returns {x,y,hit,nx,ny}
G.collide = (x, y, r, out) => {
  out = out || {}; let hit = 0, nx = 0, ny = 0; const px = x, py = y;
  G.bldsNear(x, y, r + 4, b => { const cx = G.clamp(x, b.x, b.x + b.w), cy = G.clamp(y, b.y, b.y + b.h); let dx = x - cx, dy = y - cy; const d2 = dx * dx + dy * dy; if (d2 >= r * r) return; if (d2 > 0.0001) { const d = Math.sqrt(d2); x = cx + dx / d * r; y = cy + dy / d * r; nx += dx / d; ny += dy / d; } else { const l = x - b.x, rr = b.x + b.w - x, t = y - b.y, bt = b.y + b.h - y; const m = Math.min(l, rr, t, bt); if (m === l) { x = b.x - r; nx -= 1; } else if (m === rr) { x = b.x + b.w + r; nx += 1; } else if (m === t) { y = b.y - r; ny -= 1; } else { y = b.y + b.h + r; ny += 1; } } hit = 1; });
  G.treesNear(x, y, r + 14, t => { const tr = t.st ? 3 : 4; const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy); if (d < r + tr && d > 0.001) { x = t.x + dx / d * (r + tr); y = t.y + dy / d * (r + tr); nx += dx / d; ny += dy / d; hit = 1; } });
  // rail + water cells
  let onBr;
  const cx0 = Math.floor((x - r) / CS), cx1 = Math.floor((x + r) / CS), cy0 = Math.floor((y - r) / CS), cy1 = Math.floor((y + r) / CS);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const k = (cx < 0 || cy < 0 || cx >= GW || cy >= GH) ? 5 : G.kind[cy * GW + cx]; if (k !== 5 && k !== 3) continue; if (k === 3 && !(x > 0)) continue; const bx = cx * CS, by = cy * CS; const qx = G.clamp(x, bx, bx + CS), qy = G.clamp(y, by, by + CS); const dx = x - qx, dy = y - qy; const d2 = dx * dx + dy * dy; if (k === 3) { if (onBr === undefined) onBr = G.onBridge(x, y) || G.onBridge(px, py); if (onBr) continue; } if (d2 < r * r && d2 > 0.0001) { const d = Math.sqrt(d2); x = qx + dx / d * r; y = qy + dy / d * r; nx += dx / d; ny += dy / d; hit = 1; } else if (d2 <= 0.0001) { const l = x - bx, rr = bx + CS - x, t = y - by, bt = by + CS - y; const m = Math.min(l, rr, t, bt); if (m === l) x = bx - r; else if (m === rr) x = bx + CS + r; else if (m === t) y = by - r; else y = by + CS + r; hit = 1; } }
  // river
  const rd = G.river.idx.dist(x, y, G.RIVER_HW + r + 8); if (rd < G.RIVER_HW + 3 + r && !G.onBridge(x, y)) { const dx = x - G.river.idx.nx, dy = y - G.river.idx.ny, d = Math.hypot(dx, dy) || 1; const tgt = G.RIVER_HW + 3 + r; x = G.river.idx.nx + dx / d * tgt; y = G.river.idx.ny + dy / d * tgt; nx += dx / d; ny += dy / d; hit = 1; }
  // lakes
  for (const p of G.parks) { const l = p.lake; if (!l || x < l.x - l.rx - 30 || x > l.x + l.rx + 30 || y < l.y - l.ry - 30 || y > l.y + l.ry + 30) continue; const ex = (x - l.x) / (l.rx + r), ey = (y - l.y) / (l.ry + r), q = ex * ex + ey * ey; if (q < 1) { const d = Math.sqrt(q) || 0.001; x = l.x + (x - l.x) / d; y = l.y + (y - l.y) / d; if (q < 0.0001) x += 2; hit = 1; nx += ex; ny += ey; } }
  if (x < 8) { x = 8; hit = 1; } if (y < 8) { y = 8; hit = 1; } if (x > G.W - 8) { x = G.W - 8; hit = 1; } if (y > G.H - 8) { y = G.H - 8; hit = 1; }
  out.x = x; out.y = y; out.hit = hit; const l = Math.hypot(nx, ny) || 1; out.nx = nx / l; out.ny = ny / l; return out;
};
G.solidPt = (x, y) => { let s = false; G.bldsNear(x, y, 1, b => { if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) s = true; }); if (s) return true; const k = G.kindAt(x, y); return k === 5 || k === 9; };
G.los = (x0, y0, x1, y1) => { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 10); for (let i = 1; i < n; i++) { const t = i / n; if (G.solidPt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false; } return true; };
})();
// ===== automated geometry validation (run in tests: G.validateWorld()) =====
(function () {
const G = window.G;
G.validateWorld = () => {
  const R = G.roads, N = R.nodes, out = { bldOnRoad: 0, bldOnRail: 0, bldOnWater: 0, bldInPark: 0, lmOnRoad: 0, roadComponents: 0, deadEndsInBld: 0, stationsOffLine: 0, tubeOnSurface: 0, samples: [] };
  const rectHit = (b, f) => { for (let y = b.y + 3; y < b.y + b.h - 2; y += 6) for (let x = b.x + 3; x < b.x + b.w - 2; x += 6) if (f(x, y)) return [x, y]; return null; };
  const onRoad = (x, y) => { const ne = G.nearEdge(x, y, 60); return ne && ne.d < ne.e.w / 2 - 1; };
  const onRail = (x, y) => { const d = G.railIdx.dist(x, y, 40), s = G.railIdx.seg; return s && d < G.railPolys[s[4]].hw[s[5]] - 2; };
  const onWater = (x, y) => G.riverDist(x, y, 120) < G.RIVER_HW - 2 || !!G.waterAt(x, y);
  for (const b of G.blds) { let p; if ((p = rectHit(b, onRoad))) { (b.lm ? out.lmOnRoad++ : out.bldOnRoad++); out.samples.length < 8 && out.samples.push(['road', b.name || b.kind, p]); } if ((p = rectHit(b, onRail))) { out.bldOnRail++; out.samples.length < 8 && out.samples.push(['rail', b.name || b.kind, p]); } if (rectHit(b, onWater)) out.bldOnWater++; if (!b.lm && rectHit(b, (x, y) => { const pk = G.parkAt(x, y); return pk && G.pip(pk.poly, x, y) && G.kindAt(x, y) !== G.K.BLD; })) out.bldInPark++; }
  // connectivity
  const seen = new Uint8Array(N.length); for (let s = 0; s < N.length; s++) { if (seen[s] || !N[s].e.length) continue; out.roadComponents++; const st = [s]; seen[s] = 1; while (st.length) { const n = st.pop(); for (const id of N[n].e) { const e = R.edges[id], m = e.a === n ? e.b : e.a; if (!seen[m]) { seen[m] = 1; st.push(m); } } } }
  for (const n of N) if (n.deg === 1) { let inB = false; G.bldsNear(n.x, n.y, 4, b => { if (n.x > b.x && n.x < b.x + b.w && n.y > b.y && n.y < b.y + b.h) inB = true; }); if (inB) out.deadEndsInBld++; }
  for (const L of G.lines) for (const s of L.stops) { const st = G.stn[s.id], q = L.poly[s.pi]; if (Math.hypot(q[0] - st.x, q[1] - st.y) > 260) { out.stationsOffLine++; out.samples.length < 8 && out.samples.push(['stn', L.id, s.id, Math.round(Math.hypot(q[0] - st.x, q[1] - st.y))]); } }
  for (const L of G.lines) if (L.t === 'tube') out.tubeOnSurface += L.surf.reduce((a, p) => a + G.polyLen(p), 0) | 0;
  return out;
};
})();
