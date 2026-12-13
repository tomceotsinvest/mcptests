'use strict';
// ===== road network: OpenStreetMap-derived graph (see tools/build_map.py), graph queries, A* =====
(function () {
const G = window.G, W = G.W, H = G.H;
const CW = { A: 64, B: 52, C: 42, R: 40 }, PW = { A: 17, B: 15, C: 14, R: 14 };
G.CW = CW; G.PW = PW;
const NAMEBANK = 'Wardour,Berwick,Dean,Frith,Greek,Old Compton,Brewer,Poland,Lexington,Marshall,Carnaby,Beak,Kingly,Conduit,Maddox,Brook,Davies,South Molton,Duke,Wigmore,Welbeck,Harley,Wimpole,Devonshire,Portland,Mortimer,Rathbone,Charlotte,Goodge,Store,Gower,Bedford,Southampton,Drury,Long Acre,Neal,Monmouth,Shelton,Endell,Betterton,Floral,Henrietta,Garrick,Maiden,Craven,Horseferry,Marsham,Tufton,Millbank,Page,Regency,Vincent,Strutton,Rochester,Eccleston,Belgrave,Chester,Wilton,Lowndes,Pont,Cadogan,Beauchamp,Walton,Brompton,Thurloe,Exhibition,Pembroke,Warwick,Cheyne,Oakley,Flood,Tite,Lots,Westbourne,Portobello,Ladbroke,Elgin,Blenheim,Chepstow,Pembridge,Talbot,Lonsdale,Parkway,Inverness,Chalk Farm,Kentish,Arlington,Bayham,Pratt,Plender,Crowndale,Hampstead,Eversholt,Cranleigh,Chenies,Judd,Marchmont,Cartwright,Compton,Cowcross,Turnmill,Goswell,Clerkenwell,Charterhouse,Aldersgate,Moorfields,Finsbury,Curtain,Rivington,Redchurch,Brick,Commercial,Fournier,Hanbury,Fashion,Cable,Leman,Mansell,Minories,Garnet,Thrawl,Union,Great Suffolk,Southwark,Webber,Lower Marsh,Lambeth,Camberwell,Atlantic,Coldharbour,Acre,Electric,Railton,Effra,Water,Northcote,Lavender,Falcon,Latchmere,Battersea,Mile,Bow,Roman,Grove,Hackney,Victoria,Albert,Prince,Queen,Regent,Kings,Crown,Albion,Mercer,Tanner,Fletcher,Cooper,Baker,Hatton,Gresham,Ironmonger,Cornhill,Lime,Mark,Mincing,Fenchurch,Houndsditch,Bevis,Creechurch'.split(',');
const SUF = ['Street', 'Street', 'Road', 'Lane', 'Row', 'Place', 'Way', 'Mews', 'Terrace', 'Walk'];
const nameFor = r => NAMEBANK[Math.floor(r() * NAMEBANK.length)] + ' ' + SUF[Math.floor(r() * SUF.length)];
G.buildRoads = function () {
  const rnd = G.rng(11), ways = [];
  // --- OpenStreetMap road graph (skeletonised + smoothed offline by tools/build_map.py)
  G.OSM.ways.forEach(w => { const pts = []; for (let i = 0; i < w.p.length; i += 2) pts.push([w.p[i], w.p[i + 1]]); if (pts.length > 1) ways.push({ pts, cls: w.c, name: w.n || nameFor(rnd), oneway: w.o, osm: 1 }); });
  // named squares/circuses used by landmark set-pieces (positions only; roads come from OSM)
  G.rabts = G.RABT.map(r => { const c = G.ll(r[1], r[2]); return { name: r[0], x: c[0], y: c[1], r: r[3] }; });
  const segs = []; ways.forEach((w, wi) => { for (let i = 0; i < w.pts.length - 1; i++) { const a = w.pts[i], b = w.pts[i + 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5) continue; segs.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], way: wi, sp: [0, 1] }); } });
  const nodes = [], nh = new Map();
  const nodeAt = (x, y) => { const kx = Math.round(x / 8), ky = Math.round(y / 8); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const l = nh.get((kx + dx) * 4096 + ky + dy); if (l) for (const id of l) { const n = nodes[id]; if (Math.abs(n.x - x) < 6 && Math.abs(n.y - y) < 6) return id; } } const n = { id: nodes.length, x, y, e: [] }; nodes.push(n); const k = kx * 4096 + ky; let l = nh.get(k); if (!l) nh.set(k, l = []); l.push(n.id); return n.id; };
  let edges = []; const ek = new Map();
  segs.forEach(s => { const w = ways[s.way]; const sp = [...new Set(s.sp.map(v => Math.round(v * 1e5) / 1e5))].sort((a, b) => a - b); for (let i = 0; i < sp.length - 1; i++) { const x0 = s.ax + (s.bx - s.ax) * sp[i], y0 = s.ay + (s.by - s.ay) * sp[i], x1 = s.ax + (s.bx - s.ax) * sp[i + 1], y1 = s.ay + (s.by - s.ay) * sp[i + 1]; if (Math.hypot(x1 - x0, y1 - y0) < 4) continue; const a = nodeAt(x0, y0), b = nodeAt(x1, y1); if (a === b) continue; const key = Math.min(a, b) * 100000 + Math.max(a, b); if (ek.has(key)) { const o = edges[ek.get(key)]; if (!o.ring && w.cls < o.cls) { o.cls = w.cls; } if (w.art) { o.art = true; o.name = w.name; } continue; } ek.set(key, edges.length); edges.push({ a, b, cls: w.cls, lat: w.lat && !w.art, art: !!w.art, name: w.name, ring: w.ring, oneway: w.oneway ? 1 : 0, bridgeName: w.bridgeName, emb: w.emb }); } });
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
  E.forEach(e => { const A = nn[e.a], B = nn[e.b]; let w = 0; for (const t of [0.2, 0.5, 0.8]) { const x = A.x + (B.x - A.x) * t, y = A.y + (B.y - A.y) * t; if (G.riverDist(x, y, 100) < G.RIVER_HW + 2 || G.canalIdx.dist(x, y, 40) < G.CANAL_HW + 1 || G.waterAt(x, y)) w++; } e.bridge = w >= 1; });
  // group bridge edges into named bridges
  G.bridges = []; { const seen = new Set(); E.forEach(e0 => { if (!e0.bridge || seen.has(e0.id)) return; const grp = [], st = [e0]; seen.add(e0.id); while (st.length) { const e = st.pop(); grp.push(e); for (const nid of [e.a, e.b]) for (const id of nn[nid].e) { const f = E[id]; if (f.bridge && !seen.has(f.id)) { seen.add(f.id); st.push(f); } } } let sx = 0, sy = 0, L = 0, dx = 0, dy = 0; grp.forEach(e => { const A = nn[e.a], B = nn[e.b]; sx += (A.x + B.x) / 2 * e.len; sy += (A.y + B.y) / 2 * e.len; L += e.len; const sg = (e.ux * (dx || e.ux) + e.uy * (dy || e.uy)) < 0 ? -1 : 1; dx += e.ux * sg * e.len; dy += e.uy * sg * e.len; }); const l = Math.hypot(dx, dy) || 1; const name = grp.map(e => e.name).find(n => /Bridge/.test(n || '')) || grp[0].name; G.bridges.push({ name, x: sx / L, y: sy / L, nx: dx / l, ny: dy / l, cls: grp[0].cls, len: L, edges: grp.map(e => e.id) }); }); const tb = G.ll(51.5055, -0.0754); let best = null, bd = 400; G.bridges.forEach(b => { const d = Math.hypot(b.x - tb[0], b.y - tb[1]); if (d < bd) { bd = d; best = b; } }); if (best) { best.tower = true; best.name = 'Tower Bridge'; } }
  G.roads = { nodes: nn, edges: E };
  // signals
  nn.forEach(n => { n.deg = n.e.length; const big = n.e.filter(i => E[i].cls !== 'C' && !E[i].ring).length; const ring = n.e.some(i => E[i].ring); n.sig = !ring && ((n.deg >= 4 && big >= 2) || (n.deg >= 3 && big >= 3) || (n.deg >= 3 && big >= 2 && n.e.some(i => E[i].cls === 'A'))); n.sigOff = rnd() * 32; n.ring = ring;
    n.hw = Math.max(...n.e.map(i => E[i].w / 2 + E[i].pw)); });
  // thin signals: OSM junction clusters can yield several close nodes; keep one controller per cluster and share its phase
  { const sig = nn.filter(n => n.sig).sort((a, b) => b.deg - a.deg); const kept = []; sig.forEach(n => { const k = kept.find(m => Math.hypot(m.x - n.x, m.y - n.y) < 110); if (k) { n.sig = Math.hypot(k.x - n.x, k.y - n.y) < 60; n.sigOff = k.sigOff; } else kept.push(n); }); }
  nn.forEach(n => { n.ang = n.e.map(i => { const e = E[i]; const s = e.a === n.id ? 1 : -1; return { id: i, ang: Math.atan2(e.uy * s, e.ux * s) }; }).sort((p, q) => p.ang - q.ang); });
  // edge grid
  // chains: maximal runs through degree-2 nodes (whole curved streets) for continuous markings, lanes and labels
  { const used = new Set(), ch = []; const walk = (n0, eid) => { const pts = [[nn[n0].x, nn[n0].y]], ids = []; let n = n0, id = eid; for (;;) { used.add(id); ids.push(id); const e = E[id]; const m = e.a === n ? e.b : e.a; pts.push([nn[m].x, nn[m].y]); if (nn[m].e.length !== 2) { n = m; break; } const nx = nn[m].e.find(j => j !== id); if (nx === undefined || used.has(nx) || E[nx].cls !== e.cls) { n = m; break; } n = m; id = nx; } return { ids, pts, a: n0, b: n, cls: E[eid].cls, name: E[eid].name }; };
    nn.forEach(n => { if (n.e.length === 2) return; n.e.forEach(id => { if (!used.has(id)) ch.push(walk(n.id, id)); }); });
    nn.forEach(n => n.e.forEach(id => { if (!used.has(id)) ch.push(walk(n.id, id)); }));
    ch.forEach((c, i) => { c.id = i; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; c.pts.forEach(q => { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }); Object.assign(c, { x0, y0, x1, y1 }); c.ids.forEach(id => E[id].chain = i); });
    G.roads.chains = ch; }
  const eg = new Map(), CG = 200; G.roads.eg = eg; G.roads.CG = CG;
  E.forEach(e => { const A = nn[e.a], B = nn[e.b]; const x0 = Math.floor((Math.min(A.x, B.x) - 40) / CG), x1 = Math.floor((Math.max(A.x, B.x) + 40) / CG), y0 = Math.floor((Math.min(A.y, B.y) - 40) / CG), y1 = Math.floor((Math.max(A.y, B.y) + 40) / CG); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 256 + y; let l = eg.get(k); if (!l) eg.set(k, l = []); l.push(e.id); } });
  console.log('roads: nodes', nn.length, 'edges', E.length, 'bridges', G.bridges.length);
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
