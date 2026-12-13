'use strict';
// ===== tall structures drawn with perspective each frame (original art) =====
// The camera looks straight down from a fixed height; a point at height h projects outward from the screen centre in proportion to h.
// Everything tall (towers > ~60 m, the London Eye, Elizabeth Tower, columns, Tower Bridge, St Paul's dome) uses the same projection and the
// same north-west sun, so it reads as one consistent 3D city. Ground shadows of buildings are baked in the chunks; dynamic ones are drawn here.
(function () {
const G = window.G, sh = G.shade, PXM = 8;
const KCAM = 1 / 9000; // 1 / camera height in px
const LIGHT = { x: -0.6, y: -0.8 };
let cx = 0, cy = 0;
const pj = (x, y, hm) => { const z = hm * PXM * KCAM; return [x + (x - cx) * z, y + (y - cy) * z]; };
const shadeN = (col, nx, ny) => sh(col, 0.78 + 0.3 * Math.max(-1, Math.min(1, -(nx * LIGHT.x + ny * LIGHT.y))));
const outward = (p, i) => { const a = p[i], b = p[(i + 1) % p.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L; const m = [(a[0] + b[0]) / 2 + nx * 2, (a[1] + b[1]) / 2 + ny * 2]; if (G.pip(p, m[0], m[1])) { nx = -nx; ny = -ny; } return [nx, ny]; };
// extruded footprint between heights z0..z1 (m); scale(t) tapers the plan toward the centroid
function prism(c, p, z0, z1, wall, roof, o = {}) { const cen = G.centroid(p); const sc = o.scale || (() => 1); const at = (q, z) => { const s = sc((z - z0) / ((z1 - z0) || 1)); return pj(cen[0] + (q[0] - cen[0]) * s, cen[1] + (q[1] - cen[1]) * s, z); };
  const walls = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const [nx, ny] = outward(p, i); const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (nx * (cx - mx) + ny * (cy - my) <= 0) continue; walls.push({ a, b, nx, ny, d: Math.hypot(mx - cx, my - cy) }); }
  walls.sort((u, v) => v.d - u.d);
  for (const w of walls) { const A0 = at(w.a, z0), B0 = at(w.b, z0), B1 = at(w.b, z1), A1 = at(w.a, z1); c.beginPath(); c.moveTo(A0[0], A0[1]); c.lineTo(B0[0], B0[1]); c.lineTo(B1[0], B1[1]); c.lineTo(A1[0], A1[1]); c.closePath(); c.fillStyle = shadeN(wall, w.nx, w.ny); c.fill();
    if (o.floors) { c.strokeStyle = o.floorCol || 'rgba(0,0,0,0.22)'; c.lineWidth = o.floorW || 0.7; c.beginPath(); for (let z = z0 + o.floors; z < z1 - 0.5; z += o.floors) { const a = at(w.a, z), b = at(w.b, z); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
    if (o.mullions) { const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); const n = Math.floor(L / o.mullions); c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 0.5; c.beginPath(); for (let k = 1; k < n; k++) { const t = k / n, q = [w.a[0] + (w.b[0] - w.a[0]) * t, w.a[1] + (w.b[1] - w.a[1]) * t]; const a = at(q, z0), b = at(q, z1); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); } c.stroke(); }
    c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(A1[0], A1[1]); c.lineTo(A0[0], A0[1]); c.stroke(); }
  if (roof) { c.beginPath(); p.forEach((q, i) => { const r = at(q, z1); i ? c.lineTo(r[0], r[1]) : c.moveTo(r[0], r[1]); }); c.closePath(); c.fillStyle = roof; c.fill(); c.strokeStyle = sh(roof, 1.25); c.lineWidth = 1.2; c.stroke(); }
  return at; }
// stacked circular slices bottom-up (round towers, domes, columns)
function slices(c, x, y, z0, z1, rf, colf, step = 1.5) { for (let z = z0; z <= z1 + 1e-6; z += step) { const r = rf((z - z0) / ((z1 - z0) || 1), z); if (r <= 0.05) continue; const p = pj(x, y, z), s = 1 + z * PXM * KCAM; const R = r * PXM * s; const g = c.createLinearGradient(p[0] + LIGHT.x * R, p[1] + LIGHT.y * R, p[0] - LIGHT.x * R, p[1] - LIGHT.y * R); const col = colf((z - z0) / ((z1 - z0) || 1), z); g.addColorStop(0, sh(col, 1.18)); g.addColorStop(0.55, col); g.addColorStop(1, sh(col, 0.62)); c.fillStyle = g; c.beginPath(); c.arc(p[0], p[1], R, 0, 7); c.fill(); } }
const disc = (c, x, y, z, rm, fill, stroke) => { const p = pj(x, y, z), R = rm * PXM * (1 + z * PXM * KCAM); c.beginPath(); c.arc(p[0], p[1], R, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); } };
const seg3 = (c, a, b, col, w) => { const p = pj(a[0], a[1], a[2]), q = pj(b[0], b[1], b[2]); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); c.strokeStyle = col; c.lineWidth = w; c.stroke(); };
const square = (x, y, hw, ang) => { const ca = Math.cos(ang), sa = Math.sin(ang); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + (u * ca - v * sa) * hw, y + (u * sa + v * ca) * hw]); };
// ---------- individual structures
function tower(c, b) { const r = G.rng(b.seed + 77); const glass = r() < 0.6 || b.sty === 'city'; const wall = glass ? ['#7f9cb1', '#8aa3b5', '#6f8ea4', '#93a9b8'][Math.floor(r() * 4)] : ['#a9a59c', '#b4aea2', '#9c9a95'][Math.floor(r() * 3)]; const H = b.hm;
  const at = prism(c, b.poly, 0, H, wall, sh(wall, glass ? 0.8 : 0.9), { floors: 3.8, mullions: glass ? 12 : 28, floorCol: glass ? 'rgba(20,35,50,0.3)' : 'rgba(0,0,0,0.25)' });
  // roof plant
  const cen = G.centroid(b.poly), fr = G.bframe(b); const q = pj(cen[0], cen[1], H + 3); const s = 1 + (H + 3) * PXM * KCAM; c.save(); c.translate(q[0], q[1]); c.rotate(Math.atan2(fr.uy, fr.ux)); c.fillStyle = '#8d9196'; c.fillRect(-fr.a * 0.35 * s, -fr.b * 0.35 * s, fr.a * 0.7 * s, fr.b * 0.7 * s); c.strokeStyle = '#5e6267'; c.lineWidth = 1; c.strokeRect(-fr.a * 0.35 * s, -fr.b * 0.35 * s, fr.a * 0.7 * s, fr.b * 0.7 * s); c.restore(); }
