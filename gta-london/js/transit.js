'use strict';
// ===== trains sim, stations, platforms, carriages, journey planner =====
(function () {
const G = window.G, clamp = G.clamp, F = G.F, sh = G.shade, mk = G.mk, rnd = Math.random, pick = a => a[Math.floor(rnd() * a.length)];
const SC = 0.5, PCAR = 90; // scene px per world px along the platform, platform scene car px
// real carriage dimensions at 8 px/m
const carL = L => Math.round(G.stockOf(L).len * 8);
const carW = L => Math.round(G.stockOf(L).wid * 8);
G.carL = carL; G.carW = carW;
G.trains = []; G.tev = []; G.tscenes = new Map();
const lenRU = L => G.nCars(L) * (carL(L) + 3);
const stnOf = id => G.stnOrPortal(id);
// a line end is a real terminus only if trains really terminate there; otherwise trains continue off the map
const termName = (L, dir) => L.dest ? L.dest[dir > 0 ? 0 : 1] : null;
const endIdx = (L, dir) => dir > 0 ? L.stops.length - 1 : 0;
const realTerm = (L, dir) => { const st = L.stops[endIdx(L, dir)]; if (st.portal) return false; const n = termName(L, dir); return !n || stnOf(st.id).n === n; };
G.destName = (L, dir, tr) => { const alt = tr && G.DEST_ALT[L.id] && G.DEST_ALT[L.id][dir > 0 ? 0 : 1]; if (alt) return alt[tr.id % alt.length]; return termName(L, dir) || stnOf(L.stops[endIdx(L, dir)].id).n; };
const stopD = (L, j, dir) => { const half = lenRU(L) / 2; return clamp(L.stops[j].d + dir * half, Math.min(lenRU(L), L.D / 2), Math.max(L.D - lenRU(L), L.D / 2)); };
G.trainStopD = stopD;
G.initTransit = () => {
  G.lines.forEach(L => { const perDir = L.t === 'nr' ? Math.max(3, clamp(Math.round(L.D / 8 / 2400), 1, 5)) : clamp(Math.round(L.D / 8 / 2400), 1, 5); const n = perDir * 2, used = new Set(); const real = L.stops.map((s, i) => i).filter(i => !L.stops[i].portal);
    for (let i = 0; i < n; i++) { const dir = i % 2 ? -1 : 1; const si = real[Math.floor((Math.floor(i / 2) + .5) / perDir * real.length) % real.length]; const tr = { id: G.trains.length, line: L, si, s: stopD(L, si, dir), v: 0, dir, state: 'dwell', dw: 4 + rnd() * 25, dwT: 30, door: 0, vf: .92 + rnd() * .1, delay: 0, ann: 0 }; const k = si + ':' + dir; if (used.has(k)) { tr.state = 'off'; tr.offT = 20 + i * 28 + rnd() * 20; } used.add(k); G.trains.push(tr); } });
};
const nextTgt = tr => { const L = tr.line, n = L.stops.length; if (tr.dir > 0 && tr.si >= n - 1) tr.dir = -1; else if (tr.dir < 0 && tr.si <= 0) tr.dir = 1; tr.nsi = tr.si + tr.dir; tr.tgt = stopD(L, tr.nsi, tr.dir); };
const gapAhead = tr => { const L = tr.line; let g = 1e9; for (const o of G.trains) { if (o === tr || o.line !== L || o.dir !== tr.dir || o.state === 'off') continue; const d = (o.s - tr.s) * tr.dir; if (d > 0 && d < g) g = d; } return g; };
const ev = (tr, type) => G.tev.push({ tr, type });
function stepTrain(tr, dt) {
  const L = tr.line, M = L.mode, st = L.stops;
  if (tr.state === 'off') { tr.offT -= dt; if (tr.offT <= 0) { // re-enter the map heading back the other way
      tr.dir = -tr.dir; tr.si = endIdx(L, -tr.dir); const far = tr.dir > 0 ? 0 : L.D; tr.s = far; tr.state = 'run'; tr.v = M.v * .6; tr.nsi = tr.si; tr.tgt = stopD(L, tr.si, tr.dir); if (st[tr.si].portal) nextTgt(tr); tr.ann = 0; if (gapAhead(tr) < lenRU(L) + 400) { tr.state = 'off'; tr.offT = 20; tr.dir = -tr.dir; } } return; }
  if (tr.state === 'dwell') { tr.dw -= dt; const open = tr.dwT - tr.dw; tr.door = clamp(Math.min(open - .7, tr.dw - .5) / .8, 0, 1); if (tr.dw < 3.2 && !tr.closing && tr.dw > 0) { tr.closing = 1; ev(tr, 'closing'); }
    if (tr.dw <= 0) { const atEnd = tr.si === endIdx(L, tr.dir);
      if (atEnd && !realTerm(L, tr.dir)) { tr.state = 'off'; tr.offT = 70 + rnd() * 80; tr.door = 0; ev(tr, 'depart'); return; }
      if (gapAhead(tr) < lenRU(L) + 300) { tr.dw = 1; return; } tr.state = 'run'; tr.closing = 0; tr.door = 0; tr.v = 0; nextTgt(tr); ev(tr, 'depart'); tr.ann = 0; } tr.v = 0; return; }
  const remd = (tr.tgt - tr.s) * tr.dir;
  let vmax = M.v * tr.vf; const g = gapAhead(tr); if (g < 1e8) vmax = Math.min(vmax, Math.sqrt(2 * M.d * Math.max(0, g - lenRU(L) - 400)));
  const vb = Math.sqrt(2 * M.d * .85 * Math.max(remd, 0)); const vt = Math.min(vmax, vb + 3);
  if (tr.v < vt) tr.v = Math.min(vt, tr.v + M.a * dt); else tr.v = Math.max(vt, tr.v - M.d * 1.15 * dt);
  tr.s += tr.dir * tr.v * dt;
  if (!tr.ann && remd < 2400 && remd > 600) { tr.ann = 1; ev(tr, 'approach'); }
  if (remd <= 1.2 || (remd < 14 && tr.v < 5)) { tr.s = tr.tgt; tr.si = tr.nsi; tr.v = 0; tr.closing = 0;
    if (st[tr.si].portal) { tr.state = 'off'; tr.offT = 60 + rnd() * 90; return; }
    tr.state = 'dwell'; tr.term = tr.si === endIdx(L, tr.dir) && realTerm(L, tr.dir); let d = M.dw[0] + rnd() * (M.dw[1] - M.dw[0]); if (tr.term) d += 40; if (rnd() < .05) { d += 14 + rnd() * 24; tr.delayed = 1; ev(tr, 'delay'); } else tr.delayed = 0; tr.dw = d; tr.dwT = d; tr.door = 0; ev(tr, 'arrive'); }
}
G.updateTransit = (dt) => {
  for (const tr of G.trains) stepTrain(tr, dt);
  const P = G.P; const evs = G.tev.splice(0); const sc = G.scene;
  for (const e of evs) { const tr = e.tr, L = tr.line; const stn = stnOf(L.stops[tr.si].id); const nst = stnOf(L.stops[tr.nsi != null ? tr.nsi : tr.si].id); const nm = nst.n;
    if (P.train === tr) { if (e.type === 'arrive') { G.say(tr.term ? stn.n + '. This train terminates here. All change please.' : stn.n + '. Mind the gap between the train and the platform.'); G.sfx && G.sfx('doors_open'); const ch = stn.lines.filter(l => l !== L).map(l => G.lineName(l)); if (ch.length && !tr.term) setTimeout(() => G.toast('Change here for ' + ch.slice(0, 5).join(', ')), 1800); } else if (e.type === 'depart' && tr.state !== 'off') { G.say('This is a ' + G.lineName(L) + ' service to ' + G.destName(L, tr.dir, tr) + '. The next station is ' + (nst.portal ? G.destName(L, tr.dir, tr) : nm) + '.'); G.sfx && G.sfx('doors_close'); } else if (e.type === 'approach' && !nst.portal) G.say('The next station is ' + nm + '.'); else if (e.type === 'closing') { G.say('Stand clear of the doors, please.'); G.sfx && G.sfx('beep'); } else if (e.type === 'delay') G.say('We are being held at a red signal. We apologise for the delay to your journey.'); }
    else if (sc && sc.pl && sc.pl.stn === stn.id && (sc.pl.lines ? sc.pl.lines.includes(L) : sc.pl.line === L)) { if (e.type === 'arrive') G.say('The ' + G.lineName(L) + ' train to ' + G.destName(L, tr.dir, tr) + ' is now arriving. Mind the gap.'); else if (e.type === 'closing') G.sfx && G.sfx('beep'); } }
  if (P.train) { const tr = P.train; if (tr.state === 'off' && G.scene && G.scene.isTrain && !G.fade.block) { G.alight(tr, tr.si, true); return; } const p = tr.line.pos(tr.s, tr.dir); P.x = p[0]; P.y = p[1]; if (tr.term && tr.state === 'dwell' && tr.dw < 3.8 && G.scene && G.scene.isTrain && !G.fade.block) G.alight(tr, tr.si, true); }
};
// ---- world drawing of trains: each carriage hangs between two bogies on the track, so trains bend round curves without gaps
const ROOF = { tube: '#b9bec4', nr: '#a7acb2', elz: '#b4b8bd' };
function drawCar(c, L, p, a, len, wid, head, tail, dir, lit, k) { c.save(); c.translate(p[0], p[1]); c.rotate(a);
  c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(-len / 2 + 3, -wid / 2 + 4, len, wid);
  const roof = L.t === 'nr' ? ROOF.nr : L.t === 'elz' ? ROOF.elz : ROOF.tube; const g = c.createLinearGradient(0, -wid / 2, 0, wid / 2); g.addColorStop(0, G.shade(roof, 1.12)); g.addColorStop(.45, roof); g.addColorStop(1, G.shade(roof, .72)); c.fillStyle = g; G.rr(c, -len / 2, -wid / 2, len, wid, 3); c.fill();
  // body sides (livery band visible at the cantrail)
  const band = L.t === 'tube' ? (L.plat === 'deep' ? '#d4202a' : '#e8e8ea') : L.c; c.fillStyle = band; c.fillRect(-len / 2 + 2, -wid / 2, len - 4, 1.3); c.fillRect(-len / 2 + 2, wid / 2 - 1.3, len - 4, 1.3);
  // roof equipment: vents / aircon pods, gangway bellows
  c.fillStyle = 'rgba(60,64,70,.55)'; for (let i = 0; i < 3; i++) { const x = -len / 2 + len * (.22 + i * .28); c.fillRect(x - 6, -3, 12, 6); }
  c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(-len / 2 + 2, -wid / 2 + 2, len - 4, 1.2);
  c.fillStyle = '#2b2e33'; if (!head) c.fillRect(len / 2 - 1.5, -wid / 2 + 3, 3, wid - 6); if (!tail) c.fillRect(-len / 2 - 1.5, -wid / 2 + 3, 3, wid - 6);
  // cab ends: yellow warning panel (UK mainline / Elizabeth), red for Underground stock
  const cab = L.t === 'tube' ? '#c8202a' : '#f2c81e';
  if (head) { c.fillStyle = cab; c.beginPath(); c.moveTo(len / 2 - 7, -wid / 2); c.quadraticCurveTo(len / 2 + 1, -wid / 2, len / 2 + 1, 0); c.quadraticCurveTo(len / 2 + 1, wid / 2, len / 2 - 7, wid / 2); c.closePath(); c.fill(); c.fillStyle = '#1a2230'; c.fillRect(len / 2 - 6, -wid / 2 + 3, 3, wid - 6); if (lit) { c.fillStyle = '#fff6c8'; c.fillRect(len / 2 - 1, -wid / 2 + 2, 1.5, 2.5); c.fillRect(len / 2 - 1, wid / 2 - 4.5, 1.5, 2.5); } }
  if (tail) { c.fillStyle = cab; c.beginPath(); c.moveTo(-len / 2 + 7, -wid / 2); c.quadraticCurveTo(-len / 2 - 1, -wid / 2, -len / 2 - 1, 0); c.quadraticCurveTo(-len / 2 - 1, wid / 2, -len / 2 + 7, wid / 2); c.closePath(); c.fill(); if (lit) { c.fillStyle = '#ff3030'; c.fillRect(-len / 2 - .5, -wid / 2 + 2, 1.5, 2.5); c.fillRect(-len / 2 - .5, wid / 2 - 4.5, 1.5, 2.5); } }
  c.restore(); }
G.trainCars = (tr) => { const L = tr.line, n = G.nCars(L), cl = carL(L), out = []; for (let j = 0; j < n; j++) { const f = tr.s - tr.dir * (j * (cl + 3) + cl * .14), r = tr.s - tr.dir * (j * (cl + 3) + cl * .86); const pf = L.pos(f, tr.dir), pr = L.pos(r, tr.dir); const cx = (pf[0] + pr[0]) / 2, cy = (pf[1] + pr[1]) / 2; out.push({ x: cx, y: cy, a: Math.atan2(pf[1] - pr[1], pf[0] - pr[0]), lv: Math.max(pf[4], pr[4]), tun: pf[3] && pr[3] }); } return out; };
G.drawTrains = (c, cam, vw, vh, z, layer) => { const x0 = cam.x - vw / z / 2 - 1600, x1 = cam.x + vw / z / 2 + 1600, y0 = cam.y - vh / z / 2 - 1600, y1 = cam.y + vh / z / 2 + 1600;
  for (const tr of G.trains) { if (tr.state === 'off') continue; const L = tr.line; const hp = L.pos(tr.s, tr.dir); if (hp[0] < x0 || hp[0] > x1 || hp[1] < y0 || hp[1] > y1) continue;
    const cars = G.trainCars(tr), cl = carL(L), cw = carW(L), lit = tr.v > 1 || tr.state === 'dwell';
    cars.forEach((q, j) => { if (q.tun) return; const high = q.lv >= 1; if ((layer === 'high') !== high) return; drawCar(c, L, [q.x, q.y], q.a, cl, cw, j === 0, j === cars.length - 1, tr.dir, lit, j); }); } };
// ---- arrivals
// time for a train to reach stop j (in its direction, or after reversing), from the simulation state
const vAvg = L => L.mode.v * .55;
G.arrivals = (id, n = 6, only, dirOnly) => { const out = []; for (const tr of G.trains) { const L = tr.line; if (only && L !== only) continue; const j = L.stops.findIndex(s => s.id === id); if (j < 0) continue; const D = L.stops[j].d; const dw = L.mode.dw[0] + 6;
    if (tr.state === 'dwell' && tr.si === j) { if (!dirOnly || dirOnly === tr.dir) out.push({ tr, L, eta: 0, dir: tr.dir, dest: G.destName(L, tr.dir, tr), delayed: tr.delayed, here: 1 }); continue; }
    let dir = tr.dir, t = 0, pos = tr.s;
    if (tr.state === 'off') { t = tr.offT; dir = -tr.dir; pos = dir > 0 ? 0 : L.D; }
    else if (tr.state === 'dwell') t = tr.dw;
    let dist = (D - pos) * dir; let between = Math.abs(j - tr.si);
    if (dist < 0 || (tr.state === 'dwell' && tr.si === endIdx(L, dir) && j !== tr.si)) { const end = dir > 0 ? L.D - pos : pos; const back = dir > 0 ? L.D - D : D; dist = end + back; t += realTerm(L, dir) ? 40 : 140; between = (dir > 0 ? L.stops.length - 1 - tr.si : tr.si) + Math.abs(endIdx(L, dir) - j); dir = -dir; }
    if (dirOnly && dirOnly !== dir) continue;
    out.push({ tr, L, dir, eta: t + dist / vAvg(L) + between * dw, dest: G.destName(L, dir, tr), delayed: tr.delayed }); }
  return out.sort((a, b) => a.eta - b.eta).slice(0, n); };
G.etaTxt = e => e.eta < 4 ? 'Due' : e.eta < 60 ? Math.round(e.eta) + 's' : Math.round(e.eta / 60) + ' min';
// ---- fares
G.fare = () => { const s = G.st, day = Math.floor(s.time / 1440); if (!s.cap || s.cap.day !== day) s.cap = { day, spent: 0 }; if (s.dayPass === day) return 0; return Math.max(0, Math.min(2.8, 8.5 - s.cap.spent)); };
G.tapIn = (stn) => { const s = G.st; if (s.ticket) return; const f = G.fare(); if (f > s.money) { G.toast('Insufficient funds — £' + f.toFixed(2) + ' needed.'); return; } s.money -= f; s.cap.spent += f; s.ticket = { from: stn.id, t: s.time }; G.sfx && G.sfx('beep'); G.toast(f ? 'Contactless fare £' + f.toFixed(2) + (s.cap.spent >= 8.5 ? ' (daily cap reached)' : '') : 'Day pass accepted'); s.log = s.log || []; if (f) G.tx(-f, 'Fare: ' + stn.n); G.st.trips = (G.st.trips || 0); };
// ---- station hall
G.hallScene = (stn) => { const k = 'h:' + stn.id; if (G.tscenes.has(k)) return G.tscenes.get(k); const big = !!stn.big, w = big ? 820 : 660, h = big ? 480 : 440; const S = new G.Scene(w, h, { name: stn.n, floor: 'marble', hall: stn.id }); S.floor = stn.lines.some(l => l.t === 'tube') ? 'tile' : 'marble'; S.floorCol = big ? '#cdc8bc' : '#d2d4d6'; S.walls(big ? '#3a4658' : '#2b3a4e'); const r = G.rng(stn.id.charCodeAt(0) * 31 + stn.id.charCodeAt(1));
  const gy = Math.round(h * .52), gx0 = Math.round(w / 2 - 120); S.gy = gy; S.gates = [];
  // gate line
  S.solid(12, gy + 10, gx0 - 12, 8, (c, x, y, W, H) => { c.fillStyle = '#9fb8c8'; c.fillRect(x, y, W, H); c.fillStyle = '#4a6a88'; c.fillRect(x, y, W, 2); }); S.solid(gx0 + 240, gy + 10, w - 12 - gx0 - 240, 8, (c, x, y, W, H) => { c.fillStyle = '#9fb8c8'; c.fillRect(x, y, W, H); c.fillStyle = '#4a6a88'; c.fillRect(x, y, W, 2); });
  for (let i = 0; i <= 5; i++) { const px = gx0 + i * 48 - 3; S.solid(px, gy, 6, 30, (c, x, y, W, H) => { c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(x + 2, y + 2, W, H); c.fillStyle = '#c6cbd0'; c.fillRect(x, y, W, H); c.fillStyle = '#2b4a8a'; c.fillRect(x + 1, y + 4, 4, 5); c.fillStyle = '#ffd24a'; c.fillRect(x + 1, y + 12, 4, 2); }); }
  for (let i = 0; i < 5; i++) { const gap = [gx0 + i * 48 + 3, gy + 8, 42, 6]; S.gates.push(gap); S.deco(c => { c.fillStyle = '#6aff9a'; c.fillRect(gap[0] + 4, gy + 22, 34, 1.6); }); }
  S.baseSolids = S.solids.slice();
  S.item(gx0 - 6, gy + 34, 252, 26, 'Tap in — contactless', () => G.tapIn(stn), { cond: () => !G.st.ticket });
  // tickets machines
  for (let i = 0; i < 2; i++) { const x = 40 + i * 22; S.solid(x, h - 120, 16, 12, (c, X, Y) => F.machine(c, X, Y)); } S.item(30, h - 128, 56, 30, 'Ticket machine — Day pass £8.50', () => G.menu('Ticket machine', [{ t: 'Day travelcard', d: 'Unlimited travel today', p: 8.5, fn: () => { if (!G.pay(8.5, 'Day pass')) return false; G.st.dayPass = Math.floor(G.st.time / 1440); G.toast('Day pass loaded onto your card.'); } }, { t: 'Check daily cap', d: 'Spent today £' + (G.st.cap ? G.st.cap.spent.toFixed(2) : '0.00') + ' of £8.50' }]));
  // map poster
  S.deco(c => F.poster(c, gx0 - 90, 44, 56, 38, '#f4f0e0')); S.deco(c => { c.fillStyle = '#d4202a'; c.fillRect(gx0 - 84, 54, 44, 3); c.fillStyle = '#0019a8'; c.fillRect(gx0 - 84, 62, 44, 3); c.fillStyle = '#007d32'; c.fillRect(gx0 - 84, 70, 44, 3); }); S.item(gx0 - 94, 40, 64, 52, 'Network map', () => G.openTransportMap && G.openTransportMap(stn.id));
  // escalators
  for (const ex of [70, w - 100]) { S.deco(c => { c.fillStyle = '#505860'; c.fillRect(ex, 16, 32, 66); for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#8a9098' : '#6a7078'; c.fillRect(ex + 3, 18 + i * 8, 26, 6); } c.fillStyle = '#181a1e'; c.fillRect(ex, 16, 3, 66); c.fillRect(ex + 29, 16, 3, 66); }); S.item(ex - 8, 20, 48, 78, 'Escalator — platforms', () => G.platformMenu(stn)); }
  // departure board
  S.draw = c => { const arr = G.arrivals(stn.id, 4); c.fillStyle = '#0a0c10'; c.fillRect(w / 2 - 100, 16, 200, 52); c.strokeStyle = '#555'; c.strokeRect(w / 2 - 100, 16, 200, 52); c.font = 'bold 7px monospace'; c.textAlign = 'left'; arr.forEach((a, i) => { c.fillStyle = a.L.c === '#1a1a1a' ? '#aaa' : a.L.c; c.fillRect(w / 2 - 96, 21 + i * 11, 3, 8); c.fillStyle = a.delayed ? '#ff7a50' : '#ffb020'; c.fillText(a.L.id + ' ' + a.dest.slice(0, 20), w / 2 - 90, 28 + i * 11); c.textAlign = 'right'; c.fillText(G.etaTxt(a), w / 2 + 94, 28 + i * 11); c.textAlign = 'left'; }); if (!arr.length) { c.fillStyle = '#ffb020'; c.fillText('No trains scheduled', w / 2 - 90, 40); }
    c.fillStyle = 'rgba(0,0,0,.35)'; c.font = 'bold 9px Arial'; c.textAlign = 'center'; c.fillText(stn.n.toUpperCase(), w / 2, gy - 8); // gate state
    const open = !!G.st.ticket || G.P.sy < gy; c.fillStyle = open ? '#4aff8a' : '#ff4040'; for (let i = 0; i < 6; i++) c.fillRect(gx0 + i * 48 - 1, gy + 14, 2, 2); };
  // furniture
  for (let i = 0; i < 3; i++) S.solid(80 + i * 140 + (i === 1 ? 100 : 0), 130, 50, 12, (c, x, y, W, H) => F.bench(c, x, y, W, H)); S.deco(c => { for (let x = 130; x < w - 100; x += 180) F.pillar(c, x, 110, 14, 14); }); for (let x = 130; x < w - 100; x += 180) S.solid(x, 110, 14, 14, null);
  S.deco(c => { F.plant(c, 30, h - 40); F.plant(c, w - 30, h - 40); });
  S.solid(w - 130, h - 130, 70, 24, (c, x, y, W, H) => F.counter(c, x, y, W, H, '#c8a060')); S.item(w - 138, h - 106, 86, 22, 'Station kiosk — snacks & drinks', () => G.foodMenu(stn.n + ' Kiosk', [{ t: 'Coffee', d: '+25 stamina', p: 3, h: 0, s: 25 }, { t: 'Sausage roll', d: '+18 health', p: 2.8, h: 18, s: 0 }, { t: 'Bottled water', d: '+15 stamina', p: 1.5, h: 2, s: 15 }, { t: 'Newspaper', d: 'Something to read', p: 1.8, h: 1, s: 0 }]));
  S.npc('shopkeeper', w - 96, h - 138, 'stand');
  if (big) { S.solid(150, h - 130, 90, 24, (c, x, y, W, H) => F.counter(c, x, y, W, H, '#7a5a3a')); S.item(142, h - 106, 106, 22, 'Station café', () => G.foodMenu(stn.n + ' Café', [{ t: 'Tea', d: '+5 health', p: 2, h: 5, s: 0 }, { t: 'Breakfast bap', d: '+30 health', p: 6, h: 30, s: 5 }, { t: 'Flat white', d: '+25 stamina', p: 3.2, h: 0, s: 25 }])); S.npc('shopkeeper', 196, h - 138, 'stand'); }
  S.npc('police', gx0 + 270, gy + 50, 'stand'); S.npc('office', gx0 - 20, gy + 50, 'stand');
  for (let i = 0; i < (big ? 12 : 7); i++) S.npc(pick(['commuter', 'commuter', 'tourist', 'student', 'office']), 40 + rnd() * (w - 80), 40 + rnd() * (h - 100), 'wander', { range: 110 });
  S.update = dt => { const P = G.P, st = G.st; const open = !!st.ticket || P.sy < gy - 4; S.solids = open ? S.baseSolids.concat(S.dyn || []) : S.baseSolids.concat(S.gates, S.dyn || []); if (P.sy < gy - 4) S.north = true; if (st.ticket && S.north && P.sy > gy + 30) { S.north = false; st.ticket = null; G.toast('Tap out — journey complete.'); st.trips = (st.trips || 0) + 1; G.sfx && G.sfx('beep'); G.onTripDone && G.onTripDone(stn); } };
  S.finish(); S.doorX = w / 2; S.spawn = { x: w / 2, y: h - 44 }; G.tscenes.set(k, S); return S; };
G.enterStation = (stn) => { const S = G.hallScene(stn); G.fadeTo(() => { G.enterScene(S, S.w / 2, S.h - 40, () => { const d = stn.door; G.leaveScene({ x: d.x + d.nx * 26, y: d.y + d.ny * 26 }); G.P.vx = G.P.vy = 0; }); G.P.a = -1.57; }); };
G.platformMenu = (stn) => { const rows = []; stn.lines.forEach(L => { const j = L.stops.findIndex(s => s.id === stn.id); const A = G.destName(L, 1), B = G.destName(L, -1); rows.push({ t: L.n + ' line', d: L.loop ? 'Clockwise & anticlockwise' : (j < L.stops.length - 1 ? 'Towards ' + A : '') + (j > 0 && j < L.stops.length - 1 ? ' · ' : '') + (j > 0 ? 'Towards ' + B : ''), p: G.MODE[L.t].name, fn: () => { G.closeMenu(); G.fadeTo(() => G.gotoPlatform(stn, L)); return false; } }); }); G.menu(stn.n + ' — platforms', rows, { stay: true }); };
// ---- platform scene (island platform, trains on both sides)
G.platScene = (stn, L) => { const k = 'p:' + stn.id + ':' + L.id; if (G.tscenes.has(k)) return G.tscenes.get(k); const cars = G.nCars(L), TL = cars * PCAR, w = Math.max(780, TL + 200), h = 300, X0 = Math.round((w - TL) / 2), X1 = X0 + TL; const j = L.stops.findIndex(s => s.id === stn.id), stopD = L.stops[j].d; const S = new G.Scene(w, h, { name: stn.n + ' — ' + L.n, floor: 'platform' }); S.pl = { line: L, stn: stn.id }; S.floorCol = '#b9bcc0'; const tube = L.t === 'tube';
  S.deco(c => { // track areas
    for (const [y0, y1] of [[0, 78], [222, 300]]) { c.fillStyle = tube ? '#1d1f24' : '#33302c'; c.fillRect(0, y0, w, y1 - y0); c.fillStyle = '#2a2b30'; for (let x = 0; x < w; x += 12) c.fillRect(x, (y0 ? y0 + 20 : y1 - 62), 7, 42); c.fillStyle = '#8c9096'; const ty = y0 ? y0 + 28 : y1 - 52; c.fillRect(0, ty, w, 2); c.fillRect(0, ty + 26, w, 2); c.fillStyle = '#c8a040'; c.fillRect(0, ty + 12, w, 2); }
    // wall band + roundels
    c.fillStyle = tube ? '#d8d2c4' : '#c8ccd2'; c.fillRect(0, 0, w, 14); c.fillRect(0, h - 14, w, 14); for (let x = 90; x < w; x += 200) for (const y of [4, h - 10]) { c.fillStyle = '#fff'; c.fillRect(x - 36, y - 2, 72, 9); c.fillStyle = L.c; c.fillRect(x - 36, y + 1, 72, 3); c.fillStyle = '#111'; c.font = 'bold 6px Arial'; c.textAlign = 'center'; c.fillText(stn.n.toUpperCase(), x, y + 3.6 - 2 + (y > 100 ? 4 : 3)); }
    // edges
    for (const ey of [78, 216]) { c.fillStyle = '#e8c830'; c.fillRect(0, ey - 1, w, 4); c.fillStyle = '#8a8c90'; for (let x = 0; x < w; x += 6) { c.fillRect(x, ey + (ey < 100 ? 4 : -7), 3, 3); } }
    // centre pillars + benches
    for (let x = 150; x < w - 100; x += 150) F.pillar(c, x, 140, 14, 18); for (let x = 220; x < w - 150; x += 300) F.bench(c, x, 120, 50, 10); for (let x = 220; x < w - 150; x += 300) F.bench(c, x, 168, 50, 10);
    // stairs left/right
    for (const sx of [24, w - 56]) { c.fillStyle = '#505860'; c.fillRect(sx, 100, 32, 90); for (let i = 0; i < 9; i++) { c.fillStyle = i % 2 ? '#8a9098' : '#767c84'; c.fillRect(sx + 2, 102 + i * 10, 28, 7); } c.fillStyle = '#181a1e'; c.fillRect(sx, 100, 2, 90); c.fillRect(sx + 30, 100, 2, 90); }
    c.fillStyle = 'rgba(0,0,0,.4)'; c.font = 'bold 7px Arial'; c.textAlign = 'center'; c.fillText('MIND THE GAP', w / 2, 151); c.fillStyle = L.c; c.fillRect(w / 2 - 50, 154, 100, 2); });
  S.solid(0, 0, w, 80, null); S.solid(0, 220, w, 80, null); S.solid(0, 0, 8, h, null); S.solid(w - 8, 0, 8, h, null);
  for (let x = 150; x < w - 100; x += 150) S.solid(x, 140, 14, 18, null); for (let x = 220; x < w - 150; x += 300) { S.solid(x, 120, 50, 10, null); S.solid(x, 168, 50, 10, null); }
  const up = () => { G.fadeTo(() => { const H = G.hallScene(stn); G.enterScene(H, H.w / 2 + (rnd() - .5) * 120, H.gy - 26, () => { const d = stn.door; G.leaveScene({ x: d.x + d.nx * 26, y: d.y + d.ny * 26 }); }); G.P.a = 1.57; }); };
  S.item(8, 96, 56, 98, 'Way out — up to the concourse', up); S.item(w - 64, 96, 56, 98, 'Way out — up to the concourse', up); S.baseItems = S.items.slice();
  for (let i = 0; i < 5; i++) S.npc(pick(['commuter', 'tourist', 'student', 'office']), 120 + rnd() * (w - 240), 100 + rnd() * 100, rnd() < .5 ? 'stand' : 'wander', { range: 80 });
  S.bx = (tr) => { const dr = tr.s - stopD; return tr.dir > 0 ? [X1 + dr * SC - TL, X1 + dr * SC] : [X0 + dr * SC, X0 + dr * SC + TL]; };
  S.drawBack = null; S.draw = c => { for (const tr of G.trains) { if (tr.line !== L) continue; const [bx0, bx1] = S.bx(tr); if (bx1 < -20 || bx0 > w + 20) continue; if (L.loop === 1 && tr.dir < 0) continue; const top = tr.dir > 0, ty = top ? 22 : 228; drawCarriages(c, tr, bx0, ty, top, TL / cars, cars); }
    // departures board
    const arr = G.arrivals(stn.id, 3, L); for (const bx of [w * .3, w * .7]) { c.fillStyle = '#0a0c10'; c.fillRect(bx - 70, 102, 140, 28); c.fillStyle = '#ffb020'; c.font = 'bold 7px monospace'; c.textAlign = 'left'; arr.forEach((a, i) => { c.fillText((i + 1) + ' ' + a.dest.slice(0, 18), bx - 66, 112 + i * 8 - 0); c.textAlign = 'right'; c.fillText(G.etaTxt(a), bx + 66, 112 + i * 8); c.textAlign = 'left'; }); } };
  S.update = dt => { const P = G.P; const dyn = []; for (const tr of G.trains) { if (tr.line !== L || tr.state !== 'dwell' || tr.si !== j || tr.door < .5) continue; if (L.loop && tr.dir < 0) continue; const top = tr.dir > 0, [bx0, bx1] = S.bx(tr); dyn.push({ x: bx0 + 6, y: top ? 82 : 184, w: bx1 - bx0 - 12, h: 32, label: 'Board ' + L.n + ' — ' + G.destName(L, tr.dir, tr) + (tr.delayed ? ' (delayed)' : ''), fn: () => G.boardTrain(tr, P.sx - bx0) }); } S.items = S.baseItems.concat(dyn); };
  S.finish(); G.tscenes.set(k, S); return S; };
function drawCarriages(c, tr, x0, y0, top, cw, n) { const L = tr.line, tube = L.t === 'tube', door = tr.door; for (let i = 0; i < n; i++) { const x = x0 + i * cw; c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(x + 3, y0 + 3, cw - 2, 44); c.fillStyle = tube ? '#c9ced4' : L.c; G.rr(c, x + 1, y0, cw - 3, 44, 5); c.fill(); if (tube) { c.fillStyle = L.c; c.fillRect(x + 3, y0 + 19, cw - 7, 5); } else { c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(x + 3, y0 + 20, cw - 7, 3); }
    c.fillStyle = '#2c3640'; c.fillRect(x + 6, y0 + 4, cw - 15, 8); c.fillRect(x + 6, y0 + 32, cw - 15, 8); c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(x + 6, y0 + 4, cw - 15, 2);
    // doors toward platform (platform is below for top track, above for bottom track)
    for (const dx of [.22, .72]) { const px = x + cw * dx - 9, py = top ? y0 + 32 : y0 + 4; c.fillStyle = '#9aa0a8'; c.fillRect(px, py, 18, 8); if (door > 0) { const o = 7 * door; c.fillStyle = '#ffe9a8'; c.fillRect(px + 9 - o, py, o * 2, 8); c.fillStyle = '#6a7078'; c.fillRect(px, py, 9 - o, 8); c.fillRect(px + 9 + o, py, 9 - o, 8); } }
    c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(x + 1, y0, cw - 3, 2); }
  const hx = tr.dir > 0 ? x0 + n * cw - 4 : x0; c.fillStyle = tr.v > 1 ? '#fff6c8' : '#e8f0f8'; c.fillRect(hx, y0 + 12, 4, 6); c.fillRect(hx, y0 + 26, 4, 6); }
G.gotoPlatform = (stn, L) => { const S = G.platScene(stn, L); G.enterScene(S, S.w / 2 + 40, 150, null); G.P.a = 0; G.sceneJustIn = .5; };
// ---- carriage scene
G.trainScene = (tr) => { if (tr.scene) return tr.scene; const L = tr.line, n = G.nCars(L), CW = 150, w = n * CW, h = 150; const S = new G.Scene(w, h, { name: L.n + ' train', floor: 'carpet', isTrain: true }); S.floorCol = L.t === 'tube' ? '#42485c' : '#3c4a5a'; const tube = L.t === 'tube';
  S.deco(c => { c.fillStyle = tube ? '#c9ced4' : '#d0d4d8'; c.fillRect(0, 0, w, 34); c.fillRect(0, h - 34, w, 34); c.fillStyle = L.c; c.fillRect(0, 31, w, 3); c.fillRect(0, h - 34, w, 3); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 34, w, 4); c.fillRect(0, h - 38, w, 4);
    for (let i = 0; i < n; i++) { const x = i * CW; c.fillStyle = '#7a808a'; c.fillRect(x, 0, 3, h); for (const d of [26, 98]) { c.fillStyle = '#3a4048'; c.fillRect(x + d, h - 36, 40, 36); c.fillStyle = '#ffd24a'; c.fillRect(x + d, h - 36, 40, 2); c.fillRect(x + d + 19, h - 36, 2, 36); }
      // seats
      for (let s = 0; s < 6; s++) { const sx = x + 72 + s * 0 + (s < 3 ? 0 : 0); } } });
  const seatPos = []; for (let i = 0; i < n; i++) { const x = i * CW; for (const [sx0, sx1] of [[x + 6, x + 24], [x + 68, x + 96], [x + 128, x + 146]]) for (let sx = sx0; sx + 16 <= sx1; sx += 16) { S.solid(sx, 38, 16, 14, null); seatPos.push([sx + 8, 45, 'top']); S.solid(sx, h - 38 - 14 - 2, 16, 14, null); seatPos.push([sx + 8, h - 45, 'bot']); S.deco(c => { for (const yy of [38, h - 54]) { c.fillStyle = '#1c2a4a'; G.rr(c, sx, yy, 16, 14, 3); c.fill(); c.fillStyle = L.t === 'tube' ? '#b02a3a' : '#2f5f9f'; G.rr(c, sx + 1, yy + 1, 14, 12, 2); c.fill(); } }); }
    for (const px of [x + 46, x + 112]) { S.solid(px - 1.5, h / 2 - 1.5, 3, 3, null); S.deco(c => { c.fillStyle = '#d8dce0'; c.fillRect(px - 1.2, 42, 2.4, h - 84); c.fillStyle = '#ffd24a'; c.beginPath(); c.arc(px, h / 2, 2.4, 0, 7); c.fill(); }); } }
  const dens = G.popDensity ? G.popDensity() : 1; for (const sp of seatPos) if (rnd() < .38 * dens) S.npc(pick(['commuter', 'office', 'student', 'tourist']), sp[0], sp[1], 'sit', { a: sp[2] === 'top' ? 1.57 : -1.57 }); for (let i = 0; i < n * 1.5; i++) S.npc(pick(['commuter', 'tourist', 'student', 'office']), 20 + rnd() * (w - 40), 62 + rnd() * (h - 124), 'stand');
  S.w = w; S.h = h; S.zoom = 2.1; S.baseItems = []; let off = 0, seed = G.rng(tr.id + 7);
  const bld = []; for (let i = 0; i < 90; i++) bld.push([seed() * 4000, 6 + seed() * 14, 18 + seed() * 50, '#' + ((90 + seed() * 80 | 0) * 65793).toString(16).padStart(6, '0').slice(0, 6)]);
  S.update = dt => { off += tr.v * dt * SC * 1.7; const dyn = []; if (tr.state === 'dwell' && tr.door > .5) { const nm = G.stn[L.stops[tr.si].id].n; for (let i = 0; i < n; i++) for (const d of [26, 98]) dyn.push({ x: i * CW + d - 4, y: h - 60, w: 48, h: 50, label: 'Alight — ' + nm, fn: () => G.alight(tr, tr.si) }); } S.items = dyn; };
  S.draw = c => { const tun = tr.line.pos(tr.s)[3], atStn = tr.state === 'dwell'; for (const y0 of [2, h - 32]) { c.save(); c.beginPath(); for (let i = 0; i < n; i++) for (const wx of [6, 52, 98]) { } c.rect(0, y0, w, 28); c.clip();
      if (atStn) { c.fillStyle = '#9fa3a8'; c.fillRect(0, y0, w, 28); c.fillStyle = '#e8c830'; c.fillRect(0, y0 + (y0 < 50 ? 24 : 0), w, 4); c.fillStyle = '#1a2a50'; for (let x = 60; x < w; x += 300) { c.fillStyle = '#fff'; c.fillRect(x, y0 + 8, 80, 12); c.fillStyle = L.c; c.fillRect(x, y0 + 8, 80, 3); c.fillStyle = '#111'; c.font = 'bold 7px Arial'; c.textAlign = 'center'; c.fillText(G.stn[L.stops[tr.si].id].n, x + 40, y0 + 18); } }
      else if (tun) { c.fillStyle = '#0a0b0e'; c.fillRect(0, y0, w, 28); const sp = off * (y0 < 50 ? 1 : 1); for (let x = -((sp * 1.0) % 90); x < w; x += 90) { c.fillStyle = '#ffd88a'; c.fillRect(x, y0 + 12, 6, 2); } c.fillStyle = '#2a2d34'; for (let x = -((sp * .6) % 40); x < w; x += 40) c.fillRect(x, y0 + 2, 3, 24); c.fillStyle = '#3a3f48'; c.fillRect(0, y0 + 20, w, 1); }
      else { c.fillStyle = '#9ac4e8'; c.fillRect(0, y0, w, 28); for (const b of bld) { const bx = ((b[0] - off * (y0 < 50 ? .7 : .7)) % 4000 + 4000) % 4000; if (bx > w + 60) continue; c.fillStyle = b[3]; c.fillRect(bx, y0 + 28 - b[1] - 4, b[2], b[1] + 4); } c.fillStyle = '#5a5e64'; c.fillRect(0, y0 + 24, w, 4); }
      c.restore(); c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(0, y0, w, 2); for (let i = 0; i < n; i++) for (const wx of [0, 50, 100]) { c.fillStyle = tube ? '#c9ced4' : '#d0d4d8'; c.fillRect(i * CW + wx + 46, y0, 4, 28); } }
    // frame bars + indicators
    const si = tr.state === 'dwell' ? tr.si : (tr.nsi != null ? tr.nsi : tr.si); const nxt = G.stn[L.stops[si].id].n; for (let i = 0; i < n; i += 2) { const cx = i * CW + CW; c.fillStyle = '#0a0c10'; c.fillRect(cx - 80, 33, 160, 9); c.fillStyle = '#ffb020'; c.font = 'bold 6.5px monospace'; c.textAlign = 'center'; c.fillText((tr.state === 'dwell' ? 'Now at: ' : 'Next: ') + nxt, cx, 40); }
    const sy = h - 44; for (let i = 1; i < n; i += 2) { const cx = i * CW + CW; c.fillStyle = '#0a0c10'; c.fillRect(cx - 80, sy - 8, 160, 8); c.fillStyle = '#ffb020'; c.font = '6px monospace'; c.fillText(L.n + ' → ' + G.destName(L, tr.dir, tr), cx, sy - 2); }
    if (tr.delayed && tr.state === 'dwell') { c.fillStyle = '#ff7a50'; c.font = 'bold 7px monospace'; c.textAlign = 'center'; c.fillText('HELD AT SIGNAL', w / 2, h / 2 - 20); } };
  S.finish(); tr.scene = S; return S; };
G.boardTrain = (tr, px) => { const L = tr.line; const S = G.trainScene(tr); G.fadeTo(() => { G.P.train = tr; const cars = G.nCars(L); const x = clamp(px != null ? (G.nCars(L) * 150) * (px / (cars * PCAR)) : S.w / 2, 40, S.w - 40); const dx = Math.round(x / 150) * 150 + 62; G.enterScene(S, dx, S.h - 74, null); G.P.a = -1.57; G.sceneJustIn = .5; const nm = G.stn[L.stops[tr.nsi != null && tr.state === 'run' ? tr.nsi : tr.si].id].n; G.toast(L.n + ' line to ' + G.destName(L, tr.dir, tr)); G.say('This is a ' + L.n + ' line service to ' + G.destName(L, tr.dir, tr) + '.'); G.st.rides = (G.st.rides || 0) + 1; G.onBoard && G.onBoard(tr); }); };
G.alight = (tr, si, forced) => { const L = tr.line, stn = G.stn[L.stops[si].id]; const run = () => { G.P.train = null; const S = G.platScene(stn, L); const top = tr.dir > 0, x = S.w / 2 + (rnd() - .5) * 200; G.enterScene(S, x, top ? 110 : 190, null); G.P.a = top ? 1.57 : -1.57; G.sceneJustIn = .4; G.onAlight && G.onAlight(stn, tr); G.toast('Alighted at ' + stn.n); }; if (forced) { G.fadeTo(run); } else G.fadeTo(run); };
// ---- journey planner
G.plan = (from, to) => { if (from === to) return null; const nodeKey = (id, l) => id + '|' + l.id, dist = new Map(), prev = new Map(), pq = []; const push = (k, d, p) => { if (d < (dist.get(k) ?? 1e12)) { dist.set(k, d); prev.set(k, p); pq.push([d, k]); } };
  const stn = G.stn[from]; if (!stn) return null; stn.lines.forEach(l => push(nodeKey(from, l), 0, null)); let end = null;
  while (pq.length) { pq.sort((a, b) => a[0] - b[0]); const [d, k] = pq.shift(); if (d > (dist.get(k) ?? 1e12)) continue; const [id, lid] = k.split('|'); const L = G.lineById[lid]; if (id === to) { end = k; break; } const j = L.stops.findIndex(s => s.id === id), n = L.stops.length; const nb = []; if (L.loop) { nb.push((j + 1) % n, (j - 1 + n) % n); } else { if (j > 0) nb.push(j - 1); if (j < n - 1) nb.push(j + 1); }
    for (const q of nb) { const A = L.stops[j], B = L.stops[q]; if (B.portal) continue; let dd = Math.abs(B.d - A.d); if (L.loop && dd > L.D / 2) dd = L.D - dd; push(nodeKey(B.id, L), d + dd / (L.mode.v * .8) + L.mode.dw[0] * .5, k); }
    if (G.stn[id]) for (const l2 of G.stn[id].lines) if (l2 !== L) push(nodeKey(id, l2), d + 150, k); }
  if (!end) return null; const path = []; for (let k = end; k; k = prev.get(k)) path.push(k); path.reverse(); const legs = []; for (const k of path) { const [id, lid] = k.split('|'); const last = legs[legs.length - 1]; if (last && last.line === lid) last.stops.push(id); else legs.push({ line: lid, stops: [id] }); }
  // merge zero-length interchange legs
  const out = []; legs.forEach((lg, i) => { if (lg.stops.length < 2 && i < legs.length - 1) { return; } if (lg.stops.length < 2) return; out.push(lg); }); return { legs: out, time: dist.get(end), stops: out.reduce((a, l) => a + l.stops.length - 1, 0) }; };
G.say = (t) => { const el = document.getElementById('say'); if (el) { el.textContent = '🔊 ' + t; el.style.opacity = 1; clearTimeout(G._sayT); G._sayT = setTimeout(() => el.style.opacity = 0, 4200); } G.speak && G.speak(t); };
})();
