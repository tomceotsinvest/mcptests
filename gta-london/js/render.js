'use strict';
// ===== chunked static world renderer =====
// Every chunk has a GROUND canvas (terrain, water, rail at grade/in cutting, roads + markings from the shared centrelines, platforms, building roofs,
// shadows, street furniture) and, where needed, an OVERHEAD canvas (rail viaducts and bridges, train-shed roofs, canopies) that the game draws above
// people and vehicles and fades around the player when they walk beneath it. One light direction (sun from the north-west) for every shadow.
(function () {
const G = window.G, CH = 512;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
G.mk = mk;
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }; G.rr = rr;
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; r = G.clamp(Math.round(r * f), 0, 255); g = G.clamp(Math.round(g * f), 0, 255); b = G.clamp(Math.round(b * f), 0, 255); return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1); }; G.shade = shade;
const R = G.R = { cache: new Map(), CH, budget: 2, pat: {}, sc: 2 };
const SUN = { x: 0.52, y: 0.78 }; G.SUN = SUN; const SH_K = 0.42; G.SH_K = SH_K; // shadow length per unit height (sun ~67 deg altitude feel)
const LIGHT = { x: -0.6, y: -0.8 };
const C = { ground: '#8f8b81', pave: '#b7b3a8', kerb: '#d9d5cb', road: '#46484d', white: 'rgba(236,234,226,0.92)', yellow: '#e2bd2e', red: '#c4322b', grass: '#6a8e4d', water: '#4e6c6b', emb: '#a19c90', ballast: '#7c746a', sleeper: '#4b3e33', rail: '#cfd2d6', brick: '#7b4c3b', parapet: '#5b382c', plat: '#c4c0b6' };
G.KCOL = { cafe: '#2a7a5a', rest: '#9a2f2f', conv: '#2a5fa0', super: '#e0a820', shop: '#7a3a8a', bank: '#1f3c6a', hotel: '#7a2a3a', office: '#3a4a5a', flats: '#555', cinema: '#b22', hospital: '#2a8a8a', police: '#1a3a8a', fire: '#b22', museum: '#6a5a3a', library: '#5a6a3a', gym: '#e06020', dealer: '#222', warehouse: '#555', mall: '#3a7ac0', garage: '#2a5aa0', station: '#c22' };
function patterns() {
  const r = G.rng(5); const n = (base, spots, w = 128) => { const c = mk(w, w), x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, w, w); spots.forEach(([col, cnt, s]) => { for (let i = 0; i < cnt; i++) { x.fillStyle = col; x.fillRect(r() * w, r() * w, s * (0.5 + r()), s * (0.5 + r())); } }); return c; };
  R.pat.road = n(C.road, [['rgba(255,255,255,0.045)', 900, 1.3], ['rgba(0,0,0,0.12)', 700, 1.5], ['rgba(255,255,255,0.08)', 80, 0.9], ['rgba(0,0,0,0.06)', 30, 9]]);
  R.pat.grass = n(C.grass, [['rgba(255,255,255,0.05)', 500, 3], ['rgba(20,50,10,0.13)', 700, 2.5], ['rgba(140,190,90,0.16)', 220, 2]]);
  // unmapped back courts / yards: weathered concrete slabs (~1.5 m), fine grit, a few stains; no coarse blotches
  R.pat.ground = (() => { const W = 128, c = mk(W, W), x = c.getContext('2d'), q = G.rng(43); x.fillStyle = '#aaa59b'; x.fillRect(0, 0, W, W); for (let j = 0; j < 11; j++) for (let i = 0; i < 11; i++) { const t = q(); x.fillStyle = t < 0.5 ? `rgba(255,255,255,${t * 0.06})` : `rgba(0,0,0,${(t - 0.5) * 0.07})`; x.fillRect(i * W / 11, j * W / 11, W / 11, W / 11); }
    x.strokeStyle = 'rgba(40,38,34,0.16)'; x.lineWidth = 0.5; x.beginPath(); for (let k = 0; k <= 11; k++) { x.moveTo(k * W / 11, 0); x.lineTo(k * W / 11, W); x.moveTo(0, k * W / 11); x.lineTo(W, k * W / 11); } x.stroke();
    for (let i = 0; i < 1400; i++) { x.fillStyle = q() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)'; x.fillRect(q() * W, q() * W, 0.7, 0.7); } for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(30,28,24,0.06)'; x.beginPath(); x.ellipse(q() * W, q() * W, 3 + q() * 5, 2 + q() * 3, q() * 3, 0, 7); x.fill(); } return c; })();
  R.pat.water = n(C.water, [['rgba(255,255,255,0.035)', 160, 6], ['rgba(0,25,40,0.12)', 260, 4], ['rgba(140,170,160,0.08)', 60, 10]], 256);
  R.pat.gravel = n('#b8ac90', [['rgba(0,0,0,0.12)', 400, 1.5], ['rgba(255,255,255,0.15)', 300, 1.5]]);
  R.pat.ballast = n(C.ballast, [['rgba(0,0,0,0.18)', 900, 1.2], ['rgba(255,255,255,0.12)', 600, 1.1]]);
  R.pat.flat = n('#5c5d60', [['rgba(255,255,255,0.05)', 400, 1.5], ['rgba(0,0,0,0.08)', 400, 1.5]]);
  // pavement: 600x900 mm slabs (4.8 x 7.2 px) laid in courses
  R.pat.pave = (() => { const c = mk(48, 48), x = c.getContext('2d'); x.fillStyle = C.pave; x.fillRect(0, 0, 48, 48); for (let j = 0; j < 7; j++) for (let i = 0; i < 10; i++) { x.fillStyle = 'rgba(' + (j * 37 + i * 11) % 20 + ',' + (j * 37 + i * 11) % 20 + ',0,' + (0.02 + ((i * 7 + j * 3) % 5) * 0.012) + ')'; x.fillRect(i * 4.8 + (j % 2) * 2.4, j * 7.2, 4.8, 7.2); } x.strokeStyle = 'rgba(70,66,58,0.22)'; x.lineWidth = 0.35; for (let j = 0; j <= 7; j++) { x.beginPath(); x.moveTo(0, j * 7.2 - 2.4); x.lineTo(48, j * 7.2 - 2.4); x.stroke(); for (let i = 0; i <= 10; i++) { x.beginPath(); x.moveTo(i * 4.8 + (j % 2) * 2.4, j * 7.2 - 2.4); x.lineTo(i * 4.8 + (j % 2) * 2.4, j * 7.2 + 4.8); x.stroke(); } } return c; })();
  // York stone flags: random-length courses ~0.6-0.9 m deep, low-contrast joints, slight per-flag tone (128 px = 16 m tile)
  R.pat.stone = (() => { const W = 128, c = mk(W, W), x = c.getContext('2d'), q = G.rng(41); x.fillStyle = '#b9b2a3'; x.fillRect(0, 0, W, W); let y = 0; const rows = [5, 6, 7, 5, 6, 7, 6, 5, 7, 6, 5, 7, 6, 6, 5, 7, 6, 5, 7, 5, 6]; for (const h of rows) { if (y >= W) break; const hh = Math.min(h, W - y); let xx = -q() * 10; while (xx < W) { const w = 7 + Math.floor(q() * 8); const t = q(); x.fillStyle = t < 0.5 ? `rgba(255,250,235,${t * 0.12})` : `rgba(60,50,40,${(t - 0.5) * 0.12})`; x.fillRect(xx, y, w, hh); x.strokeStyle = 'rgba(70,62,50,0.22)'; x.lineWidth = 0.45; x.strokeRect(xx + 0.25, y + 0.25, w, hh); xx += w; } y += h; }
    for (let i = 0; i < 900; i++) { x.fillStyle = q() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)'; x.fillRect(q() * W, q() * W, 0.8, 0.8); } for (let i = 0; i < 6; i++) { x.fillStyle = 'rgba(40,35,30,0.05)'; x.beginPath(); x.arc(q() * W, q() * W, 1 + q() * 2.5, 0, 7); x.fill(); } return c; })();
  R.pat.tarmac = n('#4d4f53', [['rgba(255,255,255,0.05)', 700, 1.2], ['rgba(0,0,0,0.1)', 500, 1.4]]);
  R.pat.rubber = n('#a5523e', [['rgba(255,255,255,0.06)', 300, 1.5]]);
  R.pat.dirt = n('#8a7a62', [['rgba(0,0,0,0.12)', 500, 2], ['rgba(255,255,255,0.08)', 300, 2]]);
  R.pat.brick = (() => { const c = mk(16, 16), x = c.getContext('2d'); x.fillStyle = C.brick; x.fillRect(0, 0, 16, 16); for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(' + (j % 2 ? '255,220,200' : '0,0,0') + ',' + (0.04 + ((i + j * 3) % 3) * 0.03) + ')'; x.fillRect(i * 4 + (j % 2) * 2, j * 2, 3.6, 1.6); } return c; })();
}
// ---------- helpers
const path = (c, p, close) => { c.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) c.lineTo(p[i][0], p[i][1]); if (close) c.closePath(); };
const inb = (o, x0, y0, x1, y1, m) => !(o.x1 < x0 - m || o.x0 > x1 + m || o.y1 < y0 - m || o.y0 > y1 + m);
// Sutherland-Hodgman clip of polygon by half-plane a*x + b*y + c >= 0
const clipHalf = (poly, a, b, cc) => { const out = []; for (let i = 0; i < poly.length; i++) { const P = poly[i], Q = poly[(i + 1) % poly.length]; const dp = a * P[0] + b * P[1] + cc, dq = a * Q[0] + b * Q[1] + cc; if (dp >= 0) out.push(P); if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); } } return out; };
// oriented bounding frame: axis along the longest edge direction family
const frame = b => { if (b._fr) return b._fr; const p = b.poly; let best = 0, ang = 0; const bins = new Map(); for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; const dx = q[0] - p[i][0], dy = q[1] - p[i][1], L = Math.hypot(dx, dy); let a = Math.atan2(dy, dx); a = ((a % Math.PI) + Math.PI) % Math.PI; const k = Math.round(a / 0.05) % 63; bins.set(k, (bins.get(k) || 0) + L); if (bins.get(k) > best) { best = bins.get(k); ang = a; } }
  const ux = Math.cos(ang), uy = Math.sin(ang), vx = -uy, vy = ux; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const q of p) { const u = q[0] * ux + q[1] * uy, v = q[0] * vx + q[1] * vy; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  let f = { ux, uy, vx, vy, u0, u1, v0, v1 }; if (v1 - v0 > u1 - u0) f = { ux: vx, uy: vy, vx: -ux, vy: -uy, u0: v0, u1: v1, v0: -u1, v1: -u0 }; f.cu = (f.u0 + f.u1) / 2; f.cv = (f.v0 + f.v1) / 2; f.a = (f.u1 - f.u0) / 2; f.b = (f.v1 - f.v0) / 2; f.cx = f.cu * f.ux + f.cv * f.vx; f.cy = f.cu * f.uy + f.cv * f.vy; return (b._fr = f); };
