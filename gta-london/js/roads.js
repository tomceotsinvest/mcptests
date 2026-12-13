'use strict';
// ===== road network from OpenStreetMap centrelines (tools/build_world.py) =====
// One shared centreline per road drives everything: asphalt, kerbs, pavements, markings, lanes, navigation and collision.
(function () {
const G = window.G;
G.CW = { A: 52, B: 50, C: 46, S: 26, P: 64 }; G.PW = { A: 29, B: 24, C: 18, S: 10, P: 0 };
const CG = 256;
G.buildRoads = function () {
  const O = G.OSM, ways = O.roads;
  // --- junctions: points shared by two or more ways (OSM topology) and way ends
  const key = (x, y) => x * 65536 + y, use = new Map();
  ways.forEach(w => { const p = w.p, n = p.length / 2; for (let i = 0; i < n; i++) { const k = key(p[i * 2], p[i * 2 + 1]); use.set(k, (use.get(k) || 0) + (i === 0 || i === n - 1 ? 2 : 1)); } });
  const nodes = [], nmap = new Map();
  const node = (x, y) => { const k = key(x, y); let id = nmap.get(k); if (id === undefined) { id = nodes.length; nodes.push({ id, x, y, e: [] }); nmap.set(k, id); } return id; };
  const edges = [];
  ways.forEach(w => { const p = w.p, n = p.length / 2; let cur = [[p[0], p[1]]];
    for (let i = 1; i < n; i++) { const x = p[i * 2], y = p[i * 2 + 1]; cur.push([x, y]); if (i === n - 1 || use.get(key(x, y)) >= 2) { if (cur.length >= 2) {
          const a = node(cur[0][0], cur[0][1]), b = node(x, y); if (a !== b || cur.length > 3) { const path = new G.Path(cur); if (path.len > 2) {
            const e = { id: edges.length, a, b, pts: cur, path, len: path.len, cls: w.c, w: w.w, pw: w.pw, lanes: w.l, oneway: !!w.o, name: G.oname(w.n), bridge: !!w.b, ring: !!w.r, bus: !!w.bus, cyc: !!w.cy, walk: w.c === 'P', car: w.c !== 'P' };
            const A = nodes[a], B = nodes[b]; const L = Math.hypot(B.x - A.x, B.y - A.y) || 1; e.ux = (B.x - A.x) / L; e.uy = (B.y - A.y) / L;
            edges.push(e); A.e.push(e.id); B.e.push(e.id); } } } cur = [[x, y]]; } } });
  // --- largest drivable component; others are drawn but not used for navigation
  const par = nodes.map((_, i) => i), fd = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  edges.forEach(e => { if (e.car) par[fd(e.a)] = fd(e.b); }); const cnt = new Map(); edges.forEach(e => { if (e.car) { const r = fd(e.a); cnt.set(r, (cnt.get(r) || 0) + 1); } });
  let best = -1, bc = 0; cnt.forEach((c, r) => { if (c > bc) { bc = c; best = r; } });
  edges.forEach(e => { e.nav = e.car && fd(e.a) === best; });
  // largest strongly-connected component of the directed car graph (one-way traps and map-edge stubs excluded from navigation)
  { const out = nodes.map(() => []), inn = nodes.map(() => []); edges.forEach(e => { if (!e.nav) return; out[e.a].push(e.b); inn[e.b].push(e.a); if (!e.oneway) { out[e.b].push(e.a); inn[e.a].push(e.b); } });
    const seen = new Uint8Array(nodes.length), order = [];
    for (let r = 0; r < nodes.length; r++) { if (seen[r] || !out[r].length) continue; const st = [[r, 0]]; seen[r] = 1; while (st.length) { const top = st[st.length - 1], u = top[0]; if (top[1] < out[u].length) { const w = out[u][top[1]++]; if (!seen[w]) { seen[w] = 1; st.push([w, 0]); } } else { order.push(u); st.pop(); } } }
    const comp = new Int32Array(nodes.length).fill(-1); let nc = 0; const size = [];
    for (let i = order.length - 1; i >= 0; i--) { const r = order[i]; if (comp[r] >= 0) continue; let n = 0; const st = [r]; comp[r] = nc; while (st.length) { const u = st.pop(); n++; for (const w of inn[u]) if (comp[w] < 0) { comp[w] = nc; st.push(w); } } size.push(n); nc++; }
    let bi = 0; size.forEach((n, i) => { if (n > size[bi]) bi = i; }); let cut = 0;
    edges.forEach(e => { if (e.nav && !(comp[e.a] === bi && comp[e.b] === bi)) { e.nav = false; cut++; } }); G.navCut = cut; }
  nodes.forEach(n => { n.deg = n.e.length; n.cdeg = n.e.filter(i => edges[i].car).length; n.r = Math.max(8, ...n.e.map(i => edges[i].car ? edges[i].w / 2 : 0)); n.hw = n.r + Math.max(...n.e.map(i => edges[i].pw)); n.sig = false; n.sigOff = 0; n.ring = n.e.some(i => edges[i].ring); });
  // approach tangents at each end (direction pointing INTO the node)
  edges.forEach(e => { const p = e.pts, m = p.length; const tb = Math.atan2(p[m - 1][1] - p[m - 2][1], p[m - 1][0] - p[m - 2][0]), ta = Math.atan2(p[0][1] - p[1][1], p[0][0] - p[1][0]); e.inB = tb; e.inA = ta; });
  G.roads = { nodes, edges, CG };
  // --- spatial grid over edge segments
  const eg = new Map(); G.roads.eg = eg;
  edges.forEach(e => { const p = e.pts; for (let i = 0; i < p.length - 1; i++) { const pad = e.w / 2 + e.pw + 8; const x0 = Math.floor((Math.min(p[i][0], p[i + 1][0]) - pad) / CG), x1 = Math.floor((Math.max(p[i][0], p[i + 1][0]) + pad) / CG), y0 = Math.floor((Math.min(p[i][1], p[i + 1][1]) - pad) / CG), y1 = Math.floor((Math.max(p[i][1], p[i + 1][1]) + pad) / CG); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x * 1024 + y; let l = eg.get(k); if (!l) eg.set(k, l = []); if (l[l.length - 1] !== e.id) l.push(e.id); } } });
  // --- traffic signals (OSM nodes) -> junction controllers; clusters of nearby junction nodes share one controller
  const sigN = new Set();
  for (let i = 0; i < O.sigs.length; i += 2) { const x = O.sigs[i], y = O.sigs[i + 1]; let bn = null, bd = 26 * 8; const ne = G.nearEdge(x, y, 60, e => e.car); if (!ne) continue; for (const id of [ne.e.a, ne.e.b]) { const n = nodes[id]; if (n.cdeg < 3) continue; const d = Math.hypot(n.x - x, n.y - y); if (d < bd) { bd = d; bn = n; } } if (bn) sigN.add(bn); else { (ne.e.xsig = ne.e.xsig || []).push({ s: ne.s, x: ne.x, y: ne.y }); } }
  const ctl = []; [...sigN].sort((a, b) => b.cdeg - a.cdeg).forEach(n => { let c = ctl.find(c => Math.hypot(c.x - n.x, c.y - n.y) < 34 * 8); if (!c) { c = { x: n.x, y: n.y, off: (n.id * 7.3) % 40, nodes: [], axis: null }; ctl.push(c); } c.nodes.push(n); n.sig = true; n.ctl = c; n.sigOff = c.off; });
  ctl.forEach(c => { // primary axis = direction of the widest road through the cluster
    let bw = -1; c.nodes.forEach(n => n.e.forEach(i => { const e = edges[i]; if (e.car && e.w > bw) { bw = e.w; c.axis = Math.atan2(e.uy, e.ux); } })); });
  G.roads.ctl = ctl;
  // --- pedestrian crossings (OSM), snapped onto the carriageway
  G.crossings = []; O.xings.forEach(([x, y, k]) => { const ne = G.nearEdge(x, y, 7 * 8, e => e.car); if (!ne || ne.d > ne.e.w / 2 + 6) return; const e = ne.e; const A = nodes[e.a], B = nodes[e.b]; if (ne.s < 6 || ne.s > e.len - 6) { /* at junction mouth: keep */ } const c = { x: ne.x, y: ne.y, e: e.id, s: ne.s, k, ang: ne.ang }; G.crossings.push(c); (e.xing = e.xing || []).push(c); });
  // --- bus stops (OSM), on the nearside kerb
  G.busStopsOSM = O.bstops.map(([x, y, n]) => ({ x, y, n: G.oname(n) }));
  // --- bridges (road over water) grouped by name
  G.bridges = []; const byName = new Map(); edges.forEach(e => { if (!e.bridge || !e.car) return; const mid = e.path.at(e.len / 2); if (!G.waterAt(mid[0], mid[1])) return; const k = e.name || ('br' + e.id); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(e); });
  byName.forEach((es, n) => { let x = 0, y = 0, L = 0; es.forEach(e => { const m = e.path.at(e.len / 2); x += m[0] * e.len; y += m[1] * e.len; L += e.len; }); G.bridges.push({ name: n, x: x / L, y: y / L, edges: es, len: L }); });
  G.rabts = G.RABT.map(r => { const c = G.ll(r[1], r[2]); return { name: r[0], x: c[0], y: c[1], r: r[3] }; });
  console.log('roads: nodes', nodes.length, 'edges', edges.length, 'signal controllers', ctl.length, 'crossings', G.crossings.length);
};
// nearest point on any edge: {e,t (0..1),s (distance along),d,x,y,side (+1 left of a->b),ang}
G.nearEdge = (x, y, max = 160, filt) => { const R = G.roads; let best = null, bd = max; const cx0 = Math.floor((x - max) / CG), cx1 = Math.floor((x + max) / CG), cy0 = Math.floor((y - max) / CG), cy1 = Math.floor((y + max) / CG);
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) { const l = R.eg.get(cx * 1024 + cy); if (!l) continue; for (const id of l) { const e = R.edges[id]; if (filt && !filt(e)) continue; const p = e.pts; for (let i = 0; i < p.length - 1; i++) { const d = G.dps(x, y, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]); if (d < bd) { bd = d; const s = e.path.cum[i] + G._t * (e.path.cum[i + 1] - e.path.cum[i]); const dx = p[i + 1][0] - p[i][0], dy = p[i + 1][1] - p[i][1]; best = { e, s, t: s / e.len, d, x: G._px, y: G._py, ang: Math.atan2(dy, dx), side: ((x - p[i][0]) * dy - (y - p[i][1]) * dx) < 0 ? 1 : -1 }; } } } }
  return best; };
