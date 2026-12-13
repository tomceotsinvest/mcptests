// Permanent way and structures: ballast, rails, sleepers, conductor (third) rail, rail bridges, road overbridges,
// footbridges, the Littleheath Lane level crossing, signals, speed boards, troughing and boundary fences.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, LENGTH, LINES, STATIONS, pathAt, worldAt, railY, ground, nearestTrack, speedLimitAt, stationAt } from './route.js';
import { CROSSINGS, roadHW, groundAt } from './terrain.js';
import { makeCanvas, tex, rnd, rr, brick, concrete } from './textures.js';

// ---- generic sweep along a 3D polyline ------------------------------------------------------------
// pts: [{x,y,z}] ; profile: [[u, v]] (u right of travel, v up). Returns BufferGeometry.
export function sweepPts(pts, profile, { uvScale = 1, vScale = 1 } = {}) {
  const pos = [], uv = [], idx = [], np = profile.length;
  let along = 0;
  const per = [0]; for (let i = 1; i < np; i++) per.push(per[i - 1] + Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]));
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let fx = b.x - a.x, fz = b.z - a.z; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    const rx = -fz, rz = fx; // right of travel (forward f, up y): r = f × up
    if (i) along += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    for (let j = 0; j < np; j++) { const [u, v] = profile[j]; pos.push(pts[i].x + rx * u, pts[i].y + v, pts[i].z + rz * u); uv.push(per[j] * uvScale, along * vScale); }
  }
  for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < np - 1; j++) { const a = i * np + j, b = a + 1, c = a + np, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// polyline of a line (ours: from pathAt; others: their resampled points)
export function linePts(line, s0 = 0, s1 = LENGTH, step = 4) {
  if (line.ours) { const o = [], P = {}; for (let s = s0; s <= s1 + 1e-6; s += step) { pathAt(Math.min(s, s1), P); o.push({ x: P.x, y: P.y, z: P.z }); } return o; }
  return line.pts;
}
function chunks(pts, n = 50) { const out = []; for (let i = 0; i < pts.length - 1; i += n) out.push(pts.slice(i, Math.min(pts.length, i + n + 1))); return out; }

// ---- textures -----------------------------------------------------------------------------------------
function ballastTex() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#5d5853'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const v = rr(50, 150) | 0, w = rr(2, 6); g.fillStyle = `rgb(${v + 6},${v},${v - 6})`; g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, w, w * rr(0.5, 0.9), rnd() * 3, 0, 7); g.fill(); }
  for (let i = 0; i < 25; i++) { const x = rnd() * 256, y = rnd() * 256, r = rr(15, 60), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(90,55,30,0.35)'); gr.addColorStop(1, 'rgba(90,55,30,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  return tex(c);
}
const M = {};
export function trackMaterials() {
  M.ballast = new THREE.MeshStandardMaterial({ map: ballastTex(), roughness: 1 });
  M.rail = new THREE.MeshStandardMaterial({ color: 0x6a5a4c, roughness: 0.75, metalness: 0.6 });
  M.railHead = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.28, metalness: 0.95 });
  M.sleeper = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.95, map: tex(concrete({ base: [140, 136, 128], w: 128, h: 128, panels: false })) });
  M.cond = new THREE.MeshStandardMaterial({ color: 0x8b8580, roughness: 0.5, metalness: 0.8 });
  M.pot = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.4 });
  M.brick = new THREE.MeshStandardMaterial({ map: tex(brick({ base: [128, 62, 44] }), { repeat: [1, 1] }), roughness: 0.92 });
  M.concrete = new THREE.MeshStandardMaterial({ map: tex(concrete({ base: [150, 146, 138] })), roughness: 0.9 });
  M.steelGrey = new THREE.MeshStandardMaterial({ color: 0x59636a, roughness: 0.6, metalness: 0.5 });
  M.steelGreen = new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.6, metalness: 0.4 });
  M.trough = new THREE.MeshStandardMaterial({ color: 0x9b978e, roughness: 0.95 });
  M.post = new THREE.MeshStandardMaterial({ color: 0x8e8a80, roughness: 0.9 });
  M.wire = new THREE.LineBasicMaterial({ color: 0x3b3b38, transparent: true, opacity: 0.6 });
  M.black = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6 });
  M.white = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.6 });
  return M;
}