// ---------- building roofs
const PAL = { slate: ['#5c636b', '#646a71', '#585e66', '#6b6f75', '#555b62'], clay: ['#9a5c47', '#8e5645', '#a3654c'], lead: ['#8c9196', '#858b91', '#93979b'], felt: ['#5a5b5e', '#626260', '#545558', '#6a6966'], gravel: ['#9c978b', '#a39e91', '#918c80'], conc: ['#a8a59e', '#b0ada5', '#9d9a92'], stone: ['#cbc4b3', '#c2bba9', '#d3cdbd'], glass: ['#7d9db2', '#86a5b8', '#6f90a6'], copper: ['#6f9e8c'] };
const pick = (a, r) => a[Math.floor(r() * a.length)];
const TRAD = { brick: 1, bloom: 1, soho: 1, stucco: 1, mayfair: 1, gov: 1, stone: 1 };
function roofStyle(b) { if (b._rs) return b._rs; const r = G.rng(b.seed + 9); const area = b.area / 64; let t;
  const rs = b.rs; if (rs === 'gabled' || rs === 'hipped' || rs === 'pyramidal' || rs === 'half-hipped' || rs === 'side_hipped') t = rs === 'gabled' ? 'gable' : 'hip'; else if (rs === 'dome' || rs === 'onion') t = 'dome'; else if (rs === 'flat') t = 'flat';
  if (!t) { if (b.okind === 'station') t = 'glass'; else if (b.okind === 'church') t = 'gable'; else if (TRAD[b.sty] && (b.okind === 'house' || (area < 260 && b.hm < 22))) t = r() < (b.sty === 'stucco' || b.sty === 'mayfair' ? 0.5 : 0.25) ? 'hip' : 'gable'; else if (TRAD[b.sty] && area < 4000 && b.hm < 36) t = 'mansard'; else t = 'flat'; }
  const fr = frame(b); if ((t === 'gable' || t === 'hip') && fr.b > 9 * 8) t = 'mansard'; // nothing wider than ~18 m gets a single pitched roof
  let col; if (t === 'gable' || t === 'hip') col = pick(b.sty === 'brick' && r() < 0.25 ? PAL.clay : PAL.slate, r); else if (t === 'mansard') col = pick(PAL.slate, r); else if (t === 'glass') col = pick(PAL.glass, r); else if (t === 'dome') col = PAL.copper[0];
  else col = b.hm > 45 && (b.sty === 'city' || b.sty === 'south') ? pick(r() < 0.5 ? PAL.glass : PAL.conc, r) : pick(r() < 0.45 ? PAL.gravel : r() < 0.6 ? PAL.felt : PAL.conc, r);
  if (b.okind === 'church' || b.lm === 'abbey' || b.lm === 'parl') { col = '#6e7479'; }
  return (b._rs = { t, col, r }); }
function facet(c, poly, fill) { if (poly.length < 3) return; c.beginPath(); path(c, poly, true); c.fillStyle = fill; c.fill(); }
// terrace plots along each street face: tonal variation per property, party walls with chimney stacks (Georgian/Victorian
// perimeter blocks read as rows of individual houses, not one slab)
function plots(c, b, r, chim) { const p = b.poly, n = p.length; const pw = b._pw || (b._pw = 44 + Math.floor(G.rng(b.seed + 21)() * 22)); const fr = frame(b); const D = Math.min(13 * 8, Math.max(40, fr.b * 0.95));
  c.save(); c.beginPath(); path(c, p, true); b.holes.forEach(h => path(c, h, true)); c.clip('evenodd'); const walls = [];
  for (let i = 0; i < n; i++) { const a = p[i], q = p[(i + 1) % n]; const L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L < 40) continue; const ux = (q[0] - a[0]) / L, uy = (q[1] - a[1]) / L; let nx = -uy, ny = ux; if (!G.pip(p, (a[0] + q[0]) / 2 + nx * 3, (a[1] + q[1]) / 2 + ny * 3)) { nx = -nx; ny = -ny; } const k = Math.max(1, Math.round(L / pw)), w = L / k;
    for (let j = 0; j < k; j++) { const x0 = a[0] + ux * j * w, y0 = a[1] + uy * j * w; const t = r(); c.fillStyle = t < 0.5 ? `rgba(255,255,255,${0.03 + t * 0.1})` : `rgba(0,0,0,${0.02 + (t - 0.5) * 0.12})`; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + ux * w, y0 + uy * w); c.lineTo(x0 + ux * w + nx * D, y0 + uy * w + ny * D); c.lineTo(x0 + nx * D, y0 + ny * D); c.closePath(); c.fill(); if (j) walls.push([x0, y0, nx, ny]); }
    // rear building line of the terrace
    c.strokeStyle = 'rgba(0,0,0,0.16)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(a[0] + nx * D, a[1] + ny * D); c.lineTo(q[0] + nx * D, q[1] + ny * D); c.stroke(); }
  c.lineWidth = 1; for (const [x, y, nx, ny] of walls) { c.strokeStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.moveTo(x, y); c.lineTo(x + nx * D, y + ny * D); c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.18)'; c.beginPath(); c.moveTo(x - ny * 1.1, y + nx * 1.1); c.lineTo(x - ny * 1.1 + nx * D, y + nx * 1.1 + ny * D); c.stroke(); }
  if (chim) for (const [x0, y0, nx, ny] of walls) { if (r() < 0.25) continue; const x = x0 + nx * D * 0.42, y = y0 + ny * D * 0.42; c.save(); c.translate(x, y); c.rotate(Math.atan2(ny, nx)); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(-4 + 2.4, -2.2 + 3.4, 8, 4.4); c.fillStyle = '#8a5544'; c.fillRect(-4, -2.2, 8, 4.4); c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(-4, -2.2, 8, 1); c.fillStyle = '#c0a58c'; for (let k = -1; k <= 1; k += 2) { c.beginPath(); c.arc(k * 1.9, 0, 1.1, 0, 7); c.fill(); } c.fillStyle = '#3a2620'; for (let k = -1; k <= 1; k += 2) { c.beginPath(); c.arc(k * 1.9, 0, 0.55, 0, 7); c.fill(); } c.restore(); }
  c.restore(); }
