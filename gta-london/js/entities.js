'use strict';
// ===== player, vehicles, traffic AI, pedestrians, police, combat, effects =====
(function () {
const G = window.G, clamp = G.clamp, N = () => G.roads.nodes, E = () => G.roads.edges;
G.vehs = []; G.peds = []; G.fx = []; G.t = 0; G.keys = {}; G.pressed = {};
G.P = { x: 0, y: 0, a: 0, vx: 0, vy: 0, veh: null, state: 'foot', anim: 0, punch: 0, hitT: 0, look: null };
let vid = 1; const rnd = Math.random;
const pick = a => a[Math.floor(rnd() * a.length)];
// ---------------- spatial hash (rebuilt per frame)
const SH = { v: new Map(), p: new Map() };
const key = (x, y) => (Math.floor(x / 128) + 100) * 512 + Math.floor(y / 128) + 100;
G.rebuildHash = () => { SH.v.clear(); SH.p.clear(); for (const v of G.vehs) { const k = key(v.x, v.y); let l = SH.v.get(k); if (!l) SH.v.set(k, l = []); l.push(v); } for (const p of G.peds) { const k = key(p.x, p.y); let l = SH.p.get(k); if (!l) SH.p.set(k, l = []); l.push(p); } };
const nearH = (H, x, y, r, cb) => { for (let cx = Math.floor((x - r) / 128); cx <= Math.floor((x + r) / 128); cx++) for (let cy = Math.floor((y - r) / 128); cy <= Math.floor((y + r) / 128); cy++) { const l = H.get((cx + 100) * 512 + cy + 100); if (l) for (const o of l) cb(o); } };
G.nearVehs = (x, y, r, cb) => nearH(SH.v, x, y, r, cb); G.nearPeds = (x, y, r, cb) => nearH(SH.p, x, y, r, cb);
// ---------------- effects
G.fxAdd = (o) => { if (G.fx.length < 400) G.fx.push(o); };
G.smoke = (x, y, n = 1, col = 'rgba(60,60,60,') => { for (let i = 0; i < n; i++) G.fxAdd({ t: 's', x, y, vx: (rnd() - .5) * 12, vy: -8 - rnd() * 10, life: 1.6, max: 1.6, r: 3 + rnd() * 3, col }); };
G.spark = (x, y) => { for (let i = 0; i < 4; i++) G.fxAdd({ t: 'k', x, y, vx: (rnd() - .5) * 120, vy: (rnd() - .5) * 120, life: .3, max: .3 }); };
G.floatText = (x, y, text, col = '#fff') => G.fxAdd({ t: 'f', x, y, vy: -26, life: 1.6, max: 1.6, text, col });
// ---------------- vehicles
G.mkVeh = (type, x, y, a, col, o) => { const V = G.VEH[type]; const v = Object.assign({ id: vid++, type, V, x, y, a, vx: 0, vy: 0, sf: 0, hp: V.hp, col: col || pick(G.COLORS), driver: 'none', steer: 0, throttle: 0, brake: 0, hb: 0, ai: null, burn: 0, dead: false, siren: false, ind: 0, hornT: 0, flash: 0, stuck: 0, dmgFlash: 0 }, o || {}); G.vehs.push(v); return v; };
G.vehPlace = (v, x, y, a) => { v.x = x; v.y = y; v.a = a; v.vx = v.vy = v.sf = 0; };
G.removeVeh = v => { releaseJ(v); const i = G.vehs.indexOf(v); if (i >= 0) G.vehs.splice(i, 1); };
// view helpers (game.js sets G.view each frame in world units)
G.view = { x: 0, y: 0, hw: 600, hh: 400 };
G.inView = (x, y, pad = 0) => Math.abs(x - G.view.x) < G.view.hw + pad && Math.abs(y - G.view.y) < G.view.hh + pad;
G.viewR = () => Math.hypot(G.view.hw, G.view.hh);
// =====================================================================================
// TRAFFIC AI — lane-level, kinematic along the shared road centrelines.
// Every AI vehicle has: origin, destination, a route of steps {edge, dir}, its distance s along the current step,
// a lane and continuous lateral offset, a speed, and a state. Junction movements are planned curves between the
// end of one lane and the start of the next. Speed comes from the Intelligent Driver Model against the nearest
// obstacle (leader in lane, vehicles in the junction, stop lines, signals, give-way, pedestrians, the player).
// A vehicle that is hit hard becomes a physics body and later rejoins the lane graph (or is abandoned).
// =====================================================================================
const RANK = { A: 3, B: 2, C: 1, S: 0, P: 0 };
const CRU = { A: 104, B: 92, C: 78, S: 46, P: 24 };          // px/s (8 px = 1 m): 29/26/22/13 mph
const IDM = { a: 17, b: 26, s0: 16, T: 1.1 };
G.aiStats = { spawned: 0, arrived: 0, parked: 0, rerouted: 0, rejoined: 0, abandoned: 0, despawnStuck: 0, noRoute: 0 };
G.jOcc = new Map();                                          // node id -> Set of vehicles committed to / inside that junction
let laneReg = new Map(), nodeApp = new Map();
const sKey = (e, dir) => e.id * 2 + (dir > 0 ? 0 : 1);
const sNode = st => st.dir > 0 ? st.e.a : st.e.b, eNode = st => st.dir > 0 ? st.e.b : st.e.a;
// junction trim: the box must be big enough that lanes converging at a shallow angle (slip roads, merges) are already a car-width apart
function nodeTrim(n) { if (n.mt != null) return n.mt; const Ed = E(); const dirs = [], ws = []; for (const id of n.e) { const e = Ed[id]; if (!e.car) continue; const P = e.path, d = Math.min(30, e.len * .5); const q = e.a === n.id ? P.at(d) : P.at(e.len - d); dirs.push(Math.atan2(q[1] - n.y, q[0] - n.x)); ws.push(e.w); }
  let t = n.cdeg >= 3 ? n.r + 10 : 3; for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) { const th = Math.abs(G.angDiff(dirs[i], dirs[j])); if (th < 1.6) t = Math.max(t, Math.min(140, ((ws[i] + ws[j]) / 4 + 8) / Math.max(.08, Math.sin(th / 2)))); if (th > 2.4 && Math.abs(ws[i] - ws[j]) > 6) t = Math.max(t, Math.min(70, Math.abs(ws[i] - ws[j]) * 1.6)); } return n.mt = t; }
function trimAt(nid, e) { const n = N()[nid]; return Math.min(nodeTrim(n), e.len * .45); }
function mkStep(e, dir) { const st = { e, dir }; st.s0 = trimAt(sNode(st), e); st.s1 = e.len - trimAt(eNode(st), e); return st; }
G.mkStep = mkStep;
// position on a step at distance s with lateral offset lof (+ = left of travel). Smooth normal from a +-6 px chord.
function posOn(st, s, lof) { const e = st.e, P = e.path; const d = st.dir > 0 ? s : e.len - s; const c = P.at(d), a = P.at(d - 6), b = P.at(d + 6); let hx = b[0] - a[0], hy = b[1] - a[1]; const l = Math.hypot(hx, hy) || 1; hx /= l; hy /= l; if (st.dir < 0) { hx = -hx; hy = -hy; } return [c[0] + hy * lof, c[1] - hx * lof, Math.atan2(hy, hx)]; }
G.posOn = posOn;
function pickLane(st, nx, prev) { const n = G.lanesDir(st.e); if (n <= 1) return 0; if (nx) { const t = G.angDiff(posOn(st, st.s1, 0)[2], posOn(nx, nx.s0, 0)[2]); if (t > .5) return n - 1; if (t < -.5) return 0; } return Math.min(prev == null ? Math.floor(rnd() * n) : prev, n - 1); }
function laneLof(v, st, lane) { const o = G.laneOff(st.e, lane); return v.ai.emerg && !st.e.oneway ? o * .25 : o; }
// junction curve (quadratic Bezier between the two lane ends, control point at the tangent intersection)
function planJ(v) { const ai = v.ai, st = ai.steps[ai.k], nx = ai.steps[ai.k + 1]; if (!nx) { ai.Jp = null; return null; }
  const lane = pickLane(nx, ai.steps[ai.k + 2], ai.lane), lof2 = laneLof(v, nx, lane);
  const p0 = posOn(st, st.s1, ai.lofT), p2 = posOn(nx, nx.s0, lof2); const a0 = p0[2], a2 = p2[2];
  const dx = p2[0] - p0[0], dy = p2[1] - p0[1], D = Math.hypot(dx, dy) || .1; const c0 = Math.cos(a0), s0 = Math.sin(a0), c2 = Math.cos(a2), s2 = Math.sin(a2);
  const den = c0 * s2 - s0 * c2; let cx = (p0[0] + p2[0]) / 2, cy = (p0[1] + p2[1]) / 2;
  if (Math.abs(den) > .08) { const t = (dx * s2 - dy * c2) / den, u = (s0 * dx - c0 * dy) / den; if (t > 0 && u > 0 && t < D * 2.5 && u < D * 2.5) { cx = p0[0] + c0 * t; cy = p0[1] + s0 * t; } else if (Math.abs(G.angDiff(a0, a2)) > 2.4) { cx += c0 * D * .8; cy += s0 * D * .8; } }
  const pts = [], cum = [0]; for (let i = 0; i <= 10; i++) { const t = i / 10, m = 1 - t; pts.push([m * m * p0[0] + 2 * m * t * cx + t * t * p2[0], m * m * p0[1] + 2 * m * t * cy + t * t * p2[1]]); if (i) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); }
  const turn = G.angDiff(a0, a2), at = Math.abs(turn), L = Math.max(cum[10], .1), R = at > .15 ? L / at : 1e9;
  return ai.Jp = { k: ai.k, node: eNode(st), pts, cum, len: L, lane, lof2, turn, vT: at > .3 ? clamp(Math.sqrt(22 * R), 18, 300) : 1e9, ent: sKey(st.e, st.dir) * 8 + Math.min(7, ai.lane | 0), to: sKey(nx.e, nx.dir), right: turn > .5 };
}
function jAt(J, d) { d = clamp(d, 0, J.len); let i = 1; while (i < 10 && J.cum[i] < d) i++; const c0 = J.cum[i - 1], c1 = J.cum[i], f = c1 > c0 ? (d - c0) / (c1 - c0) : 0; const a = J.pts[i - 1], b = J.pts[i]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
function crossesJ(A, B) { if (A.ent === B.ent) return false; if (A.to === B.to) return true; const P = A.pts, Q = B.pts;
  for (let i = 0; i <= 10; i += 1) for (let j = 0; j < 10; j++) if (G.dps(P[i][0], P[i][1], Q[j][0], Q[j][1], Q[j + 1][0], Q[j + 1][1]) < 13) return true; return false; }
function commit(v) { const ai = v.ai; planJ(v); ai.Jc = ai.Jp; let s = G.jOcc.get(ai.Jc.node); if (!s) G.jOcc.set(ai.Jc.node, s = new Set()); s.add(v); }
function releaseJ(v) { const ai = v.ai; if (!ai || !ai.Jc) return; const s = G.jOcc.get(ai.Jc.node); if (s) { s.delete(v); if (!s.size) G.jOcc.delete(ai.Jc.node); } ai.Jc = null; ai.J = null; }
// may this vehicle enter its next junction now?
function mayEnter(v) { const ai = v.ai, J = ai.Jp, st = ai.steps[ai.k]; if (!J || ai.emerg || ai.ghost > 0) return true; const node = N()[J.node];
  const nd = N()[J.node]; for (const [nid, occ] of G.jOcc) { const n2 = N()[nid]; if (nid !== J.node && Math.abs(n2.x - nd.x) + Math.abs(n2.y - nd.y) > 420) continue; for (const o of occ) { if (o === v || !o.ai || !o.ai.Jc) continue; if (crossesJ(J, o.ai.Jc)) { ai.why = 'junction busy'; return false; } } }
  // keep the box clear: only go if there is room to clear the junction on the exit
  // short link between two junctions: never stop on it. The junction after it must be green and its exit free.
  { const n1 = ai.steps[ai.k + 1], n2 = ai.steps[ai.k + 2]; if (n1 && n2 && n1.s1 - n1.s0 < v.V.len + 12) { const nb = N()[eNode(n1)]; if (nb.sig && G.sig(nb, n1.e, G.t) !== 0) { ai.why = 'red light'; return false; }
      for (const k of [sKey(n1.e, n1.dir), sKey(n2.e, n2.dir)]) { const arr = laneReg.get(k); if (arr) for (const q of arr) if (q.v !== v && q.v.ai.v < 8 && (k === sKey(n1.e, n1.dir) || q.s - q.v.V.len * .5 < n2.s0 + v.V.len + 10)) { ai.why = 'exit blocked'; return false; } } } }
  // swept path must be clear of vehicles standing in it (complex junctions: long curves pass other approaches' stop lines)
  { const V = v.V, nx1 = ai.steps[ai.k + 1]; let bad = false; for (let i = 2; i <= 10 && !bad; i += 2) { const p = J.pts[i]; G.nearVehs(p[0], p[1], 40, o => { if (bad || o === v || o.gone || !o.V) return; if (o.ai && o.ai.kin) { if (o.ai.J || o.ai.ghost > 0) return; const os = o.ai.steps[o.ai.k]; if (os.e === st.e || (nx1 && os.e === nx1.e)) return; } const c = Math.cos(o.a), sn = Math.sin(o.a), rx = p[0] - o.x, ry = p[1] - o.y; const l = Math.abs(rx * c + ry * sn) - o.V.len / 2, w = Math.abs(-rx * sn + ry * c) - o.V.wid / 2; if (Math.max(l, w) < V.wid / 2 - 1) bad = true; }); } if (bad) { ai.why = 'path blocked'; return false; } }
  // lateral sweep: do not swing across a vehicle that is alongside or just ahead in a neighbouring lane
  { const V = v.V, lo = Math.min(ai.lof, J.lof2) - V.wid / 2 + 1, hi = Math.max(ai.lof, J.lof2) + V.wid / 2 - 1; const arr = laneReg.get(sKey(st.e, st.dir)); if (arr && Math.abs(J.lof2 - ai.lof) > 3) for (const q of arr) { const o = q.v; if (o === v) continue; if (Math.abs(q.lof - ai.lof) < (V.wid + o.V.wid) * .5) continue; if (q.lof + o.V.wid / 2 < lo || q.lof - o.V.wid / 2 > hi) continue; const ds = q.s - ai.s; if (ds > -(V.len + o.V.len) * .5 - 4 && ds < (V.len + o.V.len) * .5 + 14 && (ds > 0 || (ds === 0 && o.id < v.id) || o.ai.v > ai.v + 4)) { ai.why = 'merge'; return false; } } }
  const nx = ai.steps[ai.k + 1]; if (nx && node.cdeg >= 3) { const arr = laneReg.get(sKey(nx.e, nx.dir)); if (arr) for (const q of arr) { if (q.v === v) continue; if (Math.abs(q.lof - J.lof2) > (v.V.wid + q.v.V.wid) * .5) continue; if (q.s - q.v.V.len * .5 < nx.s0 + v.V.len + 10 && q.v.ai.v < 6) { ai.why = 'exit blocked'; return false; } } }
  if (node.cdeg < 3) return true;
  const myR = RANK[st.e.cls] || 0; let maxR = 0; for (const id of node.e) { const e = E()[id]; if (e.car && e !== st.e) maxR = Math.max(maxR, RANK[e.cls] || 0); }
  const minor = !node.sig && myR < maxR, rightSig = node.sig && J.right; if (!minor && !rightSig) return true;
  const app = nodeApp.get(J.node); if (app) for (const q of app) { const o = q.v; if (o === v || q.ent === J.ent) continue; const oe = o.ai.steps[o.ai.k].e;
    if (minor && (RANK[oe.cls] || 0) < myR) continue; if (rightSig && G.sig(node, oe, G.t) === 2) continue;
    const sp = Math.max(o.ai.v, 1), eta = q.d / sp; if (q.d > 300 || (eta > 3.4 && q.d > 40)) continue; if (o.ai.v < 3 && q.d > 30) continue;
    if (o.ai.Jp && o.ai.Jp.k === o.ai.k && o.ai.Jp.node === J.node && !crossesJ(J, o.ai.Jp)) continue; ai.why = minor ? 'give way' : 'oncoming'; return false; }
  return true; }
const idm = (v, v0, gap, vl) => { if (gap <= .5) return -80; const ss = IDM.s0 + Math.max(0, v * IDM.T + v * (v - vl) / (2 * Math.sqrt(IDM.a * IDM.b))); return IDM.a * (1 - Math.pow(v / Math.max(v0, 1), 4) - (ss / gap) * (ss / gap)); };
const isStatic = o => (!o.ai || !o.ai.kin || o.ai.wait > 4 || o.dead) && Math.hypot(o.vx, o.vy) < 6;
// nearest obstacle ahead: returns {g (bumper gap px), vl (its speed along my heading), o}
function leader(v) { const ai = v.ai, V = v.V, st = ai.steps[ai.k]; let g = 1e9, vl = 0, ob = null; if (ai.ghost > 0) return { g, vl, o: null };
  const test = (gap, o, sp) => { if (gap < g) { g = gap; ob = o; vl = sp; } };
  const kv = o => o.ai && o.ai.kin ? o.ai.v : Math.max(0, o.vx * Math.cos(v.a) + o.vy * Math.sin(v.a));
  let D;
  if (!ai.J) { const arr = laneReg.get(sKey(st.e, st.dir)); if (arr) for (const q of arr) { const o = q.v; if (o === v || q.s <= ai.s) continue; const tol = (V.wid + o.V.wid) * .5 - (ai.emerg || o.ai.pull ? 4 : 0); if (Math.abs(q.lof - ai.lof) > tol) continue; test(q.s - ai.s - (V.len + o.V.len) * .5, o, o.ai.v); }
    D = st.s1 - ai.s + (ai.Jp ? ai.Jp.len : 0); } else D = ai.J.len - ai.js;
  const Jn = ai.J || (ai.Jp && ai.Jp.k === ai.k && st.s1 - ai.s < 240 ? ai.Jp : null);
  if (Jn) { const occ = G.jOcc.get(Jn.node); if (occ) for (const o of occ) { if (o === v || !o.ai.J) continue; const Lh = (V.len + o.V.len) * .5;
    if (o.ai.J.ent === Jn.ent) { const g = ai.J ? o.ai.js - ai.js : (st.s1 - ai.s) + o.ai.js; if (g > 0) test(g - Lh, o, o.ai.v); }
    else if (o.ai.J.to === Jn.to) { const rem = o.ai.J.len - o.ai.js; if (D - rem <= 0 && ai.J) continue; test(D - rem - Lh, o, o.ai.v); } } }
  for (let i = 1; i <= 3 && D < 900; i++) { const s2 = ai.steps[ai.k + i]; if (!s2) break; const arr = laneReg.get(sKey(s2.e, s2.dir)); const lf = i === 1 && Jn ? Jn.lof2 : null;
    if (arr) for (const q of arr) { const o = q.v; if (o === v) continue; if (lf != null && Math.abs(q.lof - lf) > (V.wid + o.V.wid) * .5) continue; test(D + q.s - s2.s0 - (V.len + o.V.len) * .5, o, o.ai.v); }
    D += s2.s1 - s2.s0 + 30; }
  // safety cone: anything else physically in front (cross traffic in junctions, the player, physics cars, pedestrians)
  const c = Math.cos(v.a), s = Math.sin(v.a), look = 26 + ai.v * 1.05;
  const cone = (ox, oy, ow, ol, o, sp) => { const rx = ox - v.x, ry = oy - v.y, f = rx * c + ry * s; if (f <= 0 || f > look + (ol + V.len) * .5) return; const l = -rx * s + ry * c; if (Math.abs(l) > (V.wid + ow) * .5 + 1) return; test(f - (V.len + ol) * .5, o, sp); };
  if (!(ai.ghost > 0)) G.nearVehs(v.x + c * look * .5, v.y + s * look * .5, look * .5 + 60, o => { if (o === v || o.gone) return; if (o.ai && o.ai.kin) { if (o.ai.ghost > 0) return; const os = o.ai.steps[o.ai.k]; if (!ai.J && !o.ai.J && os.e === st.e && !ai.dodge && !o.ai.dodge) return; if (Math.cos(o.a - v.a) < -.5) return; } cone(o.x, o.y, o.V.wid, o.V.len, o, kv(o)); });
  const P = G.P; if (P.state === 'foot') cone(P.x, P.y, 6, 6, P, 0);
  G.nearPeds(v.x + c * look * .5, v.y + s * look * .5, look * .5 + 20, p => { if (p.gone || p.state === 'enter') return; cone(p.x, p.y, 6, 6, p, 0); });
  return { g, vl, o: ob }; }
function placeK(v, snap) { const ai = v.ai; let x, y, a; if (ai.J) { const p = jAt(ai.J, ai.js), q0 = jAt(ai.J, ai.js - 4), q1 = jAt(ai.J, ai.js + 4); x = p[0]; y = p[1]; a = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]); } else { const p = posOn(ai.steps[ai.k], ai.s, ai.lof); x = p[0]; y = p[1]; a = p[2]; }
  v.x = x; v.y = y; v.a = snap ? a : v.a + G.angDiff(v.a, a) * .5; v.vx = Math.cos(v.a) * ai.v; v.vy = Math.sin(v.a) * ai.v; v.sf = ai.v; }