function shard(c, b) { const H = 306; prism(c, b.poly, 0, H * 0.93, '#a7c0d0', null, { scale: t => 1 - 0.9 * t, floors: 4.2, mullions: 10, floorCol: 'rgba(40,60,80,0.22)' }); const cen = G.centroid(b.poly); // splintered crown
  for (let i = 0; i < b.poly.length; i++) { const q = b.poly[i]; const top = [cen[0] + (q[0] - cen[0]) * 0.05, cen[1] + (q[1] - cen[1]) * 0.05]; seg3(c, [cen[0] + (q[0] - cen[0]) * 0.1, cen[1] + (q[1] - cen[1]) * 0.1, H * 0.9], [top[0], top[1], H], 'rgba(220,235,245,0.8)', 1.2); } }
function gherkin(c, b) { const cen = G.centroid(b.poly); const R0 = Math.sqrt(b.area / Math.PI) / PXM; const H = 180;
  const rf = t => R0 * (0.82 + 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.1))) * (t > 0.82 ? Math.sqrt(Math.max(0, (1 - t) / 0.18)) : 1);
  slices(c, cen[0], cen[1], 0, H, rf, t => { const band = Math.floor(t * 40 + 0) % 6; return band < 1 ? '#2f4f5e' : '#5f8393'; }, 2.2);
  disc(c, cen[0], cen[1], H, 1.6, '#1d2b33'); }
function bt(c, l) { slices(c, l.x, l.y, 0, 177, (t, z) => z < 6 ? 12 : z > 108 && z < 160 ? (Math.floor(z / 5) % 2 ? 10.5 : 8) : 7.2, (t, z) => z > 108 && z < 160 ? (Math.floor(z / 5) % 2 ? '#e8ecef' : '#3b4a56') : z > 160 ? '#d9dde0' : '#8fa3ae', 2); disc(c, l.x, l.y, 178, 2, '#c33'); }
function column(c, l, monument) { const H = monument ? 61 : 52; const ang = 0.12; prism(c, square(l.x, l.y, (monument ? 4.8 : 6.5) * PXM, ang), 0, monument ? 12 : 5.5, '#bdb5a2', '#cfc8b5');
  if (!monument) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const ca = Math.cos(ang), sa = Math.sin(ang); const x = l.x + (u * ca - v * sa) * 9 * PXM, y = l.y + (u * sa + v * ca) * 9 * PXM; prism(c, square(x, y, 1.6 * PXM, ang), 0, 2.8, '#46494c', '#2d3033'); }
  slices(c, l.x, l.y, monument ? 12 : 5.5, monument ? 50 : 46, () => monument ? 2.3 : 1.7, () => monument ? '#cbbf9f' : '#c9c1ad', 1.6);
  if (monument) { disc(c, l.x, l.y, 50.5, 3.2, '#3d3a34'); slices(c, l.x, l.y, 51, H, t => 1.8 * (1 - t * 0.6), () => '#d4a72c', 1); }
  else { disc(c, l.x, l.y, 46.5, 2.4, '#7b7466'); slices(c, l.x, l.y, 47, H, t => 0.9 * (1 - t * 0.3), () => '#5b5f5c', 1); } }