function drawRoof(c, b) { const st = roofStyle(b), fr = frame(b), r = G.rng(b.seed + 3), p = b.poly; const col = st.col;
  const outline = () => { c.beginPath(); path(c, p, true); b.holes.forEach(h => path(c, h, true)); };
  // base fill (courtyards as holes)
  outline(); c.fillStyle = shade(col, 0.82); c.fill('evenodd');
  if (st.t === 'gable' || st.t === 'hip') { const ridgeHalf = st.t === 'gable' ? 1e5 : Math.max(0, fr.a - fr.b); const { ux, uy, vx, vy } = fr; const cu = fr.cu, cv = fr.cv;
    // facets: in frame coords (u along ridge, v across); light from NW
    const fac = [];
    { let s = clipHalf(p, vx, vy, -cv); s = clipHalf(s, vx + ux, vy + uy, -(cv + cu - ridgeHalf)); s = clipHalf(s, vx - ux, vy - uy, -(cv - cu - ridgeHalf)); fac.push([s, vx, vy]); }
    { let s = clipHalf(p, -vx, -vy, cv); s = clipHalf(s, -vx + ux, -vy + uy, -(-cv + cu - ridgeHalf)); s = clipHalf(s, -vx - ux, -vy - uy, -(-cv - cu - ridgeHalf)); fac.push([s, -vx, -vy]); }
    if (st.t === 'hip') { { let s = clipHalf(p, ux - vx, uy - vy, -(cu + ridgeHalf - cv)); s = clipHalf(s, ux + vx, uy + vy, -(cu + ridgeHalf + cv)); fac.push([s, ux, uy]); } { let s = clipHalf(p, -ux - vx, -uy - vy, -(-cu + ridgeHalf - cv)); s = clipHalf(s, -ux + vx, -uy + vy, -(-cu + ridgeHalf + cv)); fac.push([s, -ux, -uy]); } }
    fac.forEach(([s, nx, ny]) => { const l = -(nx * LIGHT.x + ny * LIGHT.y); facet(c, s, shade(col, 0.95 + l * 0.22)); });
    // tile courses parallel to the ridge
    c.save(); outline(); c.clip('evenodd'); c.strokeStyle = 'rgba(0,0,0,0.13)'; c.lineWidth = 0.35; c.beginPath(); for (let v = fr.v0 + 2.2; v < fr.v1; v += 2.6) { const x0 = fr.u0 * ux + v * vx, y0 = fr.u0 * uy + v * vy, x1 = fr.u1 * ux + v * vx, y1 = fr.u1 * uy + v * vy; c.moveTo(x0, y0); c.lineTo(x1, y1); } c.stroke();
    // ridge + hips
    const ra = Math.min(ridgeHalf, fr.a); const R0 = [(cu - ra) * ux + cv * vx, (cu - ra) * uy + cv * vy], R1 = [(cu + ra) * ux + cv * vx, (cu + ra) * uy + cv * vy]; c.strokeStyle = shade(col, 0.62); c.lineWidth = 1.1; c.beginPath(); c.moveTo(R0[0], R0[1]); c.lineTo(R1[0], R1[1]);
    if (st.t === 'hip') { const cr = (u, v) => [u * ux + v * vx, u * uy + v * vy]; for (const [a, bb] of [[R0, cr(fr.u0, fr.v0)], [R0, cr(fr.u0, fr.v1)], [R1, cr(fr.u1, fr.v0)], [R1, cr(fr.u1, fr.v1)]]) { c.moveTo(a[0], a[1]); c.lineTo(bb[0], bb[1]); } } c.stroke();
    // chimney stacks on party walls along the ridge
    const nCh = Math.floor((fr.u1 - fr.u0) / 44); for (let i = 1; i <= nCh; i++) { if (r() < 0.35) continue; const u = fr.u0 + (fr.u1 - fr.u0) * i / (nCh + 1); const x = u * ux + cv * vx, y = u * uy + cv * vy; c.save(); c.translate(x, y); c.rotate(Math.atan2(uy, ux)); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-2.2 + 2, -5.5 + 2.6, 4.4, 11); c.fillStyle = '#8a5544'; c.fillRect(-2.2, -5.5, 4.4, 11); c.fillStyle = '#5d3a2f'; for (let k = -1; k <= 1; k++) c.fillRect(-1.1, k * 3.3 - 1, 2.2, 2); c.restore(); }
    c.restore(); }
  else if (st.t === 'mansard') { // slate mansard band around a flat lead top, dormers on the street sides
    outline(); c.fillStyle = shade(col, 0.95); c.fill('evenodd');
    c.save(); outline(); c.clip('evenodd'); c.lineJoin = 'miter'; c.beginPath(); path(c, p, true); c.strokeStyle = shade(col, 0.78); c.lineWidth = 28; c.stroke(); c.strokeStyle = shade(col, 1.06); c.lineWidth = 24; c.stroke();
    // inner flat
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 0.8; c.beginPath(); path(c, p, true); c.stroke(); c.restore();
    const inner = b.area > 400 * 64; c.save(); outline(); c.clip('evenodd'); c.fillStyle = pick(PAL.lead, r); c.beginPath(); path(c, p, true); c.fill(); c.lineJoin = 'miter'; c.strokeStyle = shade(col, 0.98); c.lineWidth = inner ? 26 : 22; c.stroke(); c.restore();
    plots(c, b, r, true);
    // dormers, one or two per house
    const n = p.length; for (let i = 0; i < n; i++) { const a = p[i], q = p[(i + 1) % n]; const L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L < 40) continue; const ux = (q[0] - a[0]) / L, uy = (q[1] - a[1]) / L; let nx = uy, ny = -ux; if (G.pip(p, (a[0] + q[0]) / 2 + nx * 3, (a[1] + q[1]) / 2 + ny * 3)) { nx = -nx; ny = -ny; } const pw = b._pw, k = Math.max(1, Math.round(L / pw)), w = L / k; for (let j = 0; j < k; j++) for (const d of (w > 56 ? [(j + 0.3) * w, (j + 0.7) * w] : [(j + 0.5) * w])) { const x = a[0] + ux * d - nx * 6.5, y = a[1] + uy * d - ny * 6.5; c.save(); c.translate(x, y); c.rotate(Math.atan2(uy, ux)); c.fillStyle = shade(col, 1.18); c.fillRect(-4, -3, 8, 6); c.fillStyle = '#2c3138'; c.fillRect(-2.6, -2.6 * Math.sign(ny * -1 || 1), 5.2, 1.6); c.restore(); } }
  } else if (st.t === 'glass') { outline(); c.fillStyle = col; c.fill('evenodd'); c.save(); outline(); c.clip('evenodd'); const { ux, uy, vx, vy } = fr; c.strokeStyle = 'rgba(30,45,55,0.55)'; c.lineWidth = 1.2; c.beginPath(); for (let u = fr.u0; u < fr.u1; u += 24) { c.moveTo(u * ux + fr.v0 * vx, u * uy + fr.v0 * vy); c.lineTo(u * ux + fr.v1 * vx, u * uy + fr.v1 * vy); } c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 0.5; c.beginPath(); for (let v = fr.v0; v < fr.v1; v += 6) { c.moveTo(fr.u0 * ux + v * vx, fr.u0 * uy + v * vy); c.lineTo(fr.u1 * ux + v * vx, fr.u1 * uy + v * vy); } c.stroke(); c.restore(); }
  else if (st.t === 'dome') { outline(); c.fillStyle = col; c.fill('evenodd'); const g = c.createRadialGradient(fr.cx - fr.b * .3, fr.cy - fr.b * .3, 1, fr.cx, fr.cy, Math.max(fr.a, fr.b)); g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0.25)'); c.fillStyle = g; outline(); c.fill('evenodd'); }
  else { // flat: parapet, gravel/felt, plant, lift overrun, skylights
    outline(); c.fillStyle = col; c.fill('evenodd'); c.save(); outline(); c.clip('evenodd'); c.globalAlpha = 0.5; c.fillStyle = c.createPattern(R.pat.flat, 'repeat'); outline(); c.fill('evenodd'); c.globalAlpha = 1;
    c.lineJoin = 'miter'; c.beginPath(); path(c, p, true); b.holes.forEach(h => path(c, h, true)); c.strokeStyle = shade(col, 1.22); c.lineWidth = 3.2; c.stroke(); c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 5.5; c.globalCompositeOperation = 'source-atop'; c.stroke(); c.globalCompositeOperation = 'source-over'; c.beginPath(); path(c, p, true); c.strokeStyle = shade(col, 1.25); c.lineWidth = 2.4; c.stroke();
    if (TRAD[b.sty] && b.hm < 30) plots(c, b, r, b.sty !== 'gov');
    const n = Math.min(14, 1 + Math.floor(b.area / (900 * 8))); for (let i = 0; i < n; i++) { const x = fr.cx + (r() - 0.5) * 2 * fr.a * 0.8 * fr.ux + (r() - 0.5) * 2 * fr.b * 0.8 * fr.vx, y = fr.cy + (r() - 0.5) * 2 * fr.a * 0.8 * fr.uy + (r() - 0.5) * 2 * fr.b * 0.8 * fr.vy; if (!G.pip(p, x, y) || !G.pip(p, x + 10, y + 10) || !G.pip(p, x - 10, y - 10)) continue; const t = r(); c.save(); c.translate(x, y); c.rotate(Math.atan2(fr.uy, fr.ux));
      if (t < 0.35) { c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-6 + 3, -4 + 4, 12, 8); c.fillStyle = '#9aa0a6'; c.fillRect(-6, -4, 12, 8); c.fillStyle = '#7d8389'; c.fillRect(-5, -3, 10, 6); c.strokeStyle = '#4c5257'; c.lineWidth = .6; c.beginPath(); c.arc(-2, 0, 2, 0, 7); c.arc(3, 0, 2, 0, 7); c.stroke(); }
      else if (t < 0.55) { c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-9 + 5, -7 + 7, 18, 14); c.fillStyle = shade(col, 1.12); c.fillRect(-9, -7, 18, 14); c.strokeStyle = shade(col, 0.75); c.lineWidth = .8; c.strokeRect(-9, -7, 18, 14); }
      else if (t < 0.8) { c.fillStyle = '#9fbccc'; c.fillRect(-7, -4.5, 14, 9); c.strokeStyle = '#e6eef2'; c.lineWidth = .7; c.strokeRect(-7, -4.5, 14, 9); c.beginPath(); for (let k = -4; k <= 4; k += 4) { c.moveTo(k, -4.5); c.lineTo(k, 4.5); } c.stroke(); }
      else { c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.arc(2, 3, 3.5, 0, 7); c.fill(); c.fillStyle = '#8c8e90'; c.beginPath(); c.arc(0, 0, 3.5, 0, 7); c.fill(); c.fillStyle = '#5e6062'; c.beginPath(); c.arc(0, 0, 1.6, 0, 7); c.fill(); }
      c.restore(); } c.restore(); }
  // wall-top edge: lit NW edges, dark SE edges (consistent sun)
  const n = p.length; c.lineWidth = 0.9; for (let i = 0; i < n; i++) { const a = p[i], q = p[(i + 1) % n]; const L = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1; let nx = (q[1] - a[1]) / L, ny = -(q[0] - a[0]) / L; if (G.pip(p, (a[0] + q[0]) / 2 + nx * 2, (a[1] + q[1]) / 2 + ny * 2)) { nx = -nx; ny = -ny; } const l = -(nx * LIGHT.x + ny * LIGHT.y); c.strokeStyle = l > 0 ? 'rgba(255,255,255,' + (0.1 + l * 0.25) + ')' : 'rgba(0,0,0,' + (0.15 - l * 0.25) + ')'; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(q[0], q[1]); c.stroke(); }
}
G.drawRoof = drawRoof; G.roofStyle = roofStyle; G.bframe = frame;
// ---------- rail track drawing (individual tracks: ballast, sleepers, two rails at real gauge)
function drawTrack(c, t, elevated) { const p = t.p; c.lineJoin = 'round'; c.lineCap = 'butt';
  c.beginPath(); path(c, p); c.strokeStyle = R.pat.ballastP; c.lineWidth = 3.4 * 8; c.stroke();
  c.beginPath(); path(c, p); c.strokeStyle = C.sleeper; c.lineWidth = 2.6 * 8; c.setLineDash([2, 3.2]); c.stroke(); c.setLineDash([]);
  const P = t.path; for (const o of [-5.7, 5.7]) { const q = P.offset(o); if (q.length < 2) continue; c.beginPath(); path(c, q); c.strokeStyle = 'rgba(40,36,32,0.6)'; c.lineWidth = 1.4; c.stroke(); c.strokeStyle = C.rail; c.lineWidth = 0.75; c.stroke(); }
  if (t.k === 0 && !t.sv) { /* third/fourth rail not used on main lines in the north; southern lines have conductor rail */ const q = P.offset(-10.5); if (q.length > 1 && (t.y0 > G.ll(51.5065, 0)[1])) { c.beginPath(); path(c, q); c.strokeStyle = 'rgba(200,190,160,0.7)'; c.lineWidth = 0.8; c.setLineDash([60, 6]); c.stroke(); c.setLineDash([]); } }
}
// ---------- chunk build
const shCv = mk(CH * 2, CH * 2), shC = shCv.getContext('2d');
function buildChunk(cx, cy, SC) {
  const x0 = cx * CH, y0 = cy * CH, x1 = x0 + CH, y1 = y0 + CH, M = 140;
  const cv = mk(CH * SC, CH * SC), c = cv.getContext('2d'); c.scale(SC, SC); c.translate(-x0, -y0); c.beginPath(); c.rect(x0, y0, CH, CH); c.clip();
  const gl = mk(CH / 4, CH / 4), g = gl.getContext('2d'); g.scale(0.25, 0.25); g.translate(-x0, -y0);
  const wt = mk(CH / 4, CH / 4), w = wt.getContext('2d'); w.scale(0.25, 0.25); w.translate(-x0, -y0); w.lineCap = 'round'; w.lineJoin = 'round'; w.strokeStyle = '#fff';
  let ov = null, o = null; const needOv = () => { if (!o) { ov = mk(CH * SC, CH * SC); o = ov.getContext('2d'); o.scale(SC, SC); o.translate(-x0, -y0); o.beginPath(); o.rect(x0, y0, CH, CH); o.clip(); } return o; };
  const box = { x0, y0, x1, y1 };
  if (!R.pat.ballastP) { R.pat.ballastP = c.createPattern(R.pat.ballast, 'repeat'); }
  const P = n => c.createPattern(R.pat[n], 'repeat');
  // ground: back courts, yards and plots not otherwise mapped
  c.fillStyle = P('ground'); c.fillRect(x0, y0, CH, CH);
  // open spaces
  G.areas.forEach(a => { if (!inb(a, x0, y0, x1, y1, 4)) return; c.beginPath(); path(c, a.poly, true); c.fillStyle = a.k === 'paved' ? P('stone') : a.k === 'parking' ? P('tarmac') : P('dirt'); c.fill(); if (a.k === 'parking') { c.strokeStyle = 'rgba(230,230,225,0.35)'; c.lineWidth = 0.8; c.stroke(); } });
  G.parks.forEach(p => { if (!inb(p, x0, y0, x1, y1, 4)) return; c.beginPath(); path(c, p.poly, true); c.fillStyle = p.k === 'play' ? P('rubber') : P('grass'); c.fill(); if (p.k === 'pitch') { c.fillStyle = 'rgba(40,110,40,0.25)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 0.9; c.stroke(); } else if (p.k === 'wood') { c.fillStyle = 'rgba(20,50,15,0.22)'; c.fill(); } else if (p.k !== 'play') { c.strokeStyle = 'rgba(40,55,30,0.55)'; c.lineWidth = 1.4; c.stroke(); } });
  // water: the Thames (real banks), docks, ponds, canal
  const wp = P('water');
  const rings = G.river.rings.filter(r => inb(r, x0, y0, x1, y1, 60));
  if (rings.length) { c.beginPath(); rings.forEach(r => path(c, r, true)); c.fillStyle = wp; c.fill('evenodd'); c.save(); c.clip('evenodd'); c.strokeStyle = 'rgba(10,25,25,0.28)'; c.lineWidth = 40; c.beginPath(); rings.forEach(r => path(c, r, true)); c.stroke(); c.strokeStyle = 'rgba(160,190,180,0.10)'; c.lineWidth = 1.2; for (let k = 0; k < 6; k++) { c.beginPath(); for (let i = 0; i < 8; i++) { const rx = x0 + ((cx * 131 + i * 977 + k * 61) % CH), ry = y0 + ((cy * 71 + i * 389 + k * 233) % CH); c.moveTo(rx, ry); c.lineTo(rx + 26, ry + 2); } c.stroke(); } c.restore(); c.beginPath(); rings.forEach(r => path(c, r, true)); c.lineJoin = 'round'; c.strokeStyle = '#6f6b63'; c.lineWidth = 6; c.stroke(); c.strokeStyle = C.emb; c.lineWidth = 3.5; c.stroke(); }
  G.waters.forEach(wa => { if (!inb(wa, x0, y0, x1, y1, 8)) return; c.beginPath(); path(c, wa.poly, true); c.fillStyle = wp; c.fill(); c.strokeStyle = C.emb; c.lineWidth = 2.5; c.stroke(); });
  G.canals.forEach(p => { c.beginPath(); path(c, p); c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = C.emb; c.lineWidth = G.CANAL_HW * 2 + 10; c.stroke(); c.strokeStyle = wp; c.lineWidth = G.CANAL_HW * 2; c.stroke(); });
  // rail at grade and in cutting (under any road bridges)
  const TR = G.tracks.filter(t => inb(t, x0, y0, x1, y1, 80));
  TR.forEach(t => { if (t.v !== -1) return; c.beginPath(); path(c, t.p); c.lineJoin = 'round'; c.lineCap = 'butt'; c.strokeStyle = '#4d4a43'; c.lineWidth = 9 * 8; c.stroke(); });
  TR.forEach(t => { if (t.v !== -1) return; c.beginPath(); path(c, t.p); c.strokeStyle = '#5d594f'; c.lineWidth = 7 * 8; c.stroke(); });
  TR.forEach(t => { if (t.v !== 0) return; c.beginPath(); path(c, t.p); c.lineJoin = 'round'; c.lineCap = 'butt'; c.strokeStyle = '#6e6a5f'; c.lineWidth = 5.2 * 8; c.stroke(); });
  TR.forEach(t => { if (t.v !== 1) drawTrack(c, t); });
  // platforms (OSM). Linear platforms are given their ~4 m width
  G.plats.forEach(p => { if (!inb(p, x0, y0, x1, y1, 40)) return; c.beginPath(); path(c, p.p, p.area); if (p.area) { c.fillStyle = C.plat; c.fill(); c.strokeStyle = C.yellow; c.lineWidth = 1.2; c.stroke(); } else { c.lineCap = 'butt'; c.strokeStyle = C.yellow; c.lineWidth = 34; c.stroke(); c.strokeStyle = C.plat; c.lineWidth = 31; c.stroke(); } });
  // ---- roads
  const Rd = G.roads, N = Rd.nodes, set = new Set();
  for (let gx = Math.floor((x0 - M) / Rd.CG); gx <= Math.floor((x1 + M) / Rd.CG); gx++) for (let gy = Math.floor((y0 - M) / Rd.CG); gy <= Math.floor((y1 + M) / Rd.CG); gy++) { const l = Rd.eg.get(gx * 1024 + gy); if (l) l.forEach(i => set.add(i)); }
  const E = [...set].map(i => Rd.edges[i]); const EC = E.filter(e => e.car); EC.sort((a, b) => a.w - b.w);
  c.lineJoin = 'round'; c.lineCap = 'round';
  // bridge decks: parapet + shadow cast on the water / track below
  EC.forEach(e => { if (!e.bridge) return; c.lineCap = 'butt'; c.beginPath(); path(c, e.pts); c.save(); c.translate(SUN.x * 30, SUN.y * 30); c.strokeStyle = 'rgba(0,0,0,0.32)'; c.lineWidth = e.w + e.pw * 2 + 10; c.stroke(); c.restore(); c.beginPath(); path(c, e.pts); c.strokeStyle = '#6a655b'; c.lineWidth = e.w + e.pw * 2 + 8; c.stroke(); c.lineCap = 'round'; });
  const pv = P('pave');
  EC.forEach(e => { c.beginPath(); path(c, e.pts); c.strokeStyle = pv; c.lineWidth = e.w + e.pw * 2; c.stroke(); });
  E.forEach(e => { if (!e.walk) return; c.beginPath(); path(c, e.pts); c.strokeStyle = P('stone'); c.lineWidth = e.w; c.stroke(); });
  EC.forEach(e => { c.beginPath(); path(c, e.pts); c.strokeStyle = C.kerb; c.lineWidth = e.w + 2.4; c.stroke(); });
  const rp = P('road'); EC.forEach(e => { c.beginPath(); path(c, e.pts); c.strokeStyle = rp; c.lineWidth = e.w; c.stroke(); w.beginPath(); path(w, e.pts); w.lineWidth = e.w; w.stroke(); });
  // ---- markings (UK): trimmed at junction mouths
  c.lineCap = 'butt';
  const trimAt = (n, e) => { if (n.cdeg >= 3) return n.r + 14; return 0; };
  const stroke = (pts, col, lw, dash) => { if (pts.length < 2) return; c.beginPath(); path(c, pts); c.strokeStyle = col; c.lineWidth = lw; if (dash) c.setLineDash(dash); c.stroke(); if (dash) c.setLineDash([]); };
  EC.forEach(e => { if (e.cls === 'S') return; const A = N[e.a], B = N[e.b], t0 = trimAt(A, e), t1 = trimAt(B, e), Pth = e.path; if (e.len - t0 - t1 < 10) return; const d0 = t0, d1 = e.len - t1, hw = e.w / 2;
    const n = Math.max(1, e.lanes), lw = e.w / n;
    if (!e.oneway) { if (n >= 2 || e.cls !== 'C') stroke(Pth.offset(0, d0, d1), C.white, 0.9, e.cls === 'A' ? [48, 24] : [32, 56]); for (let k = 1; k < Math.floor(n / 2); k++) for (const s of [-1, 1]) stroke(Pth.offset(s * lw * k, d0, d1), C.white, 0.8, [16, 48]); }
    else for (let k = 1; k < n; k++) stroke(Pth.offset(-hw + lw * k, d0, d1), C.white, 0.8, [16, 48]);
    // kerbside restrictions: red routes on A roads, double yellow lines elsewhere
    if (!e.bridge || e.cls === 'A') { const col = e.cls === 'A' ? C.red : C.yellow; for (const s of [-1, 1]) { stroke(Pth.offset(s * (hw - 2.6), d0 + 4, d1 - 4), col, 0.75); stroke(Pth.offset(s * (hw - 4.4), d0 + 4, d1 - 4), col, 0.75); } }
    // approach markings: stop lines at signals, give-way at minor arms
    [[A, -1], [B, 1]].forEach(([nd, end]) => { if (nd.cdeg < 3) return; const d = end > 0 ? e.len - t1 + 6 : t0 - 6; if (d < 4 || d > e.len - 4) return; const minor = !nd.sig && nd.e.some(i => Rd.edges[i].car && Rd.edges[i].w > e.w + 4); if (!nd.sig && !minor) return; if (e.oneway && end < 0) return;
      const p = Pth.at(d); const ang = p[2]; const nx = -Math.sin(ang), ny = Math.cos(ang); const s0 = e.oneway ? -hw : 0, s1 = e.oneway ? hw : (end > 0 ? -hw : hw); c.beginPath(); c.moveTo(p[0] + nx * s0, p[1] + ny * s0); c.lineTo(p[0] + nx * (s1 * 0.92), p[1] + ny * (s1 * 0.92)); c.strokeStyle = C.white; if (nd.sig) { c.lineWidth = 2.4; c.stroke(); } else { c.lineWidth = 1.6; c.setLineDash([4.8, 3.2]); c.stroke(); const off = 3.2 * (end > 0 ? 1 : -1); c.beginPath(); c.moveTo(p[0] + nx * s0 - Math.cos(ang) * off, p[1] + ny * s0 - Math.sin(ang) * off); c.lineTo(p[0] + nx * s1 * 0.92 - Math.cos(ang) * off, p[1] + ny * s1 * 0.92 - Math.sin(ang) * off); c.stroke(); c.setLineDash([]); } }); });
  // crossings: zebras (stripes, zig-zags, Belisha beacons) and signal crossings (studs + stop lines)
  G.crossings.forEach(x => { if (x.x < x0 - 80 || x.x > x1 + 80 || x.y < y0 - 80 || x.y > y1 + 80) return; const e = Rd.edges[x.e]; const hw = e.w / 2; c.save(); c.translate(x.x, x.y); c.rotate(x.ang);
    if (x.k === 1) { c.fillStyle = C.white; for (let yy = -hw + 1.5; yy < hw - 2; yy += 9.6) c.fillRect(-12, yy, 24, 4.8); c.strokeStyle = C.white; c.lineWidth = 0.8; for (const sy of [-hw + 2.4, hw - 2.4]) for (const dir of [-1, 1]) { c.beginPath(); for (let k = 0; k <= 10; k++) c.lineTo(dir * (20 + k * 9), sy + (k % 2 ? 2.4 : -2.4) * Math.sign(sy)); c.stroke(); } c.fillStyle = '#f5b301'; for (const sy of [-hw - 6, hw + 6]) { c.beginPath(); c.arc(0, sy, 2.6, 0, 7); c.fill(); c.strokeStyle = '#222'; c.lineWidth = .6; c.stroke(); } }
    else if (x.k === 2) { c.fillStyle = C.white; for (const sx of [-10, 10]) for (let yy = -hw + 1; yy < hw - 1; yy += 6) c.fillRect(sx - 1, yy, 2, 3.2); c.fillRect(-20, -hw + 1, 2.4, hw - 1); c.fillRect(17.6, 0, 2.4, hw - 1); }
    c.restore(); });
  // platforms' and roads' rail-over-road parapets are part of the viaduct overlay below
  // ---- shadows (buildings, viaducts) into one mask so overlaps never double-darken
  const bset = new Set(); G.bldsNear((x0 + x1) / 2, (y0 + y1) / 2, CH / 2 + 520, b => bset.add(b));
  const B = [...bset].filter(b => b.poly && b.x + b.w + 520 > x0 && b.x < x1 + 40 && b.y + b.h + 520 > y0 && b.y < y1 + 40);
  shC.setTransform(1, 0, 0, 1, 0, 0); shC.clearRect(0, 0, shCv.width, shCv.height); shC.setTransform(SC, 0, 0, SC, -x0 * SC, -y0 * SC); shC.fillStyle = '#000'; shC.strokeStyle = '#000';
  B.forEach(b => { if (b.over) return; const L = Math.min(b.hm, 70) * 8 * SH_K, dx = SUN.x * L, dy = SUN.y * L; const p = b.poly; shC.beginPath(); for (let i = 0; i < p.length; i++) { const a = p[i], q = p[(i + 1) % p.length]; shC.moveTo(a[0], a[1]); shC.lineTo(q[0], q[1]); shC.lineTo(q[0] + dx, q[1] + dy); shC.lineTo(a[0] + dx, a[1] + dy); shC.closePath(); } path(shC, p.map(q => [q[0] + dx, q[1] + dy]), true); shC.fill('nonzero'); });
  TR.forEach(t => { if (t.v !== 1) return; shC.save(); shC.translate(SUN.x * 8 * 8 * SH_K, SUN.y * 8 * 8 * SH_K); shC.beginPath(); path(shC, t.p); shC.lineWidth = 6.5 * 8; shC.lineCap = 'butt'; shC.lineJoin = 'round'; shC.stroke(); shC.restore(); });
  G.sheds.forEach(s => { if (!inb(s, x0, y0, x1, y1, 200)) return; shC.save(); shC.translate(SUN.x * 18 * 8 * SH_K, SUN.y * 18 * 8 * SH_K); shC.beginPath(); path(shC, s.p, true); shC.fill(); shC.restore(); });
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 0.36; c.drawImage(shCv, 0, 0, CH * SC, CH * SC, 0, 0, CH * SC, CH * SC); c.restore();
  // ---- roofs (towers above ~60 m are drawn with perspective each frame; their footprint plinth is drawn here)
  B.sort((a, b) => a.hm - b.hm);
  B.forEach(b => { if (b.over || b.x > x1 + 4 || b.y > y1 + 4 || b.x + b.w < x0 - 4 || b.y + b.h < y0 - 4) return; if (b.dyn) { c.beginPath(); path(c, b.poly, true); c.fillStyle = '#7a7872'; c.fill(); c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; c.stroke(); return; } drawRoof(c, b); });
  // ---- shopfronts: awnings + signs on the street facade; station entrances
  B.forEach(b => { const d = b.door; if (!d || b.over || d.x < x0 - 30 || d.x > x1 + 30 || d.y < y0 - 30 || d.y > y1 + 30) return; const col = G.KCOL[b.kind]; if (!col || b.kind === 'station') return; c.save(); c.translate(d.x, d.y); c.rotate(Math.atan2(d.ny, d.nx) - Math.PI / 2);
    const aw = Math.min(46, Math.max(22, (d.L || 40) * 0.7)), ah = 9; c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-aw / 2 + 2, 2, aw, ah); c.fillStyle = col; c.fillRect(-aw / 2, 0, aw, ah); c.fillStyle = 'rgba(255,255,255,0.2)'; for (let i = -aw / 2; i < aw / 2; i += 5) c.fillRect(i, 0, 2.5, ah); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-aw / 2, ah - 1.2, aw, 1.2); c.restore();
    g.fillStyle = 'rgba(255,200,120,0.9)'; g.beginPath(); g.arc(d.x + d.nx * 14, d.y + d.ny * 14, 26, 0, 7); g.fill(); });
  G.stationList.forEach(s => (s.doors || []).forEach((d, i) => { if (d.x < x0 - 60 || d.x > x1 + 60 || d.y < y0 - 60 || d.y > y1 + 60) return; drawEntrance(c, s, d, i === 0 && s.bld); }));
  // ---- street furniture
  const inP = q => q.x > x0 - 16 && q.x < x1 + 16 && q.y > y0 - 16 && q.y < y1 + 16;
  G.props.lamps.forEach(l => { if (!inP(l)) return; c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(l.x + 3, l.y + 4, 1.6, 0, 7); c.fill(); c.strokeStyle = '#2b2f36'; c.lineWidth = 0.9; c.beginPath(); c.moveTo(l.x, l.y); c.lineTo(l.x + Math.cos(l.a) * 9, l.y + Math.sin(l.a) * 9); c.stroke(); c.fillStyle = '#23272d'; c.beginPath(); c.arc(l.x, l.y, 1.6, 0, 7); c.fill(); c.fillStyle = '#e8e2c0'; c.beginPath(); c.ellipse(l.x + Math.cos(l.a) * 9, l.y + Math.sin(l.a) * 9, 2.2, 1.3, l.a, 0, 7); c.fill(); g.fillStyle = 'rgba(255,214,150,0.55)'; g.beginPath(); g.arc(l.x + Math.cos(l.a) * 9, l.y + Math.sin(l.a) * 9, 40, 0, 7); g.fill(); });
  G.props.benches.forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-7, -1.5, 15, 5); c.fillStyle = '#5b4229'; c.fillRect(-7.5, -2.2, 15, 4.4); c.fillStyle = '#7d5d3c'; for (let i = 0; i < 4; i++) c.fillRect(-7 + i * 3.7, -1.9, 3, 3.8); c.restore(); });
  G.props.bins.forEach(p => { if (!inP(p)) return; c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.arc(p.x + 1.5, p.y + 2, 2.4, 0, 7); c.fill(); c.fillStyle = '#25282c'; c.beginPath(); c.arc(p.x, p.y, 2.4, 0, 7); c.fill(); c.fillStyle = '#c9a34a'; c.beginPath(); c.arc(p.x, p.y, 1.1, 0, 7); c.fill(); });
  G.props.boxes.forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-4 + 3, -4 + 4, 8, 8); if (p.t === 'phone') { c.fillStyle = '#c2202a'; c.fillRect(-4, -4, 8, 8); c.fillStyle = '#e46'; c.fillRect(-3, -3, 6, 6); c.fillStyle = '#7a1218'; c.fillRect(-1.5, -1.5, 3, 3); } else { c.fillStyle = '#b81c24'; c.beginPath(); c.arc(0, 0, 2.6, 0, 7); c.fill(); c.fillStyle = '#6a1016'; c.beginPath(); c.arc(0, 0, 1.2, 0, 7); c.fill(); } c.restore(); });
  G.props.racks.forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = '#2b2f36'; c.fillRect(-p.n * 3.4, -0.8, p.n * 6.8, 1.6); for (let i = 0; i < p.n; i++) { c.save(); c.translate(-p.n * 3.4 + 3.4 + i * 6.8, 0); c.rotate(Math.PI / 2); c.fillStyle = '#c8202a'; c.fillRect(-7, -0.9, 14, 1.8); c.fillStyle = '#222'; c.beginPath(); c.arc(-6, 0, 2.6, 0, 7); c.arc(6, 0, 2.6, 0, 7); c.fill(); c.restore(); } c.restore(); });
  (G.props.shelters || []).forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(-13 + 3, -5 + 5, 26, 10); c.fillStyle = '#4a5560'; c.fillRect(-13, -5, 26, 10); c.fillStyle = 'rgba(170,205,225,0.75)'; c.fillRect(-12, -4, 24, 8); c.fillStyle = '#d4202a'; c.beginPath(); c.arc(16, 0, 3, 0, 7); c.fill(); c.fillStyle = '#fff'; c.fillRect(14, -.6, 4, 1.2); c.restore(); });
  G.props.piers.forEach(p => { if (p.x < x0 - 300 || p.x > x1 + 300 || p.y < y0 - 300 || p.y > y1 + 300) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(-150 + 6, -26 + 8, 300, 52); c.fillStyle = '#3b4a55'; c.fillRect(-150, -26, 300, 52); c.fillStyle = '#5a6b76'; c.fillRect(-146, -22, 292, 44); c.fillStyle = '#1c6a9c'; c.fillRect(-60, -16, 120, 30); c.fillStyle = '#e8eef2'; c.fillRect(-56, -12, 112, 22); c.restore(); c.strokeStyle = '#5a6b76'; c.lineWidth = 12; c.beginPath(); c.moveTo(p.bx, p.by); c.lineTo(p.x - p.nx * 26, p.y - p.ny * 26); c.stroke(); });
  // ---- overhead layer: viaducts with their tracks, train-shed roofs, canopies
  const VI = TR.filter(t => t.v === 1);
  if (VI.length) { const q = needOv(); q.lineJoin = 'round'; q.lineCap = 'butt';
    VI.forEach(t => { q.beginPath(); path(q, t.p); q.strokeStyle = C.parapet; q.lineWidth = 6.6 * 8; q.stroke(); });
    VI.forEach(t => { q.beginPath(); path(q, t.p); q.strokeStyle = '#8a5a46'; q.lineWidth = 5.8 * 8; q.stroke(); });
    VI.forEach(t => { q.beginPath(); path(q, t.p); q.strokeStyle = '#6f6a60'; q.lineWidth = 4.6 * 8; q.stroke(); });
    VI.forEach(t => drawTrack(q, t, true));
    // parapet copings and cable troughs along the outermost edges
    VI.forEach(t => { for (const s of [-1, 1]) { const pp = t.path.offset(s * 3.1 * 8); if (pp.length < 2) continue; q.beginPath(); path(q, pp); q.strokeStyle = 'rgba(230,220,205,0.25)'; q.lineWidth = 0.8; q.stroke(); } }); }
  G.sheds.forEach(s => { if (!inb(s, x0, y0, x1, y1, 30)) return; const q = needOv(); drawShed(q, s); });
  B.forEach(b => { if (!b.over || !b.poly) return; const q = needOv(); q.beginPath(); path(q, b.poly, true); q.fillStyle = '#8e969c'; q.fill(); q.strokeStyle = 'rgba(0,0,0,.35)'; q.lineWidth = 1.2; q.stroke(); q.strokeStyle = 'rgba(255,255,255,.12)'; q.lineWidth = .5; const fr = frame(b); q.save(); q.clip(); q.beginPath(); for (let u = fr.u0; u < fr.u1; u += 10) { q.moveTo(u * fr.ux + fr.v0 * fr.vx, u * fr.uy + fr.v0 * fr.vy); q.lineTo(u * fr.ux + fr.v1 * fr.vx, u * fr.uy + fr.v1 * fr.vy); } q.stroke(); q.restore(); });
  c.setLineDash([]);
  const ent = { cv, gl, wt, ov, t: performance.now(), sc: SC };
  R.cache.set(cx + ',' + cy + ',' + SC, ent); return ent;
}
// train sheds: ridge-and-furrow glazing across the tracks (Waterloo, Victoria...) or a single arched barrel roof (Paddington/St Pancras-style)
function drawShed(q, s) { if (!s._fr) s._fr = frame({ poly: s.p }); const fr = s._fr; const { ux, uy, vx, vy } = fr; const span = fr.b * 2, len = fr.a * 2; const barrel = span < 80 * 8 && span > 40 * 8 && len > span * 1.8;
  q.save(); q.beginPath(); path(q, s.p, true); q.clip(); q.fillStyle = '#8b97a0'; q.fill();
  if (barrel) { for (let v = fr.v0; v < fr.v1; v += 4) { const t = (v - fr.v0) / (fr.v1 - fr.v0); const l = Math.cos((t - 0.5) * Math.PI); q.strokeStyle = 'rgba(' + (120 + l * 70 | 0) + ',' + (140 + l * 65 | 0) + ',' + (150 + l * 60 | 0) + ',1)'; q.lineWidth = 4.5; q.beginPath(); q.moveTo(fr.u0 * ux + v * vx, fr.u0 * uy + v * vy); q.lineTo(fr.u1 * ux + v * vx, fr.u1 * uy + v * vy); q.stroke(); } q.strokeStyle = 'rgba(40,50,60,0.55)'; q.lineWidth = 1.4; q.beginPath(); for (let u = fr.u0; u < fr.u1; u += 64) { q.moveTo(u * ux + fr.v0 * vx, u * uy + fr.v0 * vy); q.lineTo(u * ux + fr.v1 * vx, u * uy + fr.v1 * vy); } q.stroke(); }
  else { // ridge and furrow: ridges run along the platforms (u); pitched glazed bays repeat across (v) every ~9 m
    const bay = 72; for (let v = fr.v0; v < fr.v1; v += bay) { for (let k = 0; k < 2; k++) { const va = v + k * bay / 2, vb = va + bay / 2; const l = k === 0 ? 1.08 : 0.82; q.fillStyle = k === 0 ? 'rgba(165,185,198,1)' : 'rgba(118,134,146,1)'; q.beginPath(); q.moveTo(fr.u0 * ux + va * vx, fr.u0 * uy + va * vy); q.lineTo(fr.u1 * ux + va * vx, fr.u1 * uy + va * vy); q.lineTo(fr.u1 * ux + vb * vx, fr.u1 * uy + vb * vy); q.lineTo(fr.u0 * ux + vb * vx, fr.u0 * uy + vb * vy); q.closePath(); q.fill(); } q.strokeStyle = '#3e4952'; q.lineWidth = 1.6; q.beginPath(); q.moveTo(fr.u0 * ux + v * vx, fr.u0 * uy + v * vy); q.lineTo(fr.u1 * ux + v * vx, fr.u1 * uy + v * vy); q.stroke(); q.strokeStyle = 'rgba(235,240,245,0.55)'; q.lineWidth = 0.8; q.beginPath(); q.moveTo(fr.u0 * ux + (v + bay / 2) * vx, fr.u0 * uy + (v + bay / 2) * vy); q.lineTo(fr.u1 * ux + (v + bay / 2) * vx, fr.u1 * uy + (v + bay / 2) * vy); q.stroke(); }
    q.strokeStyle = 'rgba(40,50,58,0.35)'; q.lineWidth = 0.7; q.beginPath(); for (let u = fr.u0; u < fr.u1; u += 12) { q.moveTo(u * ux + fr.v0 * vx, u * uy + fr.v0 * vy); q.lineTo(u * ux + fr.v1 * vx, u * uy + fr.v1 * vy); } q.stroke(); }
  q.restore(); q.beginPath(); path(q, s.p, true); q.strokeStyle = '#4b5258'; q.lineWidth = 3; q.stroke(); }
