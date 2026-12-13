// Shared geometry helpers + continuous track/tunnel environment.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pathAt, STATIONS, ROUTE_START, ROUTE_END, CUT } from './route.js';
import * as TX from './textures.js';

// Cross-section (u = lateral metres, + = right/west, local SB track at u=0; y=0 is top of rail)
export const XS = { platformEdge: 1.58, colLocal: -2.15, expSB: -3.9, colMid: -5.8, expNB: -7.7, colNB: -9.6, localNB: -11.4, wallR: 2.15, wallL: -13.55, bed: -0.36, ceil: 4.35 };
export const TRACKS = [0, XS.expSB, XS.expNB, XS.localNB];

const P = {}, Q = {};
const UP = new THREE.Vector3(0, 1, 0);
// Sweep a 2D profile [[u,y],...] along the path between s0 and s1.
export function sweep(profile, s0, s1, step = 2, uvScale = [1, 1], closed = false) {
  const n = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
  const pts = closed ? [...profile, profile[0]] : profile;
  const m = pts.length, pos = [], uv = [], idx = [];
  const plen = [0]; for (let i = 1; i < m; i++) plen.push(plen[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  for (let k = 0; k < n; k++) {
    const s = s0 + (s1 - s0) * k / (n - 1); pathAt(s, P);
    const cx = Math.cos(P.yaw), sx = Math.sin(P.yaw); // right vector = (cos yaw, 0, -sin yaw)
    for (let i = 0; i < m; i++) {
      const [u, y] = pts[i];
      pos.push(P.x + u * cx, P.y + y, P.z - u * sx);
      uv.push(plen[i] / uvScale[0], s / uvScale[1]);
    }
  }
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < m - 1; i++) {
    const a = k * m + i, b = a + m;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Sweep in chunks so frustum culling works.
export function sweepChunks(group, profile, mat, s0, s1, opts = {}) {
  const { step = 2, uv = [1, 1], chunk = 80, shadow = false } = opts;
  mat.side = THREE.DoubleSide;
  for (let a = s0; a < s1; a += chunk) {
    const m = new THREE.Mesh(sweep(profile, a, Math.min(s1, a + chunk), step, uv), mat);
    m.receiveShadow = true; m.castShadow = shadow; m.matrixAutoUpdate = false; group.add(m);
  }
}
export function pathMatrix(s, u, y, rotY = 0, out = new THREE.Matrix4(), sc = null) {
  pathAt(s, P);
  const cx = Math.cos(P.yaw), sx = Math.sin(P.yaw);
  const q = new THREE.Quaternion().setFromAxisAngle(UP, P.yaw + rotY);
  return out.compose(new THREE.Vector3(P.x + u * cx, P.y + y, P.z - u * sx), q, sc || new THREE.Vector3(1, 1, 1));
}
// Instanced objects along the path, chunked for culling. items: [{s,u,y,rot}]
export function instanceAlong(group, geo, mat, items, { chunk = 120, shadow = false, color = null } = {}) {
  const buckets = new Map();
  for (const it of items) { const k = Math.floor(it.s / chunk); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(it); }
  const m4 = new THREE.Matrix4();
  for (const list of buckets.values()) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => { im.setMatrixAt(i, pathMatrix(it.s, it.u, it.y || 0, it.rot || 0, m4, it.scale)); if (it.color) im.setColorAt(i, it.color); });
    im.computeBoundingSphere(); im.receiveShadow = true; im.castShadow = shadow; group.add(im);
  }
}
export function iBeamGeo(h, w = 0.3, d = 0.3, t = 0.03) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -d / 2); s.lineTo(w / 2, -d / 2); s.lineTo(w / 2, -d / 2 + t); s.lineTo(t / 2, -d / 2 + t); s.lineTo(t / 2, d / 2 - t);
  s.lineTo(w / 2, d / 2 - t); s.lineTo(w / 2, d / 2); s.lineTo(-w / 2, d / 2); s.lineTo(-w / 2, d / 2 - t); s.lineTo(-t / 2, d / 2 - t);
  s.lineTo(-t / 2, -d / 2 + t); s.lineTo(-w / 2, -d / 2 + t); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // extrude upward
  // rivet plates at base and top
  const base = new THREE.BoxGeometry(w + 0.08, 0.04, d + 0.08); base.translate(0, 0.02, 0);
  const cap = new THREE.BoxGeometry(w + 0.06, 0.05, d + 0.06); cap.translate(0, h - 0.025, 0);
  g.deleteAttribute('uv'); base.deleteAttribute('uv'); cap.deleteAttribute('uv');
  return mergeGeometries([g.toNonIndexed(), base.toNonIndexed(), cap.toNonIndexed()]);
}
export const matCache = {};
export function stdMat(key, params) { return matCache[key] || (matCache[key] = new THREE.MeshStandardMaterial(params)); }

