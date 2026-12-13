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
const lanePos = (e, t, dirSign) => { const A = N()[e.a], B = N()[e.b]; const ux = e.ux * dirSign, uy = e.uy * dirSign; const off = e.ring ? 0 : e.w * 0.25; const lx = uy, ly = -ux; const px = A.x + e.ux * e.len * t, py = A.y + e.uy * e.len * t; return [px + lx * off, py + ly * off, Math.atan2(uy, ux)]; };
G.lanePos = lanePos;
G.newRoute = (v, destNode) => { const ai = v.ai; const from = ai.nextNode >= 0 ? ai.nextNode : G.nearNode(v.x, v.y, 200); if (from < 0) return false; for (let tries = 0; tries < 3; tries++) { let to = destNode; if (to == null) { const a = rnd() * 6.283, d = 600 + rnd() * 2200; to = G.nearNode(clamp(v.x + Math.cos(a) * d, 200, G.W - 200), clamp(v.y + Math.sin(a) * d, 200, G.H - 200), 300); } if (to < 0 || to === from) continue; const r = G.route(from, to, { avoid: ai.avoid }); if (r && r.length > 2) { ai.path = (ai.prev != null && ai.prev !== from ? [ai.prev] : []).concat(r); if (ai.path.length < 2) continue; ai.i = 0; ai.e = null; ai.dest = to; return true; } } return false; };
G.spawnTraffic = (type, nearX, nearY, minD, maxD, opt = {}) => {
  for (let tries = 0; tries < 18; tries++) { const a = rnd() * 6.283, d = minD + rnd() * (maxD - minD); const x = nearX + Math.cos(a) * d, y = nearY + Math.sin(a) * d; if (x < 200 || y < 200 || x > G.W - 200 || y > G.H - 200) continue; const ne = G.nearEdge(x, y, 120, e => !e.ring && (!opt.cls || opt.cls.includes(e.cls))); if (!ne) continue; const e = ne.e; const dirS = opt.dir || (rnd() < .5 ? 1 : -1); const t = G.clamp(ne.t, 0.12, 0.88); const [px, py, ang] = lanePos(e, t, dirS); if (G.kindAt(px, py) !== 1 && G.kindAt(px, py) !== 2) continue; let bad = false; G.nearVehs(px, py, 60, o => { if (Math.hypot(o.x - px, o.y - py) < 50) bad = true; }); if (bad) continue; const V = G.VEH[type]; const v = G.mkVeh(type, px, py, ang, opt.col, { driver: 'ai' }); const from = dirS > 0 ? e.a : e.b, to = dirS > 0 ? e.b : e.a; v.ai = { path: [from, to], i: 0, e, nextNode: to, prev: from, avoid: opt.avoid, kind: opt.kind || 'traffic', cruise: (opt.cruise || (0.78 + rnd() * 0.3)) }; v.sf = 70; v.vx = Math.cos(ang) * 70; v.vy = Math.sin(ang) * 70; if (!opt.noRoute) { v.ai.path = [from, to]; const r = G.route(to, G.nearNode(px + (rnd() - .5) * 3000, py + (rnd() - .5) * 3000, 300), { avoid: opt.avoid }); if (r && r.length > 1) v.ai.path = [from].concat(r); } return v; } return null; };