// tube entrance on the pavement: stair opening + roundel; terminus: double-arrow sign at the door
function drawEntrance(c, s, d, building) { c.save(); c.translate(d.x, d.y); const a = Math.atan2(d.ny, d.nx); c.rotate(a);
  if (building) { c.fillStyle = '#20252b'; c.fillRect(-2, -14, 4, 28); c.fillStyle = '#e8e4da'; c.fillRect(6, -10, 3, 20); c.save(); c.translate(14, 0); c.fillStyle = '#d4202a'; c.fillRect(-5, -9, 10, 18); c.strokeStyle = '#fff'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-3, -5); c.lineTo(3, -2); c.lineTo(-3, 1); c.moveTo(3, 1); c.lineTo(-3, 4); c.lineTo(3, 7); c.stroke(); c.restore(); c.restore(); return; }
  // stair well: 2.4 m wide, 6 m long, set back along the pavement
  c.rotate(Math.PI / 2); c.fillStyle = '#3b3f45'; c.fillRect(-11, -26, 22, 52); c.fillStyle = '#1a1d21'; c.fillRect(-9, -24, 18, 48); for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? '#2a2e33' : '#33383e'; c.fillRect(-9, -24 + i * 4, 18, 4); } c.fillStyle = '#c4c8cc'; c.fillRect(-11, -26, 22, 2); c.fillStyle = '#d6d0c2'; c.fillRect(-12, -27, 1.6, 54); c.fillRect(10.4, -27, 1.6, 54);
  // roundel on a post at the head of the stairs
  c.translate(0, -34); c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.arc(3, 4, 7, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 7, 0, 7); c.fill(); c.strokeStyle = '#dc241f'; c.lineWidth = 2.6; c.beginPath(); c.arc(0, 0, 5.2, 0, 7); c.stroke(); c.fillStyle = '#0019a8'; c.fillRect(-8.5, -1.3, 17, 2.6);
  c.restore(); }