// ---- track for every line -------------------------------------------------------------------------------
const BALLAST = [[-2.45, -0.62], [-1.62, -0.19], [1.62, -0.19], [2.45, -0.62]];
const RAIL = (c) => [[c - 0.075, -0.159], [c - 0.012, -0.15], [c - 0.009, -0.045], [c - 0.036, -0.04], [c - 0.036, 0], [c + 0.036, 0], [c + 0.036, -0.04], [c + 0.009, -0.045], [c + 0.012, -0.15], [c + 0.075, -0.159]];
const HEAD = (c) => [[c - 0.036, -0.002], [c - 0.03, 0.001], [c + 0.03, 0.001], [c + 0.036, -0.002]];
export const GAUGE_C = 0.7525;   // running-rail centre offset (1435 mm gauge + head width)
export const COND_U = 1.17;      // conductor rail centre offset (approx. UK 750 V DC third rail)
export function condSide(s) { const st = stationAt(s, 20); return st ? -st.side : 1; } // away from the platform; otherwise in the six-foot

export function buildTrack(scene) {
  const group = new THREE.Group(); scene.add(group);
  const sleeperGeo = new THREE.BoxGeometry(2.5, 0.2, 0.26); sleeperGeo.translate(0, -0.27, 0);
  const potGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.17, 8); potGeo.translate(0, -0.08, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  for (const line of LINES) {
    if (!line.ours && line.svc === 'siding') continue;
    const all = linePts(line);
    if (all.length < 2) continue;
    for (const pts of chunks(all, line.ours ? 50 : 60)) {
      const bridge = line.bridge;
      if (!bridge) { const b = new THREE.Mesh(sweepPts(pts, BALLAST, { uvScale: 0.35, vScale: 0.35 }), M.ballast); b.receiveShadow = true; group.add(b); }
      const rails = mergeGeometries([sweepPts(pts, RAIL(-GAUGE_C)), sweepPts(pts, RAIL(GAUGE_C))]);
      const heads = mergeGeometries([sweepPts(pts, HEAD(-GAUGE_C)), sweepPts(pts, HEAD(GAUGE_C))]);
      const rm = new THREE.Mesh(rails, M.rail); rm.castShadow = true; group.add(rm); group.add(new THREE.Mesh(heads, M.railHead));
      // sleepers every 0.65 m
      const mats = [];
      let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
        const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); q.setFromAxisAngle(up, yaw);
        for (; acc < l; acc += 0.65) { const f = acc / l; v.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f); mats.push(m4.compose(v, q, sc).clone()); }
        acc -= l;
      }
      const im = new THREE.InstancedMesh(sleeperGeo, M.sleeper, mats.length); mats.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); im.receiveShadow = true; group.add(im);
    }
    // conductor rail (our line: switches side at platforms, with gaps)
    if (line.ours) {
      let s = 0;
      while (s < LENGTH - 10) {
        const side = condSide(s + 5); let e = s; while (e < LENGTH - 5 && condSide(e + 5) === side) e += 5;
        const s0 = s + (s ? 9 : 0), s1 = e - 9;
        if (s1 - s0 > 20) {
          const pts = linePts(line, s0, s1, 4), u = side * COND_U, prof = [[u - 0.04, 0.05], [u - 0.04, 0.076], [u + 0.04, 0.076], [u + 0.04, 0.05], [u + 0.04, 0.03], [u - 0.04, 0.03]];
          for (const c of chunks(pts, 50)) group.add(new THREE.Mesh(sweepPts(c, prof), M.cond));
          const pm = []; const P = {};
          for (let x = s0; x < s1; x += 3.25) { pathAt(x, P); pm.push(m4.compose(v.set(P.x + P.rx * u, P.y + 0.03, P.z + P.rz * u), q.setFromAxisAngle(up, P.yaw), sc).clone()); }
          const im = new THREE.InstancedMesh(potGeo, M.pot, pm.length); pm.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); group.add(im);
        }
        s = e + 5;
      }
    }
  }
  return group;
}