G.nearNode = (x, y, max = 400, filt) => { const R = G.roads; const ne = G.nearEdge(x, y, max, filt || (e => e.nav)); if (!ne) return -1; const e = ne.e; return ne.s < e.len / 2 ? e.a : e.b; };
// A* over junctions. Returns node ids. opts.walk: pedestrians (ignore one-way, allow walk-only)
G.route = (from, to, opts = {}) => { const R = G.roads, N = R.nodes; if (from == null || to == null || from < 0 || to < 0 || !N[from] || !N[to]) return null; if (from === to) return [from];
  const tx = N[to].x, ty = N[to].y, walk = !!opts.walk; const g = new Map([[from, 0]]), prev = new Map(), open = [[0, from]], closed = new Set();
  const push = it => { open.push(it); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const t = open[0], l = open.pop(); if (open.length) { open[0] = l; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < open.length && open[a][0] < open[m][0]) m = a; if (b < open.length && open[b][0] < open[m][0]) m = b; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return t; };
  let it = 0; const sp = walk ? 1 : 1.35;
  while (open.length && it++ < 40000) { const [, u] = pop(); if (u === to) { const path = [u]; let c = u; while (prev.has(c)) { c = prev.get(c); path.push(c); } return path.reverse(); }
    if (closed.has(u)) continue; closed.add(u);
    for (const id of N[u].e) { const e = R.edges[id]; if (walk ? false : (!e.nav || (e.oneway && e.a !== u))) continue; if (opts.avoid && opts.avoid(e)) continue; const v = e.a === u ? e.b : e.a; const f = walk ? 1 : e.cls === 'A' ? 1.35 : e.cls === 'B' ? 1.2 : e.cls === 'S' ? 0.6 : 1; const ng = g.get(u) + e.len / f + (walk ? 0 : 40); if (ng < (g.get(v) ?? 1e18)) { g.set(v, ng); prev.set(v, u); push([ng + Math.hypot(N[v].x - tx, N[v].y - ty) / sp, v]); } } }
  return null; };
