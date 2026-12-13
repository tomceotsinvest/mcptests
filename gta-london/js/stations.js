// ===== Stations: walkable ticket halls, escalators, passages, platforms (deep-level, subsurface, screen-door, surface),
// termini concourses with terminal platforms, and per-stock train interiors.
// Every station scene uses one scale, 16 px per metre (the street world is 8 px/m), and real dimensions.
// Trains shown on platforms and boarded are the simulated trains (G.trains), so boards, announcements and positions agree.
(() => {
const G = window.G, F = G.F, clamp = G.clamp, rnd = Math.random, pick = a => a[Math.floor(rnd() * a.length)];
const M = 16, WS = M / 8, PK = 1.8;              // px per metre, world->scene factor, person scale in station scenes
const stnOf = id => G.stnOrPortal(id);
const hash = s => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
const font = (c, px, bold) => { c.font = (bold ? 'bold ' : '') + px + 'px Arial, Helvetica, sans-serif'; };
const hhmm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
G.svcDir = tr => { const L = tr.line, e = tr.dir > 0 ? L.stops.length - 1 : 0; return tr.state === 'dwell' && tr.si === e ? -tr.dir : tr.dir; };
const lineCol = L => L.c === '#000000' || L.c === '#1a1a1a' ? '#231f20' : L.c;

// ---------- scene class: large static backgrounds are painted lazily in 256 px tiles (2x) instead of one huge canvas
class SScene extends G.Scene {
  constructor(w, h, o) { super(w, h, o); this.pk = PK; this.tiles = new Map(); this.belts = []; this.zones = []; this.plats = []; this.front = []; this.dynSolids = []; }
  finish() { this.bg = G.mk(1, 1); this.baseSolids = this.solids.slice(); return this; }
  paintTile(tx, ty) { const T = 256, cv = G.mk(T * 2, T * 2), c = cv.getContext('2d'); c.scale(2, 2); c.translate(-tx * T, -ty * T); c.beginPath(); c.rect(tx * T, ty * T, T, T); c.clip(); c.fillStyle = this.base || '#1c1d20'; c.fillRect(tx * T, ty * T, T, T); for (const f of this.decos) f(c); return cv; }
  drawBack(c) { if (this.back) this.back(c); const t = c.getTransform(), cw = c.canvas.width, ch = c.canvas.height; const x0 = -t.e / t.a, y0 = -t.f / t.d, x1 = (cw - t.e) / t.a, y1 = (ch - t.f) / t.d; const T = 256; let budget = 3;
    for (let ty = Math.max(0, Math.floor(y0 / T)); ty <= Math.min(Math.floor((this.h - 1) / T), Math.floor(y1 / T)); ty++) for (let tx = Math.max(0, Math.floor(x0 / T)); tx <= Math.min(Math.floor((this.w - 1) / T), Math.floor(x1 / T)); tx++) {
      const k = tx + ',' + ty; let cv = this.tiles.get(k); if (!cv && budget-- > 0) { cv = this.paintTile(tx, ty); this.tiles.set(k, cv); if (this.tiles.size > 70) this.tiles.delete(this.tiles.keys().next().value); } if (cv) c.drawImage(cv, tx * T, ty * T, T, T); } }
  drawFront(c) { for (const f of this.front) f(c); }
  moveCtl(tx, ty) { const P = G.P; let vx = tx * .58, vy = ty * .58; for (const b of this.belts) if (P.sx > b.x && P.sx < b.x + b.w && P.sy > b.y && P.sy < b.y + b.h) { vx += b.vx; vy += b.vy; } return { x: vx, y: vy }; }
}
G.SScene = SScene;

// ---------- drawing helpers (real-world sizes at 16 px/m)
function tiles(c, x, y, w, h, col, tw, th, grout, bond = true) { c.fillStyle = col; c.fillRect(x, y, w, h); c.strokeStyle = grout; c.lineWidth = .45; c.beginPath(); let row = 0; for (let yy = y; yy < y + h - .1; yy += th, row++) { c.moveTo(x, yy); c.lineTo(x + w, yy); for (let xx = x + (bond && row % 2 ? tw / 2 : 0); xx < x + w; xx += tw) { c.moveTo(xx, yy); c.lineTo(xx, Math.min(y + h, yy + th)); } } c.stroke(); }
function speckle(c, x, y, w, h, seed, cols, n) { const r = G.rng(seed); for (let i = 0; i < n; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(x + r() * w, y + r() * h, .8, .8); } }
// London Underground roundel (ring + bar + name). r = ring outer radius in px
function roundel(c, x, y, r, name, ring = '#dc241f', bar = '#0019a8') { c.save(); c.lineWidth = r * .34; c.strokeStyle = ring; c.beginPath(); c.arc(x, y, r * .83, 0, 7); c.stroke(); font(c, r * .52, true); const tw = Math.max(r * 2.5, c.measureText(name).width + r * .7); c.fillStyle = bar; c.fillRect(x - tw / 2, y - r * .33, tw, r * .66); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, x, y + r * .03); c.restore(); }
function sign(c, x, y, w, h, bg, fg, txt, px, align = 'center') { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + .8, y + .8, w, h); c.fillStyle = bg; c.fillRect(x, y, w, h); c.fillStyle = fg; font(c, px, true); c.textAlign = align; c.textBaseline = 'middle'; c.fillText(txt, align === 'center' ? x + w / 2 : x + 2, y + h / 2 + .3); c.textBaseline = 'alphabetic'; }
const wayOut = (c, x, y, arrow) => sign(c, x, y, 34, 8, '#ffd329', '#111', (arrow || '') + ' Way out', 5);
function poster(c, x, y, w, h, seed) { const r = G.rng(seed); const pal = [['#1a3a6a', '#f2c230'], ['#c8102e', '#fff'], ['#0f6b4a', '#f3efe0'], ['#262626', '#e84d8a'], ['#f2efe6', '#203a7a'], ['#6a2a8a', '#ffd24a'], ['#e86a1a', '#1a1a1a']][Math.floor(r() * 7)]; c.fillStyle = '#3a3a3a'; c.fillRect(x - 1, y - 1, w + 2, h + 2); c.fillStyle = pal[0]; c.fillRect(x, y, w, h); c.fillStyle = pal[1]; c.fillRect(x + w * .08, y + h * .14, w * (.4 + r() * .45), h * .14); c.fillRect(x + w * .08, y + h * .36, w * (.3 + r() * .3), h * .08); c.globalAlpha = .55; c.beginPath(); c.arc(x + w * (.55 + r() * .3), y + h * .66, h * .2, 0, 7); c.fill(); c.globalAlpha = 1; }
function bench(c, x, y, w, d, col = '#7a5a3a') { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + 1, y + 1.5, w, d); c.fillStyle = '#3a3c40'; c.fillRect(x, y, w, d); c.fillStyle = col; for (let i = 0; i < w - 1; i += 3.2) c.fillRect(x + i + .4, y + .6, 2.4, d - 1.2); }
function tactile(c, x, y, w, h) { c.fillStyle = '#d9c27a'; c.fillRect(x, y, w, h); c.fillStyle = 'rgba(0,0,0,.16)'; for (let yy = y + 1.2; yy < y + h; yy += 2.6) for (let xx = x + 1.2; xx < x + w; xx += 2.6) c.fillRect(xx, yy, .9, .9); }
function dotMatrix(c, x, y, w, rows, title) { const h = 4 + rows.length * 5.2; c.fillStyle = '#111316'; c.fillRect(x, y, w, h); c.strokeStyle = '#4a4e55'; c.lineWidth = .8; c.strokeRect(x, y, w, h); font(c, 4.2, true); c.textBaseline = 'alphabetic'; rows.forEach((r, i) => { c.fillStyle = '#ffa020'; c.textAlign = 'left'; c.fillText(r[0], x + 2, y + 6.3 + i * 5.2); if (r[1]) { c.textAlign = 'right'; c.fillText(r[1], x + w - 2, y + 6.3 + i * 5.2); } }); if (title) { c.fillStyle = '#2a2d33'; c.fillRect(x, y - 3, w, 3); } }
function track(c, x, y, w, kind, seed) { // horizontal track centred at y, 3 m bed
  const r = G.rng(seed); if (kind === 'deep' || kind === 'psd') { c.fillStyle = '#26231f'; c.fillRect(x, y - 24, w, 48); c.fillStyle = '#16140f'; c.fillRect(x, y - 9, w, 18); } else { c.fillStyle = '#5b5650'; c.fillRect(x, y - 24, w, 48); for (let i = 0; i < w * 1.4; i++) { const g = 60 + r() * 60 | 0; c.fillStyle = 'rgb(' + g + ',' + (g - 4) + ',' + (g - 10) + ')'; c.fillRect(x + r() * w, y - 23 + r() * 46, 1.1, 1.1); } }
  c.fillStyle = kind === 'deep' || kind === 'psd' ? '#3e342a' : '#4a3e33'; for (let xx = x + 3; xx < x + w; xx += 10) c.fillRect(xx, y - 20, 4, 40);
  c.fillStyle = '#8f9399'; c.fillRect(x, y - 12, w, 1.6); c.fillRect(x, y + 10.4, w, 1.6); c.fillStyle = '#c9ccd0'; c.fillRect(x, y - 12, w, .6); c.fillRect(x, y + 10.4, w, .6); }
function conductor(c, x, y, w, side, lu) { c.fillStyle = '#7a7d82'; if (lu) c.fillRect(x, y - .9, w, 1.8); c.fillRect(x, y + side * 18.5 - .9, w, 1.8); c.fillStyle = '#e8e8e8'; for (let xx = x + 8; xx < x + w; xx += 40) c.fillRect(xx, y + side * 18.5 - 1.6, 2, 3.2); }