// ---- rail bridges (decks + girders) for every line ------------------------------------------------
export function buildRailBridges(scene) {
  const group = new THREE.Group(); scene.add(group);
  const deck = [[-2.3, -0.62], [-2.3, -1.6], [2.3, -1.6], [2.3, -0.62]];
  const girder = (u) => [[u - 0.25, -1.7], [u - 0.25, 0.9], [u + 0.25, 0.9], [u + 0.25, -1.7]];
  const spans = [];
  for (const [a, b] of R.railBridges) spans.push({ pts: linePts(LINES[0], a - 3, b + 3, 2), ours: true });
  for (const l of LINES) if (!l.ours && l.bridge) spans.push({ pts: l.pts, ours: false });
  for (const sp of spans) {
    if (sp.pts.length < 2) continue;
    // ballast on deck + deck slab
    group.add(new THREE.Mesh(sweepPts(sp.pts, BALLAST.map(([u, v]) => [u * 0.95, Math.max(v, -0.6)])), M.ballast));
    group.add(new THREE.Mesh(sweepPts(sp.pts, deck), M.concrete));
    // outer girders only on sides without an adjacent track
    const mid = sp.pts[Math.floor(sp.pts.length / 2)], a = sp.pts[0], b = sp.pts.at(-1);
    const fx = b.x - a.x, fz = b.z - a.z, l = Math.hypot(fx, fz) || 1, rx = -fz / l, rz = fx / l;
    for (const side of [-1, 1]) {
      const px = mid.x + rx * side * 3.4, pz = mid.z + rz * side * 3.4;
      const nb = nearestTrack(px, pz, 1.6);
      if (nb && Math.abs(nb.y - mid.y) < 1.5) continue;
      const gm = new THREE.Mesh(sweepPts(sp.pts, girder(side * 2.55)), M.steelGrey); gm.castShadow = true; group.add(gm);
    }
  }
  return group;
}