G.aiInit = (v, st, s, lane, opt = {}) => { const lof = G.laneOff(st.e, lane); v.driver = 'ai'; v.ai = { kin: 1, steps: [st], k: 0, s, v: opt.v0 != null ? opt.v0 : (CRU[st.e.cls] || 60) * .55, lane, lof, lofT: lof, kind: opt.kind || 'traffic', cruise: opt.cruise || (.86 + rnd() * .24), emerg: !!opt.emerg, J: null, Jp: null, Jc: null, wait: opt.wait || 0, blockT: 0, stuckT: 0, state: 'drive', origin: { x: v.x, y: v.y }, born: G.t }; if (v.ai.emerg) v.ai.lof = v.ai.lofT = laneLof(v, st, lane); placeK(v, true); return v.ai; };
// final step towards a point (kerbside of the destination on the nearside)
function finalStep(x, y) { const ne = G.nearEdge(x, y, 240, e => e.nav); if (!ne) return null; const e = ne.e; let dir = e.oneway ? 1 : (ne.side > 0 ? 1 : -1); const st = mkStep(e, dir); let s = dir > 0 ? ne.s : e.len - ne.s; st.stopS = clamp(s, st.s0 + Math.min(10, (st.s1 - st.s0) * .3), st.s1 - Math.min(10, (st.s1 - st.s0) * .3)); st.tx = x; st.ty = y; return st; }
// route the vehicle from where it is to a target: node id or {x,y}
G.aiGo = (v, tgt, opt = {}) => { const ai = v.ai; if (!ai || !ai.kin) return false; const cur = ai.steps[ai.k]; const base = ai.J || ai.Jc ? [cur, ai.steps[ai.k + 1]] : [cur]; if (!base[base.length - 1]) base.pop();
  let fin = null, toNode; if (typeof tgt === 'number') toNode = tgt; else if (tgt) { fin = finalStep(tgt.x, tgt.y); if (!fin) return false; toNode = sNode(fin); } else return false;
  const last = base[base.length - 1], from = eNode(last); let steps = base.slice();
  if (fin && base.length === 1 && fin.e === cur.e && fin.dir === cur.dir && fin.stopS > ai.s + 20) steps = [cur];
  else { const noU = e => e === last.e || (opt.avoid && opt.avoid(e)); let r = toNode === from ? [from] : G.route(from, toNode, { avoid: noU }); if (!r) r = G.route(from, toNode, { avoid: opt.avoid }); if (!r) { G.aiStats.noRoute++; return false; }
    for (let i = 0; i < r.length - 1; i++) { const e = G.edgeBetween(r[i], r[i + 1]); if (!e) return false; steps.push(mkStep(e, e.a === r[i] ? 1 : -1)); }
    if (fin) { const lt = steps[steps.length - 1]; if (steps.length > base.length && lt.e === fin.e) { if (lt.dir !== fin.dir) { fin.stopS = clamp(fin.e.len - fin.stopS, lt.s0 + 2, lt.s1 - 2); fin.dir = lt.dir; } fin.s0 = lt.s0; fin.s1 = lt.s1; steps[steps.length - 1] = fin; } else steps.push(fin); } }
  steps.forEach((s, i) => { if (i < steps.length - 1 || !fin) delete s.stopS; }); const lst = steps[steps.length - 1];
  if (fin && lst !== fin) { lst.stopS = fin.stopS; lst.tx = fin.tx; lst.ty = fin.ty; }
  ai.steps = steps; if (ai.J) ai.J.k = 0; if (ai.Jc) ai.Jc.k = 0; ai.k = 0; ai.Jp = ai.Jc || null; ai.dest = fin ? { x: fin.tx, y: fin.ty } : { x: N()[toNode].x, y: N()[toNode].y }; ai.goT = G.t; ai.parkPlan = !!(opt.park && fin && lst.e.oneway); return true; };