const CRUISE = { A: 215, B: 185, C: 150, R: 110 };
function aiStep(v, dt) {
  const ai = v.ai, Nn = N(), En = E(); if (!ai) return;
  if (ai.wait > 0) { ai.wait -= dt; v.throttle = 0; v.brake = 1; v.steer = 0; return; }
  if (!ai.path || ai.i >= ai.path.length - 1) { if (ai.onEnd && ai.onEnd(v)) { return; } if (!G.newRoute(v)) { v.throttle = 0; v.brake = 1; return; } }
  let i = ai.i; let A = Nn[ai.path[i]], B = Nn[ai.path[i + 1]]; let e = ai.e; if (!e || !((e.a === A.id && e.b === B.id) || (e.a === B.id && e.b === A.id))) { e = ai.e = G.edgeBetween(A.id, B.id); if (!e) { ai.path = null; return; } }
  const len = e.len, dx = B.x - A.x, dy = B.y - A.y, dl = Math.hypot(dx, dy) || 1, ux = dx / dl, uy = dy / dl; const off = e.ring ? 0 : e.w * 0.25, lx = uy, ly = -ux;
  const t = (v.x - A.x) * ux + (v.y - A.y) * uy; const sp = Math.max(0, v.sf); const look = 26 + sp * 0.22; let ts = t + look, tx, ty;
  if (ts <= len) { tx = A.x + ux * ts + lx * off; ty = A.y + uy * ts + ly * off; } else { const C = Nn[ai.path[i + 2]]; if (C) { const e2 = G.edgeBetween(B.id, C.id); const o2 = e2 && e2.ring ? 0 : (e2 ? e2.w * 0.25 : off); const d2x = C.x - B.x, d2y = C.y - B.y, d2 = Math.hypot(d2x, d2y) || 1; const s = Math.min(ts - len, d2 - 4); tx = B.x + d2x / d2 * s + d2y / d2 * o2; ty = B.y + d2y / d2 * s - d2x / d2 * o2; } else { tx = B.x + lx * off; ty = B.y + ly * off; } }
  const hd = Math.atan2(ty - v.y, tx - v.x); v.steer = clamp(G.angDiff(v.a, hd) * 2.6, -1, 1);
  let vmax = (CRUISE[e.cls] || 150) * ai.cruise * (v.V.max / 340 * .35 + .65); if (ai.fast) vmax *= ai.fast; vmax = Math.min(vmax, v.V.max * .8);
  // corner slowdown
  const C = Nn[ai.path[i + 2]]; const dn = len - t; if (C && dn < 110) { const a2 = Math.atan2(C.y - B.y, C.x - B.x); const turn = Math.abs(G.angDiff(Math.atan2(uy, ux), a2)); vmax = Math.min(vmax, G.lerp(vmax, 55, Math.min(1, turn / 1.4) * (1 - Math.max(0, dn - 30) / 80))); }
  // traffic light
  if (B.sig && !ai.ignoreLights) { const dStop = dn - (B.hw - 4) - v.V.len * 0.5; if (dStop < 150 && dStop > -14) { const s = G.sig(B, e, G.t); if (s === 2 || (s === 1 && dStop > sp * 0.55)) vmax = Math.min(vmax, Math.sqrt(2 * v.V.brk * 0.55 * Math.max(0, dStop))); } }
  // obstacles
  const fx = Math.cos(v.a), fy = Math.sin(v.a), lx2 = fy, ly2 = -fx; let block = 1e9;
  const chk = (ox, oy, ow, ol, isPed) => { const rx = ox - v.x, ry = oy - v.y; const f = rx * fx + ry * fy; if (f <= 0 || f > 90 + sp * 0.55) return; const l = rx * lx2 + ry * ly2; const lim = (v.V.wid + ow) * 0.5 * 0.78 + (isPed ? 2 : 1.5); if (Math.abs(l) > lim) return; const gap = f - v.V.len * 0.5 - ol * 0.5; if (gap < block) block = gap; };
  G.nearVehs(v.x + fx * 50, v.y + fy * 50, 80 + sp * .4, o => { if (o === v || o.dead || (o.ai && o.ai.ghost)) return; chk(o.x, o.y, o.V.wid, o.V.len, false); });
  if (G.P.state === 'foot') chk(G.P.x, G.P.y, 10, 10, true); G.nearPeds(v.x + fx * 40, v.y + fy * 40, 70, p => { if (p.state !== 'down' && p.state !== 'enter') chk(p.x, p.y, 10, 10, true); });
  if (ai.ghost > 0) { ai.ghost -= dt; block = 1e9; }
  if (block < 1e8) vmax = Math.min(vmax, Math.sqrt(2 * v.V.brk * 0.6 * Math.max(0, block - 8)));
  if (v.hornT <= 0 && block < 22 && sp < 25 && rnd() < dt * .3) v.hornT = .4;
  if (sp < 4 && block < 1e8) ai.stuckT = (ai.stuckT || 0) + dt; else ai.stuckT = 0; if (ai.stuckT > 7) { ai.ghost = 2.5; ai.stuckT = 0; }
  if (ai.stop) { const sd = ai.stop(v, e, t, len); if (sd !== undefined) vmax = Math.min(vmax, sd); }
  if (sp < vmax - 6) { v.throttle = 1; v.brake = 0; } else if (sp > vmax + 12) { v.throttle = 0; v.brake = clamp((sp - vmax) / 80, .25, 1); } else { v.throttle = 0.35; v.brake = 0; }
  if (vmax < 1 && sp < 3) { v.throttle = 0; v.brake = 1; }
  if (t >= len - 3 || (t > len * 0.6 && Math.hypot(B.x - v.x, B.y - v.y) < 10)) { ai.i++; ai.e = null; ai.prev = B.id; ai.nextNode = ai.path[ai.i + 1] ?? -1; if (ai.onNode) ai.onNode(v, B.id); }
}
// ---- vehicle physics
function stepVeh(v, dt) {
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
  G.nearVehs(v.x, v.y, 60, o => { if (o === v || o.dead && 0) return; if (v.id > o.id) return; const dx = o.x - v.x, dy = o.y - v.y, d = Math.hypot(dx, dy), md = (v.V.len + o.V.len) * 0.36; if (d >= md || d < .01) return; if ((v.ai && v.ai.ghost > 0) || (o.ai && o.ai.ghost > 0)) return; const nx2 = dx / d, ny2 = dy / d; const rel = (v.vx - o.vx) * nx2 + (v.vy - o.vy) * ny2; const pen = md - d; const wv = o.V.hp / (v.V.hp + o.V.hp), wo = 1 - wv; if (!(o.driver === 'parked' && 0)) { v.x -= nx2 * pen * wv; v.y -= ny2 * pen * wv; o.x += nx2 * pen * wo; o.y += ny2 * pen * wo; } if (rel > 0) { v.vx -= nx2 * rel * (1 + .3) * wv; v.vy -= ny2 * rel * 1.3 * wv; o.vx += nx2 * rel * 1.3 * wo; o.vy += ny2 * rel * 1.3 * wo; if (rel > 45) { dmgVeh(v, rel * 0.07, o); dmgVeh(o, rel * 0.07, v); G.spark((v.x + o.x) / 2, (v.y + o.y) / 2); G.sfx && G.sfx('crash', rel / 250); } } });
  if (v.hornT > 0) v.hornT -= dt; if (v.dmgFlash > 0) v.dmgFlash -= dt;
  if (v.hp < V.hp * 0.3 && v.hp > 0) { if (rnd() < dt * 8) G.smoke(v.x + c2 * V.len * .3, v.y + s2 * V.len * .3, 1, 'rgba(40,40,40,'); }
}
function dmgVeh(v, d, by) { if (v.dead || d < 0.5) return; v.hp -= d; v.dmgFlash = .15; if (v === G.P.veh) { G.P.hitT = .2; G.hurt(d * 0.12); } if ((by && by === G.P.veh) && v.driver === 'ai' && v.ai && v.ai.kind === 'police') G.heat(25); else if ((by && by === G.P.veh) && v.driver === 'ai') G.heat(1.5); if (v.hp <= 0) explode(v); }
function explode(v) { v.dead = true; v.hp = 0; v.burn = 18; v.driver = v.driver === 'player' ? 'player' : 'none'; v.ai = null; for (let i = 0; i < 14; i++) G.fxAdd({ t: 'e', x: v.x + (rnd() - .5) * 20, y: v.y + (rnd() - .5) * 14, vx: (rnd() - .5) * 90, vy: (rnd() - .5) * 90, life: .7, max: .7, r: 8 + rnd() * 8 }); G.sfx && G.sfx('boom'); G.nearVehs(v.x, v.y, 70, o => { if (o !== v) dmgVeh(o, 25, null); }); if (v === G.P.veh) { G.hurt(45); G.exitVeh(true); } G.nearPeds(v.x, v.y, 60, p => G.hitPed(p, 40)); G.heat(v.ai && v.ai.kind === 'police' ? 30 : 8); G.onVehDestroyed && G.onVehDestroyed(v); }
G.dmgVeh = dmgVeh;
// ---------------- player
G.hurt = (d) => { if (G.st.god) return; G.st.health = Math.max(0, G.st.health - d); G.P.hitT = .25; };
G.heat = (n) => { G.st.heat = Math.min(600, G.st.heat + n); G.st.heatT = 0; };
G.stars = () => { const h = G.st.heat; return h >= 400 ? 5 : h >= 240 ? 4 : h >= 130 ? 3 : h >= 65 ? 2 : h >= 22 ? 1 : 0; };
G.enterVeh = (v) => { const P = G.P; if (v.dead) return; if (v.driver === 'ai' || v.driver === 'passenger') { if (v.ai && v.ai.kind === 'bus' || v.ai && v.ai.kind === 'route') return; const was = v.ai; G.heat(was && was.kind === 'police' ? 90 : 26); G.spawnPed(v.x + Math.cos(v.a + 1.57) * 22, v.y + Math.sin(v.a + 1.57) * 22, { state: 'flee', look: G.person(Math.random, was && was.kind === 'taxi' ? 'taxi_driver' : 'commuter') }); v.ai = null; } v.driver = 'player'; P.veh = v; P.state = 'veh'; v.hb = 0; v.throttle = v.brake = 0; if (v.own) G.st.lastOwn = v.own; G.sfx && G.sfx('door'); if (v.type === 'taxi' || v.type === 'police') { } };
G.exitVeh = (forced) => { const P = G.P, v = P.veh; if (!v) return; const c = Math.cos(v.a), s = Math.sin(v.a); const co = {}; let ok = false; for (const [side, d] of [[-1, v.V.wid / 2 + 9], [1, v.V.wid / 2 + 9], [-1, v.V.wid / 2 + 18], [1, v.V.wid / 2 + 18], [0, v.V.len / 2 + 12]]) { const px = side === 0 ? v.x - c * d : v.x + s * d * side * -1, py = side === 0 ? v.y - s * d : v.y + (-c) * d * side * -1; const hx = v.x + (-s) * d * side, hy = v.y + c * d * side; const tx = side === 0 ? px : hx, ty = side === 0 ? py : hy; G.collide(tx, ty, 6, co); if (!co.hit || forced) { P.x = tx; P.y = ty; ok = true; break; } } if (!ok) { P.x = v.x + 28; P.y = v.y; } v.driver = v.own || v.rental ? 'parked' : 'parked'; if (v.dead) v.driver = 'none'; v.throttle = 0; v.brake = 0.5; P.veh = null; P.state = 'foot'; G.sfx && G.sfx('door'); };
// ---------------- peds
G.spawnPed = (x, y, o = {}) => { const r = Math.random; const p = Object.assign({ x, y, a: r() * 6.28, look: G.person(r, o.type || pick(['commuter', 'commuter', 'office', 'tourist', 'student', 'office', 'commuter', 'shopkeeper', 'builder'])), state: 'walk', hp: 30, spd: 38 + r() * 26, e: null, dir: 1, t: 0, side: r() < .5 ? 1 : -1, down: 0, id: vid++, umb: null, ph: r() * 6, goal: null, idle: 0 }, o); G.peds.push(p); return p; };
G.hitPed = (p, d, fromX, fromY) => { if (p.state === 'dead') return; p.hp -= d; p.flash = .2; if (p.hp <= 0 || d > 25) { if (p.state !== 'down') { p.state = 'down'; p.down = 3 + rnd() * 3; p.hp = 30; } } else if (p.state !== 'down') { p.state = p.rival ? 'fight' : 'flee'; } if (fromX !== undefined) { const a = Math.atan2(p.y - fromY, p.x - fromX); p.kvx = Math.cos(a) * 80; p.kvy = Math.sin(a) * 80; } };
const walkTarget = (p, dt) => { const Nn = N(), En = E(); let e = p.e; if (!e) { const ne = G.nearEdge(p.x, p.y, 60, q => !q.ring); if (!ne) return false; e = p.e = ne.e; p.t = ne.t * e.len; p.dir = rnd() < .5 ? 1 : -1; p.node = null; }
  const A = Nn[p.dir > 0 ? e.a : e.b], B = Nn[p.dir > 0 ? e.b : e.a]; const ux = e.ux * p.dir, uy = e.uy * p.dir; const off = p.side * (e.w / 2 + e.pw * 0.55); const lx = uy, ly = -ux;
  const along = p.dir > 0 ? p.t : e.len - p.t; const look = 14; const ts = along + look; let tx, ty;
  if (ts <= e.len) { tx = A.x + ux * ts + lx * off; ty = A.y + uy * ts + ly * off; } else { // next
    if (!p.next) { p.next = pickNext(p, e, B); } const e2 = p.next; const dir2 = e2.a === B.id ? 1 : -1; const u2x = e2.ux * dir2, u2y = e2.uy * dir2; const off2 = p.side * (e2.w / 2 + e2.pw * .55); const s = Math.min(ts - e.len, e2.len - 3); tx = B.x + u2x * s + u2y * off2; ty = B.y + u2y * s - u2x * off2; }
  const hd = Math.atan2(ty - p.y, tx - p.x); p.a += G.angDiff(p.a, hd) * Math.min(1, dt * 9); const sp = p.state === 'flee' ? 105 : p.spd * (G.rain > .3 ? 1.25 : 1); p.vxd = Math.cos(p.a) * sp; p.vyd = Math.sin(p.a) * sp;
  // progress along
  const pr = (p.x - A.x) * ux + (p.y - A.y) * uy; if (pr >= e.len - 4) { if (!p.next) p.next = pickNext(p, e, B); const e2 = p.next; p.dir = e2.a === B.id ? 1 : -1; p.e = e2; p.t = p.dir > 0 ? 0 : e2.len; p.next = null; p.nodeHit = B.id; } else p.t = p.dir > 0 ? pr : e.len - pr; return true; };