function clockTower(c, l) { const ang = -0.06; const P = square(l.x, l.y, 6 * PXM, ang); prism(c, P, 0, 55, '#c9b98d', null, { floors: 5, floorCol: 'rgba(80,60,30,0.25)', mullions: 8 * 0.75 }); const at = prism(c, square(l.x, l.y, 6.6 * PXM, ang), 54, 63, '#d4c597', '#3f4a54');
  // clock dials on the camera-facing faces
  for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; const [nx, ny] = outward(P, i); const mx = (a[0] + b[0]) / 2 + nx * 6, my = (a[1] + b[1]) / 2 + ny * 6; if (nx * (cx - mx) + ny * (cy - my) <= 0) continue; const p = pj(mx, my, 58.5), R = 3.4 * PXM * (1 + 58.5 * PXM * KCAM); c.save(); c.translate(p[0], p[1]); c.fillStyle = '#f4eedc'; c.beginPath(); c.arc(0, 0, R, 0, 7); c.fill(); c.strokeStyle = '#2c2a24'; c.lineWidth = 1.2; c.stroke(); const h = (G.hour ? G.hour() : 12); c.rotate(h / 12 * Math.PI * 2); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -R * 0.55); c.stroke(); c.rotate((h % 1) * Math.PI * 2 * 12 - h / 12 * Math.PI * 2); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -R * 0.85); c.stroke(); c.restore(); }
  // belfry and spire
  prism(c, square(l.x, l.y, 5 * PXM, ang), 63, 72, '#c2b07f', null); const base = square(l.x, l.y, 5 * PXM, ang); const apex = [l.x, l.y, 96]; for (let i = 0; i < 4; i++) { const a = base[i], b = base[(i + 1) % 4]; const [nx, ny] = outward(base, i); const A = pj(a[0], a[1], 72), B = pj(b[0], b[1], 72), T = pj(apex[0], apex[1], apex[2]); c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.lineTo(T[0], T[1]); c.closePath(); c.fillStyle = shadeN('#4a5560', nx, ny); c.fill(); } disc(c, l.x, l.y, 96, 0.8, '#d6b04a'); }
function stPaulsDome(c, l) { const x = l.x, y = l.y; slices(c, x, y, 28, 52, () => 17.5, () => '#d9d2c2', 2); // drum + peristyle
  const pr = pj(x, y, 52), R = 17.5 * PXM * (1 + 52 * PXM * KCAM); c.strokeStyle = 'rgba(90,80,60,0.6)'; c.lineWidth = 1; for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; c.beginPath(); c.arc(pr[0] + Math.cos(a) * R * 0.93, pr[1] + Math.sin(a) * R * 0.93, 1.6, 0, 7); c.stroke(); }
  slices(c, x, y, 52, 84, t => 15.6 * Math.sqrt(Math.max(0, 1 - t * t)), () => '#7d8b92', 1.2);
  // ribs
  const top = pj(x, y, 84); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; const b0 = pj(x + Math.cos(a) * 15.6 * PXM, y + Math.sin(a) * 15.6 * PXM, 52); c.beginPath(); c.moveTo(b0[0], b0[1]); c.quadraticCurveTo((b0[0] + top[0]) / 2 + Math.cos(a) * 30, (b0[1] + top[1]) / 2 + Math.sin(a) * 30, top[0], top[1]); c.strokeStyle = 'rgba(40,50,56,0.35)'; c.lineWidth = 0.8; c.stroke(); }
  slices(c, x, y, 84, 104, () => 3.2, () => '#d8d0bd', 1.5); slices(c, x, y, 104, 111, t => 1.6 * (1 - t), () => '#d9b24a', 1); }