// put a vehicle into the lane graph at the nearest lane to (x,y) facing heading a
G.aiPlaceAt = (v, x, y, a, opt = {}) => { const ne = G.nearEdge(x, y, opt.max || 260, e => e.nav); if (!ne) return false; const e = ne.e; let dir = Math.cos(G.angDiff(ne.ang, a == null ? ne.ang : a)) >= 0 ? 1 : -1; if (e.oneway) dir = 1; const st = mkStep(e, dir); const s = clamp(dir > 0 ? ne.s : e.len - ne.s, st.s0 + 1, st.s1 - 1); G.aiInit(v, st, s, 0, opt); v.ai.v = 0; placeK(v, true); return true; };
// destinations: building doors of shops/offices/venues, stations
let destPts = null;
function buildDest() { destPts = []; for (const b of G.blds) if (b.door && b.kind && b.kind !== 'plain') destPts.push([b.door.x, b.door.y]); for (const s of G.stationList || []) if (s.door) destPts.push([s.door.x, s.door.y]); }
function pickDest(v, minD = 1600, maxD = 12000) { if (!destPts) buildDest(); for (let i = 0; i < 40; i++) { const p = destPts[Math.floor(rnd() * destPts.length)]; const d = Math.hypot(p[0] - v.x, p[1] - v.y); if (d > minD && d < maxD) return { x: p[0], y: p[1] }; } const a = rnd() * 6.283, d = minD + rnd() * (maxD - minD); return { x: clamp(v.x + Math.cos(a) * d, 400, G.W - 400), y: clamp(v.y + Math.sin(a) * d, 400, G.H - 400) }; }
G.pickDest = pickDest;
function arrive(v) { const ai = v.ai; G.aiStats.arrived++; ai.arrived = (ai.arrived || 0) + 1; ai.state = 'arrived'; if (ai.onArrive && ai.onArrive(v)) return;
  if (ai.parkPlan) { v.driver = 'parked'; releaseJ(v); v.ai = null; v.brake = 1; G.aiStats.parked++; return; }
  if (!G.inView(v.x, v.y, 80)) { v.gone = true; return; } for (let i = 0; i < 3; i++) if (G.aiGo(v, pickDest(v), { park: rnd() < .4 })) return; ai.wait = 3; }
function emergencyFrom(v) { // traffic pulls over for a siren close behind in the same lane
  const ai = v.ai, st = ai.steps[ai.k]; if (ai.J || ai.emerg) return false; const arr = laneReg.get(sKey(st.e, st.dir)); if (!arr) return false; for (const q of arr) if (q.v !== v && q.v.siren && q.s < ai.s && ai.s - q.s < 300) return true; return false; }
// ---- per-frame kinematic driving
function aiKin(v, dt) { const ai = v.ai, V = v.V; ai.why = '';
  if (ai.wait > 0) { ai.wait -= dt; ai.v = 0; ai.state = 'wait'; placeK(v); v.brake = 1; return; }
  let st = ai.steps[ai.k]; const nx = ai.steps[ai.k + 1];
  let v0 = (CRU[st.e.cls] || 60) * ai.cruise; if (ai.emerg) v0 *= 1.5; v0 = Math.min(v0, V.max * .85); if (ai.parkPlan && !nx && st.stopS - ai.s < 300) v0 = Math.min(v0, 30);
  ai.pull = emergencyFrom(v); if (ai.pull) { v0 = 0; ai.lofT = Math.max(ai.lofT, st.e.w / 2 - V.wid / 2 - 1); }
  const sp = ai.v; let acc = idm(sp, v0, 1e9, 0), hard = 1e9; ai.state = 'drive';
  const L = leader(v); if (L.g < 1e8) { const a2 = idm(sp, v0, Math.max(L.g, .1) + 2, L.vl); if (a2 < acc) { acc = a2; if (L.g < 60 + sp) ai.state = L.o === G.P || (L.o && L.o.look) ? 'yield-ped' : 'follow'; } hard = L.g - 1; }
  if (!ai.J) { const dEnd = st.s1 - ai.s;
    if (!nx) { const dS = (st.stopS != null ? st.stopS : st.s1) - ai.s; if (dS < 500) { acc = Math.min(acc, idm(sp, v0, Math.max(dS, .1) + IDM.s0, 0)); hard = Math.min(hard, dS); } if (dS <= 3 && sp < 8) { ai.v = 0; arrive(v); if (v.ai === ai && !v.gone) placeK(v); return; } if ((ai.parkPlan || ai.kerbStop) && dS < 260) ai.lofT = st.e.w / 2 - V.wid / 2 - 1; }
    else { if (!ai.Jp || ai.Jp.k !== ai.k) planJ(v); const J = ai.Jp;
      if (J.vT < 1e8 && dEnd < 500) { const lim = Math.sqrt(J.vT * J.vT + 2 * IDM.b * .7 * Math.max(0, dEnd - V.len * .5)); if (sp > lim) acc = Math.min(acc, -IDM.b * Math.min(2, (sp - lim) / 10 + .5)); else acc = Math.min(acc, IDM.a * (1 - (sp / lim) * (sp / lim))); }
      if (!ai.Jc) { const node = N()[J.node]; const front = dEnd - V.len * .5 - 6; let stop = false; const bd = sp * sp / (2 * IDM.b);
        if (node.sig && !ai.emerg) { const sg = G.sig(node, st.e, G.t); if (sg === 2 || (sg === 1 && front > bd * .7 + 4)) { stop = true; ai.why = sg === 2 ? 'red light' : 'amber'; } }
        if (!stop && front < Math.max(bd + 30, 60)) { if (mayEnter(v)) { if (front < Math.max(bd + 6, 14)) commit(v); } else stop = true; }
        if (stop) { acc = Math.min(acc, idm(sp, v0, Math.max(front, .1) + IDM.s0, 0)); hard = Math.min(hard, front); ai.state = ai.why || 'stop'; ai.waitJ = (ai.waitJ || 0) + (sp < 2 ? dt : 0); if (ai.waitJ > 14 && !node.sig) { const occ = G.jOcc.get(J.node); let inside = false; if (occ) for (const o of occ) if (o !== v && o.ai && o.ai.J) inside = true; if (!inside) commit(v); } } else ai.waitJ = 0; } } }
  else ai.state = 'junction';
  // speed and hard no-overlap limit
  ai.v = clamp(sp + Math.max(acc, -90) * dt, 0, Math.max(v0 * 1.08, 0)); let d = ai.v * dt; if (d > hard) { d = Math.max(0, hard); ai.v = Math.min(ai.v, d / Math.max(dt, 1e-3)); }
  v.brake = acc < -6 || (ai.v < 1 && sp < 1) ? 1 : 0; v.throttle = acc > 1 ? 1 : 0;
  // lateral: lane changes and dodging static obstacles
  if (L.o && L.g < 40 && isStatic(L.o) && L.o !== G.P && !(L.o.look) && ai.v < 3 && !ai.J) { ai.blockT += dt; if (ai.blockT > 2.5 && !ai.dodge) { const rx = L.o.x - v.x, ry = L.o.y - v.y, l = -rx * Math.sin(v.a) + ry * Math.cos(v.a); const need = (V.wid + L.o.V.wid) * .5 + 3 - Math.abs(l); const lim = st.e.w / 2 - V.wid / 2; const t2 = ai.lof + (l > 0 ? -need : need); if (Math.abs(t2) <= lim + 2) { ai.dodge = L.o; ai.lofT = t2; ai.state = 'dodge'; } } } else ai.blockT = 0;
  if (ai.dodge) { const o = ai.dodge, f = (o.x - v.x) * Math.cos(v.a) + (o.y - v.y) * Math.sin(v.a); if (o.gone || f < -(V.len + o.V.len) * .5 - 6 || ai.J) { ai.dodge = null; ai.lofT = laneLof(v, st, ai.lane); } }
  if (!ai.J) { const dl = ai.lofT - ai.lof, mx = (ai.dodge || ai.pull ? 14 : 7) * dt * (ai.v > 2 || ai.dodge || ai.pull ? 1 : 0); ai.lof += clamp(dl, -mx, mx); }
  // advance along steps / junction curves
  // hard guard: never move into a new overlap (covers irregular junction geometry the rules above miss)
  if (d > 0 && !(ai.ghost > 0)) { const c = Math.cos(v.a), sn = Math.sin(v.a), px = v.x + c * (d + 1), py = v.y + sn * (d + 1); let hit = null;
    G.nearVehs(px, py, V.len + 40, o => { if (hit || o === v || o.gone || !o.V || (o.ai && o.ai.ghost > 0)) return; if (obbHit(px, py, v.a, V.len, V.wid, o) && !obbHit(v.x, v.y, v.a, V.len - 2, V.wid - 2, o)) hit = o; });
    if (hit) { d = 0; ai.v = Math.min(ai.v, 4); ai.state = 'blocked'; ai.guardT = (ai.guardT || 0) + dt; if (ai.guardT > 8 && !G.inView(v.x, v.y, 60)) { ai.ghost = 3; ai.guardT = 0; } } else ai.guardT = 0; }
  let guard = 0; while (d > 0 && guard++ < 6) { st = ai.steps[ai.k]; const n2 = ai.steps[ai.k + 1];
    if (!ai.J) { const end = n2 ? st.s1 : (st.stopS != null ? st.stopS : st.s1); if (ai.s + d < end) { ai.s += d; d = 0; break; } if (!n2) { ai.s = end; d = 0; break; }
      if (!ai.Jc) { if (!ai.Jp || ai.Jp.k !== ai.k) planJ(v); if (mayEnter(v)) commit(v); else { ai.s = Math.max(ai.s, Math.min(end, ai.s + d)); ai.v = 0; d = 0; break; } }
      d -= end - ai.s; ai.s = end; ai.J = ai.Jc; ai.js = 0; }
    else { const J = ai.J; if (ai.js + d < J.len) { ai.js += d; d = 0; break; } d -= J.len - ai.js; releaseJ(v); ai.k++; ai.lane = J.lane; ai.lof = ai.lofT = J.lof2; ai.s = ai.steps[ai.k].s0; ai.Jp = null; ai.dodge = null; ai.waitJ = 0; } }
  placeK(v);
  // stuck handling: reroute, then recover off-screen
  if (ai.v < 1 && ai.state !== 'red light' && ai.state !== 'amber' && ai.state !== 'wait') ai.stuckT += dt; else ai.stuckT = Math.max(0, ai.stuckT - dt * 2);
  if (ai.stuckT > 16 && !ai.J && !ai.Jc && ai.kind === 'traffic') { ai.stuckT = 0; const blocked = ai.steps[ai.k + 1]; G.aiStats.rerouted++; if (blocked && !G.aiGo(v, ai.dest, { avoid: e => e === blocked.e })) { if (!G.inView(v.x, v.y, 60)) { v.gone = true; G.aiStats.despawnStuck++; } } }
  if (ai.ghost > 0) { ai.ghost = Math.max(0, ai.ghost - dt); if (!ai.ghost) G.nearVehs(v.x, v.y, 60, o => { if (o !== v && !o.gone && o.V && contact(v, o)) ai.ghost = .5; }); }
  if (ai.stuckT > 40 && !G.inView(v.x, v.y, 60)) { ai.stuckT = 0; if (ai.kind === 'traffic') { v.gone = true; G.aiStats.despawnStuck++; } else { ai.ghost = 5; G.aiStats.ghosted = (G.aiStats.ghosted || 0) + 1; } }
  if (v.hornT <= 0 && ai.state === 'yield-ped' && L.o === G.P && ai.v < 2 && rnd() < dt * .25) { v.hornT = .4; G.sfx && G.sfx('horn', .5, v.type); }
}
// a vehicle hit hard leaves the lane graph and becomes a physics body
function knock(o) { if (!o.ai || !o.ai.kin) return; releaseJ(o); o.ai.kin = 0; o.ai.knocked = 1; o.ai.kt = 0; o.ai.state = 'knocked'; }
G.knockVeh = knock;
function rejoin(v) { const ai = v.ai; const ne = G.nearEdge(v.x, v.y, 26, e => e.nav); if (!ne) return false; const e = ne.e; const fwd = Math.cos(G.angDiff(ne.ang, v.a)); if (Math.abs(fwd) < .85) return false; const dir = fwd > 0 ? 1 : -1; if (e.oneway && dir < 0) return false; const st = mkStep(e, dir); const s = dir > 0 ? ne.s : e.len - ne.s; if (s < st.s0 + 2 || s > st.s1 - 2) return false;
  const lofNow = (dir > 0 ? ne.side : -ne.side) * ne.d; const n = G.lanesDir(e); let lane = 0, bd = 1e9; for (let i = 0; i < n; i++) { const d = Math.abs(G.laneOff(e, i) - lofNow); if (d < bd) { bd = d; lane = i; } }
  const keep = { kind: ai.kind, cruise: ai.cruise, onArrive: ai.onArrive, dest: ai.dest, emerg: ai.emerg }; G.aiInit(v, st, s, lane, { kind: keep.kind, cruise: keep.cruise, v0: 0, emerg: keep.emerg }); v.ai.lof = clamp(lofNow, -e.w / 2, e.w / 2); v.ai.onArrive = keep.onArrive; placeK(v, true); if (!G.aiGo(v, keep.dest || pickDest(v))) G.aiGo(v, pickDest(v)); G.aiStats.rejoined++; return true; }