G.edgeBetween = (a, b, walk) => { const R = G.roads; let best = null; for (const id of R.nodes[a].e) { const e = R.edges[id]; if (!walk && (!e.nav || (e.oneway && e.a !== a))) continue; if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) if (!best || e.len < best.len) best = e; } return best; };
// signal for an approach into node n along edge e at time t: 0 green, 1 amber, 2 red. Phase groups by approach angle vs controller axis.
G.sig = (n, e, t) => { const c = n.ctl; if (!c) return 0; const ang = e.b === n.id ? e.inB : e.inA; const g = Math.abs(Math.cos(ang - c.axis)) > 0.6 ? 0 : 1; const cy = (t + c.off) % 44; if (g === 0) return cy < 17 ? 0 : cy < 20 ? 1 : 2; return cy >= 22 && cy < 39 ? 0 : cy >= 39 && cy < 42 ? 1 : 2; };
// lane position. s: distance along edge from a; dir +1 a->b, -1 b->a; lane 0 = nearside (UK: drive on the left)
G.laneOff = (e, lane = 0) => { const n = e.oneway ? Math.max(1, e.lanes) : Math.max(2, e.lanes), lw = e.w / n; const per = e.oneway ? n : Math.max(1, Math.floor(n / 2)); lane = Math.max(0, Math.min(lane, per - 1)); return e.w / 2 - lw * (lane + 0.5); };
G.lanesDir = e => e.oneway ? Math.max(1, e.lanes) : Math.max(1, Math.floor(Math.max(2, e.lanes) / 2));
// s = distance travelled from the start node in the direction of travel
G.lanePosS = (e, s, dir, lane = 0) => { const lo = G.laneOff(e, lane); if (dir > 0) { const p = e.path.at(s, -lo); return [p[0], p[1], p[2]]; } const p = e.path.at(e.len - s, lo); return [p[0], p[1], p[2] + Math.PI]; };
// compatibility: t fraction along edge
G.lanePos = (e, t, dir = 1, lane = 0) => G.lanePosS(e, G.clamp(t, 0, 1) * e.len, dir, lane);
})();
