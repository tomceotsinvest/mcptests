'use strict';
// ===== world: ground raster + elevation mask, OSM building footprints, props, collision =====
// Elevation model: ground (streets, pavements, parks, at-grade/cutting rail = fenced), decks (road bridges over water/rail, part of the ground walk layer),
// overhead (rail viaducts, train-shed roofs, building=roof canopies). Overhead structures never collide with the street beneath them except where they
// meet the ground (viaduct walls/piers away from streets). Underground lines have no surface presence.
(function () {
const G = window.G, W = G.W, H = G.H, CS = G.CS, GW = Math.ceil(W / CS), GH = Math.ceil(H / CS);
const K = { PLOT: 0, ROAD: 1, PAVE: 2, WATER: 3, PARK: 4, RAIL: 5, RES: 6, BLD: 7, PLAZA: 8 }; G.K = K;
const OV = { VIADUCT: 1, ROOF: 2, UNDER: 4 }; G.OV = OV;
const BC = 256; // building grid
const pairs = G.pairs;
G.buildWorld = function () {
  const rnd = G.rng(2024); G.GW = GW; G.GH = GH;
  G.buildRoads();
  const R = G.roads;
  // ---------- raster by layers (canvas at 1 px per cell)
  const kind = G.kind = new Uint8Array(GW * GH), elev = G.elev = new Uint8Array(GW * GH);
  const cv = document.createElement('canvas'); cv.width = GW; cv.height = GH; const c = cv.getContext('2d', { willReadFrequently: true });
  c.setTransform(1 / CS, 0, 0, 1 / CS, 0, 0); c.lineJoin = 'round'; c.lineCap = 'round';
  const layer = (draw, apply) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#000'; c.fillRect(0, 0, GW, GH); c.restore(); c.fillStyle = '#fff'; c.strokeStyle = '#fff'; draw(c); const d = c.getImageData(0, 0, GW, GH).data; for (let i = 0, j = 0; i < kind.length; i++, j += 4) if (d[j] > 127) apply(i); };
  const polyPath = (p, cx) => { cx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) cx.lineTo(p[i][0], p[i][1]); cx.closePath(); };
  const linePath = (p, cx) => { cx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) cx.lineTo(p[i][0], p[i][1]); };
  layer(x => { x.beginPath(); G.parks.forEach(p => polyPath(p.poly, x)); x.fill(); }, i => kind[i] = K.PARK);
  layer(x => { x.beginPath(); G.areas.forEach(a => { if (a.k !== 'cons') polyPath(a.poly, x); }); x.fill(); R.edges.forEach(e => { if (!e.walk) return; x.lineWidth = e.w; x.beginPath(); linePath(e.pts, x); x.stroke(); }); }, i => kind[i] = K.PLAZA);
  layer(x => { x.beginPath(); G.river.rings.forEach(r => polyPath(r, x)); x.fill('evenodd'); x.beginPath(); G.waters.forEach(w => polyPath(w.poly, x)); x.fill(); x.lineWidth = G.CANAL_HW * 2; G.canals.forEach(p => { x.beginPath(); linePath(p, x); x.stroke(); }); }, i => kind[i] = K.WATER);
  layer(x => { G.tracks.forEach(t => { if (t.v === 1) return; x.lineWidth = t.v < 0 ? 64 : 48; x.beginPath(); linePath(t.p, x); x.stroke(); }); G.plats.forEach(p => { if (!p.area) return; x.beginPath(); polyPath(p.p, x); x.fill(); }); }, i => kind[i] = K.RAIL);
  layer(x => { R.edges.forEach(e => { if (!e.car) return; x.lineWidth = e.w + e.pw * 2; x.beginPath(); linePath(e.pts, x); x.stroke(); }); }, i => { if (kind[i] !== K.ROAD) kind[i] = K.PAVE; });
  // ---------- buildings (real OSM footprints)
  const blds = G.blds = [], bh = G.bh = new Map();
  const addB = b => { b.id = blds.length; blds.push(b); for (let x = Math.floor(b.x / BC); x <= Math.floor((b.x + b.w) / BC); x++) for (let y = Math.floor(b.y / BC); y <= Math.floor((b.y + b.h) / BC); y++) { const k = x * 1024 + y; let l = bh.get(k); if (!l) bh.set(k, l = []); l.push(b); } return b; };
  const KMAP = { pub: 'rest', cafe: 'cafe', rest: 'rest', bank: 'bank', conv: 'conv', super: 'super', shop: 'shop', police: 'police', hospital: 'hospital', cinema: 'cinema', library: 'library', garage: 'garage', museum: 'museum', hotel: 'hotel' };
  G.OSM.blds.forEach(o => { const poly = pairs(o.p); const bb = G.bbox(poly); const b = { poly, holes: (o.in || []).map(pairs), x: bb.x0, y: bb.y0, w: bb.x1 - bb.x0, h: bb.y1 - bb.y0, okind: o.k, hm: o.h || 0, oname: G.oname(o.n), over: !!(o.f & 1), rs: o.rs, mat: o.m, ocol: o.col, units: (o.u || []).map(u => ({ x: u[0], y: u[1], k: KMAP[u[2]] || 'shop', pub: u[2] === 'pub', n: G.oname(u[3]) })), kind: 'plain' };
    const cc = G.centroid(poly); b.cx = cc[0]; b.cy = cc[1]; b.area = G.polyArea(poly); const d = G.districtAt(b.cx, b.cy); b.sty = d.sty; b.dist = d.n; b.seed = (b.cx * 13 + b.cy * 7) | 0;
    if (!b.hm) { const base = { city: 26, south: 18, stone: 20, gov: 20, oxford: 18, mayfair: 17, soho: 13, bloom: 15, stucco: 14, brick: 11, rail: 14, ware: 13 }[b.sty] || 14; const r = G.rng(b.seed)(); b.hm = Math.round(base * (0.75 + r * 0.6) * (b.okind === 'house' ? 0.7 : 1) * (b.area < 400 * 64 ? 0.85 : b.area > 4000 * 64 ? 1.25 : 1)); }
    b.ht = b.hm; addB(b); });
  layer(x => { x.beginPath(); blds.forEach(b => { if (!b.over) polyPath(b.poly, x); }); x.fill(); }, i => { if (kind[i] !== K.WATER) kind[i] = K.BLD; });
  // carriageways last: bridges and road decks override water/rail beneath
  layer(x => { R.edges.forEach(e => { if (!e.car) return; x.lineWidth = e.w; x.beginPath(); linePath(e.pts, x); x.stroke(); }); }, i => kind[i] = K.ROAD);
  layer(x => { R.edges.forEach(e => { if (!e.car || !e.bridge) return; x.lineWidth = e.w + e.pw * 2; x.beginPath(); linePath(e.pts, x); x.stroke(); }); }, i => { if (kind[i] !== K.ROAD) kind[i] = K.PAVE; });
  // overhead: viaducts (elevated tracks), train-shed roofs and canopies
  layer(x => { G.tracks.forEach(t => { if (t.v !== 1) return; x.lineWidth = 52; x.beginPath(); linePath(t.p, x); x.stroke(); }); }, i => elev[i] |= OV.VIADUCT);
  // street corridors that pass beneath viaducts (carriageway + pavements, footpaths through arches)
  layer(x => { R.edges.forEach(e => { if (e.bridge) return; x.lineWidth = e.car ? e.w + e.pw * 2 : Math.max(16, e.w); x.beginPath(); linePath(e.pts, x); x.stroke(); }); }, i => { if (elev[i] & OV.VIADUCT) elev[i] |= OV.UNDER; });
  layer(x => { x.beginPath(); G.sheds.forEach(s => polyPath(s.p, x)); blds.forEach(b => { if (b.over) polyPath(b.poly, x); }); x.fill(); }, i => elev[i] |= OV.ROOF);
  cv.width = 1; cv.height = 1;
  // ---------- doors: on the street-facing facade
  const streetK = k => k === K.PAVE || k === K.PLAZA || k === K.ROAD;
  const facade = (b, px, py) => { // best street-facing edge; if (px,py) given, nearest to that point
    const p = b.poly; let best = null, bs = -1e18; const n = p.length;
    for (let i = 0; i < n; i++) { const a = p[i], q = p[(i + 1) % n]; const dx = q[0] - a[0], dy = q[1] - a[1], L = Math.hypot(dx, dy); if (L < 24) continue; let nx = dy / L, ny = -dx / L; const mx = (a[0] + q[0]) / 2, my = (a[1] + q[1]) / 2; if (G.pip(p, mx + nx * 4, my + ny * 4)) { nx = -nx; ny = -ny; }
      let t = 0.5; if (px != null) { G.dps(px, py, a[0], a[1], q[0], q[1]); t = G.clamp(G._t, 12 / L, 1 - 12 / L); }
      const x = a[0] + dx * t, y = a[1] + dy * t; let s = 0; for (const o of [12, 22, 34]) if (streetK(G.kindAt(x + nx * o, y + ny * o))) { s = 1; break; } if (!s) continue;
      const score = px != null ? -Math.hypot(x - px, y - py) : Math.min(L, 160) + (G.kindAt(x + nx * 16, y + ny * 16) === K.PAVE ? 40 : 0);
      if (score > bs) { bs = score; best = { x, y, nx, ny, side: Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'e' : 'w') : (ny > 0 ? 's' : 'n'), L }; } }
    return best; };
  G.doorFor = facade;
  // kinds: OSM POIs inside the footprint decide what a building is; names are invented for businesses (no real brands)
  const pickName = (k, r) => { const a = G.NAMES[k]; return a ? a[Math.floor(r() * a.length)] : (G.KIND_LABEL[k] || k); };
  blds.forEach(b => { if (b.over) return; const r = G.rng(b.seed + 1);
    let k = null; if (b.units.length) { const order = ['hospital', 'police', 'cinema', 'museum', 'library', 'hotel', 'super', 'bank', 'rest', 'cafe', 'conv', 'shop', 'garage']; k = order.find(o => b.units.some(u => u.k === o)) || b.units[0].k; }
    else if (b.okind === 'hotel' || b.okind === 'hospital' || b.okind === 'museum') k = b.okind; else if (b.okind === 'office' && b.area > 3000 * 64 && r() < 0.35) k = 'office'; else if (b.okind === 'flats' && r() < 0.15) k = 'flats';
    if (!k) return; const u = b.units.find(u => u.k === k); const door = facade(b, u ? u.x : null, u ? u.y : null) || facade(b); if (!door) return;
    b.kind = k; b.door = door; b.pub = !!(u && u.pub); b.name = (k === 'museum' || k === 'hospital') && b.oname ? b.oname : pickName(k, r); b.hours = G.HOURS[k] || [0, 24]; });
  const pickNear = (lat, lon, minA, avoid) => { const c = G.ll(lat, lon); let best = null, bd = 1e18; G.bldsNear(c[0], c[1], 1600, b => { if (b.over || !b.poly || b.lm || b.stn || b.special || b.area < minA || (avoid && avoid(b))) return; const q = Math.hypot(b.cx - c[0], b.cy - c[1]); if (q < bd && (b.door || facade(b))) { bd = q; best = b; } }); return best; };
  const setKind = (b, k, extra) => { b.kind = k; b.special = true; b.door = b.door || facade(b); b.name = pickName(k, G.rng(b.seed + 5)); b.hours = G.HOURS[k] || [0, 24]; Object.assign(b, extra || {}); };
  const minA = { hospital: 90000, police: 30000, fire: 30000, cinema: 40000, museum: 60000, library: 40000, gym: 15000, dealer: 30000, mall: 90000, garage: 40000, warehouse: 40000, bank: 20000, super: 25000, hotel: 30000 };
  // ---------- landmarks: matched to the real OSM footprint (by name, else containing / nearest)
  G.lms.forEach(l => { if (l.rab || (l.dyn && !['shard', 'gherkin', 'bt'].includes(l.dyn) && !l.fp)) return; let best = null, bd = 1e18; G.bldsNear(l.x, l.y, 900, b => { if (b.over || !b.poly) return; const nm = l.fp && b.oname && b.oname.toLowerCase() === l.fp.toLowerCase(); const inside = G.pip(b.poly, l.x, l.y); const d = (nm ? 0 : inside ? 2000 : 6000) + Math.hypot(b.cx - l.x, b.cy - l.y); if (d < bd) { bd = d; best = b; } });
    if (best && (bd < 2600 || l.fp)) { const b = best; b.lm = l.id; b.lmd = l; if (l.h) b.hm = b.ht = l.h; b.name = l.n; if (b.kind === 'plain') b.kind = 'landmark'; l.b = b; l.x0 = b.x; l.y0 = b.y; l.x1 = b.x + b.w; l.y1 = b.y + b.h; l.w = b.w; l.h = b.h; if (l.dyn) b.dyn = l.dyn; } });
  G.SPECIALS.forEach(s => { const b = pickNear(s[1], s[2], minA[s[0]] || 15000); if (b) setKind(b, s[0]); });
  G.propList = G.PROPS.map((p, i) => { const b = pickNear(p[1], p[2], 8000); if (!b) return null; setKind(b, p[0], { prop: { id: 'p' + i, name: p[3], price: p[4], rent: p[5] } }); b.name = p[3]; b.pname = p[3]; return { id: 'p' + i, name: p[3], price: p[4], rent: p[5], b, kind: p[0] }; }).filter(Boolean);
  // tall buildings are drawn with perspective each frame (so towers read as vertical structures)
  blds.forEach(b => { if (b.poly && !b.over && b.hm >= 62 && !b.dyn) b.dyn = 'tower'; });
  G.dynBlds = blds.filter(b => b.dyn); G.dynLms = G.lms.filter(l => l.dyn && (!l.b || ['eye', 'column', 'clock', 'towerbridge'].includes(l.dyn)));
  // ---------- stations: real entrances (OSM subway entrances / station buildings)
  G.stationList = Object.values(G.stn); const ents = G.OSM.entr.map(([x, y, n]) => ({ x, y, n: G.oname(n) }));
  // entrance nodes that land in the carriageway (our road widths are estimates) are moved to the nearest pavement
  const footK = k => k === K.PAVE || k === K.PLAZA || k === K.PLOT; ents.forEach(e => { if (footK(G.kindAt(e.x, e.y))) return; for (let r = 8; r <= 160; r += 8) { let best = null; for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, x = e.x + Math.cos(a) * r, y = e.y + Math.sin(a) * r; if (footK(G.kindAt(x, y)) && footK(G.kindAt(x + Math.cos(a) * 16, y + Math.sin(a) * 16)) && !G.solidPt(x, y)) { best = [x + Math.cos(a) * 16, y + Math.sin(a) * 16]; break; } } if (best) { e.x = best[0]; e.y = best[1]; return; } } });
  G.stationList.forEach(s => { s.ents = ents.filter(e => Math.hypot(e.x - s.x, e.y - s.y) < 1040).sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y)).slice(0, 4);
    let sb = null, bd = 1e18; G.bldsNear(s.x, s.y, 1400, b => { if (b.over || !b.poly || (b.lm && b.lm !== 'stpan')) return; if (b.okind !== 'station' && !/station|terminal/i.test(b.oname)) return; const d = Math.hypot(b.cx - s.x, b.cy - s.y) - Math.sqrt(b.area) * 0.3; if (d < bd) { bd = d; sb = b; } });
    s.big = !!s.nr; let door = null, b = null;
    if (sb && (s.nr || !s.ents.length)) { door = facade(sb); if (door) { b = sb; sb.kind = 'station'; sb.stn = s.id; sb.name = s.n + ' Station'; sb.door = door; s.bld = sb; } }
    if (!door) { const e = s.ents[0] || null; let x = e ? e.x : s.x, y = e ? e.y : s.y; const ne = G.nearEdge(x, y, 600, ed => ed.car);
      if (G.solidPt(x, y) || !e) { if (ne) { const o = ne.e.w / 2 + ne.e.pw * 0.5; const a = ne.ang + Math.PI / 2 * (ne.side > 0 ? -1 : 1); x = ne.x + Math.cos(a) * o; y = ne.y + Math.sin(a) * o; } }
      let nx = 0, ny = 1; if (ne) { const dx = ne.x - x, dy = ne.y - y, L = Math.hypot(dx, dy) || 1; nx = dx / L; ny = dy / L; }
      door = { x, y, nx, ny, side: 's', street: 1 }; b = addB({ poly: null, x: x - 16, y: y - 16, w: 32, h: 32, cx: x, cy: y, kind: 'station', stn: s.id, name: s.n + ' Station', ht: 0, hm: 0, entrance: 1, door, seed: 1, units: [], holes: [], over: true, area: 0 }); }
    s.b = b; s.door = door; s.doors = [door].concat(s.ents.slice(1).map(e => ({ x: e.x, y: e.y, nx: door.nx, ny: door.ny, street: 1 }))); });
  // ---------- trees: real OSM street trees; parks get extra planting where OSM has none
  const trees = G.trees = [], P = G.props = { lamps: [], benches: [], bins: [], shelters: [], zebras: [], racks: [], boxes: [], posts: [], piers: [], billboards: [] };
  G.th = new Map(); const addT = t => { const k = Math.floor(t.x / 256) * 1024 + Math.floor(t.y / 256); let l = G.th.get(k); if (!l) G.th.set(k, l = []); l.push(t); trees.push(t); };
  const tp = G.OSM.trees; for (let i = 0; i < tp.length; i += 2) { const x = tp[i], y = tp[i + 1], k = G.kindAt(x, y); if (k === K.ROAD || k === K.BLD || k === K.WATER || k === K.RAIL) continue; const r = G.rng(x * 3 + y)(); addT({ x, y, r: 26 + r * 22, t: r < 0.18 ? 1 : 0, s: r, st: k === K.PAVE ? 1 : 0 }); }
  const near = (x, y, d) => { let f = false; G.treesNear(x, y, d, t => { if (!f && Math.hypot(t.x - x, t.y - y) < d) f = true; }); return f; };
  G.parks.forEach(p => { p.paths = []; if (p.k !== 'park' && p.k !== 'wood' && p.k !== 'garden') return; const sp = p.k === 'wood' ? 90 : 150; for (let y = p.y0; y < p.y1; y += sp) for (let x = p.x0; x < p.x1; x += sp) { const tx = x + rnd() * sp, ty = y + rnd() * sp; if (G.kindAt(tx, ty) !== K.PARK || !G.pip(p.poly, tx, ty) || near(tx, ty, 120)) continue; if (rnd() < 0.55) addT({ x: tx, y: ty, r: 30 + rnd() * 26, t: rnd() < 0.15 ? 1 : 0, s: rnd() }); } });
  // ---------- street furniture along kerbs (spacing in metres)
  R.edges.forEach(e => { if (!e.car || e.cls === 'S' || e.len < 120) return; const A = R.nodes[e.a], B = R.nodes[e.b]; const c0 = A.cdeg >= 3 ? A.hw + 40 : 24, c1 = B.cdeg >= 3 ? B.hw + 40 : 24; const off = e.w / 2 + Math.min(e.pw * 0.75, e.pw - 5); let side = 1; const sp = e.cls === 'C' ? 30 * 8 : 26 * 8;
    for (let d = c0; d < e.len - c1; d += sp) { side = -side; const p = e.path.at(d, off * side); if (G.kindAt(p[0], p[1]) !== K.PAVE) continue; P.lamps.push({ x: p[0], y: p[1], a: p[2] - side * Math.PI / 2 }); }
    if (e.bridge) return; const rr = G.rng(e.id * 17);
    if (rr() < 0.06 && e.len > 400) { const s2 = rr() < .5 ? 1 : -1, p = e.path.at(e.len * (0.3 + rr() * 0.4), (e.w / 2 + e.pw * 0.55) * s2); if (G.kindAt(p[0], p[1]) === K.PAVE) P.boxes.push({ x: p[0], y: p[1], a: p[2], t: rr() < .45 ? 'phone' : 'post' }); }
    if (rr() < 0.05 && e.len > 400) { const s2 = rr() < .5 ? 1 : -1, p = e.path.at(e.len * (0.3 + rr() * 0.4), (e.w / 2 + e.pw * 0.6) * s2); if (G.kindAt(p[0], p[1]) === K.PAVE) P.benches.push({ x: p[0], y: p[1], a: p[2] }); }
    if (rr() < 0.09 && e.len > 300) { const s2 = rr() < .5 ? 1 : -1, p = e.path.at(e.len * (0.2 + rr() * 0.6), (e.w / 2 + 6) * s2); if (G.kindAt(p[0], p[1]) === K.PAVE) P.bins.push({ x: p[0], y: p[1] }); } });
  // docking stations near busy stations
  ['WAT', 'KXG', 'LST', 'TCR', 'LBG', 'VIC', 'HOL', 'BNK', 'EUS', 'OXC', 'EMB'].forEach(id => { const s = G.stn[id]; if (!s || !s.door) return; const ne = G.nearEdge(s.door.x + 200, s.door.y + 120, 900, e => e.car && e.cls !== 'A' && !e.bridge); if (!ne) return; const e = ne.e, p = e.path.at(ne.s, (e.w / 2 + e.pw * 0.55) * (ne.side > 0 ? -1 : 1)); if (G.kindAt(p[0], p[1]) !== K.PAVE) return; P.racks.push({ x: p[0], y: p[1], a: p[2], n: 8 }); });
  // river piers: pontoons off the bank
  G.PIERS.forEach(pr => { const c0 = G.ll(pr[1], pr[2]); G.river.bank.dist(c0[0], c0[1], 1600); const bx = G.river.bank.nx, by = G.river.bank.ny; const s = G.river.bank.seg; if (!s) return; let ax = s[2] - s[0], ay = s[3] - s[1]; const L = Math.hypot(ax, ay) || 1; ax /= L; ay /= L; let nx = -ay, ny = ax; if (!G.inRiver(bx + nx * 40, by + ny * 40)) { nx = -nx; ny = -ny; } G.river.idx.dist(bx, by, 4000); P.piers.push({ n: pr[0], x: bx + nx * 70, y: by + ny * 70, bx, by, nx, ny, a: Math.atan2(ay, ax), seg: G.river.idx.seg, cx: G.river.idx.nx, cy: G.river.idx.ny }); });
  console.log('world: buildings', blds.length, 'enterable', blds.filter(b => b.door && b.kind !== 'plain' && b.kind !== 'landmark').length, 'trees', trees.length, 'lamps', P.lamps.length);
};
// ---------- queries
G.kindAt = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return 9; return G.kind[(y / CS | 0) * GW + (x / CS | 0)]; };
G.elevAt = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return 0; return G.elev[(y / CS | 0) * GW + (x / CS | 0)]; };
G.overhead = (x, y) => G.elevAt(x, y) !== 0;
G.onBridge = (x, y) => { const ne = G.nearEdge(x, y, 120, e => e.bridge); return !!ne && ne.d < ne.e.w / 2 + ne.e.pw; };
G.bldsNear = (x, y, r, cb) => { for (let cx = Math.floor((x - r) / BC); cx <= Math.floor((x + r) / BC); cx++) for (let cy = Math.floor((y - r) / BC); cy <= Math.floor((y + r) / BC); cy++) { const l = G.bh.get(cx * 1024 + cy); if (l) for (const b of l) cb(b); } };
G.treesNear = (x, y, r, cb) => { for (let cx = Math.floor((x - r) / 256); cx <= Math.floor((x + r) / 256); cx++) for (let cy = Math.floor((y - r) / 256); cy <= Math.floor((y + r) / 256); cy++) { const l = G.th.get(cx * 1024 + cy); if (l) for (const t of l) cb(t); } };
G.bldAt = (x, y) => { let f = null; G.bldsNear(x, y, 1, b => { if (!f && b.poly && !b.over && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && G.pip(b.poly, x, y)) f = b; }); return f; };
// cell solidity on the walking layer: water, fenced rail; viaduct bodies except where a street/park passes beneath
const solidCell = i => { const k = G.kind[i]; if (k === 3 || k === 5) return true; if (G.elev[i] & 1) return !(G.elev[i] & 4); return false; };
G.solidCell = solidCell;
// push a circle out of solids; returns {x,y,hit,nx,ny}
const seen = new Set();
G.collide = (x, y, r, out) => {
  out = out || {}; let hit = 0, nx = 0, ny = 0; seen.clear();
  G.bldsNear(x, y, r + 2, b => { if (!b.poly || b.over || seen.has(b)) return; seen.add(b); if (x < b.x - r || x > b.x + b.w + r || y < b.y - r || y > b.y + b.h + r) return;
    const p = b.poly, n = p.length; let bd = 1e9, qx = 0, qy = 0; for (let i = 0, j = n - 1; i < n; j = i++) { const d = G.dps(x, y, p[j][0], p[j][1], p[i][0], p[i][1]); if (d < bd) { bd = d; qx = G._px; qy = G._py; } }
    const inside = G.pip(p, x, y); if (!inside && bd >= r) return; let dx = x - qx, dy = y - qy; const d = Math.hypot(dx, dy) || 1e-6; dx /= d; dy /= d; if (inside) { dx = -dx; dy = -dy; } x = qx + dx * r; y = qy + dy * r; nx += dx; ny += dy; hit = 1; });
  G.treesNear(x, y, r + 6, t => { const tr = 3; const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy); if (d < r + tr && d > 0.001) { x = t.x + dx / d * (r + tr); y = t.y + dy / d * (r + tr); nx += dx / d; ny += dy / d; hit = 1; } });
  const cx0 = Math.floor((x - r) / CS), cx1 = Math.floor((x + r) / CS), cy0 = Math.floor((y - r) / CS), cy1 = Math.floor((y + r) / CS);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const outb = cx < 0 || cy < 0 || cx >= GW || cy >= GH; if (!outb && !solidCell(cy * GW + cx)) continue; const bx = cx * CS, by = cy * CS; const qx = G.clamp(x, bx, bx + CS), qy = G.clamp(y, by, by + CS); const dx = x - qx, dy = y - qy; const d2 = dx * dx + dy * dy;
    if (d2 < r * r && d2 > 0.0001) { const d = Math.sqrt(d2); x = qx + dx / d * r; y = qy + dy / d * r; nx += dx / d; ny += dy / d; hit = 1; } else if (d2 <= 0.0001) { const l = x - bx, rr = bx + CS - x, t = y - by, bt = by + CS - y; const m = Math.min(l, rr, t, bt); if (m === l) { x = bx - r; nx -= 1; } else if (m === rr) { x = bx + CS + r; nx += 1; } else if (m === t) { y = by - r; ny -= 1; } else { y = by + CS + r; ny += 1; } hit = 1; } }
  if (x < 8) { x = 8; hit = 1; } if (y < 8) { y = 8; hit = 1; } if (x > G.W - 8) { x = G.W - 8; hit = 1; } if (y > G.H - 8) { y = G.H - 8; hit = 1; }
  out.x = x; out.y = y; out.hit = hit; const l = Math.hypot(nx, ny) || 1; out.nx = nx / l; out.ny = ny / l; return out;
};
G.solidPt = (x, y) => { if (G.bldAt(x, y)) return true; if (x < 0 || y < 0 || x >= W || y >= H) return true; return solidCell((y / CS | 0) * GW + (x / CS | 0)); };
G.los = (x0, y0, x1, y1) => { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 12); for (let i = 1; i < n; i++) { const t = i / n; if (G.solidPt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false; } return true; };
// ===== automated geometry validation (run in tests: G.validateWorld()) =====
G.validateWorld = () => {
  const R = G.roads, N = R.nodes, out = { roads: R.edges.length, roadComponents: 0, bldOverCarriageway: 0, stationsOffLine: 0, stationsNoDoor: 0, doorsBlocked: 0, tubeOnSurface: 0, samples: [] };
  for (const e of R.edges) { if (!e.car) continue; for (let s = 8; s < e.len - 8; s += 24) { const p = e.path.at(s); const b = G.bldAt(p[0], p[1]); if (b) { out.bldOverCarriageway++; out.samples.length < 6 && out.samples.push(['bldOnRoad', e.name, b.oname || b.kind]); break; } } }
  const seenN = new Uint8Array(N.length); for (let s = 0; s < N.length; s++) { if (seenN[s] || !N[s].e.some(i => R.edges[i].nav)) continue; out.roadComponents++; const st = [s]; seenN[s] = 1; while (st.length) { const n = st.pop(); for (const id of N[n].e) { const e = R.edges[id]; if (!e.nav) continue; const m = e.a === n ? e.b : e.a; if (!seenN[m]) { seenN[m] = 1; st.push(m); } } } }
  for (const L of G.lines) for (const s of L.stops) { const st = G.stnOrPortal(s.id), q = L.poly[s.pi]; if (Math.hypot(q[0] - st.x, q[1] - st.y) > 220 * 8) { out.stationsOffLine++; out.samples.length < 8 && out.samples.push(['stn', L.id, s.id]); } }
  for (const s of G.stationList) { if (!s.door) { out.stationsNoDoor++; continue; } const k = G.kindAt(s.door.x + s.door.nx * 16, s.door.y + s.door.ny * 16); if (k !== G.K.PAVE && k !== G.K.ROAD && k !== G.K.PLAZA && k !== G.K.PARK) out.doorsBlocked++; }
  for (const L of G.lines) if (L.plat === 'deep') out.tubeOnSurface += L.surf.reduce((a, p) => a + G.polyLen(p), 0) | 0;
  return out;
};
})();