function aiPhys(v, dt) { const ai = v.ai; if (ai.direct) return; ai.kt += dt; v.throttle = 0; v.steer = 0; v.brake = 1; if (Math.abs(v.sf) < 3 && ai.kt > 2) { if (!rejoin(v) && ai.kt > 8) { v.driver = 'parked'; v.ai = null; G.aiStats.abandoned++; } } }
// spawn a traffic vehicle on a lane at a random point in a ring around (nx,ny), out of view, with clearance
G.spawnTraffic = (type, nearX, nearY, minD, maxD, opt = {}) => { const V = G.VEH[type];
  for (let tries = 0; tries < 16; tries++) { const a = rnd() * 6.283, d = minD + rnd() * (maxD - minD); const x = nearX + Math.cos(a) * d, y = nearY + Math.sin(a) * d; if (x < 300 || y < 300 || x > G.W - 300 || y > G.H - 300) continue;
    const ne = G.nearEdge(x, y, 160, e => e.nav && (!opt.cls || opt.cls.includes(e.cls)) && e.len > 120); if (!ne) continue; const e = ne.e; const dir = e.oneway ? 1 : (opt.dir || (rnd() < .5 ? 1 : -1)); const st = mkStep(e, dir); const s = dir > 0 ? ne.s : e.len - ne.s; if (s < st.s0 + V.len || s > st.s1 - V.len) continue;
    const lane = Math.floor(rnd() * G.lanesDir(e)); const lof = G.laneOff(e, lane), p = posOn(st, s, lof); if (!opt.anyView && G.inView(p[0], p[1], 60)) continue;
    const arr = laneReg.get(sKey(e, dir)); if (arr && arr.some(q => Math.abs(q.s - s) < (V.len + q.v.V.len) * .5 + 40)) continue; let bad = false; G.nearVehs(p[0], p[1], 90, o => { if (Math.hypot(o.x - p[0], o.y - p[1]) < (V.len + o.V.len) * .5 + 16) bad = true; }); if (bad) continue;
    const v = G.mkVeh(type, p[0], p[1], p[2], opt.col, { driver: 'ai' }); G.aiInit(v, st, s, lane, opt); let reg = laneReg.get(sKey(e, dir)); if (!reg) laneReg.set(sKey(e, dir), reg = []); reg.push({ v, s, lof });
    if (!opt.noRoute) { let ok = false; for (let k = 0; k < 3 && !ok; k++) ok = G.aiGo(v, opt.dest || pickDest(v), { park: opt.kind === 'traffic' && rnd() < .35 }); if (!ok) { G.removeVeh(v); reg.pop(); continue; } }
    G.aiStats.spawned++; return v; } return null; };
G.newRoute = (v, dest) => G.aiGo(v, dest == null ? pickDest(v) : dest);
// ---- vehicle physics
function stepVeh(v, dt) { const P0 = G.P;
  const V = v.V; if (v.dead) { v.sf *= 0.95; v.vx *= .95; v.vy *= .95; v.x += v.vx * dt; v.y += v.vy * dt; return; }
  const c = Math.cos(v.a), s = Math.sin(v.a); let sf = v.vx * c + v.vy * s, sl = -v.vx * s + v.vy * c;
  const hpf = v.hp < V.hp * 0.25 ? 0.7 : 1; const maxS = V.max * (v.turbo || 1) * hpf;
  if (v.throttle > 0 && sf < maxS) sf += V.acc * v.throttle * (1 - Math.max(0, sf) / (maxS * 1.1)) * dt; else if (v.throttle < 0) { if (sf > 6) sf -= V.brk * dt; else if (sf > -maxS * 0.35) sf -= V.acc * 0.6 * dt; }
  if (v.brake > 0) { const b = V.brk * v.brake * dt; sf = Math.abs(sf) <= b ? 0 : sf - Math.sign(sf) * b; }
  if (!v.throttle && !v.brake) sf *= Math.exp(-0.55 * dt); if (v.hb) { sf *= Math.exp(-1.6 * dt); }
  const sgn = sf >= 0 ? 1 : -1, spd = Math.abs(sf); const turn = V.turn * clamp(spd / 70, 0, 1) * (1 / (1 + spd / V.max * 0.9)) * (V.cls === 'bike' ? 1.1 : 1);
  v.a += v.steer * turn * sgn * dt * (v.hb ? 1.5 : 1);
  const grip = V.grip * (v.hb ? 0.25 : 1) * (G.wet ? (1 - 0.3 * G.wet) : 1); sl *= Math.exp(-grip * dt);
  const c2 = Math.cos(v.a), s2 = Math.sin(v.a); v.vx = c2 * sf - s2 * sl; v.vy = s2 * sf + c2 * sl; v.sf = sf;
  let nx = v.x + v.vx * dt, ny = v.y + v.vy * dt;
  // world collision with 3 circles
  const r = V.wid * 0.5; let hit = 0, px = 0, py = 0, hnx = 0, hny = 0; const co = {};
  for (const o of [-0.3, 0, 0.3]) { const cx = nx + c2 * V.len * o, cy = ny + s2 * V.len * o; G.collide(cx, cy, r, co); if (co.hit) { px += co.x - cx; py += co.y - cy; hnx += co.nx; hny += co.ny; hit++; } }
  if (hit) { nx += px / hit; ny += py / hit; const l = Math.hypot(hnx, hny) || 1; hnx /= l; hny /= l; const vn = v.vx * hnx + v.vy * hny; if (vn < 0) { const imp = -vn; v.vx -= (1.25) * vn * hnx; v.vy -= (1.25) * vn * hny; v.vx *= .85; v.vy *= .85; if (imp > 60) { dmgVeh(v, (imp - 40) * 0.12, null); G.spark(nx, ny); G.sfx && G.sfx('crash', imp / 300); } } }
  v.x = nx; v.y = ny;
  // vehicle-vehicle
  G.nearVehs(v.x, v.y, 80, o => { if (o === v || o.gone) return; const okin = o.ai && o.ai.kin; if (!okin && o.id < v.id && Math.hypot(o.x - P0.x, o.y - P0.y) < 2400) return; const ct = contact(v, o); if (!ct) return; const nx2 = ct.nx, ny2 = ct.ny, pen = ct.pen; const rel = (v.vx - o.vx) * nx2 + (v.vy - o.vy) * ny2;
    if (okin && rel < 28) { v.x -= nx2 * pen; v.y -= ny2 * pen; if (rel > 0) { v.vx -= nx2 * rel; v.vy -= ny2 * rel; } return; } if (okin) knock(o);
    const wv = o.V.hp / (v.V.hp + o.V.hp), wo = 1 - wv; v.x -= nx2 * pen * wv; v.y -= ny2 * pen * wv; o.x += nx2 * pen * wo; o.y += ny2 * pen * wo; if (rel > 0) { v.vx -= nx2 * rel * 1.3 * wv; v.vy -= ny2 * rel * 1.3 * wv; o.vx += nx2 * rel * 1.3 * wo; o.vy += ny2 * rel * 1.3 * wo; if (rel > 40) { dmgVeh(v, rel * 0.07, o); dmgVeh(o, rel * 0.07, v); G.spark((v.x + o.x) / 2, (v.y + o.y) / 2); G.sfx && G.sfx('crash', rel / 250); } } });
  if (v.hornT > 0) v.hornT -= dt; if (v.dmgFlash > 0) v.dmgFlash -= dt;
  if (v.hp < V.hp * 0.3 && v.hp > 0) { if (rnd() < dt * 8) G.smoke(v.x + c2 * V.len * .3, v.y + s2 * V.len * .3, 1, 'rgba(40,40,40,'); }
}
function dmgVeh(v, d, by) { if (v.dead || d < 0.5) return; v.hp -= d; v.dmgFlash = .15; if (v === G.P.veh) { G.P.hitT = .2; G.hurt(d * 0.12); } if ((by && by === G.P.veh) && v.driver === 'ai' && v.ai && v.ai.kind === 'police') G.heat(25); else if ((by && by === G.P.veh) && v.driver === 'ai') G.heat(1.5); if (v.hp <= 0) explode(v); }
function explode(v) { v.dead = true; v.hp = 0; v.burn = 18; v.driver = v.driver === 'player' ? 'player' : 'none'; v.ai = null; for (let i = 0; i < 14; i++) G.fxAdd({ t: 'e', x: v.x + (rnd() - .5) * 20, y: v.y + (rnd() - .5) * 14, vx: (rnd() - .5) * 90, vy: (rnd() - .5) * 90, life: .7, max: .7, r: 8 + rnd() * 8 }); G.sfx && G.sfx('boom'); G.nearVehs(v.x, v.y, 70, o => { if (o !== v) dmgVeh(o, 25, null); }); if (v === G.P.veh) { G.hurt(45); G.exitVeh(true); } G.nearPeds(v.x, v.y, 60, p => G.hitPed(p, 40)); G.heat(v.ai && v.ai.kind === 'police' ? 30 : 8); G.onVehDestroyed && G.onVehDestroyed(v); }
G.dmgVeh = dmgVeh;
// oriented-box overlap (separating axis) between a pose and a vehicle
function obbHit(x, y, a, l, w, o) { const ax = [[Math.cos(a), Math.sin(a)], [-Math.sin(a), Math.cos(a)], [Math.cos(o.a), Math.sin(o.a)], [-Math.sin(o.a), Math.cos(o.a)]]; const dx = o.x - x, dy = o.y - y;
  for (const [ux, uy] of ax) { const ra = Math.abs(l / 2 * (Math.cos(a) * ux + Math.sin(a) * uy)) + Math.abs(w / 2 * (-Math.sin(a) * ux + Math.cos(a) * uy)); const rb = Math.abs(o.V.len / 2 * (Math.cos(o.a) * ux + Math.sin(o.a) * uy)) + Math.abs(o.V.wid / 2 * (-Math.sin(o.a) * ux + Math.cos(o.a) * uy)); if (Math.abs(dx * ux + dy * uy) > ra + rb) return false; } return true; }