// ---- road over-bridges (brick arch or concrete beam), underpass abutment walls, footbridges ------------
function archBridge({ halfSpan, H, width, arch }) {
  // in local coords: x across the track (right), y up from rail level, z along the track
  const W = halfSpan + 7, base = -1.2;
  const shape = new THREE.Shape(); shape.moveTo(-W, base); shape.lineTo(W, base); shape.lineTo(W, H); shape.lineTo(-W, H); shape.closePath();
  const hole = new THREE.Path(); const spring = arch ? Math.min(H - 2.2, 3.2) : H - 1.15;
  hole.moveTo(-halfSpan, base); hole.lineTo(halfSpan, base); hole.lineTo(halfSpan, spring);
  if (arch) { const rise = Math.min(H - spring - 0.8, halfSpan * 0.55); for (let i = 1; i < 24; i++) { const t = i / 24, x = halfSpan - 2 * halfSpan * t; hole.lineTo(x, spring + rise * Math.sqrt(Math.max(0, 1 - (x / halfSpan) ** 2))); } }
  hole.lineTo(-halfSpan, spring); hole.closePath(); shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 24 }); g.translate(0, 0, -width / 2);
  // UVs in metres for brick/concrete
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), az = Math.abs(n.getZ(i)); uv.setXY(i, (az > 0.5 ? p.getX(i) : p.getZ(i) + (ax > 0.5 ? 0 : p.getX(i))) / 3, p.getY(i) / 3); }
  return g;
}
export function buildStructures(scene) {
  const group = new THREE.Group(); scene.add(group);
  const P = {};
  for (const c of CROSSINGS) {
    pathAt(c.s, P);
    const zr = P.y;
    // span: how far the tracks extend either side here
    let uL = 0, uR = 0; for (let u = 1; u < 40; u += 0.5) { const tR = nearestTrack(P.x + P.rx * u, P.z + P.rz * u, 1.2); if (tR && Math.abs(tR.y - zr) < 2.5) uR = u; const tL = nearestTrack(P.x - P.rx * u, P.z - P.rz * u, 1.2); if (tL && Math.abs(tL.y - zr) < 2.5) uL = u; }
    const halfSpan = Math.max(uL, uR) + 3.6;
    const ang = (c.road.pts.length > 1) ? (() => { const r = c.road.pts, i = c.seg; const dx = r[i + 1][0] - r[i][0], dy = -(r[i + 1][1] - r[i][1]); return Math.atan2(-dx, -dy); })() : 0;
    const skew = Math.abs(Math.sin(ang - P.yaw)) || 1;
    if (c.kind === 'over' && !c.foot) {
      const H = c.deckY - zr, w = (roadHW(c.road.h) * 2 + 1.6) / Math.max(0.5, skew);
      const big = c.road.h === 'trunk' || halfSpan > 9;
      const g = archBridge({ halfSpan, H, width: w, arch: !big });
      const m = new THREE.Mesh(g, big ? M.concrete : M.brick); m.castShadow = true; m.receiveShadow = true;
      m.position.set(P.x, zr, P.z); m.rotation.y = P.yaw; group.add(m);
      // parapets on both faces
      for (const sd of [-1, 1]) { const pg = new THREE.BoxGeometry((halfSpan + 7) * 2, 1.15, 0.35); const pm = new THREE.Mesh(pg, big ? M.concrete : M.brick); pm.position.set(0, H + 0.57, sd * (w / 2 - 0.18)); m.add(pm); pm.castShadow = true; }
      c.struct = m;
    } else if (c.kind === 'over' && c.foot) {
      group.add(footbridge(c, P, halfSpan));
    } else if (c.kind === 'under' && c.mod) {
      // abutment walls along the road inside the embankment
      const m = c.mod, hw = m.hw, pos = [], uv = [], idx = [];
      for (const sd of [-1, 1]) for (let i = 0; i < m.pts.length - 1; i++) {
        const A = m.pts[i], B = m.pts[i + 1]; if (A.dd > 45 || B.dd > 45) continue;
        const dx = B.x - A.x, dz = B.z - A.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * (hw + 0.6) * sd, nz = dx / l * (hw + 0.6) * sd;
        const topA = ground(A.x + nx * 2.5, A.z + nz * 2.5, { nomods: true }), topB = ground(B.x + nx * 2.5, B.z + nz * 2.5, { nomods: true });
        const tA = Math.max(A.y, Math.min(topA, zr - 0.6) + 0.3), tB = Math.max(B.y, Math.min(topB, zr - 0.6) + 0.3);
        if (tA - A.y < 0.3 && tB - B.y < 0.3) continue;
        const b = pos.length / 3; pos.push(A.x + nx, A.y - 0.3, A.z + nz, B.x + nx, B.y - 0.3, B.z + nz, A.x + nx, tA, A.z + nz, B.x + nx, tB, B.z + nz);
        uv.push(0, 0, l / 3, 0, 0, (tA - A.y) / 3, l / 3, (tB - B.y) / 3); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
      if (idx.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const mm = new THREE.Mesh(g, M.brick.clone()); mm.material.side = THREE.DoubleSide; group.add(mm); }
    }
  }
  return group;
}
function footbridge(c, P, halfSpan) {
  const g = new THREE.Group(), zr = P.y, deckH = 6.1, L = halfSpan + 2.5, W = 2.2;
  g.position.set(P.x, zr, P.z); g.rotation.y = P.yaw;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 0.45, W), M.steelGreen); deck.position.y = deckH; g.add(deck);
  for (const sd of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 1.25, 0.08), M.steelGreen); side.position.set(0, deckH + 0.85, sd * W / 2); g.add(side);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 0.08, 0.12), M.steelGreen); rail.position.set(0, deckH + 1.5, sd * W / 2); g.add(rail);
  }
  // roof (station footbridges are covered)
  if (stationAt(c.s, 30)) { const roof = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 0.12, W + 0.4), M.steelGreen); roof.position.y = deckH + 2.7; g.add(roof); for (let x = -L; x <= L; x += 3) for (const sd of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.3, 0.12), M.steelGreen); p.position.set(x, deckH + 1.5, sd * W / 2); g.add(p); } }
  // trestles + stairs down to ground at each end
  for (const sd of [-1, 1]) {
    const ex = P.x + P.rx * sd * L, ez = P.z + P.rz * sd * L, gy = groundAt(ex, ez) - zr;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, deckH - gy, 0.35), M.steelGreen); leg.position.set(sd * (L - 0.4), (deckH + gy) / 2, 0); g.add(leg);
    const drop = deckH - gy;
    if (drop > 1.2) {
      const n = Math.ceil(drop / 0.17), run = n * 0.28;
      const st = new THREE.Group(); st.position.set(sd * (L + 1.2), 0, 0); g.add(st);
      for (let i = 0; i < n; i++) { const tread = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.3), M.steelGreen); tread.position.set(0, deckH - (i + 1) * 0.17, -W / 2 - 0.2 - i * 0.28 + run - run); st.add(tread); tread.position.z = W / 2 + 0.3 + i * 0.28 - run / 2 - W / 2; }
      const land = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, W + 0.6), M.steelGreen); land.position.set(sd * (L + 0.9), deckH, 0); g.add(land);
      for (const zz of [-run / 2, run / 2]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.22, drop, 0.22), M.steelGreen); sp.position.set(0, gy + drop / 2, zz); st.add(sp); }
    }
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---- level crossing (Littleheath Lane, AHB-style half barriers) + footpath crossing furniture ----------
export function buildLevelCrossings(scene) {
  const out = [];
  for (const c of CROSSINGS) {
    if (c.kind !== 'level') continue;
    const P = pathAt(c.s, {}), g = new THREE.Group(); g.position.set(P.x, P.y, P.z); g.rotation.y = P.yaw; scene.add(g);
    const hw = roadHW(c.road.h);
    // deck panels
    const panel = new THREE.Mesh(new THREE.BoxGeometry(9, 0.12, hw * 2 + 1), new THREE.MeshStandardMaterial({ color: c.foot ? 0x6b5f50 : 0x2e2e2e, roughness: 0.9 }));
    panel.position.y = -0.07; g.add(panel);
    if (c.foot) {
      for (const sd of [-1, 1]) { const sign = signBoard(['STOP', 'LOOK', 'LISTEN', 'BEWARE OF TRAINS'], 0.7, 0.9); sign.position.set(sd * 5.2, 1.6, sd * 1.2); sign.rotation.y = sd > 0 ? -Math.PI / 2 : Math.PI / 2; g.add(sign); }
      out.push({ s: c.s, foot: true }); continue;
    }
    const barriers = [], lights = [];
    const boomMat = new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.5 });
    for (const sd of [-1, 1]) {
      // each half-barrier closes the approach lane (traffic drives on the left)
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 0.5), M.white); post.position.set(sd * 5.5, 0.55, sd * (hw + 1.2)); g.add(post);
      const pivot = new THREE.Group(); pivot.position.set(sd * 5.5, 1.0, sd * (hw + 1.2)); g.add(pivot);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, hw + 0.6), boomMat); boom.position.z = -sd * (hw + 0.6) / 2; pivot.add(boom);
      barriers.push({ pivot, sd });
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.8), M.white); mast.position.set(sd * 6.3, 1.4, sd * (hw + 1.0)); g.add(mast);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, 1.2), M.black); board.position.set(sd * 6.3, 2.3, sd * (hw + 1.0)); g.add(board);
      for (const k of [-1, 1]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2200, emissiveIntensity: 0 })); l.position.set(sd * 6.3 - sd * 0.06, 2.3, sd * (hw + 1.0) + k * 0.38); g.add(l); lights.push({ m: l, k }); }
    }
    out.push({ s: c.s, foot: false, barriers, lights, down: 0 });
  }
  return out;
}
export function updateLevelCrossings(lcs, sFront, sRear, dt, time) {
  for (const lc of lcs) {
    if (lc.foot) continue;
    const approaching = sFront > lc.s - 900 && sRear < lc.s + 6;
    lc.down += ((approaching && sFront > lc.s - 820 ? 1 : 0) - lc.down) * Math.min(1, dt * 0.35);
    for (const b of lc.barriers) b.pivot.rotation.x = 0; // boom lies horizontal when down
    for (const b of lc.barriers) { b.pivot.rotation.x = -b.sd * (1 - lc.down) * Math.PI / 2 * 0.98; }
    for (const l of lc.lights) l.m.material.emissiveIntensity = approaching ? ((Math.floor(time * 1.6) % 2 === 0) === (l.k > 0) ? 4 : 0) : 0;
  }
}
function stripeTex() { const c = makeCanvas(64, 256), g = c.getContext('2d'); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#d01010' : '#f4f4f0'; g.fillRect(0, i * 32, 64, 32); } return tex(c); }
export function signBoard(lines, w, h, { bg = '#f4f4ee', fg = '#111', border = '#c00' } = {}) {
  const c = makeCanvas(256, Math.round(256 * h / w)), g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = border; g.lineWidth = 10; g.strokeRect(5, 5, c.width - 10, c.height - 10);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; const fs = Math.min(46, (c.height - 30) / lines.length * 0.8);
  g.font = `bold ${fs}px Helvetica, Arial`; lines.forEach((t, i) => g.fillText(t, c.width / 2, 20 + (i + 0.5) * (c.height - 40) / lines.length, c.width - 30));
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.6 }));
}