R.get = function (cx, cy, sc, force) { sc = sc || R.sc; const k = cx + ',' + cy + ',' + sc; let ch = R.cache.get(k); if (ch) { ch.t = performance.now(); return ch; } if (force || R.budget > 0) { R.budget--; return buildChunk(cx, cy, sc); } const alt = R.cache.get(cx + ',' + cy + ',' + (sc === 2 ? 1 : 2)); if (alt) { alt.t = performance.now(); return alt; } return null; };
R.trim = function () { const max = 70; if (R.cache.size > max) { const a = [...R.cache.entries()].sort((p, q) => p[1].t - q[1].t); for (let i = 0; i < a.length - max + 10; i++) R.cache.delete(a[i][0]); } };
R.init = function () { patterns(); };
// draw visible ground chunks; returns the list for later layers
R.drawGround = (ctx, cam, hw, hh) => { const cx0 = Math.max(0, Math.floor((cam.x - hw) / CH)), cx1 = Math.min(Math.floor(G.W / CH) - 1, Math.floor((cam.x + hw) / CH)), cy0 = Math.max(0, Math.floor((cam.y - hh) / CH)), cy1 = Math.min(Math.floor(G.H / CH) - 1, Math.floor((cam.y + hh) / CH)); const vis = [];
  // nearest chunks first so the budget goes where the player is
  const order = []; for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) order.push([cx, cy, Math.hypot((cx + .5) * CH - cam.x, (cy + .5) * CH - cam.y)]); order.sort((a, b) => a[2] - b[2]);
  for (const [cx, cy] of order) { const ch = R.get(cx, cy); if (ch) { ctx.drawImage(ch.cv, cx * CH, cy * CH, CH, CH); vis.push([cx, cy, ch]); } else { ctx.fillStyle = '#6c6a64'; ctx.fillRect(cx * CH, cy * CH, CH, CH); } } return vis; };