function towerBridge(c, l) { const br = G.bridges.find(b => /Tower Bridge/i.test(b.name)); if (!br) return; let dx = 0, dy = 0; br.edges.forEach(e => { const s = (e.ux * (dx || e.ux) + e.uy * (dy || e.uy)) < 0 ? -1 : 1; dx += e.ux * s * e.len; dy += e.uy * s * e.len; }); const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L; const ang = Math.atan2(dy, dx);
  const T = [-1, 1].map(s => [br.x + dx * s * 39 * PXM, br.y + dy * s * 39 * PXM]); const fp = (x, y) => { const ca = Math.cos(ang), sa = Math.sin(ang); return [[-9, -13], [9, -13], [9, 13], [-9, 13]].map(([u, v]) => [x + (u * ca - v * sa) * PXM, y + (u * sa + v * ca) * PXM]); };
  const parts = T.map(t => ({ d: Math.hypot(t[0] - cx, t[1] - cy), f: () => { prism(c, fp(t[0], t[1]), 0, 44, '#b9b2a2', null, { floors: 6, floorCol: 'rgba(60,55,45,0.25)', mullions: 4.5 }); const base = fp(t[0], t[1]); for (let i = 0; i < 4; i++) { const a = base[i], b = base[(i + 1) % 4]; const [nx, ny] = outward(base, i); const A = pj(a[0], a[1], 44), B = pj(b[0], b[1], 44), Tp = pj(t[0], t[1], 62); c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.lineTo(Tp[0], Tp[1]); c.closePath(); c.fillStyle = shadeN('#3f4d5a', nx, ny); c.fill(); } base.forEach(q => slices(c, q[0], q[1], 44, 58, t2 => 1.6 * (1 - t2 * 0.9), () => '#c9c2b0', 2)); } }));
  // high-level walkways (pale blue lattice) between the towers, either side
  const walk = { d: Math.hypot(br.x - cx, br.y - cy) + 1, f: () => { for (const s of [-1, 1]) { const ox = -dy * s * 10 * PXM, oy = dx * s * 10 * PXM; const a = [T[0][0] + dx * 9 * PXM + ox, T[0][1] + dy * 9 * PXM + oy], b = [T[1][0] - dx * 9 * PXM + ox, T[1][1] - dy * 9 * PXM + oy]; const A0 = pj(a[0], a[1], 42), B0 = pj(b[0], b[1], 42), A1 = pj(a[0] - dy * s * 3 * PXM, a[1] + dx * s * 3 * PXM, 45), B1 = pj(b[0] - dy * s * 3 * PXM, b[1] + dx * s * 3 * PXM, 45); c.beginPath(); c.moveTo(A0[0], A0[1]); c.lineTo(B0[0], B0[1]); c.lineTo(B1[0], B1[1]); c.lineTo(A1[0], A1[1]); c.closePath(); c.fillStyle = '#8fb9d6'; c.fill(); c.strokeStyle = '#3d6b8a'; c.lineWidth = 0.8; c.stroke(); } } };
  // suspension chains to the shore
  const chains = { d: 1e9, f: () => { for (const s of [-1, 1]) for (const side of [-1, 1]) { const t = T[s > 0 ? 1 : 0]; const ox = -dy * side * 12 * PXM, oy = dx * side * 12 * PXM; const end = [t[0] + dx * s * 82 * PXM + ox, t[1] + dy * s * 82 * PXM + oy]; const st = [t[0] + dx * s * 9 * PXM + ox, t[1] + dy * s * 9 * PXM + oy]; const N = 12; c.beginPath(); for (let k = 0; k <= N; k++) { const f = k / N; const z = 40 * (1 - f) * (1 - f) + 8 * f; const p = pj(st[0] + (end[0] - st[0]) * f, st[1] + (end[1] - st[1]) * f, z); k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); } c.strokeStyle = '#6c9ec4'; c.lineWidth = 2; c.stroke(); } } };
  [chains, ...parts, walk].sort((a, b) => b.d - a.d).forEach(p => p.f()); }