// ---- lineside: signals, speed boards, troughing, boundary fences, whistle boards ------------------------
export function buildLineside(scene) {
  const group = new THREE.Group(); scene.add(group);
  const P = {};
  // signals (all clear in this single-train simulation): just beyond each platform end and roughly every 1.3 km
  const sig = [];
  for (const st of STATIONS) if (st.s1 + 25 < LENGTH - 40) sig.push(st.s1 + 25);
  for (let s = 400; s < LENGTH - 200; s += 1300) if (!sig.some(x => Math.abs(x - s) < 500) && !stationAt(s, 60)) sig.push(s);
  sig.sort((a, b) => a - b);
  const signals = [];
  for (const s of sig) {
    pathAt(s, P); const u = -2.6, x = P.x + P.rx * u, z = P.z + P.rz * u, y = P.y - 0.6;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = P.yaw; group.add(g);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 4.2, 10), M.steelGrey); post.position.y = 2.1; g.add(post);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.25, 0.3), M.black); head.position.set(0, 4.3, 0); g.add(head);
    const plate = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), M.black); plate.position.set(0, 4.3, 0.16); g.add(plate);
    const lamps = [];
    [0.42, 0.14, -0.14, -0.42].forEach((dy, i) => {
      const col = [0xffd000, 0x10ff40, 0xffd000, 0xff2000][i];
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.075, 16), new THREE.MeshBasicMaterial({ color: 0x111111 })); l.position.set(0, 4.3 + dy, 0.17); g.add(l); lamps.push({ m: l, col });
      const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 12, 1, true, 0, Math.PI), M.black); hood.rotation.set(Math.PI / 2, 0, 0); hood.position.set(0, 4.3 + dy + 0.03, 0.24); g.add(hood);
    });
    lamps[1].m.material.color.setHex(0x30ff60); // green: line clear
    const id = signBoard([`WK ${400 + Math.round(s / 100)}`], 0.34, 0.16, { bg: '#111', fg: '#eee', border: '#111' }); id.position.set(0, 3.2, 0.12); g.add(id);
    // AWS magnet 180 m before the signal
    signals.push({ s, aws: s - 180 });
    const aws = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.7), M.black); pathAt(s - 180, P); aws.position.set(P.x, P.y - 0.12, P.z); aws.rotation.y = P.yaw; group.add(aws);
  }
  // permanent speed restriction boards (white with black figures) at each change, warning boards before reductions
  let prev = speedLimitAt(1);
  for (let s = 5; s < LENGTH; s += 5) {
    const lim = speedLimitAt(s);
    if (lim !== prev) { group.add(speedBoard(s, lim, false)); if (lim < prev) group.add(speedBoard(s - 600, lim, true)); prev = lim; }
  }
  // whistle boards before the footpath and level crossings
  for (const c of CROSSINGS) if (c.kind === 'level') { const w = signBoard(['W'], 0.5, 0.5, { bg: '#f4f4ee', fg: '#111', border: '#111' }); pathAt(c.s - 380, P); w.position.set(P.x - P.rx * 2.4, P.y + 1.6, P.z - P.rz * 2.4); w.rotation.y = P.yaw; group.add(w); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8), M.steelGrey); post.position.copy(w.position).add(new THREE.Vector3(0, -0.9, 0)); group.add(post); }
  // concrete cable troughing in the left cess of our line
  const tPts = linePts(LINES[0], 0, LENGTH, 6).map(p => ({ ...p }));
  for (const c of chunks(tPts, 50)) group.add(new THREE.Mesh(sweepPts(c, [[-3.05, -0.62], [-3.05, -0.42], [-2.75, -0.42], [-2.75, -0.62]]), M.trough));
  // lineside boundary fences: post-and-wire / palisade along both sides, away from stations
  const fenceTex = (() => { const c = makeCanvas(128, 64), g = c.getContext('2d'); g.clearRect(0, 0, 128, 64); g.strokeStyle = 'rgba(40,40,38,0.95)'; g.lineWidth = 2; for (const y of [6, 22, 38, 54]) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); } for (let x = 0; x < 128; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 64); g.stroke(); } return tex(c); })();
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.8 });
  const postGeo = new THREE.BoxGeometry(0.12, 1.5, 0.12); postGeo.translate(0, 0.75, 0);
  for (const sd of [-1, 1]) {
    const pos = [], uv = [], idx = [], posts = [];
    let prevP = null;
    for (let s = 0; s < LENGTH; s += 4) {
      pathAt(s, P);
      let ext = 0; for (let u = 3; u < 30; u += 1) { const t = nearestTrack(P.x + P.rx * u * sd, P.z + P.rz * u * sd, 1.0); if (t && Math.abs(t.y - P.y) < 3) ext = u; }
      const u = (ext + 10) * sd, x = P.x + P.rx * u, z = P.z + P.rz * u, y = groundAt(x, z);
      const skip = stationAt(s, 40) || CROSSINGS.some(c => Math.abs(c.s - s) < 12);
      if (!skip && prevP) { const b = pos.length / 3; pos.push(prevP.x, prevP.y, prevP.z, x, y, z, prevP.x, prevP.y + 1.4, prevP.z, x, y + 1.4, z); uv.push(0, 0, 4 / 4, 0, 0, 1, 1, 1); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); posts.push(new THREE.Matrix4().makeTranslation(x, y, z)); }
      prevP = skip ? null : { x, y, z };
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    group.add(new THREE.Mesh(g, fenceMat));
    const im = new THREE.InstancedMesh(postGeo, M.post, posts.length); posts.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); group.add(im);
  }
  return { group, signals };
}
function speedBoard(s, mph, warning) {
  const P = pathAt(s, {}), g = new THREE.Group(), u = -2.5; g.position.set(P.x + P.rx * u, P.y - 0.6, P.z + P.rz * u); g.rotation.y = P.yaw;
  const c = makeCanvas(128, 128), x = c.getContext('2d');
  if (warning) { x.fillStyle = '#ffd21a'; x.beginPath(); x.moveTo(64, 120); x.lineTo(6, 10); x.lineTo(122, 10); x.closePath(); x.fill(); x.strokeStyle = '#111'; x.lineWidth = 5; x.stroke(); x.fillStyle = '#111'; x.font = 'bold 50px Helvetica'; x.textAlign = 'center'; x.fillText(String(mph), 64, 64); }
  else { x.fillStyle = '#f6f6f0'; x.fillRect(4, 4, 120, 120); x.strokeStyle = '#111'; x.lineWidth = 6; x.strokeRect(4, 4, 120, 120); x.fillStyle = '#111'; x.font = 'bold 64px Helvetica'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(mph), 64, 68); }
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshStandardMaterial({ map: tex(c), transparent: warning, alphaTest: 0.5, roughness: 0.5 })); b.position.y = 2.2; g.add(b);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.0), M.steelGrey); post.position.y = 1.0; g.add(post);
  return g;
}
void rnd; void worldAt; void railY;