// overhead layer, cut away around the player when they are beneath it (so you can see yourself under a bridge or inside a train shed)
const ovBuf = mk(4, 4), ovC = ovBuf.getContext('2d');
R.drawOverhead = (ctx, vis, cam, z, vw, vh, dpr, px, py, under) => { const any = vis.some(v => v[2].ov); if (!any) return; const W2 = Math.ceil(vw * dpr), H2 = Math.ceil(vh * dpr); if (ovBuf.width !== W2 || ovBuf.height !== H2) { ovBuf.width = W2; ovBuf.height = H2; }
  ovC.setTransform(1, 0, 0, 1, 0, 0); ovC.clearRect(0, 0, W2, H2); ovC.setTransform(dpr * z, 0, 0, dpr * z, dpr * (vw / 2 - cam.x * z), dpr * (vh / 2 - cam.y * z)); for (const [cx, cy, ch] of vis) if (ch.ov) ovC.drawImage(ch.ov, cx * CH, cy * CH, CH, CH);
  if (under > 0) { ovC.globalCompositeOperation = 'destination-out'; const r = 150; const gr = ovC.createRadialGradient(px, py, r * 0.35, px, py, r); gr.addColorStop(0, 'rgba(0,0,0,' + (0.82 * under) + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)'); ovC.fillStyle = gr; ovC.fillRect(px - r, py - r, r * 2, r * 2); ovC.globalCompositeOperation = 'source-over'; }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(ovBuf, 0, 0); ctx.restore(); };
})();