// ---------- trains seen from above on a platform road (all real simulated trains)
// xf = scene x of the leading end, tv = travel direction (+1 right, -1 left), y = track centre
function drawTrainTop(c, L, xf, y, tv, door, platSide, lead) { const K = G.stockOf(L), n = G.nCars(L), cl = K.len * M, cw = K.wid * M, gap = 10, lu = L.t === 'tube'; const body = lu ? '#d8dcdf' : L.t === 'elz' ? '#e4e6e8' : '#cfd3d6';
  for (let i = 0; i < n; i++) { const xa = xf - tv * (i * (cl + gap)), xb = xa - tv * cl, x0 = Math.min(xa, xb); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x0 + 2, y - cw / 2 + 3, cl, cw);
    c.fillStyle = body; G.rr(c, x0, y - cw / 2, cl, cw, 5); c.fill(); c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(x0 + 4, y - cw / 2 + cw * .3, cl - 8, cw * .4);
    // roof equipment, livery stripes along the cant rails
    c.fillStyle = '#9aa0a6'; for (let k = 0; k < 3; k++) c.fillRect(x0 + cl * (.2 + k * .3) - 10, y - 5, 20, 10); c.fillStyle = lu ? (K.deep ? '#dc241f' : '#dc241f') : lineCol(L); c.fillRect(x0 + 3, y - cw / 2 + 1, cl - 6, 1.6); c.fillRect(x0 + 3, y + cw / 2 - 2.6, cl - 6, 1.6); if (lu) { c.fillStyle = '#0019a8'; c.fillRect(x0 + 3, y + cw / 2 - 1.2, cl - 6, 1); c.fillRect(x0 + 3, y - cw / 2 + .2, cl - 6, 1); }
    // doors on both sides; the platform side opens
    for (const [f, dw] of K.doors) { const dx = x0 + cl * f, w2 = dw * M; for (const s of [-1, 1]) { const ey = s < 0 ? y - cw / 2 : y + cw / 2 - 2.4; const open = s === platSide ? door : 0; c.fillStyle = lu ? '#c8102e' : lineCol(L); c.fillRect(dx - w2 / 2, ey, w2, 2.4); if (open > 0) { const o = w2 / 2 * open; c.fillStyle = '#f3ecd2'; c.fillRect(dx - o, ey - (s < 0 ? 0 : 0), o * 2, 2.4); } } }
    // cab ends
    if (i === 0 || i === n - 1) { const end = i === 0 ? xa : (tv > 0 ? x0 : x0 + cl), sgn = (i === 0 ? tv : -tv); c.fillStyle = L.t === 'nr' || L.t === 'elz' ? '#f2c400' : '#c8102e'; c.fillRect(sgn > 0 ? end - 7 : end, y - cw / 2 + 3, 7, cw - 6); c.fillStyle = '#1b2430'; c.fillRect(sgn > 0 ? end - 10 : end + 7, y - cw / 2 + 5, 3, cw - 10); if (lead && i === 0) { c.fillStyle = '#fff8d0'; c.fillRect(sgn > 0 ? end - 1.5 : end, y - cw / 2 + 5, 1.5, 4); c.fillRect(sgn > 0 ? end - 1.5 : end, y + cw / 2 - 9, 1.5, 4); } } } }
// door positions (scene x) of a train whose leading end is at xf
function doorXs(L, xf, tv) { const K = G.stockOf(L), n = G.nCars(L), cl = K.len * M, out = []; for (let i = 0; i < n; i++) { const xa = xf - tv * (i * (cl + 10)), x0 = Math.min(xa, xa - tv * cl); K.doors.forEach(([f, dw], k) => out.push({ x: x0 + cl * f, w: dw * M, car: i, k })); } return out; }
const trainLen = L => G.nCars(L) * (G.stockOf(L).len * M + 10) - 10;

// trains that belong on a platform road right now, with their scene position (xf = leading end, tv = travel direction)
// distance of a train from its stopping point at stop j, measured along the line (handles reversal at line ends)
function stopDist(L, tr, j) { const last = L.stops.length - 1, arr = j === 0 ? -1 : j === last ? 1 : tr.dir; const base = Math.abs(G.trainStopD(L, j, arr) - L.stops[j].d); return Math.max(0, Math.abs(tr.s - L.stops[j].d) - base) * WS; }
function platTrains(S, p) { const out = []; for (const tr of G.trains) { const L = tr.line; if (!p.lines.includes(L) || tr.state === 'off') continue; const j = p.j.get(L), TL = trainLen(L), last = L.stops.length - 1;
    const here = tr.si === j && (tr.state === 'dwell' || tr.state === 'run'), coming = tr.state === 'run' && tr.nsi === j; if (!here && !coming) continue;
    const reversed = tr.state === 'run' && tr.si === j && ((j === 0 && tr.dir > 0) || (j === last && tr.dir < 0));
    if (p.term) { if (tr.id % p.nTerm !== p.slot) continue; const d = tr.state === 'dwell' ? 0 : stopDist(L, tr, j); if (d > S.w) continue; if (reversed) out.push({ tr, L, xf: p.bufX + 48 + TL + d, tv: 1, door: 0 }); else out.push({ tr, L, xf: p.bufX + 48 + d, tv: -1, door: tr.state === 'dwell' ? tr.door : 0, dwell: tr.state === 'dwell' }); continue; }
    const g = tr.dir * p.sgn.get(L);
    if (reversed) { if (-g !== p.dirG) continue; const d = stopDist(L, tr, j); if (d > S.w) continue; out.push({ tr, L, xf: p.cx - p.travel * (TL / 2 + d), tv: -p.travel, door: 0 }); continue; }
    if (g !== p.dirG) continue; const d = tr.state === 'dwell' ? 0 : stopDist(L, tr, j) * (coming ? -1 : 1); if (Math.abs(d) > S.w + TL) continue;
    out.push({ tr, L, xf: p.cx + p.travel * (TL / 2 + d), tv: p.travel, door: tr.state === 'dwell' ? tr.door : 0, dwell: tr.state === 'dwell' }); }
  return out; }

// ---------- one platform road: platform rectangle + track + far wall, of a given type
// p: { lines, j, sgn, dirG, travel, kind, x0, x1, ty (track centre), py (platform top), ph (platform depth), side (+1: platform below track), num }
function addPlatform(S, p, stn) { const kind = p.kind, x0 = p.x0, x1 = p.x1, w = x1 - x0, L0 = p.lines[0], col = lineCol(L0), seed = hash(stn.id + p.num); p.cx = (x0 + x1) / 2;
  const edgeY = p.side > 0 ? p.py : p.py + p.ph; // platform edge line
  S.solid(x0 - 40, p.ty - 24, w + 80, 48, null); // track bed is never walkable
  S.deco(c => { // platform floor
    if (kind === 'sub' || kind === 'surface' || kind === 'terminus') { c.fillStyle = kind === 'sub' ? '#a7a39a' : '#9fa09c'; c.fillRect(x0, p.py, w, p.ph); speckle(c, x0, p.py, w, p.ph, seed, ['#8f8b83', '#b8b4aa'], w * p.ph / 30); }
    else if (kind === 'psd') { tiles(c, x0, p.py, w, p.ph, '#b9bcbf', 16, 16, 'rgba(0,0,0,.12)', false); }
    else { tiles(c, x0, p.py, w, p.ph, '#c4beb0', 8, 8, 'rgba(0,0,0,.10)', false); }
    const ey = edgeY, inn = p.side > 0 ? 1 : -1; // coping, white line, tactile strip
    c.fillStyle = '#e9e7e0'; c.fillRect(x0, p.side > 0 ? ey : ey - 5, w, 5); if (kind !== 'psd') { c.fillStyle = '#f7f7f2'; c.fillRect(x0, p.side > 0 ? ey + 5 : ey - 6.5, w, 1.5); tactile(c, x0, p.side > 0 ? ey + 9 : ey - 16, w, 7); }
    if (kind !== 'psd') { c.save(); font(c, 6, true); c.fillStyle = 'rgba(255,255,255,.9)'; c.textAlign = 'center'; for (let xx = x0 + 120; xx < x1 - 60; xx += 300) c.fillText('MIND THE GAP', xx, p.side > 0 ? ey + 22 : ey - 19); c.restore(); }
    track(c, x0 - 40, p.ty, w + 80, kind, seed); if (L0.t === 'tube') conductor(c, x0 - 40, p.ty, w + 80, -p.side, true); else if (L0.t === 'nr' && !/^(GA|LN|AV|C2|TL)$/.test(L0.id)) conductor(c, x0 - 40, p.ty, w + 80, -p.side, false); });
  // far wall beyond the track (deep tunnels and subsurface boxes), seen in 3/4 so roundels and posters read
  if (p.far) { const fy = p.side > 0 ? p.ty - 24 - p.far : p.ty + 24, fh = p.far; S.solid(x0 - 40, fy, w + 80, fh, null);
    S.deco(c => { if (kind === 'deep') { const gr = c.createLinearGradient(0, fy, 0, fy + fh); gr.addColorStop(p.side > 0 ? 0 : 1, '#8f8a7c'); gr.addColorStop(p.side > 0 ? 1 : 0, '#efe9d6'); tiles(c, x0 - 40, fy, w + 80, fh, '#e9e2cc', 6, 3, 'rgba(90,80,60,.18)'); c.fillStyle = gr; c.globalAlpha = .45; c.fillRect(x0 - 40, fy, w + 80, fh); c.globalAlpha = 1; c.fillStyle = col; c.fillRect(x0 - 40, fy + fh * .18, w + 80, 3); c.fillRect(x0 - 40, fy + fh * .78, w + 80, 2); }
      else if (kind === 'psd') { c.fillStyle = L0.t === 'elz' ? '#cfd1d2' : '#8d969d'; c.fillRect(x0 - 40, fy, w + 80, fh); c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = .6; for (let xx = x0 - 40; xx < x1 + 40; xx += 48) { c.beginPath(); c.moveTo(xx, fy); c.lineTo(xx, fy + fh); c.stroke(); } c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x0 - 40, fy + (p.side > 0 ? fh - 8 : 0), w + 80, 8); }
      else { tiles(c, x0 - 40, fy, w + 80, fh, '#b8955e', 3.6, 1.2, 'rgba(70,50,30,.35)'); c.fillStyle = 'rgba(120,60,40,.35)'; for (let xx = x0 - 20; xx < x1 + 40; xx += 96) { c.beginPath(); c.ellipse(xx + 48, p.side > 0 ? fy + fh : fy, 40, fh * .8, 0, p.side > 0 ? Math.PI : 0, p.side > 0 ? 2 * Math.PI : Math.PI); c.fill(); } }
      // roundels with the station name, adverts between, line diagram
      const ry = fy + fh / 2; for (let xx = x0 + 70; xx < x1 - 40; xx += 320) { roundel(c, xx, ry, 14, stn.n, L0.t === 'elz' ? '#dc241f' : '#dc241f', L0.t === 'elz' ? '#6950a1' : '#0019a8'); poster(c, xx + 60, ry - 11, 33, 22, seed + xx); poster(c, xx + 104, ry - 11, 33, 22, seed + xx * 3); poster(c, xx + 190, ry - 11, 33, 22, seed + xx * 7); } }); }
  // platform screen doors: glass line with doors that line up with the train's doors when it stops
  if (kind === 'psd') { const sy = p.side > 0 ? edgeY : edgeY - 3; S.solid(x0, sy, w, 3, null); p.psdY = sy; const TL = trainLen(L0); p.psdDoors = doorXs(L0, p.cx + p.travel * TL / 2, p.travel); }
  return p; }

// draw dynamic platform content: trains, screen doors, indicator, boarding prompts
function platDynamic(S, p, c) { const list = platTrains(S, p); p.now = list;
  for (const t of list) drawTrainTop(c, t.L, t.xf, p.ty, t.tv, t.door, p.side > 0 ? 1 : -1, true);
  if (p.psdDoors) { const open = list.find(t => t.dwell) ? list.find(t => t.dwell).door : 0; c.fillStyle = 'rgba(170,210,225,.55)'; c.fillRect(p.x0, p.psdY, p.x1 - p.x0, 3); c.fillStyle = '#5b6670'; for (let xx = p.x0; xx < p.x1; xx += 24) c.fillRect(xx, p.psdY, 1, 3); for (const d of p.psdDoors) { const o = d.w / 2 * open; c.fillStyle = '#aeb9c2'; c.fillRect(d.x - d.w / 2 - 1, p.psdY - .5, d.w + 2, 4); if (o > 0) { c.fillStyle = '#f0ece0'; c.fillRect(d.x - o, p.psdY, o * 2, 3); } c.fillStyle = '#e03c31'; c.fillRect(d.x - 1, p.psdY + (p.side > 0 ? 3 : -1), 2, 1); } } }