function eye(c, l, t) { // wheel plane parallel to the riverbank; A-frame legs on the land side; 32 capsules
  if (!l.u) { G.river.bank.dist(l.x, l.y, 4000); const s = G.river.bank.seg; let ux = 0, uy = 1; if (s) { ux = s[2] - s[0]; uy = s[3] - s[1]; const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L; } l.u = [ux, uy]; let nx = -uy, ny = ux; if (G.inRiver(l.x + nx * 200, l.y + ny * 200)) { nx = -nx; ny = -ny; } l.land = [nx, ny]; }
  const [ux, uy] = l.u, [nx, ny] = l.land; const Rm = 60, hub = 70, N = 64; const P3 = (th, off = 0) => [l.x + ux * Math.cos(th) * Rm * PXM + nx * off * PXM, l.y + uy * Math.cos(th) * Rm * PXM + ny * off * PXM, hub + Math.sin(th) * Rm];
  // shadow on the ground (sun from NW, ~45 deg)
  c.fillStyle = 'rgba(0,0,0,0.22)'; c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 3; c.beginPath(); for (let i = 0; i <= N; i++) { const p = P3(i / N * Math.PI * 2); const sx = p[0] - LIGHT.x * p[2] * PXM * 0.6, sy = p[1] - LIGHT.y * p[2] * PXM * 0.6; i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); } c.stroke();
  // legs (A-frame) from the land side to the hub
  const hubP = [l.x, l.y, hub]; for (const s of [-1, 1]) seg3(c, [l.x + nx * 55 * PXM + ux * s * 18 * PXM, l.y + ny * 55 * PXM + uy * s * 18 * PXM, 0], hubP, '#d8dde0', 5);
  // rim (two rings, cable spokes), drawn back-to-front
  const rot = t * 0.026; for (const off of [-3, 3]) { c.beginPath(); for (let i = 0; i <= N; i++) { const p = P3(i / N * Math.PI * 2, off); const q = pj(p[0], p[1], p[2]); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); } c.strokeStyle = '#eef1f3'; c.lineWidth = 2.6; c.stroke(); }
  c.strokeStyle = 'rgba(230,235,240,0.55)'; c.lineWidth = 0.6; c.beginPath(); const hp = pj(hubP[0], hubP[1], hubP[2]); for (let i = 0; i < 32; i++) { const p = P3(i / 32 * Math.PI * 2 + rot); const q = pj(p[0], p[1], p[2]); c.moveTo(hp[0], hp[1]); c.lineTo(q[0], q[1]); } c.stroke();
  // capsules hang outside the rim on the river side
  const caps = []; for (let i = 0; i < 32; i++) { const th = i / 32 * Math.PI * 2 + rot; const p = P3(th, -6); caps.push([p, Math.hypot(p[0] - cx, p[1] - cy)]); } caps.sort((a, b) => b[1] - a[1]);
  for (const [p] of caps) { const q = pj(p[0], p[1], p[2]); const s = 1 + p[2] * PXM * KCAM; c.save(); c.translate(q[0], q[1]); c.rotate(Math.atan2(uy, ux)); c.fillStyle = 'rgba(160,200,225,0.95)'; c.beginPath(); c.ellipse(0, 0, 4 * PXM * s, 2 * PXM * s, 0, 0, 7); c.fill(); c.strokeStyle = '#ffffff'; c.lineWidth = 1; c.stroke(); c.restore(); }
  c.fillStyle = '#9aa3a8'; c.beginPath(); c.arc(hp[0], hp[1], 4 * PXM * (1 + hub * PXM * KCAM) * 0.5, 0, 7); c.fill(); }
// ---------- per frame
G.drawDyn = (c, cam, vw, vh, z, t) => { cx = cam.x; cy = cam.y; const hw = vw / z / 2 + 900, hh = vh / z / 2 + 900; const vis = (x, y) => Math.abs(x - cx) < hw && Math.abs(y - cy) < hh;
  const items = []; for (const b of G.dynBlds) if (vis(b.cx, b.cy)) items.push([b.cx, b.cy, () => b.dyn === 'shard' ? shard(c, b) : b.dyn === 'gherkin' ? gherkin(c, b) : b.dyn === 'tower' ? tower(c, b) : b.dyn === 'bt' ? bt(c, b.lmd) : tower(c, b)]);
  for (const l of G.dynLms) { if (!vis(l.x, l.y)) continue; const f = l.dyn === 'eye' ? () => eye(c, l, t) : l.dyn === 'clock' ? () => clockTower(c, l) : l.dyn === 'column' ? () => column(c, l, l.id === 'monument') : l.dyn === 'towerbridge' ? () => towerBridge(c, l) : l.dyn === 'bt' ? () => bt(c, l) : null; if (f) items.push([l.x, l.y, f]); }
  const sp = G.lmById.stp; if (sp && vis(sp.x, sp.y)) items.push([sp.x, sp.y, () => stPaulsDome(c, sp)]);
  items.sort((a, b) => Math.hypot(b[0] - cx, b[1] - cy) - Math.hypot(a[0] - cx, a[1] - cy)); // farthest first
  for (const it of items) it[2](); };
G.drawLandmarkDyn = () => { };
G.drawLandmarkStatic = () => { };
})();
