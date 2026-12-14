// Stations: platforms generated from the OSM platform polygons (position, length, side, width), with coping,
// tactile strip, yellow line, lamps, benches, shelters, canopies, running-in boards, stop boards and fences.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, STATIONS, LINES, pathAt, nearestTrack, project } from './route.js';
import { makeCanvas, tex, rnd, rr, concrete, brick } from './textures.js';

export const PLAT_H = 0.915, EDGE = 1.45; // platform height above rail, edge offset from track centre
const m = {};
function mats() {
  if (m.asphalt) return m;
  const a = makeCanvas(256, 256), g = a.getContext('2d'); g.fillStyle = '#5b5a57'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 12000; i++) { const v = rr(50, 130) | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(rnd() * 256, rnd() * 256, 1.4, 1.4); }
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(30,30,30,${rr(0.05, 0.15)})`; g.beginPath(); g.arc(rnd() * 256, rnd() * 256, rr(5, 30), 0, 7); g.fill(); }
  m.asphalt = new THREE.MeshStandardMaterial({ map: tex(a), roughness: 0.9 });
  const t = makeCanvas(128, 128), h = t.getContext('2d'); h.fillStyle = '#c9b98a'; h.fillRect(0, 0, 128, 128); h.fillStyle = '#b3a273';
  for (let y = 8; y < 128; y += 16) for (let x = 8; x < 128; x += 16) { h.beginPath(); h.arc(x, y, 4, 0, 7); h.fill(); }
  m.tactile = new THREE.MeshStandardMaterial({ map: tex(t), roughness: 0.8 });
  m.coping = new THREE.MeshStandardMaterial({ color: 0xd6d2c6, roughness: 0.7, map: tex(concrete({ base: [205, 200, 188], w: 128, h: 128, panels: true })) });
  m.yellow = new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.6 });
  m.white = new THREE.MeshStandardMaterial({ color: 0xf0f0ea, roughness: 0.6 });
  m.wall = new THREE.MeshStandardMaterial({ map: tex(brick({ base: [120, 66, 50] })), roughness: 0.95 });
  m.dark = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.7 });
  m.navy = new THREE.MeshStandardMaterial({ color: 0x1d2b45, roughness: 0.5, metalness: 0.2 });
  m.grey = new THREE.MeshStandardMaterial({ color: 0x8b9096, roughness: 0.5, metalness: 0.4 });
  m.glass = new THREE.MeshStandardMaterial({ color: 0xa8c0cc, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35 });
  m.canopy = new THREE.MeshStandardMaterial({ color: 0xe7e3d8, roughness: 0.6, side: THREE.DoubleSide });
  m.valance = new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.6 });
  m.wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.8 });
  return m;
}
function nameBoard(name, w = 3.6, h = 0.62) {
  const c = makeCanvas(1024, Math.round(1024 * h / w)), g = c.getContext('2d');
  g.fillStyle = '#16233f'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#f4f4f0'; g.font = `600 ${c.height * 0.5}px Helvetica, Arial`; g.textBaseline = 'middle'; g.fillText(name, c.height * 0.45, c.height * 0.53, c.width - c.height * 0.9);
  g.fillStyle = '#c8102e'; g.fillRect(0, c.height - 10, c.width, 10);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.4 }));
}
function stopBoard(n) {
  const c = makeCanvas(128, 160), g = c.getContext('2d'); g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, 128, 160); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 154);
  g.fillStyle = '#111'; g.font = 'bold 110px Helvetica'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 86);
  return new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.56), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.5 }));
}
// cross-section sweep in our line's (s,u) frame with variable edges: rows of [u,v] per sample
function sweepRows(rows) {
  const pos = [], uv = [], idx = [], np = rows[0].pts.length;
  rows.forEach((r, i) => { r.pts.forEach(([x, y, z], j) => { pos.push(x, y, z); uv.push(r.uv[j], r.s / 3); }); });
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < np - 1; j++) { const a = i * np + j, b = a + 1, c = a + np, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export function buildStations(scene) {
  mats();
  const group = new THREE.Group(); scene.add(group);
  const out = [];
  const P = {};
  // assign every OSM platform polygon to its bordering track & side, expressed in our (s,u) frame
  const plats = R.platforms.map(pl => {
    const cen = pl.poly.reduce((a, [x, y]) => [a[0] + x / pl.poly.length, a[1] + y / pl.poly.length], [0, 0]);
    const counts = new Map();
    for (const [x, y] of pl.poly) { const t = nearestTrack(x, -y, 4.5); if (t) counts.set(t.line, (counts.get(t.line) || 0) + 1); }
    let line = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (line === undefined) { const t = nearestTrack(cen[0], -cen[1], 40); line = t ? t.line : 0; }
    const pc = project(cen[0], -cen[1]);
    // area → width
    let A = 0; for (let i = 0; i < pl.poly.length; i++) { const [x1, y1] = pl.poly[i], [x2, y2] = pl.poly[(i + 1) % pl.poly.length]; A += x1 * y2 - x2 * y1; }
    const len = pl.len0 || pl.s1 - pl.s0, width = THREE.MathUtils.clamp(Math.abs(A / 2) / Math.max(20, len), 2.6, 9);
    return { pl, line, uc: pc.u, width, s0: pl.s0, s1: pl.s1 };
  });
  for (const st of STATIONS) {
    const mine = plats.filter(p => p.s0 < st.s1 + 40 && p.s1 > st.s0 - 40);
    const S = { st, platforms: [], lights: [] };
    for (const p of mine) {
      // bordering track lateral offset along s, and which side of it the platform lies
      const rows = [], top = [], wall = [], tact = [], yel = [];
      let side = 0;
      for (let s = p.s0; s <= p.s1 + 0.01; s += 2) {
        pathAt(s, P);
        const px = P.x + P.rx * p.uc, pz = P.z + P.rz * p.uc;
        const t = p.line === 0 ? { d: Math.abs(p.uc), y: P.y } : nearestTrack(px, pz, 30, false, p.line);
        if (!t) continue;
        let ut;
        if (p.line === 0) ut = 0; else { const pr = project(px, pz); ut = pr.u + (p.uc > pr.u ? -1 : 1) * 0; const tt = nearestTrack(P.x + P.rx * p.uc, P.z + P.rz * p.uc, 30, false, p.line); const q = project(...(() => { // locate the track point itself
          const L = LINES[p.line], A = L.pts[tt.k], B = L.pts[Math.min(L.pts.length - 1, tt.k + 1)]; return [A.x + (B.x - A.x) * tt.t, A.z + (B.z - A.z) * tt.t]; })()); ut = q.u; }
        if (!side) side = p.uc > ut ? 1 : -1;
        const ue = ut + side * EDGE, uf = ue + side * p.width, y = t.y + PLAT_H;
        const W = (u, dy) => [P.x + P.rx * u, y + dy, P.z + P.rz * u];
        const ramp = Math.min(1, (s - p.s0) / 6, (p.s1 - s) / 6), ry = (1 - Math.max(0, ramp)) * -PLAT_H * 0.95;
        rows.push({ s, pts: [W(ue - side * 0.0, -PLAT_H - 0.3), W(ue - side * 0.0, -0.1 + ry), W(ue + side * 0.06, 0 + ry)], uv: [0, 0.35, 0.4] });
        top.push({ s, pts: [W(ue + side * 0.06, ry), W(ue + side * 0.62, ry), W(ue + side * 0.62, ry + 0.003)], uv: [0, 0.4, 0.41] });
        tact.push({ s, pts: [W(ue + side * 0.62, ry + 0.003), W(ue + side * 1.02, ry + 0.003)], uv: [0, 0.4] });
        yel.push({ s, pts: [W(ue + side * 0.5, ry + 0.006), W(ue + side * 0.6, ry + 0.006)], uv: [0, 0.1] });
        wall.push({ s, pts: [W(ue + side * 1.02, ry + 0.003), W(uf, ry), W(uf, ry - 0.0), W(uf, -PLAT_H - 0.4)], uv: [0, p.width, p.width, p.width + 1] });
        p.y = y; p.side = side; p.ue = p.ue ?? []; p.ue.push([s, ue]);
      }
      if (rows.length < 2) continue;
      if (side < 0) for (const arr of [rows, top, tact, yel, wall]) for (const r of arr) r.pts.reverse();
      const fix = (g) => g;
      group.add(Object.assign(new THREE.Mesh(fix(sweepRows(rows)), m.wall), { receiveShadow: true }));
      group.add(Object.assign(new THREE.Mesh(sweepRows(top), m.coping), { receiveShadow: true }));
      group.add(Object.assign(new THREE.Mesh(sweepRows(tact), m.tactile), { receiveShadow: true }));
      group.add(new THREE.Mesh(sweepRows(yel), m.yellow));
      group.add(Object.assign(new THREE.Mesh(sweepRows(wall), m.asphalt), { receiveShadow: true }));
      S.platforms.push(p);
      furnish(group, st, p, S);
    }
    out.push(S);
  }
  return out;
}

// furniture along one platform
function furnish(group, st, p, S) {
  const P = {}, side = p.side, ours = p.line === 0;
  const ueAt = s => { let best = p.ue[0]; for (const e of p.ue) if (Math.abs(e[0] - s) < Math.abs(best[0] - s)) best = e; return best[1]; };
  const place = (obj, s, du, dy = 0, faceTrack = true) => { pathAt(s, P); const u = ueAt(s) + side * du; obj.position.set(P.x + P.rx * u, p.y + dy, P.z + P.rz * u); obj.rotation.y = P.yaw + (faceTrack ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : 0); group.add(obj); return obj; };
  const len = p.s1 - p.s0, back = Math.min(p.width - 0.4, 4.2);
  // lamp posts every ~16 m
  const lampGeo = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.08, 4.2, 8).translate(0, 2.1, 0), new THREE.BoxGeometry(0.9, 0.08, 0.12).translate(-0.4, 4.15, 0)]);
  const headGeo = new THREE.BoxGeometry(0.7, 0.12, 0.22).translate(-0.6, 4.05, 0);
  for (let s = p.s0 + 6; s < p.s1 - 4; s += 16) { const l = place(new THREE.Mesh(lampGeo, m.grey), s, Math.min(back, 2.4), 0); l.rotation.y += Math.PI / 2; const h = new THREE.Mesh(headGeo, m.dark); l.add(h); l.castShadow = true; }
  // running-in name boards on posts near both ends + mid
  for (const f of [0.12, 0.5, 0.88]) {
    const s = p.s0 + len * f, b = nameBoard(st.name.length > 18 ? st.name.replace(' & ', ' & ') : st.name, st.name.length > 18 ? 4.8 : 3.4);
    place(b, s, Math.min(back + 0.2, p.width - 0.3), 2.35);
    for (const k of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8), m.grey); place(post, s + k * (st.name.length > 18 ? 2.2 : 1.5), Math.min(back + 0.25, p.width - 0.25), 1.35); }
  }
  // benches + bins
  for (let s = p.s0 + 22; s < p.s1 - 15; s += 31) {
    const bench = new THREE.Group(); bench.add(at(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.06, 0.45), m.grey), 0, 0.46, 0));
    bench.add(at(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 0.05), m.grey), 0, 0.75, -0.22));
    for (const x of [-0.75, 0.75]) bench.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.4), m.dark), x, 0.23, 0));
    place(bench, s, Math.min(back, 3.0), 0);
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.9, 12), m.dark); place(bin, s + 2.2, Math.min(back, 3.0), 0.45);
  }
  // waiting shelter (glass) on wider platforms
  if (p.width > 3.2) {
    const s = p.s0 + len * 0.4, sh = new THREE.Group();
    sh.add(at(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 1.6), m.grey), 0, 2.45, 0));
    for (const [x, z, w, d] of [[0, -0.75, 4.2, 0.03], [-2.05, 0, 0.03, 1.5], [2.05, 0, 0.03, 1.5]]) sh.add(at(new THREE.Mesh(new THREE.BoxGeometry(w, 2.3, d), m.glass), x, 1.2, z));
    for (const x of [-2.05, 2.05]) for (const z of [-0.75, 0.75]) sh.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.4, 0.07), m.grey), x, 1.2, z));
    place(sh, s, Math.min(back + 0.2, p.width - 1.0), 0);
  }
  // canopy over part of the platform (long at Surbiton)
  const canLen = st.name === 'Surbiton' ? len * 0.75 : Math.min(45, len * 0.3), cs0 = st.name === 'Surbiton' ? p.s0 + len * 0.12 : p.s1 - canLen - 18;
  const cw = Math.min(p.width + 0.2, 5.5), rows = [], valR = [], cols = [];
  for (let s = cs0; s <= cs0 + canLen; s += 2) {
    pathAt(s, P); const ue = ueAt(s), W = (du, y) => [P.x + P.rx * (ue + side * du), p.y + y, P.z + P.rz * (ue + side * du)];
    const r = [W(0.9, 3.55), W(cw - 0.1, 3.9)]; if (side < 0) r.reverse(); rows.push({ s, pts: r, uv: [0, 1] });
    const v = [W(0.9, 3.15), W(0.9, 3.56)]; valR.push({ s, pts: side < 0 ? v.reverse() : v, uv: [0, 1] });
    if (Math.round(s - cs0) % 8 === 0) cols.push(s);
  }
  if (rows.length > 1) {
    const cg = sweepRows(rows); const cm = new THREE.Mesh(cg, m.canopy); cm.castShadow = true; group.add(cm);
    const vm = new THREE.Mesh(sweepRows(valR), m.valance); vm.material = m.valance; vm.material.side = THREE.DoubleSide; group.add(vm);
    for (const s of cols) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.8, 10), m.valance); place(c, s, Math.min(cw - 1.2, back + 0.6), 1.9); c.castShadow = true; }
  }
  // back fence (palisade) unless an island platform (another track behind)
  const behind = nearestTrack(...(() => { pathAt((p.s0 + p.s1) / 2, P); const u = ueAt((p.s0 + p.s1) / 2) + side * (p.width + 1.6); return [P.x + P.rx * u, P.z + P.rz * u]; })(), 1.5);
  if (!behind) {
    const fr = []; for (let s = p.s0 + 5; s <= p.s1 - 4; s += 2) { pathAt(s, P); const u = ueAt(s) + side * (p.width - 0.1); const a = [P.x + P.rx * u, p.y, P.z + P.rz * u], b = [a[0], p.y + 1.8, a[2]]; fr.push({ s, pts: side < 0 ? [b, a] : [a, b], uv: [0, 1] }); }
    if (fr.length > 1) { const fm = new THREE.Mesh(sweepRows(fr), fenceMat()); group.add(fm); }
  }
  // stop board for 8-car trains on our platform; CIS screen
  if (ours) {
    const b = stopBoard(8); place(b, st.stop + 0.5, 0.35, 1.65, false); b.rotation.y = P.yaw;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 8), m.grey); place(post, st.stop + 0.5, 0.35, 0.7);
    const cis = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.4, 0.12), m.dark); place(cis, p.s0 + len * 0.55, Math.min(back, 2.6), 2.7);
    S.mine = p;
  }
}
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
let _fence;
function fenceMat() {
  if (_fence) return _fence;
  const c = makeCanvas(128, 64), g = c.getContext('2d'); g.clearRect(0, 0, 128, 64);
  g.fillStyle = '#28372d'; for (let x = 2; x < 128; x += 9) { g.fillRect(x, 4, 4, 60); g.beginPath(); g.moveTo(x - 1, 6); g.lineTo(x + 2, 0); g.lineTo(x + 5, 6); g.fill(); }
  g.fillRect(0, 12, 128, 3); g.fillRect(0, 50, 128, 3);
  const t = tex(c); return (_fence = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 }));
}