function platItems(S, p, out) { for (const t of p.now || []) { if (!t.dwell || t.door < .7) continue; const ey = p.side > 0 ? p.py : p.py + p.ph; for (const d of doorXs(t.L, t.xf, t.tv)) { if (d.x < p.x0 || d.x > p.x1) continue; out.push({ x: d.x - d.w / 2, y: p.side > 0 ? ey : ey - 14, w: d.w, h: 14, label: 'Board — ' + G.lineName(t.L) + ' to ' + G.destName(t.L, G.svcDir(t.tr), t.tr), fn: () => G.boardTrain(t.tr, d.car, d.k) }); } } }
// next trains for a platform road, for its indicator
function platDepartures(stn, p, n = 3) { const rows = []; for (const L of p.lines) { const arr = G.arrivals(stn.id, 8, L), j = p.j.get(L); for (const a of arr) { if (p.term) { if (a.tr.id % p.nTerm !== p.slot) continue; rows.push(Object.assign({}, a, { dest: G.destName(L, j === 0 ? 1 : -1, a.tr) })); continue; } if (a.dir * p.sgn.get(L) !== p.dirG) continue; rows.push(a); } } rows.sort((a, b) => a.eta - b.eta); return rows.slice(0, n); }

// direction name for a platform road (TfL convention: compass direction of travel)
const AXIS = { BAK: 'NS', NCX: 'NS', NBK: 'NS', VIC: 'NS', CEN: 'EW', PIC: 'EW', JUB: 'EW', CIR: 'EW', HAC: 'EW', MET: 'EW', DIS: 'EW', ELZ: 'EW' };
function boundName(stn, L, dir) { if (L.id === 'WAC') return 'to ' + G.destName(L, dir); const ax = AXIS[L.id]; const a = stnOf(L.stops[0].id), b = stnOf(L.stops[L.stops.length - 1].id); const dx = (b.x - a.x) * dir, dy = (b.y - a.y) * dir;
  if (ax === 'NS' || (!ax && Math.abs(dy) > Math.abs(dx))) return dy > 0 ? 'Southbound' : 'Northbound'; return dx > 0 ? 'Eastbound' : 'Westbound'; }

// group the station's non-National Rail lines into platform pairs (subsurface lines share platforms where they share track)
function lineGroups(stn, lines) { const groups = []; const nb = L => { const j = L.stops.findIndex(s => s.id === stn.id); return [j > 0 ? L.stops[j - 1].id : null, j < L.stops.length - 1 ? L.stops[j + 1].id : null, j]; };
  for (const L of lines) { const kind = G.platType(stn, L); let g = null; if (kind === 'sub' || kind === 'surface') g = groups.find(q => q.kind === kind && q.lines.some(o => { const a = nb(o), b = nb(L); return (a[0] && (a[0] === b[0] || a[0] === b[1])) || (a[1] && (a[1] === b[1] || a[1] === b[0])); })); if (g) g.lines.push(L); else groups.push({ kind, lines: [L] }); }
  for (const g of groups) { const R = g.lines[0], rn = nb(R); g.sgn = new Map(); g.j = new Map(); for (const L of g.lines) { const q = nb(L); g.j.set(L, q[2]); g.sgn.set(L, L === R ? 1 : ((q[1] && (q[1] === rn[1] || q[0] === rn[0])) || (q[0] && q[0] === rn[0]) ? 1 : -1)); } }
  return groups; }

// ---------- Underground level: lower concourse with escalators/stairs, passages and platform pairs
const KDIM = { deep: { far: 56, ph: 64 }, psd: { far: 56, ph: 96 }, sub: { far: 56, ph: 80 }, surface: { far: 40, ph: 80 } };
G.ugScene = (stn) => { const key = 'ug:' + stn.id; if (G.tscenes.has(key)) return G.tscenes.get(key);
  const lines = stn.lines.filter(L => L.t !== 'nr'), groups = lineGroups(stn, lines); const LX = 208, maxTL = Math.max(...lines.map(trainLen)), PL = maxTL + 160, X0 = LX + 16, W = X0 + PL + 48;
  const deepest = groups.some(g => g.kind === 'deep' || g.kind === 'psd'); let y = 16, num = 1; const blocks = [];
  for (const g of groups) { const d = KDIM[g.kind], pair = g.kind === 'sub' || g.kind === 'surface'; const b = { g, y0: y }; if (!pair) { b.A = { ty: y + d.far + 24 }; b.A.py = b.A.ty + 24; b.wA = b.A.py + d.ph; b.pas = b.wA + 16; b.wB = b.pas + 64; b.B = { py: b.wB + 16 }; b.B.ty = b.B.py + d.ph + 24; y = b.B.ty + 24 + d.far + 24; }
    else { b.A = { py: y + d.far }; b.A.ty = b.A.py + d.ph + 24; b.B = { ty: b.A.ty + 56 }; b.B.py = b.B.ty + 24; b.wB = b.B.py + d.ph; b.pas = b.wB + 16; y = b.pas + 64 + 24; } blocks.push(b); }
  const H = y + 210; const S = new SScene(W, H, { name: stn.n + ' — Underground', zoom: 1.75, base: '#17181b' }); S.ug = stn.id; S.pl = { stn: stn.id, lines };
  // lower concourse (left) and escalator / stair landing (bottom)
  S.deco(c => { tiles(c, 16, 16, LX - 16, H - 32, '#cfc9ba', 8, 8, 'rgba(0,0,0,.08)', false); });
  S.solid(0, 0, W, 16, null); S.solid(0, 0, 16, H, null); S.solid(0, H - 16, LX * .5 - 66, 16, null); S.solid(LX * .5 + 66, H - 16, W, 16, null); S.solid(W - 16, 0, 16, H, null);
  S.deco(c => { c.fillStyle = '#3a3d44'; c.fillRect(0, 0, W, 16); c.fillRect(0, 0, 16, H); c.fillRect(W - 16, 0, 16, H); c.fillRect(0, H - 16, W, 16); });
  blocks.forEach((b, bi) => { const g = b.g, d = KDIM[g.kind], pair = g.kind === 'sub' || g.kind === 'surface', L0 = g.lines[0], col = lineCol(L0);
    const mk = (half, dirG, travel, side) => addPlatform(S, Object.assign(half, { lines: g.lines, j: g.j, sgn: g.sgn, dirG, travel, kind: g.kind, x0: X0, x1: X0 + PL, ph: d.ph, side, far: pair ? 0 : d.far, num: num++ }), stn);
    // deep / screen-door: two tunnels, platforms face each other across the passage. Pairs: side platforms either side of two tracks.
    // Trains keep left: the platform is always on the left of the direction of travel.
    const pA = pair ? mk(b.A, 1, 1, -1) : mk(b.A, 1, -1, 1), pB = pair ? mk(b.B, -1, -1, 1) : mk(b.B, -1, 1, -1);
    if (pair) { const fy = b.y0, fh = b.A.py - b.y0; S.solid(X0 - 40, fy, PL + 80, fh, null); S.deco(c => { tiles(c, X0 - 40, fy, PL + 80, fh, '#b8955e', 3.6, 1.2, 'rgba(70,50,30,.35)'); c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(X0 - 40, fy + fh - 5, PL + 80, 5); for (let xx = X0 + 70; xx < X0 + PL - 40; xx += 320) { roundel(c, xx, fy + fh / 2, 13, stn.n); poster(c, xx + 60, fy + fh / 2 - 11, 33, 22, xx * 5 + fy); poster(c, xx + 150, fy + fh / 2 - 11, 33, 22, xx * 3 + fy); } }); }
    for (const pp of [pA, pB]) S.solid(X0 + PL, pp.py, W - X0 - PL, pp.ph, null);
    S.plats.push(pA, pB); pA.bound = boundName(stn, L0, 1); pB.bound = boundName(stn, L0, -1);
    // walls between platforms and passage, with cross passages
    const openings = []; for (let xx = X0 + 220; xx < X0 + PL - 120; xx += 520) openings.push(xx);
    const wallRow = (wy) => { let cur = LX + 16; for (const o of openings) { S.solid(cur, wy, o - 24 - cur, 16, null); cur = o + 24; } S.solid(cur, wy, W - cur, 16, null); S.deco(c => { c.fillStyle = '#4a4d54'; let cx = LX + 16; for (const o of openings) { c.fillRect(cx, wy, o - 24 - cx, 16); cx = o + 24; } c.fillRect(cx, wy, W - cx, 16); c.fillStyle = '#e8e2cf'; cx = LX + 16; for (const o of openings) { c.fillRect(cx, wy + (wy < b.pas ? 13 : 0), o - 24 - cx, 3); cx = o + 24; } c.fillRect(cx, wy + (wy < b.pas ? 13 : 0), W - cx, 3); }); };
    if (!pair) { wallRow(b.wA); wallRow(b.wB); } else wallRow(b.wB);
    // the concourse side: wall between concourse and platforms except the passage mouth
    const mouthY0 = b.pas, mouthY1 = b.pas + 64; S.solid(LX, b.y0, 16, mouthY0 - b.y0, null); S.solid(LX, mouthY1, 16, (bi + 1 < blocks.length ? blocks[bi + 1].y0 : H - 210) - mouthY1, null);
    S.deco(c => { c.fillStyle = '#4a4d54'; c.fillRect(LX, b.y0, 16, mouthY0 - b.y0); c.fillRect(LX, mouthY1, 16, (bi + 1 < blocks.length ? blocks[bi + 1].y0 : H - 210) - mouthY1);
      tiles(c, LX + 16, b.pas, PL + 40, 64, '#d6cfbd', 8, 8, 'rgba(0,0,0,.08)', false); // passage floor
      // wayfinding over the passage mouth: line, direction, destinations
      const tx = 22, ty0 = mouthY0 - 2; c.save(); sign(c, tx, ty0 - 22, LX - 34, 10, col, L0.t === 'tube' && (col === '#FFD300' || col === '#F3A9BB' || col === '#A0A5A9' || col === '#95CDBA') ? '#111' : '#fff', g.lines.map(G.lineName).join(' · '), 5.2); sign(c, tx, ty0 - 11, LX - 34, 9, '#fff', '#111', '→ ' + [pA.bound, pB.bound].filter(Boolean).join(' & ') + '  Platforms ' + pA.num + ' & ' + pB.num, 4.6); c.restore();
      if (pair) { // footbridge stairs at the passage end leading up to platform A across the tracks
        c.fillStyle = '#6f7278'; c.fillRect(X0 + 40, b.A.py + b.A.ph - 4, 64, 4); }
      // platform name boards on the passage walls
      for (const o of openings) { wayOut(c, o - 17, b.pas + 3, '←'); } });
    if (pair) { // footbridge over both tracks, walkable, drawn above trains
      const fx = X0 + 40, fw = 64, fy0 = b.A.py + b.A.ph - 2, fy1 = b.B.py + 2;       // cut the two track solids where the bridge passes
      const cut = (ty) => { const i = S.solids.findIndex(s => s[1] === ty - 24 && s[3] === 48); if (i >= 0) { const s = S.solids[i]; S.solids.splice(i, 1, [s[0], s[1], fx - s[0], 48], [fx + fw, s[1], s[0] + s[2] - fx - fw, 48]); } }; cut(b.A.ty); cut(b.B.ty); S.solid(fx - 6, fy0, 6, fy1 - fy0, null); S.solid(fx + fw, fy0, 6, fy1 - fy0, null);
      S.front.push(c => { c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(fx + 4, fy0 + 4, fw, fy1 - fy0); c.fillStyle = '#7d6f5e'; c.fillRect(fx, fy0, fw, fy1 - fy0); c.fillStyle = '#5a5046'; for (let yy = fy0; yy < fy1; yy += 8) c.fillRect(fx, yy, fw, 1); c.fillStyle = '#2d3a5a'; c.fillRect(fx - 4, fy0, 4, fy1 - fy0); c.fillRect(fx + fw, fy0, 4, fy1 - fy0); });
      // canopy columns for subsurface/surface platforms
      for (const pp of [pA, pB]) for (let xx = X0 + 160; xx < X0 + PL - 40; xx += 160) { const cy = pp.side > 0 ? pp.py + pp.ph - 22 : pp.py + 22; S.solid(xx - 3, cy - 3, 6, 6, null); S.deco(c => { c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.arc(xx + 1.5, cy + 2, 3.6, 0, 7); c.fill(); c.fillStyle = '#2f4a3e'; c.beginPath(); c.arc(xx, cy, 3.2, 0, 7); c.fill(); }); }
      if (g.kind === 'surface') S.front.push(c => { c.fillStyle = 'rgba(40,45,52,.28)'; for (const pp of [pA, pB]) c.fillRect(X0, pp.py, PL, pp.ph); });
    }
    // furniture on each platform: benches against the back, indicators, roundel boards on the back wall
    for (const pp of [pA, pB]) { const back = pp.side > 0 ? pp.py + pp.ph - 12 : pp.py + 4; for (let xx = X0 + 120; xx < X0 + PL - 80; xx += 260) { if (openings.some(o => Math.abs(o - xx - 20) < 60)) continue; S.solid(xx, back, 40, 8, (c, X, Y, Ww, Hh) => bench(c, X, Y, Ww, Hh)); }
      for (let i = 0; i < 4 * (G.popDensity ? G.popDensity() : 1); i++) S.npc(pick(['commuter', 'commuter', 'office', 'tourist', 'student']), X0 + 80 + rnd() * (PL - 160), pp.py + pp.ph * (.35 + rnd() * .3), 'wander', { range: 160 });
      pp.indX = [X0 + PL * .25, X0 + PL * .7]; }
    for (let i = 0; i < 3; i++) S.npc(pick(['commuter', 'office', 'tourist']), LX + 60 + rnd() * PL * .6, b.pas + 32, 'wander', { range: 200 });
  });
  // escalators (deep) or stairs (subsurface) up to the ticket hall
  const ex = LX * .5 - 56, shaftY = H - 200; const esc = deepest;
  S.deco(c => { c.fillStyle = '#2a2c30'; c.fillRect(ex - 8, shaftY, 128, 200); if (esc) { for (let k = 0; k < 3; k++) { const bx = ex + k * 40; c.fillStyle = '#5c6168'; c.fillRect(bx, shaftY, 32, 200); c.fillStyle = '#7d838b'; for (let yy = shaftY + 2; yy < H; yy += 6) c.fillRect(bx + 2, yy, 28, 3.6); c.fillStyle = '#c9a227'; c.fillRect(bx + 2, shaftY, 28, 2); c.fillStyle = '#111'; c.fillRect(bx - 4, shaftY, 4, 200); c.fillRect(bx + 32, shaftY, 4, 200); } c.fillStyle = '#f2e6b0'; for (let yy = shaftY + 30; yy < H; yy += 50) { c.beginPath(); c.arc(ex + 36, yy, 2.2, 0, 7); c.arc(ex + 76, yy, 2.2, 0, 7); c.fill(); } }
    else { c.fillStyle = '#8c8a84'; c.fillRect(ex, shaftY, 112, 200); c.fillStyle = '#6d6b66'; for (let yy = shaftY; yy < H; yy += 7) c.fillRect(ex, yy, 112, 2); c.fillStyle = '#c9a227'; c.fillRect(ex, shaftY, 112, 2); }
    wayOut(c, ex + 39, shaftY - 14, '↓'); roundel(c, LX * .5, shaftY - 30, 11, stn.n); });
  S.solid(ex - 8, shaftY, 8, 200, null); S.solid(ex + 112, shaftY, 8, 200, null);
  if (esc) { S.belts.push({ x: ex, y: shaftY, w: 32, h: 200, vx: 0, vy: 34 }, { x: ex + 40, y: shaftY, w: 32, h: 200, vx: 0, vy: -34 }, { x: ex + 80, y: shaftY, w: 32, h: 200, vx: 0, vy: -34 }); S.solid(ex + 32, shaftY + 6, 8, 194, null); S.solid(ex + 72, shaftY + 6, 8, 194, null); }
  S.zones.push({ x: ex, y: H - 24, w: 112, h: 24, on: () => { G.fadeTo(() => { const Hh = G.hallScene(stn); G.enterScene(Hh, Hh.escX - 40, Hh.escY + 30, Hh.retFn); G.P.a = 1.57; G.sceneJustIn = .6; }); return true; } });
  S.landing = { x: ex + 56, y: shaftY - 40 };
  S.draw = c => { for (const p of S.plats) platDynamic(S, p, c); for (const p of S.plats) for (const x of p.indX || []) { const dep = platDepartures(stn, p); const rows = dep.length ? dep.map((a, i) => [(i + 1) + ' ' + a.dest.slice(0, 22), G.etaTxt(a)]) : [['Check before you travel', '']]; const iy = p.side > 0 ? p.py + 18 : p.py + p.ph - 36; dotMatrix(c, x - 44, iy, 88, rows.slice(0, 3)); } };
  S.drawBack0 = null; S.update = dt => { const items = []; for (const p of S.plats) platItems(S, p, items); S.items = items; };
  S.finish(); G.tscenes.set(key, S); return S; };