function pickNext(p, e, B) { const Nn = N(), En = E(); const opts = B.e.filter(i => i !== e.id && !En[i].ring); if (!opts.length) return e; if (p.path && p.pi < p.path.length - 1) { const want = p.path[p.pi + 1]; const f = opts.map(i => En[i]).find(q => q.a === want || q.b === want); if (f) { p.pi++; return f; } } let best = null, bs = -1; for (const i of opts) { const q = En[i]; const dir2 = q.a === B.id ? 1 : -1; const dot = (q.ux * dir2) * (e.ux * (p.dir)) + (q.uy * dir2) * (e.uy * p.dir); const sc = rnd() + dot * 0.6 + (q.cls === 'C' ? 0 : .3); if (sc > bs) { bs = sc; best = q; } } return best; }
function pedStep(p, dt) {
  if (p.flash > 0) p.flash -= dt; if (p.kvx) { p.x += p.kvx * dt; p.y += p.kvy * dt; p.kvx *= .86; p.kvy *= .86; if (Math.abs(p.kvx) < 2) p.kvx = p.kvy = 0; }
  if (p.state === 'down') { p.down -= dt; if (p.down <= 0) p.state = (p.rival ? 'fight' : 'flee'); return; }
  const P = G.P;
  if (p.state === 'idle') { p.idle -= dt; if (p.idle <= 0) p.state = 'walk'; return; }
  if (p.state === 'perform') { return; }
  if (p.state === 'fight') { const d = Math.hypot(P.x - p.x, P.y - p.y); if (P.state !== 'foot' && d > 200) { p.state = 'walk'; p.rival = false; } p.a += G.angDiff(p.a, Math.atan2(P.y - p.y, P.x - p.x)) * Math.min(1, dt * 8); if (d > 15) { p.vxd = Math.cos(p.a) * 82; p.vyd = Math.sin(p.a) * 82; } else { p.vxd = p.vyd = 0; p.atk = (p.atk || 0) - dt; if (p.atk <= 0 && P.state === 'foot') { p.atk = 1.1; G.hurt(5); G.sfx && G.sfx('punch'); p.swing = .2; } } if (p.swing > 0) p.swing -= dt; p.moving = d > 15; return moveBy(p, dt); }
  // react to fast vehicles
  if (p.state === 'walk' && P.veh && Math.abs(P.veh.sf) > 160 && Math.hypot(P.veh.x - p.x, P.veh.y - p.y) < 70) p.state = 'flee';
  if (p.state === 'flee') { p.fleeT = (p.fleeT || 0) + dt; if (p.fleeT > 6) { p.state = 'walk'; p.fleeT = 0; } }
  // schedule goal
  if (p.goal) { const g = p.goal; const d = Math.hypot(g.x - p.x, g.y - p.y); if (d < 70 && (!p.path || p.pi >= p.path.length - 2)) { p.a += G.angDiff(p.a, Math.atan2(g.y - p.y, g.x - p.x)) * Math.min(1, dt * 8); p.vxd = Math.cos(p.a) * p.spd; p.vyd = Math.sin(p.a) * p.spd; p.moving = true; if (d < 12) { p.state = 'enter'; p.gone = true; if (g.stn) G.stnFlow[g.stn] = (G.stnFlow[g.stn] || 0) + 1; } return moveBy(p, dt, true); } }
  if (!walkTarget(p, dt)) { p.gone = true; return; } p.moving = true;
  // separation
  G.nearPeds(p.x, p.y, 14, o => { if (o === p) return; const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy); if (d > 0 && d < 9) { p.vxd += dx / d * 30; p.vyd += dy / d * 30; } });
  // stop to idle sometimes
  if (p.state === 'walk' && rnd() < dt * 0.012) { p.state = 'idle'; p.idle = 2 + rnd() * 6; p.moving = false; p.vxd = p.vyd = 0; }
  moveBy(p, dt);
}
function moveBy(p, dt, free) { const nx = p.x + (p.vxd || 0) * dt, ny = p.y + (p.vyd || 0) * dt; const co = {}; G.collide(nx, ny, 4.5, co); p.x = co.x; p.y = co.y; // vehicle hit
  if (p.state !== 'down') G.nearVehs(p.x, p.y, 40, v => { if (v.dead) return; const sp = Math.hypot(v.vx, v.vy); if (sp < 30) return; const c = Math.cos(v.a), s = Math.sin(v.a); const rx = p.x - v.x, ry = p.y - v.y; const f = rx * c + ry * s, l = -rx * s + ry * c; if (Math.abs(f) < v.V.len * .5 + 4 && Math.abs(l) < v.V.wid * .5 + 4) { G.hitPed(p, sp * 0.12, v.x, v.y); p.kvx = v.vx * .5; p.kvy = v.vy * .5; if (v === G.P.veh) { G.heat(9); G.sfx && G.sfx('thud'); } else if (v.ai && v.ai.kind === 'police') { } } }); }
