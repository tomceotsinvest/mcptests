'use strict';
// ===== chunked static world renderer + sprites =====
(function () {
const G = window.G, CH = 512, SC = 2;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };
G.mk = mk;
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }; G.rr = rr;
const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; r = G.clamp(Math.round(r * f), 0, 255); g = G.clamp(Math.round(g * f), 0, 255); b = G.clamp(Math.round(b * f), 0, 255); return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1); }; G.shade = shade;
const R = G.R = { cache: new Map(), CH, SC, budget: 2, pat: {} };
// patterns
function patterns() {
  const r = G.rng(5); const n = (base, spots, size, w = 128) => { const c = mk(w, w), x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, w, w); spots.forEach(([col, cnt, s]) => { for (let i = 0; i < cnt; i++) { x.fillStyle = col; x.fillRect(r() * w, r() * w, s * (0.5 + r()), s * (0.5 + r())); } }); return c; };
  R.pat.road = n('#3a3d44', [['rgba(255,255,255,0.05)', 500, 1.4], ['rgba(0,0,0,0.12)', 400, 1.6], ['rgba(255,255,255,0.09)', 60, 1]], 1);
  R.pat.grass = n('#5c8a47', [['rgba(255,255,255,0.05)', 300, 3], ['rgba(20,50,10,0.12)', 400, 2.5], ['rgba(140,190,90,0.18)', 120, 2]], 1);
  R.pat.paving = n('#9a9890', [['rgba(255,255,255,0.06)', 300, 2], ['rgba(0,0,0,0.07)', 300, 2]], 1);
  R.pat.pave = (() => { const c = mk(32, 32), x = c.getContext('2d'); x.fillStyle = '#a9a8a2'; x.fillRect(0, 0, 32, 32); x.strokeStyle = 'rgba(0,0,0,0.10)'; x.lineWidth = 1; x.strokeRect(0.5, 0.5, 16, 16); x.strokeRect(16.5, 16.5, 16, 16); x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(0, 0, 32, 16); return c; })();
  R.pat.water = n('#3a6a8c', [['rgba(255,255,255,0.05)', 120, 4], ['rgba(0,20,60,0.12)', 200, 3]], 1);
  R.pat.gravel = n('#b9ad90', [['rgba(0,0,0,0.12)', 300, 1.5], ['rgba(255,255,255,0.15)', 200, 1.5]], 1);
  R.pat.plaza = n('#b5aea0', [['rgba(0,0,0,0.07)', 200, 5], ['rgba(255,255,255,0.08)', 200, 5]], 1);
}
const KCOL = { cafe: '#2a7a5a', rest: '#9a2f2f', conv: '#2a5fa0', super: '#e0a820', shop: '#7a3a8a', bank: '#1f3c6a', hotel: '#7a2a3a', office: '#3a4a5a', flats: '#555', cinema: '#b22', hospital: '#2a8a8a', police: '#1a3a8a', fire: '#b22', museum: '#6a5a3a', library: '#5a6a3a', gym: '#e06020', dealer: '#222', warehouse: '#555', mall: '#3a7ac0', garage: '#2a5aa0', station: '#c22' }; G.KCOL = KCOL;
const lit = new Set(['rest', 'conv', 'hotel', 'cinema', 'hospital', 'police', 'fire', 'super', 'mall', 'flats', 'garage', 'gym', 'library']);
function buildChunk(cx, cy) {
  const x0 = cx * CH, y0 = cy * CH, x1 = x0 + CH, y1 = y0 + CH, M = 70; const rnd = G.rng(cx * 977 + cy * 131 + 7);
  const cv = mk(CH * SC, CH * SC), c = cv.getContext('2d'); c.scale(SC, SC); c.translate(-x0, -y0); c.beginPath(); c.rect(x0, y0, CH, CH); c.clip();
  const gl = mk(CH / 2, CH / 2), g = gl.getContext('2d'); g.scale(0.5, 0.5); g.translate(-x0, -y0); g.globalCompositeOperation = 'lighter';
  const wt = mk(CH / 2, CH / 2), w = wt.getContext('2d'); w.scale(0.5, 0.5); w.translate(-x0, -y0); w.lineCap = 'butt'; w.strokeStyle = '#fff';
  const inb = (a, b, c2, d) => !(c2 < x0 - M || a > x1 + M || d < y0 - M || b > y1 + M);
  // ground
  c.fillStyle = c.createPattern(R.pat.paving, 'repeat'); c.fillRect(x0, y0, CH, CH);
  // parks
  G.parks.forEach(p => { if (!inb(p.x0, p.y0, p.x1, p.y1)) return; c.beginPath(); p.poly.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.closePath(); c.fillStyle = c.createPattern(R.pat.grass, 'repeat'); c.fill(); c.lineWidth = 7; c.strokeStyle = '#47703a'; c.lineJoin = 'round'; c.stroke(); c.lineWidth = 1.5; c.strokeStyle = '#2c3a2a'; c.stroke();
    p.paths.forEach(pl => { c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); pl.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); c.strokeStyle = '#a69b80'; c.lineWidth = 8.5; c.stroke(); c.strokeStyle = R.pat.gravelP || (R.pat.gravelP = c.createPattern(R.pat.gravel, 'repeat')); c.lineWidth = 6.5; c.stroke(); });
    if (p.lake) { const l = p.lake; c.beginPath(); c.ellipse(l.x, l.y, l.rx + 5, l.ry + 5, 0, 0, 7); c.fillStyle = '#8a8470'; c.fill(); c.beginPath(); c.ellipse(l.x, l.y, l.rx, l.ry, 0, 0, 7); c.fillStyle = c.createPattern(R.pat.water, 'repeat'); c.fill(); c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1; c.beginPath(); c.ellipse(l.x - l.rx * .15, l.y - l.ry * .2, l.rx * .55, l.ry * .4, 0, 0, 7); c.stroke(); } });
  // plazas (roundabout islands)
  // river
  const rp = G.river.pts; const rpath = () => { c.beginPath(); rp.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); };
  c.lineJoin = 'round'; c.lineCap = 'round'; rpath(); c.strokeStyle = '#6d6a62'; c.lineWidth = (G.RIVER_HW + 9) * 2; c.stroke(); rpath(); c.strokeStyle = '#9d998d'; c.lineWidth = (G.RIVER_HW + 5) * 2; c.stroke(); rpath(); c.strokeStyle = c.createPattern(R.pat.water, 'repeat'); c.lineWidth = G.RIVER_HW * 2; c.stroke();
  rpath(); c.strokeStyle = 'rgba(120,170,200,0.10)'; c.lineWidth = G.RIVER_HW * 1.2; c.stroke(); rpath(); c.strokeStyle = 'rgba(30,60,90,0.18)'; c.lineWidth = G.RIVER_HW * 0.5; c.stroke();
  // collect edges
  const Rd = G.roads, N = Rd.nodes, set = new Set(), CG = Rd.CG;
  for (let gx = Math.floor((x0 - M) / CG); gx <= Math.floor((x1 + M) / CG); gx++) for (let gy = Math.floor((y0 - M) / CG); gy <= Math.floor((y1 + M) / CG); gy++) { const l = Rd.eg.get(gx * 256 + gy); if (l) l.forEach(i => set.add(i)); }
  const E = [...set].map(i => Rd.edges[i]); const nset = new Set(); E.forEach(e => { nset.add(e.a); nset.add(e.b); });
  const line = (e, ctx) => { const A = N[e.a], B = N[e.b]; ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); };
  // bridge bodies
  E.filter(e => e.bridge).forEach(e => { const A = N[e.a], B = N[e.b]; c.lineCap = 'butt'; c.beginPath(); line(e, c); c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = e.w + e.pw * 2 + 8; c.save(); c.translate(5, 7); c.stroke(); c.restore(); c.beginPath(); line(e, c); c.strokeStyle = '#6b665c'; c.lineWidth = e.w + e.pw * 2 + 7; c.stroke(); });
  // pavements
  c.lineCap = 'round'; const pv = c.createPattern(R.pat.pave, 'repeat'); const junc = (n, extra, rho, col) => { const m = n.ang.length; if (m < 3) return; for (let i = 0; i < m; i++) { const a1 = n.ang[i], a2 = n.ang[(i + 1) % m]; let dt = a2.ang - a1.ang; if (dt <= 0) dt += Math.PI * 2; if (dt > Math.PI * 0.93 || dt < 0.25) continue; const e1 = Rd.edges[a1.id], e2 = Rd.edges[a2.id]; const h1 = e1.w / 2 + extra, h2 = e2.w / 2 + extra; const d1x = Math.cos(a1.ang), d1y = Math.sin(a1.ang), d2x = Math.cos(a2.ang), d2y = Math.sin(a2.ang); const n1x = -d1y, n1y = d1x, n2x = d2y, n2y = -d2x; const vx = n2x * h2 - n1x * h1, vy = n2y * h2 - n1y * h1; const cr = d1x * d2y - d1y * d2x; if (Math.abs(cr) < 0.05) continue; const t = (vx * d2y - vy * d2x) / cr; const Cx = n.x + n1x * h1 + d1x * t, Cy = n.y + n1y * h1 + d1y * t; let tau = rho / Math.tan(dt / 2); tau = Math.min(tau, 34, e1.len * 0.4, e2.len * 0.4); const rr2 = tau * Math.tan(dt / 2); const T1x = Cx + d1x * tau, T1y = Cy + d1y * tau; c.beginPath(); c.moveTo(Cx, Cy); c.lineTo(T1x, T1y); c.arcTo(Cx, Cy, Cx + d2x * tau, Cy + d2y * tau, rr2); c.closePath(); c.fillStyle = col; c.fill(); } };
  E.filter(e => e.cls !== 'R').forEach(e => { c.beginPath(); line(e, c); c.strokeStyle = pv; c.lineWidth = e.w + e.pw * 2; c.stroke(); });
  E.filter(e => e.cls === 'R').forEach(e => { c.beginPath(); line(e, c); c.strokeStyle = pv; c.lineWidth = e.w + e.pw * 2; c.stroke(); });
  nset.forEach(i => junc(N[i], N[i].e.length ? 15 : 15, 20, pv));
  // kerbs + asphalt
  c.lineCap = 'butt'; E.forEach(e => { c.beginPath(); line(e, c); c.strokeStyle = '#7d7c77'; c.lineWidth = e.w + 3; c.stroke(); });
  nset.forEach(i => { const n = N[i]; if (n.ang.length >= 3) { const sv = n.e; junc(n, 1.5, 18, '#7d7c77'); } });
  const rp2 = c.createPattern(R.pat.road, 'repeat');
  E.forEach(e => { c.beginPath(); line(e, c); c.strokeStyle = rp2; c.lineWidth = e.w; c.stroke(); w.beginPath(); line(e, w); w.lineWidth = e.w; w.stroke(); });
  nset.forEach(i => { const n = N[i]; if (n.ang.length >= 3) { junc(n, 0, 14, rp2); } if (n.ring || n.deg >= 3) { c.beginPath(); c.arc(n.x, n.y, n.hw - 12, 0, 7); c.fillStyle = rp2; c.fill(); } });
  // roundabout islands
  G.rabts.forEach(r => { if (!inb(r.x - r.r, r.y - r.r, r.x + r.r, r.y + r.r)) return; c.beginPath(); c.arc(r.x, r.y, r.r - 20, 0, 7); c.fillStyle = '#7d7c77'; c.fill(); c.beginPath(); c.arc(r.x, r.y, r.r - 22, 0, 7); c.fillStyle = (r.name === 'Trafalgar Square' || r.name === 'Piccadilly Circus' || r.name === 'Victoria Memorial') ? c.createPattern(R.pat.plaza, 'repeat') : c.createPattern(R.pat.grass, 'repeat'); c.fill(); });
  // markings
  c.lineCap = 'butt'; E.forEach(e => { const A = N[e.a], B = N[e.b]; const ca = A.deg >= 3 || A.ring ? A.hw - 2 : 6, cb = B.deg >= 3 || B.ring ? B.hw - 2 : 6; const L = e.len - ca - cb; if (L < 16) return;
    const x1 = A.x + e.ux * ca, y1 = A.y + e.uy * ca, x2 = B.x - e.ux * cb, y2 = B.y - e.uy * cb; c.beginPath();
    if (e.cls === 'R') { c.setLineDash([8, 10]); c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.4; c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]); return; }
    if (e.cls === 'A') { for (const o of [-1.4, 1.4]) { c.beginPath(); c.moveTo(x1 - e.uy * o, y1 + e.ux * o); c.lineTo(x2 - e.uy * o, y2 + e.ux * o); c.strokeStyle = 'rgba(235,235,225,0.85)'; c.lineWidth = 1.3; c.stroke(); } for (const o of [-1, 1]) { const q = e.w / 2 - 3.5; c.beginPath(); c.moveTo(x1 - e.uy * q * o, y1 + e.ux * q * o); c.lineTo(x2 - e.uy * q * o, y2 + e.ux * q * o); c.strokeStyle = 'rgba(240,200,60,0.75)'; c.lineWidth = 1; c.stroke(); } }
    else { c.setLineDash(e.cls === 'B' ? [13, 11] : [9, 12]); c.moveTo(x1, y1); c.lineTo(x2, y2); c.strokeStyle = 'rgba(235,235,225,0.8)'; c.lineWidth = 1.4; c.stroke(); c.setLineDash([]); if (e.cls === 'B') for (const o of [-1, 1]) { const q = e.w / 2 - 3; c.beginPath(); c.moveTo(x1 - e.uy * q * o, y1 + e.ux * q * o); c.lineTo(x2 - e.uy * q * o, y2 + e.ux * q * o); c.strokeStyle = 'rgba(235,235,225,0.5)'; c.lineWidth = 1; c.stroke(); } }
    // stop lines at signals
    [[A, 1], [B, -1]].forEach(([n, s]) => { if (!n.sig) return; const d = n.hw - 3; const px = n.x + e.ux * s * d, py = n.y + e.uy * s * d; const lx = e.uy, ly = -e.ux; const wdt = e.w / 2 - 2; const sx = px + lx * 0, sy = py + ly * 0; c.beginPath(); c.moveTo(sx - lx * 0, sy - ly * 0); c.moveTo(px, py); c.lineTo(px + lx * wdt, py + ly * wdt); c.strokeStyle = 'rgba(240,240,235,0.85)'; c.lineWidth = 2.2; c.stroke(); }); });
  // zebra crossings
  G.props.zebras.forEach(z => { const e = Rd.edges[z.e]; const A = N[e.a]; const px = A.x + e.ux * z.d, py = A.y + e.uy * z.d; if (px < x0 - 40 || px > x1 + 40 || py < y0 - 40 || py > y1 + 40) return; c.save(); c.translate(px, py); c.rotate(Math.atan2(e.uy, e.ux)); c.fillStyle = 'rgba(240,240,235,0.9)'; for (let o = -e.w / 2 + 3; o < e.w / 2 - 2; o += 6.5) c.fillRect(-6, o, 12, 3.6); c.restore(); w.save(); w.restore(); });
  // rails
  const rails = G.railPolys.filter(({ p }) => { let a = 1e9, b = 1e9, c2 = -1e9, d = -1e9; p.forEach(q => { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c2 = Math.max(c2, q[0]); d = Math.max(d, q[1]); }); return inb(a, b, c2, d); });
  const rpath2 = p => { c.beginPath(); p.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); };
  c.lineJoin = 'round'; c.lineCap = 'butt';
  rails.forEach(({ p }) => { c.save(); c.translate(5, 7); rpath2(p); c.strokeStyle = 'rgba(0,0,0,0.33)'; c.lineWidth = 38; c.stroke(); c.restore(); });
  rails.forEach(({ p }) => { rpath2(p); c.strokeStyle = '#5b5852'; c.lineWidth = 38; c.stroke(); rpath2(p); c.strokeStyle = '#8f8b80'; c.lineWidth = 35; c.stroke(); rpath2(p); c.strokeStyle = '#5e5a52'; c.lineWidth = 31; c.stroke(); rpath2(p); c.strokeStyle = '#6c665a'; c.setLineDash([2, 5]); c.lineWidth = 27; c.stroke(); c.setLineDash([]); for (const o of [-1, 1]) { c.save(); rpath2(p); c.strokeStyle = '#2a2a2c'; c.lineWidth = 1.5; c.translate(0, 0); c.restore(); } });
  rails.forEach(({ p, l }) => { for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; for (const o of [-6, 6]) { c.beginPath(); c.moveTo(a[0] - uy * o, a[1] + ux * o); c.lineTo(b[0] - uy * o, b[1] + ux * o); c.strokeStyle = '#d0cfd0'; c.lineWidth = 1.4; c.stroke(); } } });
  // rail stations platforms
  G.lines.forEach(l => { if (l.t === 'tube') return; l.stops.forEach(s => { const st = G.stn[s.id]; const sx = l.poly[s.pi]; let tn = false; const prevI = Math.max(0, s.pi - 1), nextI = Math.min(l.poly.length - 2, s.pi); if (l.tunAt(nextI) && (s.pi === 0 || l.tunAt(prevI))) return; if (!inb(sx[0] - 120, sx[1] - 120, sx[0] + 120, sx[1] + 120)) return; const a = l.poly[Math.max(0, s.pi - 1)], b = l.poly[Math.min(l.poly.length - 1, s.pi + 1)]; const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); c.save(); c.translate(sx[0], sx[1]); c.rotate(ang); c.fillStyle = '#b8b6ae'; c.fillRect(-70, -26, 140, 9); c.fillRect(-70, 17, 140, 9); c.fillStyle = '#e8c830'; c.fillRect(-70, -18, 140, 1.4); c.fillRect(-70, 17, 140, 1.4); c.fillStyle = '#4a5560'; c.fillRect(-50, -29, 100, 5); c.fillRect(-50, 24, 100, 5); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-48, -22, 100, 5); c.restore(); }); });
  // buildings
  const bset = new Set(); G.bldsNear((x0 + x1) / 2, (y0 + y1) / 2, CH / 2 + M, b => bset.add(b)); const B = [...bset].filter(b => b.x + b.w + 80 > x0 && b.x - 80 < x1 && b.y + b.h + 80 > y0 && b.y - 80 < y1);
  B.sort((a, b2) => a.y - b2.y);
  B.forEach(b => { const sx = b.ht * 0.45, sy = b.ht * 0.65; c.fillStyle = 'rgba(8,10,20,0.30)'; c.beginPath(); c.moveTo(b.x + b.w, b.y); c.lineTo(b.x + b.w + sx, b.y + sy); c.lineTo(b.x + b.w + sx, b.y + b.h + sy); c.lineTo(b.x + sx, b.y + b.h + sy); c.lineTo(b.x, b.y + b.h); c.lineTo(b.x + b.w, b.y + b.h); c.closePath(); c.fill(); });
  B.forEach(b => { if (b.lm) return; roof(c, b, rnd); });
  // landmarks
  G.lms.forEach(l => { if (inb(l.x - 120, l.y - 120, l.x + 120, l.y + 120) && G.drawLandmarkStatic) G.drawLandmarkStatic(c, l, rnd); });
  // doors, awnings & signs
  B.forEach(b => { if (!b.door) return; const d = b.door; const col = b.kind === 'plain' ? null : (KCOL[b.kind] || '#555'); c.save(); c.translate(d.x, d.y); c.rotate(Math.atan2(d.ny, d.nx) + Math.PI / 2); // local: +y points into building? after rotate, -y = outward
    if (col && !b.lm) { const aw = b.kind === 'station' ? 26 : 22, ah = 9; c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-aw / 2 + 1.5, -ah + 2.5, aw, ah); c.fillStyle = col; c.fillRect(-aw / 2, -ah, aw, ah); c.fillStyle = 'rgba(255,255,255,0.18)'; for (let i = -aw / 2; i < aw / 2; i += 4) c.fillRect(i, -ah, 2, ah); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-aw / 2, -1.5, aw, 1.5); }
    c.fillStyle = '#20252b'; c.fillRect(-3.2, -2, 6.4, 3.4); c.fillStyle = b.kind === 'plain' ? '#5a3a2a' : '#caa'; c.fillRect(-2.4, -1.2, 4.8, 2); if (b.kind === 'station') { c.fillStyle = '#fff'; c.beginPath(); c.arc(0, -22, 8, 0, 7); c.fill(); c.strokeStyle = '#d4202a'; c.lineWidth = 2.4; c.beginPath(); c.arc(0, -22, 5.6, 0, 7); c.stroke(); c.fillStyle = '#1c3c8c'; c.fillRect(-9, -23.2, 18, 2.6); }
    c.restore();
    if (b.name && b.kind !== 'plain' && !b.lm && (d.ny ? b.w : b.h) >= 34) { c.save(); c.translate(d.x + d.nx * 5, d.y + d.ny * 5); const ang = d.side === 'w' ? -Math.PI / 2 : d.side === 'e' ? Math.PI / 2 : 0; c.rotate(ang); c.font = 'bold 5.6px "Helvetica Neue",Arial'; c.textAlign = 'center'; c.fillStyle = 'rgba(255,255,255,0.92)'; c.fillText(b.kind === 'station' ? '' : b.name.slice(0, 22), 0, d.side === 's' ? 3 : -1.5); c.restore(); } });
  // props: lamps, benches, boxes
  const inP = p => p.x > x0 - 12 && p.x < x1 + 12 && p.y > y0 - 12 && p.y < y1 + 12;
  G.props.lamps.forEach(p => { if (!inP(p)) return; c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(p.x + 2, p.y + 2.5, 2.2, 0, 7); c.fill(); c.strokeStyle = '#2b2f36'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + Math.cos(p.a) * 6, p.y + Math.sin(p.a) * 6); c.stroke(); c.fillStyle = '#1f2329'; c.beginPath(); c.arc(p.x, p.y, 1.8, 0, 7); c.fill(); c.fillStyle = '#e8e2c0'; c.beginPath(); c.arc(p.x + Math.cos(p.a) * 6, p.y + Math.sin(p.a) * 6, 1.7, 0, 7); c.fill(); });
  G.props.benches.forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(-6, -2, 13, 5); c.fillStyle = '#6a4a2c'; c.fillRect(-6.5, -2.6, 13, 5); c.fillStyle = '#8a6a44'; for (let i = 0; i < 4; i++) c.fillRect(-6 + i * 3.3, -2.2, 2.4, 4.4); c.fillStyle = '#2b2b2b'; c.fillRect(-6.5, -3.4, 13, 1.1); c.restore(); });
  G.props.boxes.forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(-2.5, -2, 6, 6); if (p.t === 'phone') { c.fillStyle = '#c4202a'; c.fillRect(-3, -3, 6, 6); c.fillStyle = '#e88'; c.fillRect(-2, -2, 4, 4); c.fillStyle = '#7a1218'; c.fillRect(-1.2, -1.2, 2.4, 2.4); } else { c.fillStyle = '#b81c24'; c.beginPath(); c.arc(0, 0, 3.4, 0, 7); c.fill(); c.fillStyle = '#7a1218'; c.beginPath(); c.arc(0, 0, 1.8, 0, 7); c.fill(); } c.restore(); });
  G.props.racks.forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = '#2f6f9f'; c.fillRect(-14, -3.5, 28, 7); c.fillStyle = '#d8e8f0'; for (let i = 0; i < p.n; i++) c.fillRect(-12 + i * 4.4, -2, 2.2, 4); c.fillStyle = '#fff'; c.font = 'bold 3.5px sans-serif'; c.textAlign = 'center'; c.fillText('BIKES', 0, -4.5); c.restore(); });
  (G.props.shelters || []).forEach(p => { if (!inP(p)) return; c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(-9, -3.5, 20, 9); c.fillStyle = '#5a6b78'; c.fillRect(-10, -4, 20, 8); c.fillStyle = 'rgba(160,200,225,0.7)'; c.fillRect(-9, -3, 18, 6); c.fillStyle = '#d4202a'; c.beginPath(); c.arc(11, 0, 3.4, 0, 7); c.fill(); c.fillStyle = '#fff'; c.fillRect(9.2, -0.6, 3.6, 1.2); c.restore(); });
  G.props.piers.forEach(p => { if (!inP(p)) return; const s = p.seg; const ang = Math.atan2(s[3] - s[1], s[2] - s[0]); c.save(); c.translate(p.x, p.y); c.rotate(ang); const off = (G.RIVER_HW - 4); c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(-22, -off - 2, 52, 14); c.fillStyle = '#7a6a52'; c.fillRect(-24, -off - 4, 48, 12); c.fillStyle = '#9a8a6c'; c.fillRect(-22, -off - 2, 44, 8); c.fillStyle = '#1c6a9c'; c.fillRect(-14, -off - 1, 28, 2.5); c.restore(); });
  G.props.piers.forEach(p => { });
  c.setLineDash([]);
  R.cache.set(cx + ',' + cy, { cv, gl, wt, t: performance.now() });
  return R.cache.get(cx + ',' + cy);
}
function roof(c, b, rnd) {
  const r = G.rng(b.seed || 1); let col = b.col; if (b.kind === 'station') col = '#6b7380'; const f = 0.92 + r() * 0.16; col = shade(col, f);
  const x = b.x, y = b.y, w = b.w, h = b.h; c.fillStyle = shade(col, 0.72); c.fillRect(x, y, w, h);
  const glass = (b.sty === 'city' || b.sty === 'dock') && b.ht > 44;
  const ins = 2; c.fillStyle = col; c.fillRect(x + ins, y + ins, w - ins * 2, h - ins * 2);
  if (b.roof === 'gable' || b.roof === 'hip') { const horiz = w >= h; c.fillStyle = shade(col, 1.12); if (horiz) c.fillRect(x + ins, y + ins, w - ins * 2, (h - ins * 2) / 2); else c.fillRect(x + ins, y + ins, (w - ins * 2) / 2, h - ins * 2); c.strokeStyle = 'rgba(0,0,0,0.10)'; c.lineWidth = 0.7; c.beginPath(); if (horiz) for (let i = y + 4; i < y + h - 2; i += 3.2) { c.moveTo(x + 2, i); c.lineTo(x + w - 2, i); } else for (let i = x + 4; i < x + w - 2; i += 3.2) { c.moveTo(i, y + 2); c.lineTo(i, y + h - 2); } c.stroke(); c.strokeStyle = shade(col, 0.6); c.lineWidth = 1.2; c.beginPath(); if (horiz) { c.moveTo(x + 2, y + h / 2); c.lineTo(x + w - 2, y + h / 2); } else { c.moveTo(x + w / 2, y + 2); c.lineTo(x + w / 2, y + h - 2); } c.stroke();
    const n = Math.floor((horiz ? w : h) / 18); for (let i = 0; i < n; i++) { if (r() < 0.55) { const t = (i + 0.5) / n; const cx = horiz ? x + t * w : x + w / 2, cy = horiz ? y + h / 2 : y + t * h; c.fillStyle = '#4a3a34'; c.fillRect(cx - 2, cy - 2, 4, 4); c.fillStyle = '#2a201c'; c.fillRect(cx - 1.2, cy - 1.2, 2.4, 2.4); } } }
  else { c.strokeStyle = shade(col, 1.25); c.lineWidth = 1.4; c.strokeRect(x + 4, y + 4, w - 8, h - 8); c.fillStyle = shade(col, 0.95); c.fillRect(x + 5, y + 5, w - 10, h - 10);
    if (glass) { const gr = c.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.5, 'rgba(120,170,210,0.10)'); gr.addColorStop(1, 'rgba(20,50,80,0.25)'); c.fillStyle = gr; c.fillRect(x + 2, y + 2, w - 4, h - 4); c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 0.6; c.beginPath(); for (let i = x + 8; i < x + w - 4; i += 8) { c.moveTo(i, y + 3); c.lineTo(i, y + h - 3); } for (let j = y + 8; j < y + h - 4; j += 8) { c.moveTo(x + 3, j); c.lineTo(x + w - 3, j); } c.stroke(); }
    else { const n = 1 + Math.floor(r() * 4) + Math.floor(w * h / 3500); for (let i = 0; i < n; i++) { const t = r(); const px = x + 7 + r() * Math.max(1, w - 22), py = y + 7 + r() * Math.max(1, h - 22); if (t < 0.4) { c.fillStyle = '#8a8d92'; c.fillRect(px, py, 8, 6); c.fillStyle = '#6a6d72'; c.fillRect(px + 1, py + 1, 6, 4); c.strokeStyle = '#444'; c.lineWidth = .5; c.beginPath(); c.arc(px + 4, py + 3, 1.8, 0, 7); c.stroke(); } else if (t < 0.7) { c.fillStyle = '#9fc3d6'; c.fillRect(px, py, 9, 7); c.strokeStyle = '#e8f2f8'; c.lineWidth = .7; c.strokeRect(px, py, 9, 7); c.beginPath(); c.moveTo(px + 4.5, py); c.lineTo(px + 4.5, py + 7); c.stroke(); } else if (t < 0.85) { c.fillStyle = '#7a7a76'; c.beginPath(); c.arc(px + 3, py + 3, 3.2, 0, 7); c.fill(); c.fillStyle = '#9a9a96'; c.beginPath(); c.arc(px + 3, py + 3, 2, 0, 7); c.fill(); } else { c.fillStyle = shade(col, 0.7); c.fillRect(px, py, 6, 6); } } } }
  c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y); c.lineTo(x + w, y); c.stroke();
}
R.draw = function () { };
R.get = function (cx, cy, force) { const k = cx + ',' + cy; let ch = R.cache.get(k); if (ch) { ch.t = performance.now(); return ch; } if (!force && R.budget <= 0) return null; R.budget--; return buildChunk(cx, cy); };
R.trim = function () { if (R.cache.size > 56) { const a = [...R.cache.entries()].sort((p, q) => p[1].t - q[1].t); for (let i = 0; i < a.length - 44; i++) R.cache.delete(a[i][0]); } };
R.init = function () { patterns(); };
})();
