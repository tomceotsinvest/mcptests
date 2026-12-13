'use strict';
// ===== road network generation (BSP street lattice + hand-drawn arterials), graph, A* =====
(function () {
const G = window.G, W = G.W, H = G.H;
const CW = { A: 72, B: 56, C: 44, R: 40 }, PW = { A: 18, B: 16, C: 15, R: 14 };
G.CW = CW; G.PW = PW;
const NAMEBANK = 'Wardour,Berwick,Dean,Frith,Greek,Old Compton,Brewer,Poland,Lexington,Marshall,Carnaby,Beak,Kingly,Conduit,Maddox,Brook,Davies,South Molton,Duke,Wigmore,Welbeck,Harley,Wimpole,Devonshire,Portland,Mortimer,Rathbone,Charlotte,Goodge,Store,Gower,Bedford,Southampton,Drury,Long Acre,Neal,Monmouth,Shelton,Endell,Betterton,Floral,Henrietta,Garrick,Maiden,Craven,Horseferry,Marsham,Tufton,Millbank,Page,Regency,Vincent,Strutton,Rochester,Eccleston,Belgrave,Chester,Wilton,Lowndes,Pont,Cadogan,Beauchamp,Walton,Brompton,Thurloe,Exhibition,Pembroke,Warwick,Cheyne,Oakley,Flood,Tite,Lots,Westbourne,Portobello,Ladbroke,Elgin,Blenheim,Chepstow,Pembridge,Talbot,Lonsdale,Parkway,Inverness,Chalk Farm,Kentish,Arlington,Bayham,Pratt,Plender,Crowndale,Hampstead,Eversholt,Cranleigh,Chenies,Judd,Marchmont,Cartwright,Compton,Cowcross,Turnmill,Goswell,Clerkenwell,Charterhouse,Aldersgate,Moorfields,Finsbury,Curtain,Rivington,Redchurch,Brick,Commercial,Fournier,Hanbury,Fashion,Cable,Leman,Mansell,Minories,Garnet,Thrawl,Union,Great Suffolk,Southwark,Webber,Lower Marsh,Lambeth,Camberwell,Atlantic,Coldharbour,Acre,Electric,Railton,Effra,Water,Northcote,Lavender,Falcon,Latchmere,Battersea,Mile,Bow,Roman,Grove,Hackney,Victoria,Albert,Prince,Queen,Regent,Kings,Crown,Albion,Mercer,Tanner,Fletcher,Cooper,Baker,Hatton,Gresham,Ironmonger,Cornhill,Lime,Mark,Mincing,Fenchurch,Houndsditch,Bevis,Creechurch'.split(',');
const SUF = ['Street', 'Street', 'Road', 'Lane', 'Row', 'Place', 'Way', 'Mews', 'Terrace', 'Walk'];
const nameFor = r => NAMEBANK[Math.floor(r() * NAMEBANK.length)] + ' ' + SUF[Math.floor(r() * SUF.length)];
G.buildRoads = function () {
  const rnd = G.rng(11), ways = [];
  const ART = G.ARTS.map(a => ({ name: a[0], cls: a[1], pts: a[2].map(p => G.ll(p[0], p[1])), art: true }));
  const artIdx = new G.PolyIndex(ART.map(a => a.pts), 128);
  // --- BSP lattice
  const M = 140;
  (function rec(x0, y0, x1, y1, depth) {
    const d = G.districtAt((x0 + x1) / 2, (y0 + y1) / 2), w = x1 - x0, h = y1 - y0;
    const sx = w / (d.blk[0] * 1.45), sy = h / (d.blk[1] * 1.45); if (sx < 1 && sy < 1) return;
    let vert = sx >= sy; if (Math.abs(sx - sy) < 0.15) vert = rnd() < 0.5;
    const f = 0.38 + rnd() * 0.24, cls = depth < 3 ? 'B' : 'C';
    if (vert) { const x = Math.round((x0 + w * f) / 10) * 10; ways.push({ pts: [[x, y0], [x, y1]], cls, lat: 1, name: nameFor(rnd) }); rec(x0, y0, x, y1, depth + 1); rec(x, y0, x1, y1, depth + 1); }
    else { const y = Math.round((y0 + h * f) / 10) * 10; ways.push({ pts: [[x0, y], [x1, y]], cls, lat: 1, name: nameFor(rnd) }); rec(x0, y0, x1, y, depth + 1); rec(x0, y, x1, y1, depth + 1); }
  })(M, M, W - M, H - M, 0);
  [[[M, M], [W - M, M]], [[W - M, M], [W - M, H - M]], [[W - M, H - M], [M, H - M]], [[M, H - M], [M, M]]].forEach((p, i) => ways.push({ pts: p, cls: 'B', lat: 1, name: 'Ring Road' }));
  ART.forEach(a => ways.push(a));
  // --- embankments
  const rp = G.river.pts, rn = (la, lo) => { const c = G.ll(la, lo); let b = 0, bd = 1e12; rp.forEach((p, i) => { const q = Math.hypot(p[0] - c[0], p[1] - c[1]); if (q < bd) { bd = q; b = i; } }); return b; };
  G.EMB.forEach(e => { let i0 = rn(...e[2]), i1 = rn(...e[3]); const rev = i0 > i1; if (rev) [i0, i1] = [i1, i0]; const cls = e[4], off = G.RIVER_HW + 8 + PW[cls] + CW[cls] / 2; const pts = []; let last = null; for (let i = i0; i <= i1; i++) { const a = rp[Math.max(0, i - 1)], b = rp[Math.min(rp.length - 1, i + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; const nx = dy / l * e[1], ny = -dx / l * e[1]; const p = [rp[i][0] + nx * off, rp[i][1] + ny * off]; if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 36) { pts.push(p); last = p; } } if (pts.length > 1) ways.push({ pts: rev ? pts.reverse() : pts, cls, name: e[0], art: true, emb: 1 }); });
  // --- bridges
  G.bridges = [];
  G.BRIDGES.forEach(b => { const c = G.ll(b[1], b[2]); G.river.idx.dist(c[0], c[1], 400); const s = G.river.idx.seg; if (!s) return; const dx = s[2] - s[0], dy = s[3] - s[1], l = Math.hypot(dx, dy); const nx = dy / l, ny = -dx / l; const cx = G.river.idx.nx, cy = G.river.idx.ny, L = G.RIVER_HW + 250; const pts = [[cx - nx * L, cy - ny * L], [cx + nx * L, cy + ny * L]]; ways.push({ pts, cls: b[3], name: b[0], art: true, bridgeName: b[0] }); G.bridges.push({ name: b[0], x: cx, y: cy, nx, ny, cls: b[3], a: pts[0], b: pts[1], tower: b[0] === 'Tower Bridge' }); });
  // --- roundabouts
  G.rabts = G.RABT.map(r => { const c = G.ll(r[1], r[2]); const o = { name: r[0], x: c[0], y: c[1], r: r[3] }; const n = 16, pts = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; pts.push([o.x + Math.cos(a) * o.r, o.y + Math.sin(a) * o.r]); } ways.push({ pts, cls: 'R', ring: 1, oneway: 1, name: r[0], art: true }); return o; });
  // --- split into segments & intersect
  const segs = []; ways.forEach((w, wi) => { for (let i = 0; i < w.pts.length - 1; i++) { const a = w.pts[i], b = w.pts[i + 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5) continue; segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], way: wi, sp: [0, 1] }); } });
  const C = 200, grid = new Map();
  segs.forEach((s, i) => { const x0 = Math.floor(Math.min(s.ax, s.bx) / C), x1 = Math.floor(Math.max(s.ax, s.bx) / C), y0 = Math.floor(Math.min(s.ay, s.by) / C), y1 = Math.floor(Math.max(s.ay, s.by) / C); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 256 + y; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i); } });
  const seen = new Set(), N = segs.length;
  for (const list of grid.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const i = list[a], j = list[b], key = i * N + j; if (seen.has(key)) continue; seen.add(key);
    const A = segs[i], B = segs[j]; const r = G.segInt(A.ax, A.ay, A.bx, A.by, B.ax, B.ay, B.bx, B.by); if (!r) continue;
    const la = Math.hypot(A.bx - A.ax, A.by - A.ay), lb = Math.hypot(B.bx - B.ax, B.by - B.ay), ea = 2 / la, eb = 2 / lb;
    if (r[0] < -ea || r[0] > 1 + ea || r[1] < -eb || r[1] > 1 + eb) continue;
    A.sp.push(G.clamp(r[0], 0, 1)); B.sp.push(G.clamp(r[1], 0, 1));
  }
  const nodes = [], nh = new Map();
  const nodeAt = (x, y) => { const kx = Math.round(x / 8), ky = Math.round(y / 8); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const l = nh.get((kx + dx) * 4096 + ky + dy); if (l) for (const id of l) { const n = nodes[id]; if (Math.abs(n.x - x) < 6 && Math.abs(n.y - y) < 6) return id; } } const n = { id: nodes.length, x, y, e: [] }; nodes.push(n); const k = kx * 4096 + ky; let l = nh.get(k); if (!l) nh.set(k, l = []); l.push(n.id); return n.id; };
  let edges = []; const ek = new Map();
  segs.forEach(s => { const w = ways[s.way]; const sp = [...new Set(s.sp.map(v => Math.round(v * 1e5) / 1e5))].sort((a, b) => a - b); for (let i = 0; i < sp.length - 1; i++) { const x0 = s.ax + (s.bx - s.ax) * sp[i], y0 = s.ay + (s.by - s.ay) * sp[i], x1 = s.ax + (s.bx - s.ax) * sp[i + 1], y1 = s.ay + (s.by - s.ay) * sp[i + 1]; if (Math.hypot(x1 - x0, y1 - y0) < 4) continue; const a = nodeAt(x0, y0), b = nodeAt(x1, y1); if (a === b) continue; const key = Math.min(a, b) * 100000 + Math.max(a, b); if (ek.has(key)) { const o = edges[ek.get(key)]; if (!o.ring && w.cls < o.cls) { o.cls = w.cls; } if (w.art) { o.art = true; o.name = w.name; } continue; } ek.set(key, edges.length); edges.push({ a, b, cls: w.cls, lat: w.lat && !w.art, art: !!w.art, name: w.name, ring: w.ring, oneway: w.oneway ? 1 : 0, bridgeName: w.bridgeName, emb: w.emb }); } });
  // --- filter lattice edges
  const railIdx = G.railIdx, rects = G.lms.filter(l => l.w > 0).map(l => [l.x0 - 26, l.y0 - 26, l.x1 + 26, l.y1 + 26]);
  const inRect = (x, y) => { for (const r of rects) if (x > r[0] && x < r[2] && y > r[1] && y < r[3]) return true; return false; };
  const keep = edges.filter(e => {
    const a = nodes[e.a], b = nodes[e.b], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (e.ring) return true;
    for (const r of G.rabts) if (Math.hypot(mx - r.x, my - r.y) < r.r - 5) return false;
    if (!e.lat) { if (!e.bridgeName && !e.emb && !e.art) return true; return true; }
    let wat = 0, par = 0, art = 0, rail = 0, lm = 0; const L = Math.hypot(b.x - a.x, b.y - a.y);
    for (const t of [0.15, 0.5, 0.85]) { const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; if (G.riverDist(x, y, 200) < G.RIVER_HW + 36) wat++; if (G.parkAt(x, y)) par++; if (artIdx.dist(x, y, 60) < 36) art++; if (railIdx.dist(x, y, 60) < 40) rail++; if (inRect(x, y)) lm++; }
    if (wat || par >= 2 || art >= 2 || rail >= 2 || lm) return false;
    return !(L < 60 && art);
  });
  edges = keep;
  // --- connectivity, prune stubs
  const prune = () => { for (let it = 0; it < 6; it++) { const deg = new Map(); edges.forEach(e => { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }); const before = edges.length; edges = edges.filter(e => { if (e.art || e.ring) return true; const a = nodes[e.a], b = nodes[e.b], L = Math.hypot(a.x - b.x, a.y - b.y); if (L > 130) return true; return deg.get(e.a) > 1 && deg.get(e.b) > 1; }); if (edges.length === before) break; } };
  prune();
  const par = nodes.map((_, i) => i); const fd = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  edges.forEach(e => { par[fd(e.a)] = fd(e.b); }); const cnt = new Map(); edges.forEach(e => { const r = fd(e.a); cnt.set(r, (cnt.get(r) || 0) + 1); });
  let best = -1, bc = 0; cnt.forEach((c, r) => { if (c > bc) { bc = c; best = r; } }); edges = edges.filter(e => fd(e.a) === best);
  // --- finalise graph (re-index nodes)
  const remap = new Map(), nn = []; const nid = i => { if (!remap.has(i)) { remap.set(i, nn.length); nn.push({ id: nn.length, x: nodes[i].x, y: nodes[i].y, e: [] }); } return remap.get(i); };
  const E = edges.map((e, id) => { const a = nid(e.a), b = nid(e.b), A = nn[a], B = nn[b]; const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy); const o = { id, a, b, cls: e.cls, w: CW[e.cls], pw: PW[e.cls], len, ux: dx / len, uy: dy / len, art: e.art, lat: e.lat, name: e.name, ring: e.ring, oneway: e.oneway, emb: e.emb, bridge: false }; A.e.push(id); B.e.push(id); return o; });
  // bridge flag: edge mid over water
  E.forEach(e => { const A = nn[e.a], B = nn[e.b]; let w = 0; for (const t of [0.2, 0.5, 0.8]) if (G.riverDist(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t, 100) < G.RIVER_HW + 2) w++; e.bridge = w >= 1; });
  G.roads = { nodes: nn, edges: E };
  // signals
  nn.forEach(n => { n.deg = n.e.length; const big = n.e.filter(i => E[i].cls !== 'C' && !E[i].ring).length; const ring = n.e.some(i => E[i].ring); n.sig = !ring && ((n.deg >= 4 && big >= 2) || (n.deg >= 3 && big >= 3) || (n.deg >= 3 && big >= 2 && n.e.some(i => E[i].cls === 'A'))); n.sigOff = rnd() * 32; n.ring = ring;
    n.hw = Math.max(...n.e.map(i => E[i].w / 2 + E[i].pw)); });
  nn.forEach(n => { n.ang = n.e.map(i => { const e = E[i]; const s = e.a === n.id ? 1 : -1; return { id: i, ang: Math.atan2(e.uy * s, e.ux * s) }; }).sort((p, q) => p.ang - q.ang); });
  // edge grid
  const eg = new Map(), CG = 200; G.roads.eg = eg; G.roads.CG = CG;
  E.forEach(e => { const A = nn[e.a], B = nn[e.b]; const x0 = Math.floor((Math.min(A.x, B.x) - 40) / CG), x1 = Math.floor((Math.max(A.x, B.x) + 40) / CG), y0 = Math.floor((Math.min(A.y, B.y) - 40) / CG), y1 = Math.floor((Math.max(A.y, B.y) + 40) / CG); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 256 + y; let l = eg.get(k); if (!l) eg.set(k, l = []); l.push(e.id); } });
  console.log('roads: nodes', nn.length, 'edges', E.length, 'lattice dropped', segs.length);
};
// nearest edge (returns {e,t,d,x,y,side})
G.nearEdge = (x, y, max = 160, filt) => { const R = G.roads, CG = R.CG; let best = null, bd = max; const cx0 = Math.floor((x - max) / CG), cx1 = Math.floor((x + max) / CG), cy0 = Math.floor((y - max) / CG), cy1 = Math.floor((y + max) / CG); for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const l = R.eg.get(cx * 256 + cy); if (!l) continue; for (const id of l) { const e = R.edges[id]; if (filt && !filt(e)) continue; const A = R.nodes[e.a], B = R.nodes[e.b]; const d = G.dps(x, y, A.x, A.y, B.x, B.y); if (d < bd) { bd = d; best = { e, t: G._t, d, x: G._px, y: G._py, side: ((x - A.x) * e.uy - (y - A.y) * e.ux) > 0 ? 1 : -1 }; } } } return best; };
G.nearNode = (x, y, max = 400) => { const R = G.roads; let b = -1, bd = max; const ne = G.nearEdge(x, y, max); if (ne) { const e = ne.e; for (const id of [e.a, e.b]) { const n = R.nodes[id]; const d = Math.hypot(n.x - x, n.y - y); if (d < bd) { bd = d; b = id; } } } return b; };
// A* over road graph; returns node id list
G.route = (from, to, opts = {}) => { if (from == null || to == null || from < 0 || to < 0 || !G.roads.nodes[from] || !G.roads.nodes[to]) return null;
  const R = G.roads, N = R.nodes; if (from === to) return [from]; const tx = N[to].x, ty = N[to].y;
  const g = new Map([[from, 0]]), prev = new Map(), open = [[0, from]], closed = new Set();
  const push = it => { open.push(it); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const t = open[0], l = open.pop(); if (open.length) { open[0] = l; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < open.length && open[a][0] < open[m][0]) m = a; if (b < open.length && open[b][0] < open[m][0]) m = b; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return t; };
  let it = 0;
  while (open.length && it++ < 60000) {
    const [, u] = pop(); if (u === to) { const path = [u]; let c = u; while (prev.has(c)) { c = prev.get(c); path.push(c); } return path.reverse(); }
    if (closed.has(u)) continue; closed.add(u);
    for (const id of N[u].e) { const e = R.edges[id]; if (e.oneway && e.a !== u) continue; if (opts.avoid && opts.avoid(e)) continue; const v = e.a === u ? e.b : e.a; const cost = e.len / (e.cls === 'A' ? 1.3 : e.cls === 'B' ? 1.1 : 1); const ng = g.get(u) + cost; if (ng < (g.get(v) ?? 1e12)) { g.set(v, ng); prev.set(v, u); push([ng + Math.hypot(N[v].x - tx, N[v].y - ty), v]); } }
  }
  return null;
};
G.edgeBetween = (a, b) => { const R = G.roads; for (const id of R.nodes[a].e) { const e = R.edges[id]; if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e; } return null; };
// traffic signal state for approach group (0 green,1 amber,2 red)
G.sig = (n, e, t) => { const g = Math.abs(e.ux) > Math.abs(e.uy) ? 0 : 1; const c = (t + n.sigOff) % 34; if (g === 0) return c < 14 ? 0 : c < 16 ? 1 : 2; return c >= 17 && c < 31 ? 0 : c >= 31 && c < 33 ? 1 : 2; };
})();