// ---------------- combat
G.punch = () => { const P = G.P; if (P.state !== 'foot' || P.punch > 0) return; P.punch = .35; G.sfx && G.sfx('swing'); const fx = Math.cos(P.a), fy = Math.sin(P.a); G.nearPeds(P.x + fx * 14, P.y + fy * 14, 24, p => { if (p.state === 'down' || p.gone) return; const rx = p.x - P.x, ry = p.y - P.y, d = Math.hypot(rx, ry); if (d < 24 && (rx * fx + ry * fy) > 0) { G.hitPed(p, 14 + G.st.str * 2, P.x, P.y); G.spark(p.x, p.y); G.sfx && G.sfx('punch'); if (!p.rival) { G.heat(p.look && p.look.type === 'police' ? 50 : 6); if (p.look && p.look.type === 'police') p.state = 'fight'; } if (p.rival && p.state === 'down') G.onRivalDown && G.onRivalDown(p); } }); };
// ---------------- police
G.cops = { cars: [], foot: [], lastSeen: 0, bust: 0 };
const WANT = [[0, 0], [1, 1], [2, 2], [3, 4], [5, 6], [7, 8]];
G.updatePolice = (dt) => { const st = G.stars(), P = G.P; const px = P.veh ? P.veh.x : P.x, py = P.veh ? P.veh.y : P.y; const want = st ? WANT[st] : [0, 0];
  const cops = G.vehs.filter(v => v.ai && v.ai.kind === 'police'); const foot = G.peds.filter(p => p.look && p.look.type === 'police' && p.chase);
  let seen = false; for (const v of cops) { if (Math.hypot(v.x - px, v.y - py) < 380 && G.los(v.x, v.y, px, py)) seen = true; } for (const p of foot) if (Math.hypot(p.x - px, p.y - py) < 300) seen = true;
  if (st) { if (seen) G.cops.lastSeen = 0; else G.cops.lastSeen += dt; const lim = 14 + st * 3; if (G.cops.lastSeen > lim) { G.st.heat = Math.max(0, G.st.heat - dt * 14); } else G.st.heat = Math.max(0, G.st.heat - dt * (seen ? 0 : 0.5)); } else G.cops.lastSeen = 0;
  const cur = cops.filter(v => v.ai.chase).length;
  if (st && cur < want[0] && G.t - (G.cops.lastSpawn || 0) > 4) { const v = G.spawnTraffic('police', px, py, 520, 900, { kind: 'police', cruise: 1.2, noRoute: true, cls: 'ABC' }); if (v) { v.ai.chase = true; v.siren = true; v.ai.avoid = null; v.ai.ignoreLights = true; v.ai.fast = 1.35; G.cops.lastSpawn = G.t; G.newRoute(v, G.nearNode(px, py, 300)); } }
  for (const v of cops) { const ai = v.ai; if (!ai) continue; const d = Math.hypot(v.x - px, v.y - py);
    if (st) { ai.chase = true; v.siren = true; ai.ignoreLights = true; if (!ai.rt || G.t - ai.rt > 1.4) { ai.rt = G.t; if (d > 130 || !G.los(v.x, v.y, px, py)) { ai.direct = false; ai.nextNode = ai.path ? (ai.path[ai.i + 1] ?? -1) : -1; const dn = G.nearNode(px, py, 300); if (dn >= 0) { const from = ai.path ? ai.path[ai.i + 1] ?? ai.path[ai.i] : G.nearNode(v.x, v.y, 200); const r = G.route(from, dn); if (r && r.length > 1) { ai.path = (ai.path && ai.path[ai.i] != null ? [ai.path[ai.i]] : []).concat(r); ai.i = 0; ai.e = null; } } } else ai.direct = true; }
      if (ai.direct && d < 160) { // direct pursuit
        const hd = Math.atan2(py - v.y, px - v.x); v.steer = clamp(G.angDiff(v.a, hd) * 3, -1, 1); v.throttle = d > 40 ? 1 : 0.3; v.brake = 0; ai.skipDrive = true; } else ai.skipDrive = false;
      // dismount officers when near and player on foot / slow
      if (d < 110 && (P.state === 'foot' || !P.veh || Math.abs(P.veh.sf) < 25) && !v.out) { v.out = true; v.brake = 1; for (let k = 0; k < 2; k++) { const o = G.spawnPed(v.x + (k ? 18 : -18), v.y + 10, { type: 'police', state: 'walk', hp: 60 }); o.chase = true; } }
    } else { ai.chase = false; v.siren = false; if (!ai.cooldown) { ai.cooldown = 1; ai.cruise = .9; ai.fast = 1; ai.ignoreLights = false; ai.path = null; } if (d > 1400) v.gone = true; v.out = false; }
  }
  // foot police
  let busting = false; for (const p of foot) { if (!st) { p.chase = false; p.state = 'walk'; continue; } if (p.state === 'down') continue; const d = Math.hypot(p.x - px, p.y - py); p.a += G.angDiff(p.a, Math.atan2(py - p.y, px - p.x)) * Math.min(1, dt * 8); if (d > 13) { p.vxd = Math.cos(p.a) * 88; p.vyd = Math.sin(p.a) * 88; p.moving = true; } else { p.vxd = p.vyd = 0; p.moving = false; busting = true; } p.chaseState = 1; moveBy(p, dt); p.state = 'chase'; }
  // bust
  const slow = P.state === 'foot' || !P.veh || Math.abs(P.veh.sf) < 30;
  if (st && busting && slow) { G.cops.bust += dt; if (G.cops.bust > 2.6) { G.onBusted && G.onBusted(); G.cops.bust = 0; } } else G.cops.bust = Math.max(0, G.cops.bust - dt * 1.5);
  // despawn when stars 0
  if (!st) G.peds.forEach(p => { if (p.chase) { p.chase = false; } });
};
// override ped state for 'chase' (handled in updatePolice)
// ---------------- spawning / world population
G.stnFlow = {};
const hourNow = () => (G.st.time / 60) % 24;
G.popTargets = () => { const h = hourNow(); const P = G.P; const d = G.districtAt(P.x, P.y); const night = G.night || 0; const rush = (h > 7 && h < 9.7) || (h > 16.5 && h < 19) ? 1.35 : 1; const tf = (1 - night * 0.55) * rush; const rain = G.rain || 0; return { veh: Math.round(26 * d.trf * tf), ped: Math.round((46 + 34 * d.ped) * (1 - night * 0.45) * (1 - rain * 0.35) * rush), parked: Math.round(14 + d.trf * 8) }; };
G.updatePopulation = (dt) => { const P = G.P, px = P.veh ? P.veh.x : P.x, py = P.veh ? P.veh.y : P.y; const T = G.popTargets(); G.pop = T;
  // cull
  for (let i = G.vehs.length - 1; i >= 0; i--) { const v = G.vehs[i]; if (v.keep || v.own || v === G.P.veh || v.ai && (v.ai.kind === 'route')) continue; const d = Math.hypot(v.x - px, v.y - py); if (v.gone || d > 1900 || (v.dead && v.burn <= 0 && d > 400) || (v.dead && v.burn <= -30)) { G.vehs.splice(i, 1); } }
  for (let i = G.peds.length - 1; i >= 0; i--) { const p = G.peds[i]; const d = Math.hypot(p.x - px, p.y - py); if (p.gone || (!p.keep && d > 1100)) G.peds.splice(i, 1); }
  G.spawnT = (G.spawnT || 0) - dt; if (G.spawnT > 0) return; G.spawnT = 0.12;
  const traffic = G.vehs.filter(v => v.driver === 'ai' && v.ai && v.ai.kind === 'traffic').length; const parked = G.vehs.filter(v => v.driver === 'parked' && !v.own && !v.rental).length; const peds = G.peds.filter(p => !p.keep).length;
  if (traffic < T.veh) { const r = rnd(); const type = r < .5 ? pick(['hatch', 'hatch', 'saloon', 'suv']) : r < .6 ? 'taxi' : r < .68 ? pick(['sports', 'van']) : r < .76 ? 'delivery' : r < .80 ? 'moto' : r < .84 ? 'bike' : r < .87 ? 'super' : pick(['hatch', 'saloon', 'taxi', 'van']); G.spawnTraffic(type, px, py, 520, 1150, { kind: 'traffic', cls: type === 'bike' ? 'BC' : 'ABC' }); }
  if (parked < T.parked) spawnParked(px, py);
  if (peds < T.ped) { const r = Math.random(); const a = r * 6.28, d = 380 + rnd() * 600; let x = px + Math.cos(a) * d, y = py + Math.sin(a) * d; const ne = G.nearEdge(x, y, 150, e => !e.ring && !e.bridge || (!e.ring)); if (ne) { const e = ne.e; const side = rnd() < .5 ? 1 : -1; const off = side * (e.w / 2 + e.pw * .55); const sx = ne.x + e.uy * off, sy = ne.y - e.ux * off; if (G.kindAt(sx, sy) === 2 && Math.hypot(sx - px, sy - py) > 300) { let ok = true; G.nearPeds(sx, sy, 20, o => ok = false); if (ok) { const p = G.spawnPed(sx, sy, {}); p.side = side; p.e = e; p.t = ne.t * e.len; p.dir = rnd() < .5 ? 1 : -1; assignGoal(p); if (G.rain > .25 && rnd() < .7) p.umb = pick(['#c82030', '#2040a0', '#202020', '#e0b020', '#208060']); } } } }
  // rush hour station commuters
  const h = hourNow(); if ((h > 7 && h < 9.5 || h > 16.5 && h < 18.5) && rnd() < .3) { const s = pick(G.stationList); if (Math.hypot(s.door.x - px, s.door.y - py) < 800 && Math.hypot(s.door.x - px, s.door.y - py) > 200 && G.peds.length < T.ped + 20) { const p = G.spawnPed(s.door.x + s.door.nx * 14, s.door.y + s.door.ny * 14, { type: 'commuter' }); } }
  if (G.rain > .25) G.peds.forEach(p => { if (p.umb === null && !p.look.umbChecked) { p.look.umbChecked = 1; if (rnd() < .65) p.umb = pick(['#c82030', '#2040a0', '#202020', '#e0b020', '#208060']); } }); else G.peds.forEach(p => { if (p.umb) p.umb = null; p.look.umbChecked = 0; });
};
function assignGoal(p) { const h = hourNow(); const r = rnd(); if (r > .5) return; let door = null; if (((h > 7 && h < 9.7) || (h > 16.5 && h < 19)) && r < .3) { let best = 1e9; for (const s of G.stationList) { const d = Math.hypot(s.door.x - p.x, s.door.y - p.y); if (d < best && d < 700) { best = d; door = s.door; door = Object.assign({ stn: s.id }, s.door); } } } else if (h > 17 && h < 23 && r < .3) { let best = 1e9; G.bldsNear(p.x, p.y, 280, b => { if (b.door && (b.kind === 'rest' || b.kind === 'cafe' || b.kind === 'cinema') && !b.lm) { const d = Math.hypot(b.door.x - p.x, b.door.y - p.y); if (d < best) { best = d; door = b.door; } } }); } else if (r < .25) { let best = 1e9; G.bldsNear(p.x, p.y, 260, b => { if (b.door && b.kind !== 'plain' && !b.lm && !b.stn) { const d = Math.hypot(b.door.x - p.x, b.door.y - p.y); if (d < best && rnd() < .6) { best = d; door = b.door; } } }); }
  if (door) { const dn = G.nearNode(door.x, door.y, 200), sn = G.nearNode(p.x, p.y, 200); if (dn >= 0 && sn >= 0) { const r2 = G.route(sn, dn); if (r2 && r2.length < 30) { p.path = r2; p.pi = 0; p.goal = { x: door.x + door.nx * 3, y: door.y + door.ny * 3, stn: door.stn }; } } } }