// contact between two vehicles approximated by chains of circles along each body
function contact(a, b) { const na = Math.max(1, Math.round(a.V.len / a.V.wid)), nb = Math.max(1, Math.round(b.V.len / b.V.wid)); const ca = Math.cos(a.a), sa = Math.sin(a.a), cb = Math.cos(b.a), sb = Math.sin(b.a), ra = a.V.wid * .5, rb = b.V.wid * .5; let best = null;
  if (Math.hypot(a.x - b.x, a.y - b.y) > (a.V.len + b.V.len) * .5 + 2) return null;
  for (let i = 0; i < na; i++) { const fa = na === 1 ? 0 : (i / (na - 1) - .5) * (a.V.len - a.V.wid); const ax = a.x + ca * fa, ay = a.y + sa * fa;
    for (let j = 0; j < nb; j++) { const fb = nb === 1 ? 0 : (j / (nb - 1) - .5) * (b.V.len - b.V.wid); const bx = b.x + cb * fb, by = b.y + sb * fb; const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy); const pen = ra + rb - d; if (pen > 0 && d > .01 && (!best || pen > best.pen)) best = { nx: dx / d, ny: dy / d, pen }; } } return best; }
// ---------------- player
G.hurt = (d) => { if (G.st.god) return; G.st.health = Math.max(0, G.st.health - d); G.P.hitT = .25; };
G.heat = (n) => { G.st.heat = Math.min(600, G.st.heat + n); G.st.heatT = 0; };
G.stars = () => { const h = G.st.heat; return h >= 400 ? 5 : h >= 240 ? 4 : h >= 130 ? 3 : h >= 65 ? 2 : h >= 22 ? 1 : 0; };
G.enterVeh = (v) => { const P = G.P; if (v.dead) return; if (v.driver === 'ai' || v.driver === 'passenger') { if (v.ai && v.ai.kind === 'bus' || v.ai && v.ai.kind === 'route') return; const was = v.ai; G.heat(was && was.kind === 'police' ? 90 : 26); G.spawnPed(v.x + Math.cos(v.a + 1.57) * 14, v.y + Math.sin(v.a + 1.57) * 14, { state: 'flee', look: G.person(Math.random, was && was.kind === 'taxi' ? 'taxi_driver' : 'commuter') }); releaseJ(v); v.ai = null; } v.driver = 'player'; P.veh = v; P.state = 'veh'; v.hb = 0; v.throttle = v.brake = 0; if (v.own) G.st.lastOwn = v.own; G.sfx && G.sfx('door'); if (v.type === 'taxi' || v.type === 'police') { } };
G.exitVeh = (forced) => { const P = G.P, v = P.veh; if (!v) return; const c = Math.cos(v.a), s = Math.sin(v.a); const co = {}; let ok = false; for (const [side, d] of [[-1, v.V.wid / 2 + 9], [1, v.V.wid / 2 + 9], [-1, v.V.wid / 2 + 18], [1, v.V.wid / 2 + 18], [0, v.V.len / 2 + 12]]) { const px = side === 0 ? v.x - c * d : v.x + s * d * side * -1, py = side === 0 ? v.y - s * d : v.y + (-c) * d * side * -1; const hx = v.x + (-s) * d * side, hy = v.y + c * d * side; const tx = side === 0 ? px : hx, ty = side === 0 ? py : hy; G.collide(tx, ty, 6, co); if (!co.hit || forced) { P.x = tx; P.y = ty; ok = true; break; } } if (!ok) { P.x = v.x + 28; P.y = v.y; } v.driver = v.own || v.rental ? 'parked' : 'parked'; if (v.dead) v.driver = 'none'; v.throttle = 0; v.brake = 0.5; P.veh = null; P.state = 'foot'; G.sfx && G.sfx('door'); };
// =====================================================================================
// PEDESTRIANS — walk on pavements along the road graph, cross at junction mouths / crossings when safe,
// have real destinations (shops, venues, stations) and enter them. Routes are computed once per goal.
// Facing is smoothed separately from movement; stuck detection nudges along the path instead of spinning.
// =====================================================================================
const PSP = { walk: 11, run: 30, flee: 32 };
G.pedStats = { spawned: 0, entered: 0, crossings: 0, stuckFix: 0, reached: 0 };
G.spawnPed = (x, y, o = {}) => { const r = Math.random; const p = Object.assign({ x, y, a: r() * 6.28, look: G.person(r, o.type || pick(['commuter', 'commuter', 'office', 'tourist', 'student', 'office', 'commuter', 'shopkeeper', 'builder'])), state: 'walk', hp: 30, spd: PSP.walk * (.82 + r() * .36), id: vid++, umb: null, ph: r() * 6, goal: null, idle: 0, vx: 0, vy: 0, rt: null, k: 0, s: 0, side: 1, lane: r(), mode: 'free', chk: { t: 0, x, y, n: 0 } }, o); delete p.type; G.peds.push(p); G.pedStats.spawned++; return p; };
G.hitPed = (p, d, fromX, fromY) => { if (p.state === 'dead') return; p.hp -= d; p.flash = .2; if (p.hp <= 0 || d > 25) { if (p.state !== 'down') { p.state = 'down'; p.down = 3 + rnd() * 3; p.hp = 30; } } else if (p.state !== 'down') { p.state = p.rival ? 'fight' : 'flee'; p.thr = { x: fromX ?? G.P.x, y: fromY ?? G.P.y }; } if (fromX !== undefined) { const a = Math.atan2(p.y - fromY, p.x - fromX); p.kvx = Math.cos(a) * 40; p.kvy = Math.sin(a) * 40; } };
function pavOff(e, p) { return e.car ? e.w * .5 + Math.max(2.5, e.pw * (.25 + p.lane * .5)) : e.w * (.08 + p.lane * .3); }
function pStep(e, dir) { const st = { e, dir }; const ta = N()[dir > 0 ? e.a : e.b], tb = N()[dir > 0 ? e.b : e.a]; const tr = n => n.cdeg >= 3 ? Math.min(n.r + 3, e.len * .45) : Math.min(2, e.len * .3); st.s0 = tr(ta); st.s1 = e.len - tr(tb); return st; }
const pPos = (p, st, s) => posOn(st, clamp(s, 0, st.e.len), p.side * pavOff(st.e, p));
const roadOn = (x0, y0, x1, y1) => { for (let i = 1; i < 6; i++) { const t = i / 6; if (G.kindAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) === G.K.ROAD) return true; } return false; };
// plan a walking route from the ped's position to its goal point (once)
function planWalk(p) { const ne = G.nearEdge(p.x, p.y, 120, e => e.walk || e.pw > 0); const g = p.goal; if (!ne || !g) return false; const ge = G.nearEdge(g.x, g.y, 200, e => e.walk || e.pw > 0); if (!ge) return false;
  const e = ne.e, Nn = N(); const toB = Math.hypot(Nn[e.b].x - g.x, Nn[e.b].y - g.y) < Math.hypot(Nn[e.a].x - g.x, Nn[e.a].y - g.y);
  let steps = []; if (ge.e === e) { const dir = ge.s >= ne.s ? 1 : -1; steps = [pStep(e, dir)]; }
  else { const first = pStep(e, toB ? 1 : -1); const from = toB ? e.b : e.a; const gn = Math.hypot(Nn[ge.e.a].x - p.x, Nn[ge.e.a].y - p.y) < Math.hypot(Nn[ge.e.b].x - p.x, Nn[ge.e.b].y - p.y) ? ge.e.a : ge.e.b;
    const r = from === gn ? [from] : G.route(from, gn, { walk: true }); if (!r || r.length > 90) return false; steps = [first]; for (let i = 0; i < r.length - 1; i++) { const q = G.edgeBetween(r[i], r[i + 1], true); if (!q) return false; steps.push(pStep(q, q.a === r[i] ? 1 : -1)); }
    const fd = ge.e.a === gn ? 1 : -1; const last = steps[steps.length - 1]; if (steps.length > 1 && last.e === ge.e) steps.pop(); steps.push(pStep(ge.e, fd));
    if (steps.length > 1 && steps[1].e === steps[0].e) steps.shift(); }
  const s0 = steps[0]; p.rt = steps; p.k = 0; p.s = s0.dir > 0 ? ne.s : e.len - ne.s; p.side = (s0.dir > 0 ? ne.side : -ne.side) || 1;
  const fs = steps[steps.length - 1]; p.gS = clamp(fs.dir > 0 ? ge.s : fs.e.len - ge.s, 0, fs.e.len); p.gSide = (fs.dir > 0 ? ge.side : -ge.side) || 1; p.mode = 'edge'; p.flip = null; return true; }
// pick a destination: shop/venue doors nearby, stations at rush hour, or a walk to a junction further on
function assignGoal(p) { const h = hourNow(), r = rnd(); let door = null, stn = null;
  if (((h > 7 && h < 9.7) || (h > 16.5 && h < 19)) && r < .35 || r < .1) { let best = 1e9; for (const s of G.stationList) { if (!s.door) continue; const d = Math.hypot(s.door.x - p.x, s.door.y - p.y); if (d < best && d < 4000) { best = d; door = s.door; stn = s.id; } } }
  if (!door && r < .75) { let best = 1e9; const want = h > 17 && h < 23 ? ['rest', 'cafe', 'cinema', 'pub', 'theatre'] : null; G.bldsNear(p.x, p.y, 2400, b => { if (!b.door || b.kind === 'plain' || b.lm || b.entrance || (want && !want.includes(b.kind) && rnd() < .6)) return; const d = Math.hypot(b.door.x - p.x, b.door.y - p.y) * (.5 + rnd()); if (d > 300 && d < best) { best = d; door = b.door; } }); }
  if (door) p.goal = { x: door.x + (door.nx || 0) * 3, y: door.y + (door.ny || 0) * 3, stn, door: 1 };
  else { const a = rnd() * 6.283, d = 900 + rnd() * 2400; p.goal = { x: clamp(p.x + Math.cos(a) * d, 300, G.W - 300), y: clamp(p.y + Math.sin(a) * d, 300, G.H - 300), wander: 1 }; }
  if (!planWalk(p)) { p.goal = null; p.rt = null; p.mode = 'free'; return false; } return true; }