// ---------- ticket hall at street level (tube stations) — gates, machines, status board, escalators down
G.hallScene = (stn) => { const key = 'hall:' + stn.id; if (G.tscenes.has(key)) return G.tscenes.get(key);
  const W = 640, shaft = 220, H = shaft + 420, hasNR = stn.lines.some(L => L.t === 'nr'); const S = new SScene(W, H, { name: stn.n + ' station', zoom: 1.75, base: '#16171a', hall: stn.id }); const lines = stn.lines.filter(L => L.t !== 'nr'); const deep = lines.some(L => { const k = G.platType(stn, L); return k === 'deep' || k === 'psd'; });
  const gy = shaft + 190, gx0 = W / 2 - 150; S.gy = gy;
  S.deco(c => { tiles(c, 16, shaft, W - 32, H - shaft - 16, '#d8d2c2', 16, 16, 'rgba(0,0,0,.07)', false); c.fillStyle = '#2b2e35'; c.fillRect(0, 0, W, 16); c.fillRect(0, 0, 16, H); c.fillRect(W - 16, 0, 16, H); c.fillRect(0, H - 16, W, 16);
    // frieze with roundels and name
    c.fillStyle = '#1d2b55'; c.fillRect(16, shaft, W - 32, 26); roundel(c, 60, shaft + 13, 10, stn.n); roundel(c, W - 60, shaft + 13, 10, stn.n); font(c, 9, true); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(stn.n.toUpperCase(), W / 2, shaft + 17); });
  S.solid(0, 0, W, 16, null); S.solid(0, 0, 16, H, null); S.solid(W - 16, 0, 16, H, null); S.solid(0, H - 16, W / 2 - 48, 16, null); S.solid(W / 2 + 48, H - 16, W / 2, 16, null); S.exit = { x: W / 2 - 48, w: 96, y: H - 22 };
  // escalator shaft (deep) or stairs (subsurface) going down
  const ex = W / 2 - 56; S.escX = ex + 56; S.escY = 30; S.solid(16, 16, ex - 8 - 16, shaft - 16, null); S.solid(ex + 120, 16, W - 16 - ex - 120, shaft - 16, null);
  S.deco(c => { c.fillStyle = '#25272c'; c.fillRect(16, 16, W - 32, shaft - 16); c.fillStyle = '#2f3238'; c.fillRect(ex - 8, 16, 136, shaft); for (let yy = 40; yy < shaft; yy += 46) { poster(c, ex - 40, yy, 26, 36, yy * 5 + 3); poster(c, ex + 134, yy, 26, 36, yy * 9 + 1); }
    if (deep) { for (let k = 0; k < 3; k++) { const bx = ex + k * 40; c.fillStyle = '#5c6168'; c.fillRect(bx, 16, 32, shaft); c.fillStyle = '#7d838b'; for (let yy = 18; yy < shaft + 16; yy += 6) c.fillRect(bx + 2, yy, 28, 3.6); c.fillStyle = '#c9a227'; c.fillRect(bx + 2, shaft + 12, 28, 2); c.fillStyle = '#111'; c.fillRect(bx - 4, 16, 4, shaft); c.fillRect(bx + 32, 16, 4, shaft); } c.fillStyle = '#f2e6b0'; for (let yy = 40; yy < shaft; yy += 50) { c.beginPath(); c.arc(ex + 36, yy, 2.2, 0, 7); c.arc(ex + 76, yy, 2.2, 0, 7); c.fill(); } }
    else { c.fillStyle = '#8c8a84'; c.fillRect(ex, 16, 112, shaft); c.fillStyle = '#6d6b66'; for (let yy = 16; yy < shaft + 16; yy += 7) c.fillRect(ex, yy, 112, 2); }
    sign(c, ex + 6, shaft + 30, 100, 9, '#0019a8', '#fff', '↑ ' + lines.map(G.lineName).join(' · '), 4.6); });
  if (deep) { S.belts.push({ x: ex, y: 16, w: 32, h: shaft, vx: 0, vy: 34 }, { x: ex + 40, y: 16, w: 32, h: shaft, vx: 0, vy: -34 }, { x: ex + 80, y: 16, w: 32, h: shaft, vx: 0, vy: -34 }); S.solid(ex + 32, 16, 8, shaft - 6, null); S.solid(ex + 72, 16, 8, shaft - 6, null); }
  S.zones.push({ x: ex, y: 16, w: 112, h: 18, on: () => { G.fadeTo(() => { const U = G.ugScene(stn); G.enterScene(U, U.landing.x, U.landing.y, null); G.P.a = -1.57; G.sceneJustIn = .6; }); return true; } });
  // gate line
  const gateCol = (c, x, y) => { c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(x + 1.5, y + 1.5, 6, 22); c.fillStyle = '#c9ced3'; c.fillRect(x, y, 6, 22); c.fillStyle = '#ffd24a'; c.fillRect(x + 1, y + 3, 4, 4); c.fillStyle = '#1b1b1b'; c.fillRect(x + 1, y + 9, 4, 3); };
  S.solid(16, gy, gx0 - 16, 8, (c, x, y, w, h) => { c.fillStyle = '#9aa6b0'; c.fillRect(x, y, w, h); c.fillStyle = '#5b6a78'; c.fillRect(x, y, w, 2); }); S.solid(gx0 + 300, gy, W - 16 - gx0 - 300, 8, (c, x, y, w, h) => { c.fillStyle = '#9aa6b0'; c.fillRect(x, y, w, h); c.fillStyle = '#5b6a78'; c.fillRect(x, y, w, h); });
  S.gates = []; for (let i = 0; i <= 6; i++) { const px = gx0 + i * 50 - 3; S.solid(px, gy - 7, 6, 22, (c, x, y) => gateCol(c, x, y)); } for (let i = 0; i < 6; i++) { const gp = [gx0 + i * 50 + 3, gy, 44, 6]; S.gates.push(gp); S.deco(c => { c.fillStyle = i === 5 ? '#4a7ac8' : '#c8102e'; c.fillRect(gp[0] + 4, gy + 1, 36, 3); }); }
  S.item(gx0, gy + 16, 300, 22, 'Tap in — contactless', () => G.tapIn(stn), { cond: () => !G.st.ticket });
  // ticket machines and help point, line status board, network map
  for (let i = 0; i < 4; i++) S.solid(W - 40, gy + 50 + i * 24, 18, 16, (c, x, y) => { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + 2, y + 2, 18, 16); c.fillStyle = '#2b4a8a'; c.fillRect(x, y, 18, 16); c.fillStyle = '#9fd8ff'; c.fillRect(x + 3, y + 2, 12, 6); c.fillStyle = '#ffd24a'; c.fillRect(x + 4, y + 10, 6, 2); });
  S.item(W - 70, gy + 44, 54, 100, 'Ticket machine — Day pass £8.50', () => G.menu('Ticket machine', [{ t: 'Day travelcard', d: 'Unlimited travel today', p: 8.5, fn: () => { if (!G.pay(8.5, 'Day pass')) return false; G.st.dayPass = Math.floor(G.st.time / 1440); G.toast('Day pass loaded onto your card.'); } }, { t: 'Check daily cap', d: 'Spent today £' + (G.st.cap ? G.st.cap.spent.toFixed(2) : '0.00') + ' of £8.50' }]));
  S.deco(c => { c.fillStyle = '#f4f1e6'; c.fillRect(28, gy + 50, 60, 42); c.strokeStyle = '#333'; c.strokeRect(28, gy + 50, 60, 42); const ls = G.lines.filter(L => L.t !== 'nr' && L.id !== 'NBK').slice(0, 7); ls.forEach((L, i) => { c.fillStyle = lineCol(L); c.fillRect(31, gy + 53 + i * 5.5, 4, 4); font(c, 3.4, false); c.fillStyle = '#111'; c.textAlign = 'left'; c.fillText(L.n.replace(' line', ''), 37, gy + 56.4 + i * 5.5); c.fillText('Good service', 64, gy + 56.4 + i * 5.5); }); });
  S.item(24, gy + 46, 68, 50, 'Network map', () => G.openTransportMap && G.openTransportMap(stn.id));
  S.deco(c => { wayOut(c, W / 2 - 17, H - 40, '↓'); });
  for (let i = 0; i < 6 * (G.popDensity ? G.popDensity() : 1); i++) S.npc(pick(['commuter', 'commuter', 'tourist', 'student', 'office']), 60 + rnd() * (W - 120), gy + 50 + rnd() * 150, 'wander', { range: 140 });
  S.npc('police', gx0 + 330, gy + 40, 'stand'); S.npc('office', gx0 - 24, gy + 30, 'stand');
  S.retFn = hasNR ? () => { const C = G.nrScene(stn); G.fadeTo(() => { G.enterScene(C, C.ugX, C.ugY - 30, C.retFn); G.P.a = -1.57; G.sceneJustIn = .5; }); } : () => { const d = stn.door; G.leaveScene({ x: d.x + d.nx * 14, y: d.y + d.ny * 14 }); G.P.vx = G.P.vy = 0; };
  S.update = dt => { const P = G.P, st = G.st; const north = P.sy < gy - 2; S.solids = (st.ticket || north) ? S.baseSolids : S.baseSolids.concat(S.gates); if (north) S.north = true; if (st.ticket && S.north && P.sy > gy + 20) { S.north = false; st.ticket = null; G.toast('Tap out — journey complete.'); st.trips = (st.trips || 0) + 1; G.sfx && G.sfx('beep'); G.onTripDone && G.onTripDone(stn); } };
  S.finish(); G.tscenes.set(key, S); return S; };