function spawnParked(px, py) { for (let tries = 0; tries < 8; tries++) { const a = rnd() * 6.28, d = 150 + rnd() * 750; const x = px + Math.cos(a) * d, y = py + Math.sin(a) * d; const ne = G.nearEdge(x, y, 100, e => e.cls === 'C' || e.cls === 'B'); if (!ne || ne.e.ring || ne.e.bridge) continue; const e = ne.e; const A = N()[e.a], B = N()[e.b]; const t = ne.t * e.len; if (t < 60 || t > e.len - 60) continue; const type = pick(['hatch', 'hatch', 'saloon', 'suv', 'van', 'sports', 'hatch', 'delivery']); const V = G.VEH[type]; const lx = e.uy, ly = -e.ux; const dirS = rnd() < .5 ? 1 : -1; const off = (e.w / 2 - V.wid / 2 - 0.5) * (dirS > 0 ? 1 : -1) * 1; const px2 = A.x + e.ux * t + lx * off, py2 = A.y + e.uy * t + ly * off; if (Math.hypot(px2 - px, py2 - py) < 120) continue; let bad = false; G.nearVehs(px2, py2, 60, o => { if (Math.hypot(o.x - px2, o.y - py2) < V.len * 0.8 + 10) bad = true; }); if (bad) continue; const v = G.mkVeh(type, px2, py2, Math.atan2(e.uy, e.ux) + (dirS > 0 ? 0 : Math.PI), null, { driver: 'parked' }); return v; } }
// ---------------- main per-frame update of entities
G.updateEntities = (dt) => {
  G.rebuildHash(); const P = G.P;
  for (const v of G.vehs) { if (v.driver === 'ai' && v.ai) { if (v.ai.skipDrive) { } else aiStep(v, dt); } else if (v.driver === 'parked' || v.driver === 'none') { v.throttle = 0; v.brake = 0.35; v.steer = 0; if (v.dead) { v.burn -= dt; if (v.burn > 0 && rnd() < dt * 14) G.fxAdd({ t: 'fi', x: v.x + (rnd() - .5) * 20, y: v.y + (rnd() - .5) * 10, vx: 0, vy: -20, life: .6, max: .6, r: 6 }); } } else if (v.driver === 'passenger') { } else if (v.driver === 'player') { if (v.dead) { v.burn -= dt; } }
    const far = Math.hypot(v.x - P.x, v.y - P.y) > 1500; if (!far || v.driver === 'player' || v.ai && v.ai.kind === 'route') stepVeh(v, dt); }
  for (const p of G.peds) { if (p.state === 'chase') { } else pedStep(p, dt); p.ph += dt; }
  for (let i = G.fx.length - 1; i >= 0; i--) { const f = G.fx[i]; f.life -= dt; if (f.life <= 0) { G.fx.splice(i, 1); continue; } if (f.vx !== undefined) { f.x += f.vx * dt; f.y += f.vy * dt; } }
};
// ---------------- player update (foot & drive)
G.updatePlayer = (dt) => { const P = G.P, K = G.keys, st = G.st; if (G.menuOpen || G.fade && G.fade.block) return;
  if (P.punch > 0) P.punch -= dt; if (P.hitT > 0) P.hitT -= dt;
  const ix = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0), iy = (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0);
  if (P.state === 'foot') { const run = (K.ShiftLeft || K.ShiftRight) && st.stamina > 3 && (ix || iy); const sp = (run ? 168 : 96) * (1 + st.fit * 0.02); let tx = 0, ty = 0; if (ix || iy) { const l = Math.hypot(ix, iy); tx = ix / l * sp; ty = iy / l * sp; } const ac = (tx || ty) ? 11 : 14; P.vx += (tx - P.vx) * Math.min(1, ac * dt); P.vy += (ty - P.vy) * Math.min(1, ac * dt);
    if (run) st.stamina = Math.max(0, st.stamina - 18 * dt); else st.stamina = Math.min(st.maxStamina, st.stamina + 14 * dt); if (st.stamina < 3 && !ix && !iy) { } const co = {}; G.collide(P.x + P.vx * dt, P.y + P.vy * dt, 5, co); if (co.hit) { const vn = P.vx * co.nx + P.vy * co.ny; if (vn < 0) { P.vx -= vn * co.nx; P.vy -= vn * co.ny; } } P.x = co.x; P.y = co.y; const spd = Math.hypot(P.vx, P.vy); if (spd > 8) P.a += G.angDiff(P.a, Math.atan2(P.vy, P.vx)) * Math.min(1, dt * 14); P.anim += spd * dt * 0.09; P.moving = spd > 10; P.run = run && spd > 100;
    // bump peds softly
    G.nearPeds(P.x, P.y, 12, p => { const dx = p.x - P.x, dy = p.y - P.y, d = Math.hypot(dx, dy); if (d < 9 && d > 0) { p.x += dx / d * (9 - d) * .5; p.y += dy / d * (9 - d) * .5; } });
    // vehicle bump
    G.nearVehs(P.x, P.y, 40, v => { if (v.dead) return; const sp = Math.hypot(v.vx, v.vy); const c = Math.cos(v.a), s = Math.sin(v.a); const rx = P.x - v.x, ry = P.y - v.y; const f = rx * c + ry * s, l = -rx * s + ry * c; if (Math.abs(f) < v.V.len * .5 + 5 && Math.abs(l) < v.V.wid * .5 + 5) { if (sp > 60) { G.hurt(sp * 0.04); P.vx += v.vx * .6; P.vy += v.vy * .6; } const ex = Math.abs(f) / (v.V.len * .5 + 5), ey = Math.abs(l) / (v.V.wid * .5 + 5); if (ex > ey) { P.x += c * Math.sign(f) * ((v.V.len * .5 + 5) - Math.abs(f)); P.y += s * Math.sign(f) * ((v.V.len * .5 + 5) - Math.abs(f)); } else { P.x += -s * Math.sign(l) * ((v.V.wid * .5 + 5) - Math.abs(l)); P.y += c * Math.sign(l) * ((v.V.wid * .5 + 5) - Math.abs(l)); } } });
  } else if (P.state === 'veh' && P.veh) { const v = P.veh; v.driver = 'player'; v.throttle = (K.KeyW || K.ArrowUp) ? 1 : (K.KeyS || K.ArrowDown) ? -1 : 0; v.brake = 0; v.steer = -(K.KeyA || K.ArrowLeft ? 1 : 0) + (K.KeyD || K.ArrowRight ? 1 : 0); v.hb = K.Space ? 1 : 0; if (K.Space) v.brake = 0.15; if (G.pressed.KeyH) { v.hornT = .35; G.sfx && G.sfx('horn', 1, v.type); G.nearPeds(v.x, v.y, 120, p => { if (p.state === 'walk') p.state = 'flee'; }); } P.x = v.x; P.y = v.y; P.a = v.a; v.ind = 0; }
};
// ---------------- draw helpers
G.drawVehicle = (c, v, night) => { const spr = G.vsprite(v.type, v.col); const sc = 1 / 3; c.save(); c.translate(v.x, v.y); c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(2.5, 3.5, v.V.len * .52, v.V.wid * .55, v.a, 0, 7); c.fill(); c.rotate(v.a); c.drawImage(spr, -spr.width * sc / 2, -spr.height * sc / 2, spr.width * sc, spr.height * sc);
  const dead = v.dead; if (dead) { c.fillStyle = 'rgba(15,12,10,0.72)'; G.rr(c, -v.V.len / 2, -v.V.wid / 2, v.V.len, v.V.wid, 4); c.fill(); }
  if (v.dmgFlash > 0 && !dead) { c.fillStyle = 'rgba(255,255,255,0.3)'; G.rr(c, -v.V.len / 2, -v.V.wid / 2, v.V.len, v.V.wid, 4); c.fill(); }
  if (v.brake > .3 && !dead && v.sf > -5 && (v.driver !== 'parked')) { c.fillStyle = '#ff2020'; c.fillRect(-v.V.len / 2 - .5, -v.V.wid / 2 + 1, 2, 3.6); c.fillRect(-v.V.len / 2 - .5, v.V.wid / 2 - 4.6, 2, 3.6); }
  if (v.siren && !dead) { const ph = Math.floor(G.t * 8) % 2; const L = v.V.len; c.fillStyle = ph ? '#ff2a2a' : '#2a5aff'; c.fillRect(-1.5, -v.V.wid / 2 + 2, 3, v.V.wid / 2 - 2); c.fillStyle = ph ? '#2a5aff' : '#ff2a2a'; c.fillRect(-1.5, 0, 3, v.V.wid / 2 - 2); }
  if (v.type === 'bus' || v.type === 'sbus') { c.fillStyle = '#ffb020'; c.font = 'bold 4.2px sans-serif'; c.textAlign = 'center'; c.save(); c.rotate(Math.PI / 2); c.fillText(v.route || '', 0, -v.V.len / 2 + 11.6); c.restore(); }
  c.restore(); if (v.indT) { } };
G.drawPed = (c, p, t) => { const down = p.state === 'down'; if (down) { c.save(); c.translate(p.x, p.y); c.fillStyle = p.look.shirt; c.beginPath(); c.ellipse(0, 0, 5.5, 3.2, p.a, 0, 7); c.fill(); c.fillStyle = p.look.skin; c.beginPath(); c.arc(Math.cos(p.a) * 5, Math.sin(p.a) * 5, 2.6, 0, 7); c.fill(); for (let i = 0; i < 3; i++) { const a = t * 5 + i * 2.1; c.fillStyle = '#ffe14a'; c.beginPath(); c.arc(Math.cos(a) * 6, Math.sin(a) * 6 - 5, 1.1, 0, 7); c.fill(); } c.restore(); return; } if (p.state === 'perform') { G.drawPerson(c, p.x, p.y, p.a, p.look, t, true); return; } G.drawPerson(c, p.x, p.y, p.a, p.look, t, p.moving, { umb: p.umb }); if (p.flash > 0) { c.fillStyle = 'rgba(255,255,255,.3)'; c.beginPath(); c.arc(p.x, p.y, 6, 0, 7); c.fill(); } };
})();