export function buildTrackAndTunnel(scene) {
  const group = new THREE.Group(); group.name = 'tunnel'; scene.add(group);
  const s0 = ROUTE_START, s1 = ROUTE_END;
  // --- track bed (continuous) ---
  const bedMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.trackBed(), {}), roughness: 0.95, color: 0x8a8580 });
  sweepChunks(group, [[XS.wallL, XS.bed], [XS.wallR + 0.2, XS.bed]].reverse(), bedMat, s0, s1, { uv: [3, 3] });
  // --- rails (continuous, every track) ---
  const railMat = new THREE.MeshStandardMaterial({ color: 0x6e655c, metalness: 0.85, roughness: 0.45 });
  const railTop = new THREE.MeshStandardMaterial({ color: 0xd8d4cf, metalness: 1.0, roughness: 0.18 });
  const gauge = 0.7175;
  const railProf = (c) => [[c - 0.07, -0.17], [c - 0.012, -0.15], [c - 0.01, -0.03], [c - 0.035, -0.03], [c - 0.036, -0.004]];
  for (const t of TRACKS) for (const sgn of [-1, 1]) {
    const c = t + sgn * (gauge + 0.035);
    const half = railProf(c), full = [...half, ...half.slice().reverse().map(([u, y]) => [2 * c - u, y])];
    sweepChunks(group, full, railMat, s0, s1, { step: 4, chunk: 200 });
    sweepChunks(group, [[c - 0.034, -0.002], [c + 0.034, -0.002]].reverse(), railTop, s0, s1, { step: 4, chunk: 200 });
  }
  // third rail + wooden protection board (on the side away from platforms)
  const trMat = new THREE.MeshStandardMaterial({ color: 0x5b534a, metalness: 0.7, roughness: 0.6 });
  const boardMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#6d5a40'), {}), roughness: 0.9 });
  for (const t of TRACKS) {
    const side = t === 0 || t === XS.expSB ? -1 : 1, c = t + side * 1.45;
    sweepChunks(group, [[c - 0.04, -0.05], [c - 0.04, 0.04], [c + 0.04, 0.04], [c + 0.04, -0.05]].reverse(), trMat, s0, s1, { step: 4, chunk: 200 });
    sweepChunks(group, [[c - 0.12, 0.13], [c + 0.14, 0.15]].reverse(), boardMat, s0, s1, { step: 4, chunk: 200, uv: [1, 4] });
  }
  // --- sleepers: concrete-encased timber half-ties every 0.65 m ---
  const tieGeo = new THREE.BoxGeometry(2.45, 0.16, 0.24); tieGeo.translate(0, -0.25, 0);
  const tieMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#3a2f26', 128, 128, 2), {}), roughness: 0.95 });
  const plateGeo = new THREE.BoxGeometry(0.2, 0.02, 0.3); 
  const plates = mergeGeometries([plateGeo.clone().translate(-0.75, -0.16, 0), plateGeo.clone().translate(0.75, -0.16, 0)]);
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x4a3b30, metalness: 0.6, roughness: 0.7 });
  const ties = [];
  for (const t of TRACKS) for (let s = s0; s < s1; s += 0.65) ties.push({ s, u: t });
  instanceAlong(group, tieGeo, tieMat, ties);
  instanceAlong(group, plates, plateMat, ties);

  // --- tunnel sections (between stations): walls, ceiling, columns, utilities ---
  const gaps = [[s0, STATIONS[0].start]];
  for (let i = 0; i < 4; i++) gaps.push([STATIONS[i].end, STATIONS[i + 1].start]);
  gaps.push([STATIONS[4].end, s1]);
  const tunnelSegs = gaps.flatMap(([a, b]) => (a < CUT.a && b > CUT.b) ? [[a, CUT.a], [CUT.b, b]] : [[a, b]]);
  const wallTex = TX.tex(TX.concrete({ base: [104, 98, 90] }), {});
  wallTex.center.set(0.5, 0.5); wallTex.rotation = Math.PI / 2;
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92, color: 0x9a948c });
  const brickTex = TX.tex(TX.brick(), {}); brickTex.center.set(0.5, 0.5); brickTex.rotation = Math.PI / 2;
  const brickMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.95, color: 0x8a8682 });
  const ceilMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.concrete({ base: [70, 66, 60], dirt: 2 }), {}), roughness: 0.95, color: 0x777777 });
  const colMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#2c2a28', 256, 256, 2), {}), roughness: 0.7, metalness: 0.4 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.5, metalness: 0.6 });
  const beamGeo = new THREE.BoxGeometry(XS.wallR - XS.wallL, 0.32, 0.22); beamGeo.translate((XS.wallR + XS.wallL) / 2, XS.ceil - 0.16, 0);
  const colGeo = iBeamGeo(XS.ceil - XS.bed - 0.32, 0.26, 0.3); colGeo.translate(0, XS.bed, 0);
  const cols = [], beams = [], lamps = [], sigHeads = [], sigLens = [], blue = [];
  for (const [a, b] of tunnelSegs) {
    // right wall: concrete lower, brick-faced upper with a cable shelf
    sweepChunks(group, [[XS.wallR, XS.bed], [XS.wallR, 2.6]], wallMat, a, b, { uv: [3, 3], shadow: true });
    sweepChunks(group, [[XS.wallR, 2.6], [XS.wallR, XS.ceil]], brickMat, a, b, { uv: [1.8, 2.4], shadow: true });
    sweepChunks(group, [[XS.wallL, XS.ceil], [XS.wallL, XS.bed]], wallMat, a, b, { uv: [3, 3], shadow: true });
    sweepChunks(group, [[XS.wallR, XS.ceil], [XS.wallL, XS.ceil]], ceilMat, a, b, { uv: [4, 4], shadow: true });
    // cables + a pipe along the right wall
    for (const [h, r] of [[1.55, 0.03], [1.68, 0.035], [1.8, 0.025], [1.9, 0.03]]) {
      const prof = []; for (let i = 0; i <= 6; i++) { const ang = i / 6 * Math.PI * 2; prof.push([XS.wallR - 0.06 + Math.cos(ang) * r, h + Math.sin(ang) * r]); }
      sweepChunks(group, prof, cableMat, a, b, { step: 4, chunk: 200 });
    }
    const pp = []; for (let i = 0; i <= 8; i++) { const ang = i / 8 * Math.PI * 2; pp.push([XS.wallR - 0.15 + Math.cos(ang) * 0.08, 3.2 + Math.sin(ang) * 0.08]); }
    sweepChunks(group, pp, pipeMat, a, b, { step: 4, chunk: 200 });
    for (let s = a + 0.8; s < b - 0.5; s += 1.52) {
      for (const u of [XS.colLocal, XS.colMid, XS.colNB]) cols.push({ s, u });
      beams.push({ s, u: 0 });
    }
    for (let s = a + 9; s < b - 4; s += 18) lamps.push({ s, u: XS.wallR - 0.08, y: 2.45 });
    if (b - a > 60) for (let s = a + 40; s < b - 20; s += 70) { sigHeads.push({ s, u: XS.colLocal + 0.25, y: 2.2 }); sigLens.push({ s, u: XS.colLocal + 0.25, y: 2.38, color: new THREE.Color(s > b - 100 ? 0xffaa00 : 0x00ff66) }); }
    if (b - a > 60) blue.push({ s: (a + b) / 2, u: XS.wallR - 0.1, y: 2.1 });
  }
  instanceAlong(group, colGeo, colMat, cols, { chunk: 60 });
  instanceAlong(group, beamGeo, colMat, beams, { chunk: 60 });
  // lamps with emissive bulbs + caged housings + soft light pools on the wall
  const lampGeo = new THREE.SphereGeometry(0.07, 10, 8);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff0c8, emissiveIntensity: 6 });
  instanceAlong(group, lampGeo, lampMat, lamps);
  const cage = new THREE.CylinderGeometry(0.1, 0.1, 0.18, 8, 1, true); 
  instanceAlong(group, cage, new THREE.MeshStandardMaterial({ color: 0x222222, wireframe: true }), lamps);
  const poolC = TX.makeCanvas(128, 128), pg = poolC.getContext('2d'); const gr = pg.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,235,190,0.55)'); gr.addColorStop(0.35, 'rgba(255,220,160,0.18)'); gr.addColorStop(1, 'rgba(255,220,160,0)'); pg.fillStyle = gr; pg.fillRect(0, 0, 128, 128);
  const poolMat = new THREE.MeshBasicMaterial({ map: TX.tex(poolC), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const poolGeo = new THREE.PlaneGeometry(4, 4); poolGeo.rotateY(-Math.PI / 2);
  instanceAlong(group, poolGeo, poolMat, lamps.map(l => ({ ...l, u: XS.wallR - 0.02, y: 2.2 })));
  const floorPool = new THREE.PlaneGeometry(3.5, 3.5); floorPool.rotateX(-Math.PI / 2);
  instanceAlong(group, floorPool, poolMat, lamps.map(l => ({ ...l, u: 1.2, y: XS.bed + 0.02 })));
  // signals
  const sh = new THREE.BoxGeometry(0.22, 0.6, 0.2);
  instanceAlong(group, sh, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 }), sigHeads);
  const lens = new THREE.CircleGeometry(0.06, 16); lens.translate(0, 0, 0.101);
  instanceAlong(group, lens, new THREE.MeshBasicMaterial({ color: 0xffffff }), sigLens);
  const bl = new THREE.SphereGeometry(0.09, 10, 8);
  instanceAlong(group, bl, new THREE.MeshStandardMaterial({ color: 0, emissive: 0x2a5cff, emissiveIntensity: 8 }), blue);
  return { group, gaps };
}