// ---------- National Rail: concourse with shops, departure board and gate line; terminal or through platforms
G.nrScene = (stn) => { const key = 'nr:' + stn.id; if (G.tscenes.has(key)) return G.tscenes.get(key);
  const nr = stn.lines.filter(L => L.t === 'nr'), terms = nr.filter(L => G.platType(stn, L) === 'terminus'), thru = nr.filter(L => G.platType(stn, L) !== 'terminus'); const hasUG = stn.lines.some(L => L.t !== 'nr');
  const CX = 520, maxTL = Math.max(...nr.map(trainLen)), PL = maxTL + 200, X0 = CX + 40, W = X0 + PL + 40; const nT = terms.length ? ({ WAT: 8, VIC: 8, LST: 8, KGX: 8, EUS: 8 }[stn.id] || 6) : 0; let y = 24; const S0 = { plats: [] };
  const S = new SScene(W, 10, { name: stn.n + ' station', zoom: 1.6, base: '#1b1c1f' }); S.pl = { stn: stn.id, lines: nr };
  // terminal platform roads: islands between pairs of tracks, buffer stops at the concourse end
  const termPl = []; if (nT) { for (let k = 0; k < nT; k++) { const isl = Math.floor(k / 2), up = k % 2 === 0; const ty = 24 + isl * 252 + (up ? 24 : 24 + 48 + 144 + 0); const py = up ? ty + 24 : ty - 24 - 144; termPl.push({ k, ty, py: up ? ty + 24 : py, side: up ? 1 : -1 }); } y = 24 + Math.ceil(nT / 2) * 252; }
  const thruBlocks = []; for (const L of thru) { thruBlocks.push({ L, y0: y }); y += 56 + 96 + 24 + 56 + 24 + 96 + 40; }
  const H = Math.max(y + 40, 900); S.h = H;
  S.deco(c => { c.fillStyle = '#c9c4b6'; c.fillRect(16, 16, CX - 16, H - 32); speckle(c, 16, 16, CX - 16, H - 32, hash(stn.id), ['#b9b3a4', '#d6d0c1', '#a9a395'], (CX * H) / 40); c.strokeStyle = 'rgba(0,0,0,.06)'; for (let xx = 16; xx < CX; xx += 48) { c.beginPath(); c.moveTo(xx, 16); c.lineTo(xx, H - 16); c.stroke(); } c.fillStyle = '#34373e'; c.fillRect(0, 0, W, 16); c.fillRect(0, 0, 16, H); c.fillRect(0, H - 16, W, 16); c.fillRect(W - 16, 0, 16, H); });
  S.solid(0, 0, W, 16, null); S.solid(0, 0, 16, H, null); S.solid(0, H - 16, CX / 2 - 60, 16, null); S.solid(CX / 2 + 60, H - 16, W, 16, null); S.solid(W - 16, 0, 16, H, null); S.exit = { x: CX / 2 - 60, w: 120, y: H - 22 };
  // shops along the concourse wall (invented names)
  const shopK = ['cafe', 'conv', 'rest', 'cafe', 'shop', 'conv']; const shops = []; for (let i = 0, yy = 60; yy < H - 260; i++, yy += 130) { const k = shopK[i % shopK.length], nm = G.NAMES[k][(hash(stn.id) + i) % G.NAMES[k].length]; shops.push([yy, k, nm]); S.solid(16, yy, 70, 100, (c, x, y2, w, h) => { c.fillStyle = '#3b3f46'; c.fillRect(x, y2, w, h); c.fillStyle = '#e9e3d0'; c.fillRect(x + 6, y2 + 6, w - 12, h - 12); c.fillStyle = ['#1e5a3a', '#7a1f2a', '#203a7a', '#5a3a1a'][i % 4]; c.fillRect(x + w - 8, y2, 8, h); c.save(); c.translate(x + w - 2, y2 + h / 2); c.rotate(-Math.PI / 2); font(c, 5.4, true); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(nm, 0, 0); c.restore(); F.counter(c, x + 10, y2 + 30, 14, 40, '#8a6a48'); });
    S.item(86, yy + 20, 26, 60, nm, () => k === 'shop' ? G.clothesMenu() : G.foodMenu(nm, k === 'conv' ? [{ t: 'Bottled water', d: '+15 stamina', p: 1.5, h: 2, s: 15 }, { t: 'Meal deal', d: '+30 health', p: 4.5, h: 30, s: 5 }, { t: 'Newspaper', d: 'Something to read', p: 1.8, h: 1, s: 0 }] : [{ t: 'Coffee', d: '+25 stamina', p: 3.2, h: 0, s: 25 }, { t: 'Pastry', d: '+12 health', p: 2.6, h: 12, s: 0 }, { t: 'Hot meal', d: '+35 health', p: 8, h: 35, s: 5 }])); S.npc('shopkeeper', 40, yy + 50, 'stand'); }
  // gate line along the platform ends
  const gx = CX - 8; S.gx = gx; const gaps = []; const allPl = [];
  // build platforms
  termPl.forEach((t, k) => { const p = addPlatform(S, { lines: terms, j: new Map(terms.map(L => [L, L.stops.findIndex(s => s.id === stn.id)])), sgn: new Map(terms.map(L => [L, 1])), dirG: 1, travel: -1, kind: 'surface', x0: X0, x1: X0 + PL, ty: t.ty, py: t.py, ph: 144, side: t.side, num: k + 1, term: true, slot: k, nTerm: nT, bufX: X0 + 8 }, stn); allPl.push(p); if (!gaps.some(q => q[0] === p.py + 20)) gaps.push([p.py + 20, p.py + p.ph - 20]); });
  thruBlocks.forEach(b => { const L = b.L, j = new Map([[L, L.stops.findIndex(s => s.id === stn.id)]]), sg = new Map([[L, 1]]); const kind = G.platType(stn, L); const yA = b.y0 + 56, tA = yA + 96 + 24, tB = tA + 56, yB = tB + 24; const pA = addPlatform(S, { lines: [L], j, sgn: sg, dirG: 1, travel: 1, kind: kind === 'sub' ? 'sub' : 'surface', x0: X0, x1: X0 + PL, ty: tA, py: yA, ph: 96, side: -1, num: allPl.length + 1 }, stn); const pB = addPlatform(S, { lines: [L], j, sgn: sg, dirG: -1, travel: -1, kind: kind === 'sub' ? 'sub' : 'surface', x0: X0, x1: X0 + PL, ty: tB, py: yB, ph: 96, side: 1, num: allPl.length + 2 }, stn); pA.bound = boundName(stn, L, 1); pB.bound = boundName(stn, L, -1); allPl.push(pA, pB); gaps.push([yA + 16, yA + 80], [yB + 16, yB + 80]); });
  S.plats = allPl; for (const p of allPl) S.solid(p.x1, p.py, W - p.x1, p.ph, null); S.deco(c => { c.fillStyle = '#bdb8aa'; c.fillRect(CX, 16, 44, H - 32); });
  // buffer stops
  for (const p of allPl) if (p.term) S.deco(c => { c.fillStyle = '#2b2b2b'; c.fillRect(p.bufX - 6, p.ty - 20, 10, 40); c.fillStyle = '#d4202a'; c.fillRect(p.bufX + 4, p.ty - 16, 6, 32); c.fillStyle = '#ffd24a'; c.fillRect(p.bufX + 4, p.ty - 3, 6, 6); });
  // wall between concourse and tracks, with gate gaps at each platform
  { let cur = 16; const gs = gaps.slice().sort((a, b) => a[0] - b[0]); S.gates = []; for (const [a, b] of gs) { S.solid(gx, cur, 12, a - cur, null); S.deco(c => { c.fillStyle = '#4b4f57'; c.fillRect(gx, cur, 12, a - cur); }); for (let yy = a; yy + 12 <= b; yy += 14) { S.solid(gx, yy, 12, 3, (c, x, y2) => { c.fillStyle = '#c9ced3'; c.fillRect(x, y2, 12, 3); c.fillStyle = '#ffd24a'; c.fillRect(x + 4, y2, 3, 3); }); S.gates.push([gx + 2, yy + 3, 8, 11]); } cur = b; } S.solid(gx, cur, 12, H - cur, null); S.deco(c => { c.fillStyle = '#4b4f57'; c.fillRect(gx, cur, 12, H - cur); }); }
  allPl.forEach(p => { const yy = p.side > 0 ? p.py + 4 : p.py + p.ph - 24; S.deco(c => { sign(c, gx - 30, yy, 26, 20, '#0d2240', '#fff', String(p.num), 12); }); S.item(gx - 34, yy - 4, 34, 28, 'Tap in — platform ' + p.num, () => G.tapIn(stn), { cond: () => !G.st.ticket }); });
  // shed roof (termini): ridge-and-furrow glazing over the platforms, drawn translucent above trains
  if (nT) S.front.push(c => { const y0 = 16, y1 = 24 + Math.ceil(nT / 2) * 252; c.fillStyle = 'rgba(210,225,235,.10)'; c.fillRect(X0 - 30, y0, PL + 60, y1 - y0); c.strokeStyle = 'rgba(40,50,60,.35)'; c.lineWidth = 1.4; for (let xx = X0 - 30; xx < X0 + PL + 30; xx += 64) { c.beginPath(); c.moveTo(xx, y0); c.lineTo(xx, y1); c.stroke(); } c.lineWidth = .6; c.strokeStyle = 'rgba(40,50,60,.22)'; for (let yy = y0; yy < y1; yy += 32) { c.beginPath(); c.moveTo(X0 - 30, yy); c.lineTo(X0 + PL + 30, yy); c.stroke(); } });
  for (const p of allPl) if (p.term) for (let xx = X0 + 120; xx < X0 + PL - 40; xx += 144) for (const cy of [p.side > 0 ? p.py + 34 : p.py + p.ph - 34]) { S.solid(xx - 3, cy - 3, 6, 6, null); S.deco(c => { c.fillStyle = '#2f4a5e'; c.beginPath(); c.arc(xx, cy, 3.4, 0, 7); c.fill(); }); }
  // overhead line equipment for electrified overhead routes
  S.front.push(c => { for (const p of allPl) { const L = p.lines[0]; if (!/^(GA|LN|AV|C2|TL)$/.test(L.id)) continue; c.strokeStyle = 'rgba(30,30,30,.55)'; c.lineWidth = .7; c.beginPath(); c.moveTo(p.x0 - 40, p.ty - 1); c.lineTo(p.x1 + 40, p.ty - 1); c.stroke(); } });
  // concourse: departure board, Waterloo-style clock, seating, Underground entrance
  const bx = 150, by = 60; S.draw = c => { for (const p of allPl) platDynamic(S, p, c); const rows = []; for (const p of allPl) for (const a of platDepartures(stn, p, 2)) rows.push([a, p]); rows.sort((a, b) => a[0].eta - b[0].eta);
    c.fillStyle = '#0d0f13'; c.fillRect(bx, by, 300, 14 + 7 * 10); c.strokeStyle = '#5a5e66'; c.strokeRect(bx, by, 300, 14 + 7 * 10); font(c, 5.6, true); c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText('Departures', bx + 4, by + 8); c.textAlign = 'right'; c.fillText(hhmm(G.st.time), bx + 296, by + 8);
    rows.slice(0, 7).forEach(([a, p], i) => { const y2 = by + 18 + i * 10, dep = G.st.time + Math.max(0, a.eta / 60 + (a.here ? 0 : (a.tr.line.mode.dw[0] / 60))); font(c, 5, true); c.textAlign = 'left'; c.fillStyle = '#ffcf3a'; c.fillText(hhmm(dep), bx + 4, y2); c.fillStyle = '#fff'; c.fillText(a.dest.slice(0, 30), bx + 36, y2); c.fillStyle = lineCol(a.L); c.fillRect(bx + 190, y2 - 5, 3, 6); c.fillStyle = '#c8cdd4'; font(c, 4.4, false); c.fillText(a.L.n, bx + 196, y2); c.textAlign = 'right'; font(c, 5, true); c.fillStyle = '#ffcf3a'; c.fillText(String(p.num), bx + 262, y2); c.fillStyle = a.delayed ? '#ff7a50' : '#7fe08a'; c.fillText(a.here ? 'Boarding' : a.delayed ? 'Delayed' : 'On time', bx + 296, y2); }); if (!rows.length) { font(c, 5, true); c.fillStyle = '#ffcf3a'; c.textAlign = 'left'; c.fillText('Please check later for service updates', bx + 4, by + 26); }
    if (stn.id === 'WAT') { const cx = 300, cy = 300; c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.arc(cx + 3, cy + 4, 15, 0, 7); c.fill(); c.fillStyle = '#2a3a2a'; c.beginPath(); c.arc(cx, cy, 15, 0, 7); c.fill(); c.fillStyle = '#c9a227'; c.beginPath(); c.arc(cx, cy, 12, 0, 7); c.fill(); c.fillStyle = '#f6f2e4'; c.beginPath(); c.arc(cx, cy, 10, 0, 7); c.fill(); const t = G.st.time; c.strokeStyle = '#111'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(t / 720 * 6.283) * 5.5, cy - Math.cos(t / 720 * 6.283) * 5.5); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(t / 60 * 6.283) * 8.5, cy - Math.cos(t / 60 * 6.283) * 8.5); c.stroke(); }
    for (const p of allPl) { const dep = platDepartures(stn, p, 1)[0]; const iy = p.side > 0 ? p.py + 30 : p.py + p.ph - 48; c.fillStyle = '#0d0f13'; c.fillRect(X0 + 30, iy, 80, 16); font(c, 4.4, true); c.fillStyle = '#ffcf3a'; c.textAlign = 'left'; c.fillText(dep ? hhmm(G.st.time + dep.eta / 60) + ' ' + dep.dest.slice(0, 22) : 'Not in service', X0 + 33, iy + 6.5); c.fillStyle = '#c8cdd4'; c.fillText(dep ? (dep.here ? 'Doors open · ' : '') + G.nCars(dep.L) + ' coaches' : '', X0 + 33, iy + 13); } };
  for (let i = 0; i < 3; i++) S.solid(230 + i * 70, 420, 46, 9, (c, x, y2, w, h) => bench(c, x, y2, w, h, '#5a5f66'));
  if (hasUG) { const ux = 140, uy = H - 150; S.ugX = ux + 40; S.ugY = uy + 20; S.deco(c => { c.fillStyle = '#26282c'; c.fillRect(ux, uy, 80, 60); c.fillStyle = '#7d7a72'; for (let yy = uy + 4; yy < uy + 60; yy += 6) c.fillRect(ux + 6, yy, 68, 3); roundel(c, ux + 40, uy - 12, 10, 'Underground'); }); S.solid(ux - 6, uy, 6, 60, null); S.solid(ux + 80, uy, 6, 60, null); S.zones.push({ x: ux, y: uy + 30, w: 80, h: 30, on: () => { G.fadeTo(() => { const Hh = G.hallScene(stn); G.enterScene(Hh, Hh.w / 2, Hh.h - 40, Hh.retFn); G.P.a = -1.57; G.sceneJustIn = .6; }); return true; } }); }
  for (let i = 0; i < 16 * (G.popDensity ? G.popDensity() : 1); i++) S.npc(pick(['commuter', 'commuter', 'tourist', 'student', 'office']), 120 + rnd() * (CX - 200), 100 + rnd() * (H - 300), 'wander', { range: 220 });
  for (const p of allPl) for (let i = 0; i < 3; i++) S.npc(pick(['commuter', 'office', 'tourist']), X0 + 100 + rnd() * (PL - 200), p.py + p.ph * (.3 + rnd() * .4), 'wander', { range: 160 });
  S.retFn = () => { const d = stn.door; G.leaveScene({ x: d.x + d.nx * 14, y: d.y + d.ny * 14 }); G.P.vx = G.P.vy = 0; };
  S.update = dt => { const P = G.P, st = G.st; const items = []; for (const p of allPl) platItems(S, p, items); S.items = items.concat(S.baseItems || []); const inside = P.sx > gx + 12; S.solids = (st.ticket || inside) ? S.baseSolids : S.baseSolids.concat(S.gates); if (inside) S.north = true; if (st.ticket && S.north && P.sx < gx - 20) { S.north = false; st.ticket = null; G.toast('Tap out — journey complete.'); st.trips = (st.trips || 0) + 1; G.sfx && G.sfx('beep'); G.onTripDone && G.onTripDone(stn); } };
  S.finish(); S.baseItems = S.items.slice(); G.tscenes.set(key, S); return S; };