G.assignGoal = assignGoal;
function gapOK(x, y) { let ok = true; G.nearVehs(x, y, 300, v => { if (!ok || v.dead) return; const sp = Math.hypot(v.vx, v.vy); const rx = x - v.x, ry = y - v.y, d = Math.hypot(rx, ry); if (d < v.V.len * .5 + 14) { ok = false; return; } if (sp < 6) return; const ap = (rx * v.vx + ry * v.vy) / (sp * d + 1e-6); if (ap < .35) return; if (d / sp < 4.2) ok = false; }); if (ok && G.P.veh) { } return ok; }
// steer towards a point; movement and facing are separate
function walkTo(p, tx, ty, sp, dt) { const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy); let wx = 0, wy = 0; if (d > .5) { const k = Math.min(sp, d / Math.max(dt, .016)); wx = dx / d * k; wy = dy / d * k; }
  // keep a little personal space (lateral nudge only)
  if (d > 2) { G.nearPeds(p.x + dx / d * 5, p.y + dy / d * 5, 6, o => { if (o === p || o.state === 'down') return; const rx = o.x - p.x, ry = o.y - p.y, od = Math.hypot(rx, ry); if (od < 5 && od > .01) { const side = (-dy * rx + dx * ry) > 0 ? -1 : 1; wx += -dy / d * side * sp * .35; wy += dx / d * side * sp * .35; } }); }
  const k = Math.min(1, dt * 7); p.vx += (wx - p.vx) * k; p.vy += (wy - p.vy) * k; return d; }