// ---------- entering a station from the street
G.enterStation = (stn) => { const nr = stn.lines.some(L => L.t === 'nr'); const S = nr ? G.nrScene(stn) : G.hallScene(stn); const ret = S.retFn; G.fadeTo(() => { G.enterScene(S, nr ? S.exit.x + S.exit.w / 2 : S.w / 2, S.h - 46, ret); G.P.a = -1.57; G.sceneJustIn = .5; }); };
G.platScene = (stn, L) => L.t === 'nr' ? G.nrScene(stn) : G.ugScene(stn);
G.gotoPlatform = (stn, L) => { const S = G.platScene(stn, L); const p = S.plats.find(q => q.lines.includes(L)) || S.plats[0]; G.enterScene(S, p.cx, p.py + p.ph / 2, null); G.sceneJustIn = .5; };
G.platformMenu = (stn) => G.enterStation(stn);

// ---------- train interiors, one scene per simulated train, built from the stock's real layout
function moquette(c, x, y, w, h, pal, seed) { const r = G.rng(seed); c.fillStyle = pal[0]; c.fillRect(x, y, w, h); for (let yy = y + .6; yy < y + h; yy += 2.2) for (let xx = x + ((yy * 7 | 0) % 2 ? .6 : 1.7); xx < x + w; xx += 2.2) { const k = r(); if (k < .5) continue; c.fillStyle = pal[1 + Math.floor(k * 10) % (pal.length - 1)]; c.fillRect(xx, yy, 1, 1); } }
G.trainScene = (tr) => { if (tr.scene) return tr.scene; const L = tr.line, K = G.stockOf(L), n = G.nCars(L), cl = Math.round(K.len * M), cw = Math.round(K.wid * M), gap = 12, OUT = 180, PAD = 40;
  const W = PAD * 2 + n * cl + (n - 1) * gap, H = cw + OUT * 2, y0 = OUT, y1 = OUT + cw, cy = (y0 + y1) / 2, tw = 3, sd = 8, lu = L.t === 'tube';
  const S = new SScene(W, H, { name: G.lineName(L) + ' — ' + K.n, zoom: 2.6, base: 'rgba(0,0,0,0)', isTrain: true }); S.train = tr; S.cars = []; const carX = i => W - PAD - (i + 1) * cl - i * gap;
  const seats = [], poles = []; const pc = K.pole;
  for (let i = 0; i < n; i++) { const X = carX(i), cab0 = i === n - 1 ? 34 : 0, cab1 = i === 0 ? 34 : 0; S.cars.push(X); const ends = [X + cab0 + tw, X + cl - cab1 - tw];
    // shell, floor, cabs, end walls / gangways
    S.solid(X, y0, cl, tw, null); S.solid(X, y1 - tw, cl, tw, null);
    S.deco(c => { c.fillStyle = K.floor; c.fillRect(X, y0, cl, cw); speckle(c, X, y0, cl, cw, i * 17 + 3, ['rgba(255,255,255,.12)', 'rgba(0,0,0,.18)'], cl * cw / 18); c.fillStyle = K.wall; c.fillRect(X, y0, cl, tw); c.fillRect(X, y1 - tw, cl, tw); c.fillStyle = 'rgba(150,190,210,.9)'; for (const [f, dw] of K.doors) { } });
    for (const [side, cx0] of [[-1, X], [1, X + cl]]) { const isCab = side < 0 ? cab0 : cab1; const ex = side < 0 ? X : X + cl - tw; if (isCab) { const cx1 = side < 0 ? X : X + cl - isCab; S.solid(cx1, y0, isCab, cw, (c, x, y, w, h) => { c.fillStyle = '#2a2d33'; c.fillRect(x, y, w, h); c.fillStyle = '#4a4f58'; c.fillRect(side < 0 ? x + 10 : x + 4, y + 6, w - 14, h - 12); c.fillStyle = '#1c2a3a'; c.fillRect(side < 0 ? x : x + w - 5, y + 4, 5, h - 8); c.fillStyle = '#7fd8a0'; c.fillRect(side < 0 ? x + 14 : x + 8, y + h / 2 - 3, 6, 2); c.fillStyle = '#c84a3a'; c.fillRect(side < 0 ? x + 20 : x + 14, y + h / 2 + 2, 3, 3); c.fillStyle = K.wall; c.fillRect(side < 0 ? x + w - 2 : x, y, 2, h); c.fillStyle = '#8a8f96'; c.fillRect(side < 0 ? x + w - 2 : x, y + h / 2 - 7, 2, 14); }); continue; }
      const gw = K.gang ? 22 : 0; S.solid(ex, y0, tw, (cw - gw) / 2, null); S.solid(ex, y0 + (cw + gw) / 2, tw, (cw - gw) / 2, null); if (!K.gang) S.solid(ex, y0, tw, cw, null);
      S.deco(c => { c.fillStyle = K.wall; c.fillRect(ex, y0, tw, cw); if (gw) { c.fillStyle = K.floor; c.fillRect(ex, y0 + (cw - gw) / 2, tw, gw); } else { c.fillStyle = '#8f949b'; c.fillRect(ex, cy - 6, tw, 12); c.fillStyle = 'rgba(160,200,220,.8)'; c.fillRect(ex + .5, cy - 3, tw - 1, 6); } }); }
    if (K.gang && i < n - 1) { const gx = X - gap; S.solid(gx, y0, gap, (cw - 22) / 2, null); S.solid(gx, y0 + (cw + 22) / 2, gap, (cw - 22) / 2, null); S.deco(c => { c.fillStyle = '#2b2d31'; c.fillRect(gx, y0 + (cw - 26) / 2, gap, 26); c.fillStyle = K.floor; c.fillRect(gx, y0 + (cw - 22) / 2, gap, 22); c.fillStyle = 'rgba(0,0,0,.35)'; for (let k = 1; k < gap; k += 2) { c.fillRect(gx + k, y0 + (cw - 26) / 2, .8, 2); c.fillRect(gx + k, y0 + (cw + 22) / 2, .8, 2); } }); }
    // doors: leaves in the wall, yellow-edged thresholds; layout keeps vestibules clear
    const zones = K.doors.map(([f, dw]) => [X + cl * f - dw * M / 2 - 5, X + cl * f + dw * M / 2 + 5, X + cl * f, dw * M]);
    S.deco(c => { for (const [a, b, dx, dw] of zones) for (const yy of [y0, y1 - tw]) { c.fillStyle = '#9aa1a9'; c.fillRect(dx - dw / 2, yy, dw, tw); c.fillStyle = '#ffd24a'; c.fillRect(dx - dw / 2, yy === y0 ? yy + tw : yy - 1.2, dw, 1.2); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(dx - .3, yy, .6, tw); } });
    // seats
    const segs = []; let cur = ends[0]; for (const [a, b] of zones) { if (a > cur + 4) segs.push([cur, a]); cur = b; } if (ends[1] > cur + 4) segs.push([cur, ends[1]]);
    segs.forEach((sg, si2) => { const len = sg[1] - sg[0], mid = si2 > 0 && si2 < segs.length - 1;
      if (K.seat === 'trans') { const per = 13; for (let xx = sg[0] + 2, row = 0; xx + per <= sg[1]; xx += per, row++) for (const top of [true, false]) for (let k = 0; k < 2; k++) { const yy = top ? y0 + tw + k * 7.6 : y1 - tw - 7.6 - k * 7.6; seats.push({ x: xx, y: yy, w: 10, h: 7.6, a: row % 2 ? 0 : Math.PI, tr: 1 }); } }
      else if (K.seat === 'mix' && mid && len > 70) { const bays = [sg[0] + len * .22, sg[0] + len * .78]; for (const bx of bays) for (const top of [true, false]) for (const fx of [-12, 4]) for (let k = 0; k < 2; k++) { const yy = top ? y0 + tw + k * 8 : y1 - tw - 8 - k * 8; seats.push({ x: bx + fx, y: yy, w: 8, h: 8, a: fx < 0 ? 0 : Math.PI, tr: 1 }); } for (const top of [true, false]) for (let xx = sg[0] + 2; xx + 8 <= sg[1]; xx += 8.4) { if (bays.some(bx => xx + 8 > bx - 13 && xx < bx + 13)) continue; seats.push({ x: xx, y: top ? y0 + tw : y1 - tw - sd, w: 8, h: sd, a: top ? Math.PI / 2 : -Math.PI / 2 }); } }
      else { const wcHere = K.wc && (i === 1 || i === n - 2) && si2 === 1; for (const top of [true, false]) { const nseat = Math.floor((len - 2) / 8.4); for (let q = 0; q < nseat; q++) { const xx = sg[0] + 1 + q * 8.4; if (wcHere && !top && q < 3) continue; seats.push({ x: xx, y: top ? y0 + tw : y1 - tw - sd, w: 8, h: sd, a: top ? Math.PI / 2 : -Math.PI / 2, pri: lu && (q === 0 || q === nseat - 1) }); } if (K.gang && len > 60) poles.push([sg[0] + len / 2, top ? y0 + tw + sd + 2.5 : y1 - tw - sd - 2.5]); }
        if (wcHere) S.deco(c => { const xx = sg[0] + 1, yy = y1 - tw - sd; c.fillStyle = '#3a4a6a'; c.fillRect(xx, y1 - tw - 3, 25, 3); c.fillStyle = '#1f62c8'; c.fillRect(xx + 6, yy - 6, 12, 12); c.strokeStyle = '#fff'; c.lineWidth = .9; c.beginPath(); c.arc(xx + 12, yy + 1.5, 3, 0, 7); c.moveTo(xx + 11, yy - 4); c.lineTo(xx + 11, yy + 1); c.lineTo(xx + 15, yy + 1); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(xx + 11, yy - 5, .9, 0, 7); c.fill(); }); } });
    for (const [a, b, dx, dw] of zones) if (dw > 20) poles.push([dx, cy]);
  }
  for (const st of seats) S.solid(st.x, st.y, st.w, st.h, null);
  S.deco(c => { for (const st of seats) { c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(st.x + .6, st.y + .6, st.w, st.h); moquette(c, st.x, st.y, st.w, st.h, st.pri ? ['#1d3f8c', '#7fb2e8', '#f2c230'] : K.moq, (st.x * 7 + st.y) | 0); c.fillStyle = 'rgba(0,0,0,.4)'; if (st.tr) { c.fillRect(st.a === 0 ? st.x : st.x + st.w - 1.6, st.y, 1.6, st.h); } else { c.fillRect(st.x, st.a > 0 ? st.y : st.y + st.h - 1.8, st.w, 1.8); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(st.x + st.w - .5, st.y, .5, st.h); } } });
  for (const [px, py] of poles) S.solid(px - 1.4, py - 1.4, 2.8, 2.8, null);
  // ceiling layer: handrails, poles, lights, route diagrams and car-end displays (drawn above passengers)
  const stops = L.stops.filter(q => !q.portal);
  S.front.push(c => { c.strokeStyle = pc; c.lineWidth = 1; for (let i = 0; i < n; i++) { const X = S.cars[i]; c.beginPath(); c.moveTo(X + 6, y0 + tw + sd + 1.5); c.lineTo(X + cl - 6, y0 + tw + sd + 1.5); c.moveTo(X + 6, y1 - tw - sd - 1.5); c.lineTo(X + cl - 6, y1 - tw - sd - 1.5); c.stroke();
      c.fillStyle = 'rgba(255,252,235,.10)'; c.fillRect(X + 8, cy - 7, cl - 16, 14); c.fillStyle = 'rgba(255,252,240,.55)'; if (K.deep) for (let xx = X + 14; xx < X + cl - 24; xx += 30) { c.fillRect(xx, cy - 5.5, 22, 1.2); c.fillRect(xx, cy + 4.3, 22, 1.2); } else { c.fillRect(X + 10, cy - 5.5, cl - 20, 1.1); c.fillRect(X + 10, cy + 4.4, cl - 20, 1.1); }
      // route diagram strips above the windows (dots = stations, the next one highlighted)
      const si = tr.state === 'dwell' ? tr.si : tr.nsi != null ? tr.nsi : tr.si; for (const yy of [y0 + .6, y1 - 2.2]) for (let k = 0; k < 2; k++) { const rx = X + cl * (.18 + k * .5), rw = cl * .26; c.fillStyle = '#f7f7f2'; c.fillRect(rx, yy, rw, 1.8); c.fillStyle = lineCol(L); c.fillRect(rx + 1, yy + .7, rw - 2, .5); stops.forEach((q, qi) => { const qx = rx + 1 + (rw - 2) * (stops.length > 1 ? qi / (stops.length - 1) : .5); const isN = L.stops[si] && q.id === L.stops[si].id; c.fillStyle = isN ? (G.t % 1 < .6 ? '#e03c31' : '#fff') : '#fff'; c.beginPath(); c.arc(qx, yy + .95, isN ? .9 : .6, 0, 7); c.fill(); }); }
      // dot-matrix displays on the car end walls
      const nm = stnOf(L.stops[Math.min(L.stops.length - 1, Math.max(0, si))].id); const txt = tr.state === 'dwell' ? 'This is ' + nm.n : 'Next station: ' + (nm.portal ? G.destName(L, tr.dir, tr) : nm.n); for (const ex of [X + 6, X + cl - 34]) { c.fillStyle = '#0c0d10'; c.fillRect(ex, cy - 2.6, 28, 5.2); c.save(); c.beginPath(); c.rect(ex + .6, cy - 2.6, 26.8, 5.2); c.clip(); font(c, 3.4, true); c.fillStyle = '#ffa020'; c.textAlign = 'left'; const tw2 = c.measureText(txt).width; const sx = tw2 > 26 ? ex + 1 - ((G.t * 9) % (tw2 + 14)) + 0 : ex + 1; c.fillText(txt, sx, cy + 1.2); if (tw2 > 26) c.fillText(txt, sx + tw2 + 14, cy + 1.2); c.restore(); } }
    for (const [px, py] of poles) { c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(px + .8, py + 1, 1.5, 0, 7); c.fill(); c.fillStyle = pc; c.beginPath(); c.arc(px, py, 1.4, 0, 7); c.fill(); c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(px - .4, py - .4, .5, 0, 7); c.fill(); }
    if (tr.delayed && tr.state === 'dwell') { const X = S.cars[Math.floor(n / 2)]; c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(X + cl / 2 - 30, cy - 4, 60, 8); font(c, 3.6, true); c.fillStyle = '#ffa020'; c.textAlign = 'center'; c.fillText('Held at a red signal', X + cl / 2, cy + 1.3); } });
  // passengers
  const dens = G.popDensity ? G.popDensity() : 1; for (const st of seats) if (rnd() < .34 * dens) { const n2 = S.npc(pick(['commuter', 'office', 'student', 'tourist', 'commuter']), st.x + st.w / 2, st.y + st.h / 2, 'sit'); n2.a = st.tr ? st.a : st.a; }
  for (const [px, py] of poles) if (rnd() < .35 * dens) S.npc(pick(['commuter', 'tourist', 'student', 'office']), px + 4, py + 3, 'stand').a = Math.PI;
  // outside: tunnel lining, station platform, or the real city around the train
  const doorTop = (i, k) => { const X = S.cars[i], [f] = K.doors[k]; return X + cl * f; };
  S.back = c => { const pos = L.pos(tr.s, tr.dir), tun = pos[3]; const atStn = tr.state === 'dwell' || (tr.state === 'run' && (stopDist(L, tr, tr.si) < 900 || (tr.nsi != null && L.stops[tr.nsi] && stopDist(L, tr, tr.nsi) < 900)));
    const t = c.getTransform(), vwS = c.canvas.width / t.a, x0 = -t.e / t.a, x1 = x0 + vwS;
    if (tun) { const j = tr.state === 'dwell' || (tr.state === 'run' && stopDist(L, tr, tr.si) < stopDist(L, tr, tr.nsi != null ? tr.nsi : tr.si)) ? tr.si : tr.nsi; const sj = L.stops[j] ? stnOf(L.stops[j].id) : null; const d = sj && !sj.portal ? stopDist(L, tr, j) * (tr.state === 'run' && j === tr.nsi ? 1 : -1) : 1e9; const kind = sj && !sj.portal ? G.platType(sj, L) : 'deep';
      c.fillStyle = '#121316'; c.fillRect(x0, 0, vwS, H); const ph = (tr.s * WS) % 10000; c.fillStyle = '#26282c'; c.fillRect(x0, y0 - 40, vwS, 40); c.fillRect(x0, y1, vwS, 40); c.fillStyle = '#34373c'; const sp = K.deep ? 10 : 24; for (let xx = x0 - ((ph % sp) + sp) ; xx < x1; xx += sp) { c.fillRect(xx, y0 - 60, 1.6, 60); c.fillRect(xx, y1, 1.6, 60); } c.fillStyle = '#1b1d20'; for (const yy of [y0 - 30, y0 - 24, y1 + 22, y1 + 28]) c.fillRect(x0, yy, vwS, 1.4); c.fillStyle = '#ffdca0'; for (let xx = x0 - (ph % 240); xx < x1; xx += 240) { c.fillRect(xx, y0 - 14, 3, 2); c.fillRect(xx + 120, y1 + 12, 3, 2); }
      if (Math.abs(d) < 2200) { const PLW = trainLen(L) + 160, cxp = W / 2 + d; const a = cxp - PLW / 2, b = cxp + PLW / 2; const D = KDIM[kind] || KDIM.deep;
        c.save(); c.beginPath(); c.rect(a, 0, PLW, y0); c.clip(); if (kind === 'psd') tiles(c, a, y0 - D.ph - 4, PLW, D.ph, '#b9bcbf', 16, 16, 'rgba(0,0,0,.12)', false); else tiles(c, a, y0 - D.ph - 4, PLW, D.ph, '#c4beb0', 8, 8, 'rgba(0,0,0,.1)', false); c.fillStyle = '#e9e7e0'; c.fillRect(a, y0 - 9, PLW, 5); if (kind !== 'psd') tactile(c, a, y0 - 20, PLW, 7); tiles(c, a, y0 - D.ph - 60, PLW, 56, kind === 'sub' ? '#b8955e' : kind === 'psd' ? '#8d969d' : '#e9e2cc', kind === 'sub' ? 3.6 : 6, kind === 'sub' ? 1.2 : 3, 'rgba(70,60,40,.2)'); for (let xx = a + 70; xx < b - 40; xx += 320) roundel(c, xx, y0 - D.ph - 32, 14, sj.n); if (kind === 'psd') { c.fillStyle = 'rgba(170,210,225,.6)'; c.fillRect(a, y0 - 4, PLW, 3); }
        for (let k2 = 0; k2 < 5; k2++) { const px = a + 60 + ((k2 * 337 + hash(sj.id)) % (PLW - 120)); G.drawPerson(c, px, y0 - 30 - (k2 % 3) * 12, 1.57, G.person(G.rng(k2 + hash(sj.id)), 'commuter'), 0, false); } c.restore();
        c.save(); c.beginPath(); c.rect(a, y1, PLW, H - y1); c.clip(); tiles(c, a, y1 + 40, PLW, 56, kind === 'sub' ? '#b8955e' : '#e9e2cc', 6, 3, 'rgba(70,60,40,.2)'); for (let xx = a + 200; xx < b - 40; xx += 320) poster(c, xx, y1 + 52, 33, 22, xx | 0); c.restore(); } }
    else { const cars = G.trainCars(tr); const icar = clamp(Math.floor((W - PAD - (x0 + x1) / 2) / (cl + gap)), 0, n - 1), pose = cars[icar]; if (pose) { const ccx = S.cars[icar] + cl / 2; c.save(); c.translate(ccx, cy); c.rotate(-pose.a); c.scale(WS, WS); c.translate(-pose.x, -pose.y); const R = G.R; R.budget = 2; R.sc = 2; const vis = R.drawGround(c, { x: pose.x, y: pose.y }, vwS / WS * .8 + 80, vwS / WS * .8 + 80); for (const [qx, qy, ch] of vis) if (ch.ov) c.drawImage(ch.ov, qx * 512, qy * 512, 512, 512); c.restore(); c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(x0, 0, vwS, H); } } };
  S.update = dt => { const items = []; if (tr.state === 'dwell' && tr.door > .6) { const sj = stnOf(L.stops[tr.si].id); if (!sj.portal) for (let i = 0; i < n; i++) K.doors.forEach(([f, dw], k) => items.push({ x: S.cars[i] + cl * f - dw * M / 2, y: y0 + tw, w: dw * M, h: 12, label: 'Alight — ' + sj.n, fn: () => G.alight(tr, tr.si, false, i, k) })); } S.items = items; };
  S.doorPos = (i, k) => ({ x: doorTop(clamp(i, 0, n - 1), clamp(k, 0, K.doors.length - 1)), y: y0 + tw + 14 });
  S.finish(); tr.scene = S; return S; };

G.boardTrain = (tr, car, k) => { const L = tr.line, S = G.trainScene(tr); const n = G.nCars(L); G.fadeTo(() => { G.P.train = tr; const p = S.doorPos(car != null ? car : Math.floor(n / 2), k != null ? k : 1); G.enterScene(S, p.x, p.y, null); G.P.a = 1.57; G.sceneJustIn = .5; G.toast(G.lineName(L) + ' to ' + G.destName(L, G.svcDir(tr), tr)); G.say('This is a ' + G.lineName(L) + ' service to ' + G.destName(L, G.svcDir(tr), tr) + '.'); G.st.rides = (G.st.rides || 0) + 1; G.onBoard && G.onBoard(tr); }); };
G.alight = (tr, si, forced, car, k) => { const L = tr.line; let j = si; while (L.stops[j] && L.stops[j].portal) j -= tr.dir || 1; j = clamp(j, 0, L.stops.length - 1); const stn = G.stn[L.stops[j].id]; if (!stn) return;
  const run = () => { G.P.train = null; const S = G.platScene(stn, L); const g = (pl) => pl.lines.includes(L) && (pl.term || (j === 0 || j === L.stops.length - 1) || tr.dir * pl.sgn.get(L) === pl.dirG); const p = S.plats.find(q => g(q) && (!q.term || tr.id % q.nTerm === q.slot)) || S.plats.find(g) || S.plats[0]; const TL = trainLen(L);
    const xf = p.term ? p.bufX + 48 : p.cx + p.travel * TL / 2, tv = p.term ? -1 : p.travel; const ds = doorXs(L, xf, tv); const d = ds.find(q => q.car === car && q.k === k) || ds[Math.floor(ds.length / 2)]; const yy = p.side > 0 ? p.py + 22 : p.py + p.ph - 22;
    G.enterScene(S, clamp(d.x, p.x0 + 10, p.x1 - 10), yy, S.retFn || null); G.P.a = p.side > 0 ? 1.57 : -1.57; G.sceneJustIn = .5; G.onAlight && G.onAlight(stn, tr); if (forced) G.toast(tr.term ? 'This train terminates here.' : 'This train is not stopping in the playable area — alighted at ' + stn.n + '.'); };
  G.fadeTo(run); };
})();