function face(p, ang, dt) { p.a += clamp(G.angDiff(p.a, ang), -7 * dt, 7 * dt); }
function walkRoute(p, dt) { const st = p.rt[p.k]; const sp = p.spd * (G.rain > .3 ? 1.2 : 1);
  if (p.mode === 'wait') { const c = p.cx; face(p, Math.atan2(c.y1 - c.y0, c.x1 - c.x0), dt); walkTo(p, c.x0, c.y0, sp, dt); c.t += dt; let go = c.sig ? G.sig(c.sig.n, c.sig.e, G.t) === 2 : true; if (go) go = gapOK((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2); if (go || c.t > 25) { p.mode = 'cross'; G.pedStats.crossings++; } p.moving = Math.hypot(p.vx, p.vy) > 2; return; }
  if (p.mode === 'cross') { const c = p.cx; const d = walkTo(p, c.x1, c.y1, sp * 1.25, dt); p.moving = true; if (d < 2.5) { p.mode = 'edge'; if (c.next) { p.k++; p.s = p.rt[p.k].s0; } p.side = c.side; } return; }
  if (p.mode === 'corner') { const c = p.cx; const d = walkTo(p, c.x1, c.y1, sp, dt); p.moving = true; if (d < 2.5) { p.mode = 'edge'; p.k++; p.s = p.rt[p.k].s0; p.side = c.side; } return; }
  if (p.mode === 'goal') { const g = p.goal; const d = walkTo(p, g.x, g.y, sp, dt); p.moving = true; if (d < 4) { G.pedStats.reached++; if (g.door) { p.state = 'enter'; p.gone = true; G.pedStats.entered++; if (g.stn) G.stnFlow[g.stn] = (G.stnFlow[g.stn] || 0) + 1; } else { p.state = 'idle'; p.idle = 2 + rnd() * 5; p.goal = null; p.rt = null; } } return; }
  // along the pavement
  const last = p.k === p.rt.length - 1;
  if (last && !p.goal.wander && p.side !== p.gSide && p.flip == null) { // cross this street to reach the goal's side: at a marked crossing ahead if there is one
    let fs = Math.min(Math.max(p.s + 30, st.s0), Math.max(p.s, p.gS - 30)); const xs = st.e.xing; if (xs) { let bd = 1e9; for (const x of xs) { const s = st.dir > 0 ? x.s : st.e.len - x.s; if (s > p.s && s < p.gS + 40 && s - p.s < bd) { bd = s - p.s; fs = s; } } } p.flip = fs; }
  if (p.flip != null && p.s >= p.flip - 1) { const a = pPos(p, st, p.s); const side = -p.side; const sv = p.side; p.side = side; const b = pPos(p, st, p.s); p.side = sv; p.cx = { x0: a[0], y0: a[1], x1: b[0], y1: b[1], side, t: 0, sig: null }; p.flip = null; p.gSideDone = 1; p.mode = 'wait'; return; }
  const end = last ? p.gS : st.s1;
  if (p.s >= end - .5) { if (last) { if (p.goal.wander) { G.pedStats.reached++; p.state = 'idle'; p.idle = 1 + rnd() * 4; p.goal = null; p.rt = null; p.mode = 'free'; } else p.mode = 'goal'; return; }
    const nx = p.rt[p.k + 1]; const a = pPos(p, st, st.s1); const sv = p.side; p.side = 1; const L = pPos(p, nx, nx.s0); p.side = -1; const R = pPos(p, nx, nx.s0); p.side = sv;
    const dl = Math.hypot(L[0] - a[0], L[1] - a[1]), dr = Math.hypot(R[0] - a[0], R[1] - a[1]); const side = dl < dr ? 1 : -1, b = side > 0 ? L : R;
    const node = N()[st.dir > 0 ? st.e.b : st.e.a]; const cross = roadOn(a[0], a[1], b[0], b[1]);
    if (cross) { let se = null; if (node.sig) { const m = G.nearEdge((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 60, e => e.car && node.e.includes(e.id)); if (m) se = { n: node, e: m.e }; } p.cx = { x0: a[0], y0: a[1], x1: b[0], y1: b[1], side, t: 0, sig: se, next: 1 }; p.mode = 'wait'; }
    else { p.cx = { x0: a[0], y0: a[1], x1: b[0], y1: b[1], side }; p.mode = 'corner'; } return; }
  const t = pPos(p, st, Math.min(p.s + 7, end)); const here = pPos(p, st, p.s); walkTo(p, t[0], t[1], sp, dt); p.moving = true;
  if (Math.hypot(here[0] - p.x, here[1] - p.y) < 7) p.s = Math.min(end, p.s + sp * dt);
}
function pedStep(p, dt) {
  if (p.flash > 0) p.flash -= dt; if (p.kvx) { p.x += p.kvx * dt; p.y += p.kvy * dt; p.kvx *= .86; p.kvy *= .86; if (Math.abs(p.kvx) < 1) p.kvx = p.kvy = 0; }
  if (p.state === 'down') { p.down -= dt; p.moving = false; if (p.down <= 0) { p.state = p.rival ? 'fight' : 'flee'; p.thr = { x: G.P.x, y: G.P.y }; p.fleeT = 0; } return; }
  const P = G.P;
  if (p.state === 'idle') { p.idle -= dt; p.vx *= .8; p.vy *= .8; p.moving = false; if (p.idle <= 0) { p.state = 'walk'; if (!p.rt) assignGoal(p); } return moveBy(p, dt); }
  if (p.state === 'perform') { p.moving = false; return; }
  if (p.state === 'fight') { const d = Math.hypot(P.x - p.x, P.y - p.y); if (P.state !== 'foot' && d > 200) { p.state = 'walk'; p.rival = false; p.rt = null; }
    const ang = Math.atan2(P.y - p.y, P.x - p.x); face(p, ang, dt * 1.5); if (d > 7) { walkTo(p, P.x, P.y, PSP.run, dt); p.moving = true; } else { p.vx = p.vy = 0; p.moving = false; p.atk = (p.atk || 0) - dt; if (p.atk <= 0 && P.state === 'foot') { p.atk = 1.1; G.hurt(5); G.sfx && G.sfx('punch'); p.swing = .2; } } if (p.swing > 0) p.swing -= dt; return moveBy(p, dt); }
  if (p.state === 'walk' && P.veh && Math.abs(P.veh.sf) > 90 && Math.hypot(P.veh.x - p.x, P.veh.y - p.y) < 50) { p.state = 'flee'; p.thr = { x: P.veh.x, y: P.veh.y }; p.fleeT = 0; }
  if (p.state === 'flee') { p.fleeT = (p.fleeT || 0) + dt; const t = p.thr || P; const ax = p.x - t.x, ay = p.y - t.y, d = Math.hypot(ax, ay) || 1; walkTo(p, p.x + ax / d * 30, p.y + ay / d * 30, PSP.flee, dt); p.moving = true; if (p.fleeT > 5) { p.state = 'walk'; p.fleeT = 0; p.rt = null; p.mode = 'free'; } }
  else if (p.state === 'walk') { if (!p.rt && (!p.retryT || G.t > p.retryT)) { if (!assignGoal(p)) p.retryT = G.t + 2; } if (p.rt) walkRoute(p, dt); else { p.vx *= .9; p.vy *= .9; p.moving = false; } }
  const spd = Math.hypot(p.vx, p.vy); if (spd > 2 && p.mode !== 'wait') face(p, Math.atan2(p.vy, p.vx), dt);
  // stuck detection: no progress for 3 s while trying to move -> nudge along the path, then give up the goal
  const c = p.chk; c.t += dt; if (c.t > 3) { const moved = Math.hypot(p.x - c.x, p.y - c.y); if (p.state === 'walk' && p.rt && p.mode !== 'wait' && moved < 3) { c.n++; G.pedStats.stuckFix++; const st = p.rt[p.k]; if (p.mode === 'edge') { p.s += 10; const q = pPos(p, st, p.s); if (!G.solidPt || !G.solidPt(q[0], q[1])) { p.x = q[0]; p.y = q[1]; } } else if (p.cx) { p.x = p.cx.x1; p.y = p.cx.y1; } if (c.n > 3) { p.rt = null; p.goal = null; p.mode = 'free'; c.n = 0; if (!G.inView(p.x, p.y, 20)) p.gone = true; } } else c.n = 0; c.t = 0; c.x = p.x; c.y = p.y; }
  if (p.state === 'walk' && rnd() < dt * .006 && p.mode === 'edge') { p.state = 'idle'; p.idle = 2 + rnd() * 5; }
  moveBy(p, dt);
}
function moveBy(p, dt) { const nx = p.x + (p.vx || 0) * dt, ny = p.y + (p.vy || 0) * dt; const co = {}; G.collide(nx, ny, 2.2, co); p.x = co.x; p.y = co.y;
  if (p.state !== 'down') G.nearVehs(p.x, p.y, 60, v => { if (v.dead) return; const sp = Math.hypot(v.vx, v.vy); if (sp < 24) return; const c = Math.cos(v.a), s = Math.sin(v.a); const rx = p.x - v.x, ry = p.y - v.y; const f = rx * c + ry * s, l = -rx * s + ry * c; if (Math.abs(f) < v.V.len * .5 + 2 && Math.abs(l) < v.V.wid * .5 + 2) { G.hitPed(p, sp * 0.2, v.x, v.y); p.kvx = v.vx * .5; p.kvy = v.vy * .5; if (v === G.P.veh) { G.heat(9); G.sfx && G.sfx('thud'); } } }); }
G.pedMoveBy = moveBy;
// ---------------- combat
G.punch = () => { const P = G.P; if (P.state !== 'foot' || P.punch > 0) return; P.punch = .35; G.sfx && G.sfx('swing'); const fx = Math.cos(P.a), fy = Math.sin(P.a); G.nearPeds(P.x + fx * 6, P.y + fy * 6, 12, p => { if (p.state === 'down' || p.gone) return; const rx = p.x - P.x, ry = p.y - P.y, d = Math.hypot(rx, ry); if (d < 10 && (rx * fx + ry * fy) > 0) { G.hitPed(p, 14 + G.st.str * 2, P.x, P.y); G.spark(p.x, p.y); G.sfx && G.sfx('punch'); if (!p.rival) { G.heat(p.look && p.look.type === 'police' ? 50 : 6); if (p.look && p.look.type === 'police') p.state = 'fight'; } if (p.rival && p.state === 'down') G.onRivalDown && G.onRivalDown(p); } }); };
// ---------------- police
G.cops = { cars: [], foot: [], lastSeen: 0, bust: 0 };
const WANT = [[0, 0], [1, 1], [2, 2], [3, 4], [5, 6], [7, 8]];
G.updatePolice = (dt) => { const st = G.stars(), P = G.P; const px = P.veh ? P.veh.x : P.x, py = P.veh ? P.veh.y : P.y; const want = st ? WANT[st] : [0, 0];
  const cops = G.vehs.filter(v => v.ai && v.ai.kind === 'police'); const foot = G.peds.filter(p => p.look && p.look.type === 'police' && p.chase);
  let seen = false; for (const v of cops) { if (Math.hypot(v.x - px, v.y - py) < 420 && G.los(v.x, v.y, px, py)) seen = true; } for (const p of foot) if (Math.hypot(p.x - px, p.y - py) < 300) seen = true;
  if (st) { if (seen) G.cops.lastSeen = 0; else G.cops.lastSeen += dt; const lim = 14 + st * 3; if (G.cops.lastSeen > lim) G.st.heat = Math.max(0, G.st.heat - dt * 14); else G.st.heat = Math.max(0, G.st.heat - dt * (seen ? 0 : 0.5)); } else G.cops.lastSeen = 0;
  const cur = cops.filter(v => v.ai.chase).length; const vr = G.viewR();
  if (st && cur < want[0] && G.t - (G.cops.lastSpawn || 0) > 4) { const v = G.spawnTraffic('police', px, py, vr + 120, vr + 900, { kind: 'police', cruise: 1.2, emerg: true, dest: { x: px, y: py } }); if (v) { v.ai.chase = true; v.siren = true; G.cops.lastSpawn = G.t; } }
  for (const v of cops) { const ai = v.ai; if (!ai) continue; const d = Math.hypot(v.x - px, v.y - py);
    if (st) { ai.chase = true; v.siren = true; ai.emerg = true;
      const close = d < 200 && G.los(v.x, v.y, px, py);
      if (close && !ai.direct) { knock(v); ai.direct = true; ai.knocked = 0; }
      if (ai.direct) { if (d > 420 || (!close && (ai.lost = (ai.lost || 0) + dt) > 3)) { ai.direct = false; ai.lost = 0; ai.knocked = 1; ai.kt = 9; ai.dest = { x: px, y: py }; if (!rejoin(v)) ai.direct = true; }
        else { if (close) ai.lost = 0; const hd = Math.atan2(py - v.y, px - v.x); v.steer = clamp(G.angDiff(v.a, hd) * 3, -1, 1); v.throttle = d > 30 ? 1 : 0.2; v.brake = 0; } }
      else if (ai.kin && (!ai.rt || G.t - ai.rt > 2)) { ai.rt = G.t; G.aiGo(v, { x: px, y: py }); }
      if (d < 90 && (P.state === 'foot' || !P.veh || Math.abs(P.veh.sf) < 20) && !v.out) { v.out = true; v.brake = 1; for (let k = 0; k < 2; k++) { const o = G.spawnPed(v.x + Math.cos(v.a + 1.57) * (k ? 14 : -14), v.y + Math.sin(v.a + 1.57) * (k ? 14 : -14), { type: 'police', state: 'chase', hp: 60 }); o.chase = true; } }
    } else { ai.chase = false; v.siren = false; ai.emerg = false; if (ai.direct) { ai.direct = false; ai.knocked = 1; ai.kt = 2; } if (ai.kin && !ai.cooled) { ai.cooled = 1; ai.kind = 'police'; G.aiGo(v, pickDest(v)); } if (d > vr + 1400) v.gone = true; v.out = false; } }
  let busting = false; for (const p of foot) { if (!st) { p.chase = false; p.state = 'walk'; p.rt = null; continue; } if (p.state === 'down') continue; const d = Math.hypot(p.x - px, p.y - py); face(p, Math.atan2(py - p.y, px - p.x), dt * 2); if (d > 9) { walkTo(p, px, py, 40, dt); p.moving = true; } else { p.vx = p.vy = 0; p.moving = false; busting = true; } moveBy(p, dt); p.state = 'chase'; }
  const slow = P.state === 'foot' || !P.veh || Math.abs(P.veh.sf) < 20;
  if (st && busting && slow) { G.cops.bust += dt; if (G.cops.bust > 2.6) { G.onBusted && G.onBusted(); G.cops.bust = 0; } } else G.cops.bust = Math.max(0, G.cops.bust - dt * 1.5);
  if (!st) G.peds.forEach(p => { if (p.chase) p.chase = false; });
};
// ---------------- spawning / world population
G.stnFlow = {};
const hourNow = () => (G.st.time / 60) % 24;
G.popTargets = () => { const h = hourNow(); const P = G.P; const d = G.districtAt(P.x, P.y); const night = G.night || 0; const rush = (h > 7 && h < 9.7) || (h > 16.5 && h < 19) ? 1.3 : 1; const tf = (1 - night * 0.55) * rush; const rain = G.rain || 0; const big = P.veh ? 1.5 : 1; return { veh: Math.round((12 + 22 * d.trf) * tf * big), ped: Math.round((28 + 46 * d.ped) * (1 - night * 0.45) * (1 - rain * 0.35) * rush), parked: Math.round(6 + d.trf * 6) }; };
G.updatePopulation = (dt) => { const P = G.P, px = P.veh ? P.veh.x : P.x, py = P.veh ? P.veh.y : P.y; const T = G.popTargets(); G.pop = T; const vr = G.viewR();
  for (let i = G.vehs.length - 1; i >= 0; i--) { const v = G.vehs[i]; if (v.keep || v.own || v === G.P.veh || v.ai && v.ai.kind === 'route') { if (v.gone && !v.keep && v !== G.P.veh) { releaseJ(v); G.vehs.splice(i, 1); } continue; } const d = Math.hypot(v.x - px, v.y - py); if (v.gone || (d > vr + 1500 && !G.inView(v.x, v.y, 100)) || (v.dead && v.burn <= -30)) { releaseJ(v); G.vehs.splice(i, 1); } }
  for (let i = G.peds.length - 1; i >= 0; i--) { const p = G.peds[i]; const d = Math.hypot(p.x - px, p.y - py); if (p.gone || (!p.keep && d > vr + 700)) G.peds.splice(i, 1); }
  G.spawnT = (G.spawnT || 0) - dt; if (G.spawnT > 0) return; G.spawnT = 0.15;
  let traffic = 0, parked = 0, peds = 0; for (const v of G.vehs) { if (v.driver === 'ai' && v.ai && v.ai.kind === 'traffic') traffic++; else if (v.driver === 'parked' && !v.own && !v.rental) parked++; } for (const p of G.peds) if (!p.keep) peds++;
  if (traffic < T.veh) { const r = rnd(); const type = r < .5 ? pick(['hatch', 'hatch', 'saloon', 'suv']) : r < .62 ? 'taxi' : r < .7 ? pick(['sports', 'van']) : r < .78 ? 'delivery' : r < .82 ? 'moto' : r < .85 ? 'bike' : r < .87 ? 'super' : pick(['hatch', 'saloon', 'taxi', 'van']); G.spawnTraffic(type, px, py, vr + 60, vr + 900, { kind: 'traffic', cls: type === 'bike' ? 'BCS' : 'ABC' }); }
  if (parked < T.parked) spawnParked(px, py, vr);
  if (peds < T.ped) spawnPedNear(px, py, vr);
  const h = hourNow(); if ((h > 7 && h < 9.5 || h > 16.5 && h < 18.5) && rnd() < .25) { const s = pick(G.stationList); if (s.door) { const d = Math.hypot(s.door.x - px, s.door.y - py); if (d < vr + 300 && G.peds.length < T.ped + 20) { const p = G.spawnPed(s.door.x + (s.door.nx || 0) * 8, s.door.y + (s.door.ny || 0) * 8, { type: 'commuter' }); assignGoal(p); } } }
  if (G.rain > .25) G.peds.forEach(p => { if (p.umb === null && !p.look.umbChecked) { p.look.umbChecked = 1; if (rnd() < .65) p.umb = pick(['#c82030', '#2040a0', '#202020', '#e0b020', '#208060']); } }); else G.peds.forEach(p => { if (p.umb) p.umb = null; p.look.umbChecked = 0; });
};
function spawnPedNear(px, py, vr) { for (let t = 0; t < 6; t++) { const a = rnd() * 6.283, d = vr + 30 + rnd() * 420; const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d; const ne = G.nearEdge(x, y, 140, e => e.walk || e.pw > 4); if (!ne) continue; const e = ne.e; const tmp = { lane: rnd(), side: rnd() < .5 ? 1 : -1 }; const st = pStep(e, 1); const q = posOn(st, ne.s, tmp.side * pavOff(e, tmp));
    const k = G.kindAt(q[0], q[1]); if (k !== G.K.PAVE && k !== G.K.PLAZA && k !== G.K.PARK) continue; if (G.inView(q[0], q[1], 12) || (G.solidPt && G.solidPt(q[0], q[1]))) continue; let ok = true; G.nearPeds(q[0], q[1], 8, () => ok = false); if (!ok) continue;
    const p = G.spawnPed(q[0], q[1], { lane: tmp.lane }); if (!assignGoal(p)) { p.gone = true; continue; } if (G.rain > .25 && rnd() < .7) p.umb = pick(['#c82030', '#2040a0', '#202020', '#e0b020', '#208060']); return p; } }
function spawnParked(px, py, vr) { for (let tries = 0; tries < 8; tries++) { const a = rnd() * 6.28, d = vr * .4 + rnd() * (vr + 500); const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d; const ne = G.nearEdge(x, y, 120, e => e.car && e.oneway && (e.cls === 'C' || e.cls === 'S') && !e.bridge && e.len > 160); if (!ne) continue; const e = ne.e;
    const type = pick(['hatch', 'hatch', 'saloon', 'suv', 'van', 'sports', 'hatch', 'delivery']); const V = G.VEH[type]; const side = rnd() < .5 ? 1 : -1; const st = mkStep(e, 1); if (ne.s < st.s0 + 30 || ne.s > st.s1 - 30) continue; if (e.w - V.wid - 2 < 22) continue;
    const q = posOn(st, ne.s, side * (e.w / 2 - V.wid / 2 - 1)); if (G.inView(q[0], q[1], 40)) continue; let bad = false; G.nearVehs(q[0], q[1], 70, o => { if (Math.hypot(o.x - q[0], o.y - q[1]) < (V.len + o.V.len) * .5 + 6) bad = true; }); if (bad) continue;
    return G.mkVeh(type, q[0], q[1], q[2] + (rnd() < .5 ? 0 : Math.PI), null, { driver: 'parked' }); } }
// ---------------- main per-frame update of entities
G.updateEntities = (dt) => {
  G.rebuildHash(); const P = G.P;
  laneReg = new Map(); nodeApp = new Map();
  for (const v of G.vehs) { const ai = v.ai; if (!ai || !ai.kin || v.driver !== 'ai') continue; const st = ai.steps[ai.k]; if (!ai.J) { const k = sKey(st.e, st.dir); let l = laneReg.get(k); if (!l) laneReg.set(k, l = []); l.push({ v, s: ai.s, lof: ai.lof }); if (ai.steps[ai.k + 1]) { const n = eNode(st); let a = nodeApp.get(n); if (!a) nodeApp.set(n, a = []); a.push({ v, d: st.s1 - ai.s, ent: k * 8 + Math.min(7, ai.lane | 0) }); } } }
  for (const v of G.vehs) { if (v.driver === 'ai' && v.ai) { if (v.ai.kin) { aiKin(v, dt); continue; } aiPhys(v, dt); } else if (v.driver === 'parked' || v.driver === 'none') { v.throttle = 0; v.brake = 0.35; v.steer = 0; if (v.dead) { v.burn -= dt; if (v.burn > 0 && rnd() < dt * 14) G.fxAdd({ t: 'fi', x: v.x + (rnd() - .5) * 20, y: v.y + (rnd() - .5) * 10, vx: 0, vy: -20, life: .6, max: .6, r: 6 }); } } else if (v.driver === 'player') { if (v.dead) v.burn -= dt; }
    const far = Math.hypot(v.x - P.x, v.y - P.y) > 2400; if (!far || v.driver === 'player') stepVeh(v, dt); }
  for (const p of G.peds) { if (p.state === 'chase') { } else pedStep(p, dt); p.ph += dt; }
  for (let i = G.fx.length - 1; i >= 0; i--) { const f = G.fx[i]; f.life -= dt; if (f.life <= 0) { G.fx.splice(i, 1); continue; } if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; } }
};
// ---------------- AI debug overlay (toggle with the ` key or ?debug=ai)
G.drawAIDebug = (c, z) => { const lw = 1.2 / z; c.save(); c.lineWidth = lw; c.font = (10 / z) + 'px monospace'; c.textAlign = 'left';
  for (const v of G.vehs) { if (!G.inView(v.x, v.y, 40)) continue; const ai = v.ai; if (!ai || !ai.kin) { c.strokeStyle = v.driver === 'parked' ? 'rgba(150,150,150,.8)' : 'rgba(255,120,0,.9)'; c.strokeRect(v.x - 3, v.y - 3, 6, 6); continue; }
    c.strokeStyle = ai.emerg ? 'rgba(80,140,255,.9)' : ai.kind === 'route' ? 'rgba(230,40,40,.9)' : 'rgba(0,230,160,.85)'; c.beginPath(); c.moveTo(v.x, v.y);
    if (ai.J) for (let d = ai.js; d <= ai.J.len; d += 6) { const p = jAt(ai.J, d); c.lineTo(p[0], p[1]); }
    let D = 0; for (let k = ai.k; k < ai.steps.length && D < 3000; k++) { const st = ai.steps[k]; const s0 = k === ai.k && !ai.J ? ai.s : st.s0, s1 = st.stopS != null && k === ai.steps.length - 1 ? st.stopS : st.s1; const lof = k === ai.k ? ai.lof : G.laneOff(st.e, 0); for (let s = s0; s <= s1; s += 16) { const p = posOn(st, s, lof); c.lineTo(p[0], p[1]); } const p = posOn(st, s1, lof); c.lineTo(p[0], p[1]); D += s1 - s0; }
    c.stroke(); if (ai.dest) { c.beginPath(); c.arc(ai.dest.x, ai.dest.y, 5, 0, 7); c.stroke(); }
    c.fillStyle = '#fff'; c.fillText((ai.state || '') + ' ' + (ai.v / 8 * 2.237).toFixed(0) + 'mph', v.x + 10, v.y - 8); }
  G.jOcc.forEach((set, n) => { const N0 = N()[n]; if (!G.inView(N0.x, N0.y, 20)) return; c.strokeStyle = 'rgba(255,60,60,.9)'; c.beginPath(); c.arc(N0.x, N0.y, N0.r, 0, 7); c.stroke(); });
  for (const p of G.peds) { if (!G.inView(p.x, p.y, 20) || !p.rt) continue; c.strokeStyle = 'rgba(255,230,0,.7)'; c.beginPath(); c.moveTo(p.x, p.y); for (let k = p.k; k < p.rt.length; k++) { const st = p.rt[k]; const s1 = k === p.rt.length - 1 ? p.gS : st.s1; const q = pPos(p, st, s1); c.lineTo(q[0], q[1]); } if (p.goal) c.lineTo(p.goal.x, p.goal.y); c.stroke(); c.fillStyle = '#ff0'; c.fillText(p.mode, p.x + 4, p.y - 4); }
  c.restore(); };
// ---------------- player update (foot & drive)
G.updatePlayer = (dt) => { const P = G.P, K = G.keys, st = G.st; if (G.menuOpen || G.fade && G.fade.block) return;
  if (P.punch > 0) P.punch -= dt; if (P.hitT > 0) P.hitT -= dt;
  const ix = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0), iy = (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0);
  if (P.state === 'foot') { const run = (K.ShiftLeft || K.ShiftRight) && st.stamina > 3 && (ix || iy); const sp = (run ? 52 : 24) * (1 + st.fit * 0.02); let tx = 0, ty = 0; if (ix || iy) { const l = Math.hypot(ix, iy); tx = ix / l * sp; ty = iy / l * sp; } const ac = (tx || ty) ? 11 : 14; P.vx += (tx - P.vx) * Math.min(1, ac * dt); P.vy += (ty - P.vy) * Math.min(1, ac * dt);
    if (run) st.stamina = Math.max(0, st.stamina - 18 * dt); else st.stamina = Math.min(st.maxStamina, st.stamina + 14 * dt); if (st.stamina < 3 && !ix && !iy) { } const co = {}; G.collide(P.x + P.vx * dt, P.y + P.vy * dt, 2.6, co); if (co.hit) { const vn = P.vx * co.nx + P.vy * co.ny; if (vn < 0) { P.vx -= vn * co.nx; P.vy -= vn * co.ny; } } P.x = co.x; P.y = co.y; const spd = Math.hypot(P.vx, P.vy); if (spd > 8) P.a += G.angDiff(P.a, Math.atan2(P.vy, P.vx)) * Math.min(1, dt * 14); P.anim += spd * dt * 0.35; P.moving = spd > 3; P.run = run && spd > 34;
    // bump peds softly
    G.nearPeds(P.x, P.y, 8, p => { const dx = p.x - P.x, dy = p.y - P.y, d = Math.hypot(dx, dy); if (d < 4.5 && d > 0) { p.x += dx / d * (4.5 - d) * .5; p.y += dy / d * (4.5 - d) * .5; } });
    // vehicle bump
    G.nearVehs(P.x, P.y, 40, v => { if (v.dead) return; const sp = Math.hypot(v.vx, v.vy); const c = Math.cos(v.a), s = Math.sin(v.a); const rx = P.x - v.x, ry = P.y - v.y; const f = rx * c + ry * s, l = -rx * s + ry * c; if (Math.abs(f) < v.V.len * .5 + 3 && Math.abs(l) < v.V.wid * .5 + 3) { if (sp > 40) { G.hurt(sp * 0.06); P.vx += v.vx * .6; P.vy += v.vy * .6; } const ex = Math.abs(f) / (v.V.len * .5 + 3), ey = Math.abs(l) / (v.V.wid * .5 + 3); if (ex > ey) { P.x += c * Math.sign(f) * ((v.V.len * .5 + 3) - Math.abs(f)); P.y += s * Math.sign(f) * ((v.V.len * .5 + 3) - Math.abs(f)); } else { P.x += -s * Math.sign(l) * ((v.V.wid * .5 + 3) - Math.abs(l)); P.y += c * Math.sign(l) * ((v.V.wid * .5 + 3) - Math.abs(l)); } } });
  } else if (P.state === 'veh' && P.veh) { const v = P.veh; v.driver = 'player'; v.throttle = (K.KeyW || K.ArrowUp) ? 1 : (K.KeyS || K.ArrowDown) ? -1 : 0; v.brake = 0; v.steer = -(K.KeyA || K.ArrowLeft ? 1 : 0) + (K.KeyD || K.ArrowRight ? 1 : 0); v.hb = K.Space ? 1 : 0; if (K.Space) v.brake = 0.15; if (G.pressed.KeyH) { v.hornT = .35; G.sfx && G.sfx('horn', 1, v.type); G.nearPeds(v.x, v.y, 70, p => { if (p.state === 'walk') { p.state = 'flee'; p.thr = { x: v.x, y: v.y }; p.fleeT = 0; } }); } P.x = v.x; P.y = v.y; P.a = v.a; v.ind = 0; }
};
// ---------------- draw helpers
G.drawVehicle = (c, v, night) => { const spr = G.vsprite(v.type, v.col); const sc = 1 / 3; c.save(); c.translate(v.x, v.y); c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(2.5, 3.5, v.V.len * .52, v.V.wid * .55, v.a, 0, 7); c.fill(); c.rotate(v.a); c.drawImage(spr, -spr.width * sc / 2, -spr.height * sc / 2, spr.width * sc, spr.height * sc);
  const dead = v.dead; if (dead) { c.fillStyle = 'rgba(15,12,10,0.72)'; G.rr(c, -v.V.len / 2, -v.V.wid / 2, v.V.len, v.V.wid, 4); c.fill(); }
  if (v.dmgFlash > 0 && !dead) { c.fillStyle = 'rgba(255,255,255,0.3)'; G.rr(c, -v.V.len / 2, -v.V.wid / 2, v.V.len, v.V.wid, 4); c.fill(); }
  if (v.brake > .3 && !dead && v.sf > -5 && (v.driver !== 'parked')) { c.fillStyle = '#ff2020'; c.fillRect(-v.V.len / 2 - .5, -v.V.wid / 2 + 1, 2, 3.6); c.fillRect(-v.V.len / 2 - .5, v.V.wid / 2 - 4.6, 2, 3.6); }
  if (v.siren && !dead) { const ph = Math.floor(G.t * 8) % 2; const L = v.V.len; c.fillStyle = ph ? '#ff2a2a' : '#2a5aff'; c.fillRect(-1.5, -v.V.wid / 2 + 2, 3, v.V.wid / 2 - 2); c.fillStyle = ph ? '#2a5aff' : '#ff2a2a'; c.fillRect(-1.5, 0, 3, v.V.wid / 2 - 2); }
  if (v.type === 'bus' || v.type === 'sbus') { c.fillStyle = '#ffb020'; c.font = 'bold 4.2px sans-serif'; c.textAlign = 'center'; c.save(); c.rotate(Math.PI / 2); c.fillText(v.route || '', 0, -v.V.len / 2 + 11.6); c.restore(); }
  c.restore(); if (v.indT) { } };
G.drawPed = (c, p, t) => { const down = p.state === 'down'; if (down) { c.save(); c.translate(p.x, p.y); c.scale(G.PSC, G.PSC); c.fillStyle = p.look.shirt; c.beginPath(); c.ellipse(0, 0, 5.5, 3.2, p.a, 0, 7); c.fill(); c.fillStyle = p.look.skin; c.beginPath(); c.arc(Math.cos(p.a) * 5, Math.sin(p.a) * 5, 2.6, 0, 7); c.fill(); for (let i = 0; i < 3; i++) { const a = t * 5 + i * 2.1; c.fillStyle = '#ffe14a'; c.beginPath(); c.arc(Math.cos(a) * 6, Math.sin(a) * 6 - 5, 1.1, 0, 7); c.fill(); } c.restore(); return; } if (p.state === 'perform') { G.drawPerson(c, p.x, p.y, p.a, p.look, t, true); return; } G.drawPerson(c, p.x, p.y, p.a, p.look, t, p.moving, { umb: p.umb }); if (p.flash > 0) { c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.arc(p.x, p.y, 3, 0, 7); c.fill(); } };
})();
