// R62A-inspired 10-car train: shaped stainless body with real window/door openings, sliding
// doors (instanced), bogies, underframe, roof, interiors with bucket seats, poles and lighting.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as TX from './textures.js';
import { pathAt } from './route.js';

export const CAR = { L: 15.65, W: 2.64, floor: 1.12, gap: 0.75, doors: [-5.2, 0, 5.2], doorW: 1.27, doorH: 1.9, n: 10 };
export const TRAIN_LEN = CAR.n * CAR.L + (CAR.n - 1) * CAR.gap;
const HW = CAR.W / 2, L2 = CAR.L / 2;
const WIN = [[-6.85, 0.9], [-3.45, 1.15], [-1.75, 1.15], [1.75, 1.15], [3.45, 1.15], [6.85, 0.9]]; // [centre z, width]
const WY0 = 1.95, WY1 = 2.86;

function rectHole(x0, y0, x1, y1, r = 0.08) {
  const p = new THREE.Path(); p.moveTo(x0 + r, y0); p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r); p.lineTo(x1, y1 - r);
  p.quadraticCurveTo(x1, y1, x1 - r, y1); p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r); p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0); return p;
}
function sideShape(y0, y1) {
  const s = new THREE.Shape(); s.moveTo(-L2, y0); s.lineTo(L2, y0); s.lineTo(L2, y1); s.lineTo(-L2, y1); s.closePath();
  for (const [z, w] of WIN) s.holes.push(rectHole(z - w / 2, WY0, z + w / 2, WY1));
  for (const z of CAR.doors) s.holes.push(rectHole(z - CAR.doorW / 2, CAR.floor + 0.001, z + CAR.doorW / 2, CAR.floor + CAR.doorH, 0.03));
  return s;
}
export const END_HOLES = { left: [-1.1, -0.42], door: [-0.26, 0.26], right: [0.42, 1.1] };
function endShape() {
  const s = new THREE.Shape(); s.moveTo(-HW, 0.95); s.lineTo(HW, 0.95); s.lineTo(HW, 3.15); s.quadraticCurveTo(0, 3.7, -HW, 3.15); s.closePath();
  s.holes.push(rectHole(END_HOLES.left[0], 1.95, END_HOLES.left[1], 2.9)); s.holes.push(rectHole(END_HOLES.door[0], 1.92, END_HOLES.door[1], 2.95, 0.05)); s.holes.push(rectHole(END_HOLES.right[0], 1.95, END_HOLES.right[1], 2.9));
  return s;
}
class Bin { // collect geometry per material then merge
  constructor() { this.m = new Map(); }
  add(key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    if (!this.m.has(key)) this.m.set(key, []); this.m.get(key).push(g);
  }
  build(mats, group, { shadow = true } = {}) {
    for (const [k, list] of this.m) { const mesh = new THREE.Mesh(mergeGeometries(list), mats[k]); mesh.castShadow = shadow && !k.includes('glass') && !k.includes('light'); mesh.receiveShadow = true; mesh.name = k; group.add(mesh); }
  }
}
export function makeTrainMaterials() {
  const steelTex = TX.tex(TX.brushedSteel(), { repeat: [0.6, 1.4] });
  const M = {
    steel: new THREE.MeshStandardMaterial({ map: steelTex, metalness: 0.45, roughness: 0.32, color: 0xf2f4f6, envMapIntensity: 3.0, roughnessMap: TX.tex(TX.strideMap(), { srgb: false, repeat: [2, 2] }) }),
    roof: new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#77746e', 256, 256, 1.5)), metalness: 0.6, roughness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#2a2826', 128, 128, 2)), metalness: 0.5, roughness: 0.7 }),
    wheel: new THREE.MeshStandardMaterial({ color: 0x3a342e, metalness: 0.9, roughness: 0.45 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1b2526, transparent: true, opacity: 0.32, roughness: 0.04, metalness: 0.9, envMapIntensity: 2.2, depthWrite: false }),
    wall: new THREE.MeshStandardMaterial({ color: 0xece6d6, roughness: 0.55, emissive: 0x6f6a60, emissiveIntensity: 0.4 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6, emissive: 0x8a8780, emissiveIntensity: 0.32 }),
    light: new THREE.MeshStandardMaterial({ color: 0, emissive: 0xf5f8ff, emissiveIntensity: 3.5 }),
    seatO: new THREE.MeshStandardMaterial({ map: TX.tex(TX.seatTex('#e2531f')), roughness: 0.35, emissive: 0x5a200c, emissiveIntensity: 0.5 }),
    seatY: new THREE.MeshStandardMaterial({ map: TX.tex(TX.seatTex('#eb9a1f')), roughness: 0.35, emissive: 0x5c3a0a, emissiveIntensity: 0.5 }),
    floor: new THREE.MeshStandardMaterial({ map: TX.tex(TX.speckledFloor(), { repeat: [1, 1] }), roughness: 0.6, emissive: 0x1e1c1a, emissiveIntensity: 0.6 }),
    pole: new THREE.MeshStandardMaterial({ color: 0xe8eaec, metalness: 1, roughness: 0.15, emissive: 0x303030, emissiveIntensity: 0.4 }),
    ads: new THREE.MeshStandardMaterial({ roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.35 }),
    redSign: new THREE.MeshStandardMaterial({ map: TX.tex(TX.routeBullet()), emissive: 0xffffff, emissiveIntensity: 1.6 }),
    head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6dc, emissiveIntensity: 12 }),
    marker: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xffa21a, emissiveIntensity: 4 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1a0a, emissiveIntensity: 5 }),
  };
  M.redSign.emissiveMap = M.redSign.map;
  // interior ad strip
  const ac = TX.makeCanvas(1024, 128), ag = ac.getContext('2d'); for (let i = 0; i < 4; i++) ag.drawImage(TX.interiorAd(i, 256, 128), i * 256, 0);
  M.ads.map = TX.tex(ac); M.ads.emissiveMap = M.ads.map;
  return M;
}

function buildCar(M, { lead = false, tail = false } = {}) {
  const car = new THREE.Group(), B = new Bin();
  // --- body shell ---
  const side = new THREE.ExtrudeGeometry(sideShape(0.95, 3.15), { depth: 0.04, bevelEnabled: false, curveSegments: 3 });
  B.add('steel', side, HW, 0, 0, 0, -Math.PI / 2); B.add('steel', side, -HW, 0, 0, 0, Math.PI / 2);
  // stainless fluting band below windows + belt rail + rain gutter
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 6; k++) { const fl = new THREE.BoxGeometry(0.012, 0.025, CAR.L - 0.1); B.add('steel', fl, sx * (HW + 0.006), 1.22 + k * 0.09, 0); }
    B.add('steel', new THREE.BoxGeometry(0.03, 0.05, CAR.L), sx * (HW + 0.012), 3.12, 0);
    B.add('steel', new THREE.BoxGeometry(0.02, 0.04, CAR.L), sx * (HW + 0.01), 1.8, 0);
    for (const [z, w] of WIN) { // rubber gaskets
      B.add('rubber', new THREE.BoxGeometry(0.03, 0.03, w), sx * (HW - 0.02), WY0 + 0.01, z); B.add('rubber', new THREE.BoxGeometry(0.03, 0.03, w), sx * (HW - 0.02), WY1 - 0.01, z);
      B.add('glass', new THREE.PlaneGeometry(w, WY1 - WY0), sx * (HW - 0.025), (WY0 + WY1) / 2, z, 0, sx * Math.PI / 2);
    }
  }
  // roof: arched shell
  const rs = new THREE.Shape(); rs.moveTo(-HW - 0.02, 3.13); rs.quadraticCurveTo(0, 3.78, HW + 0.02, 3.13); rs.lineTo(HW - 0.05, 3.1); rs.quadraticCurveTo(0, 3.7, -HW + 0.05, 3.1); rs.closePath();
  const roof = new THREE.ExtrudeGeometry(rs, { depth: CAR.L, bevelEnabled: false, curveSegments: 14 }); roof.translate(0, 0, -L2);
  B.add('roof', roof);
  for (let z = -5; z <= 5; z += 5) B.add('roof', new RoundedBoxGeometry(1.0, 0.16, 1.6, 2, 0.05), 0, 3.49, z); // AC/vent housings
  // ends
  const endG = new THREE.ExtrudeGeometry(endShape(), { depth: 0.05, bevelEnabled: false, curveSegments: 8 });
  B.add('steel', endG, 0, 0, -L2); B.add('steel', endG, 0, 0, L2 - 0.05);
  for (const ez of [-1, 1]) {
    const zz = ez * (L2 + 0.004);
    for (const [a, b] of [END_HOLES.left, END_HOLES.right]) B.add('glass', new THREE.PlaneGeometry(b - a, 0.95), (a + b) / 2, 2.425, zz - ez * 0.03, 0, ez < 0 ? Math.PI : 0);
    B.add('glass', new THREE.PlaneGeometry(0.52, 1.03), 0, 2.435, zz - ez * 0.03, 0, ez < 0 ? Math.PI : 0);
    // storm door outline, anticlimber, coupler, end barriers (safety gates)
    for (const x of [-0.42, 0.42]) B.add('rubber', new THREE.BoxGeometry(0.025, 2.0, 0.02), x, 2.1, zz);
    B.add('rubber', new THREE.BoxGeometry(0.86, 0.025, 0.02), 0, 3.1, zz);
    B.add('steel', new THREE.BoxGeometry(CAR.W - 0.1, 0.14, 0.16), 0, 1.05, zz + ez * 0.06);
    for (let k = 0; k < 3; k++) B.add('steel', new THREE.BoxGeometry(CAR.W - 0.14, 0.02, 0.02), 0, 1.0 + k * 0.05, zz + ez * 0.15);
    B.add('dark', new THREE.BoxGeometry(0.22, 0.2, 0.55), 0, 0.8, zz + ez * 0.25);
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k++) B.add('steel', new THREE.CylinderGeometry(0.012, 0.012, 0.5), sx * 0.95, 1.5 + k * 0.28, zz + ez * 0.2, Math.PI / 2 * (k % 2 ? 0.6 : 1.4), 0, 0);
      B.add('steel', new THREE.CylinderGeometry(0.018, 0.018, 1.4), sx * 1.15, 1.8, zz + ez * 0.12);
      B.add('dark', new THREE.CylinderGeometry(0.11, 0.11, 0.06, 16), sx * 0.9, 1.33, zz + ez * 0.02, Math.PI / 2); // lamp housings
    }
  }
  // underframe equipment + bogies
  for (let z = -3.8; z <= 3.8; z += 1.9) B.add('dark', new RoundedBoxGeometry(2.1, 0.42 + (Math.abs(z) % 2) * 0.08, 1.5, 2, 0.04), 0, 0.72, z);
  B.add('dark', new THREE.BoxGeometry(CAR.W - 0.06, 0.12, CAR.L - 0.1), 0, 0.92, 0);
  for (const bz of [-L2 + 2.4, L2 - 2.4]) {
    for (const sx of [-1, 1]) {
      B.add('dark', new RoundedBoxGeometry(0.16, 0.32, 2.9, 2, 0.05), sx * 0.92, 0.55, bz);
      for (const k of [-1, 1]) {
        B.add('dark', new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10), sx * 0.95, 0.75, bz + k * 0.9);
        B.add('dark', new THREE.BoxGeometry(0.2, 0.22, 0.32), sx * 0.95, 0.43, bz + k * 1.05);
      }
    }
    B.add('dark', new THREE.BoxGeometry(1.9, 0.25, 0.45), 0, 0.55, bz);
    B.add('dark', new THREE.BoxGeometry(0.5, 0.3, 0.7), 0, 0.42, bz + 0.5);
    for (const k of [-1, 1]) {
      for (const sx of [-1, 1]) {
        B.add('wheel', new THREE.CylinderGeometry(0.43, 0.43, 0.13, 22), sx * 0.75, 0.43, bz + k * 1.05, 0, 0, Math.PI / 2);
        B.add('dark', new THREE.CylinderGeometry(0.47, 0.47, 0.025, 22), sx * 0.69, 0.43, bz + k * 1.05, 0, 0, Math.PI / 2);
      }
      B.add('wheel', new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8), 0, 0.43, bz + k * 1.05, 0, 0, Math.PI / 2);
    }
    B.add('steel', new THREE.BoxGeometry(0.08, 0.08, 1.0), 1.4, 0.2, bz + 0.4); // collector shoe beam
  }
  // --- interior ---
  const liner = new THREE.ShapeGeometry(sideShape(CAR.floor, 3.05));
  B.add('wall', liner, HW - 0.085, 0, 0, 0, -Math.PI / 2); B.add('wall', liner, -HW + 0.085, 0, 0, 0, Math.PI / 2);
  const fl = new THREE.PlaneGeometry(CAR.W - 0.15, CAR.L - 0.1); fl.scale(1, 1, 1); 
  B.add('floor', fl, 0, CAR.floor, 0, -Math.PI / 2);
  const cs = new THREE.Shape(); cs.moveTo(-HW + 0.08, 3.05); cs.quadraticCurveTo(0, 3.55, HW - 0.08, 3.05); cs.lineTo(HW - 0.08, 3.04); cs.quadraticCurveTo(0, 3.53, -HW + 0.08, 3.04); cs.closePath();
  const ceil = new THREE.ExtrudeGeometry(cs, { depth: CAR.L - 0.12, bevelEnabled: false, curveSegments: 12 }); ceil.translate(0, 0, -L2 + 0.06);
  B.add('ceiling', ceil);
  for (const sx of [-1, 1]) {
    const z0 = lead ? -L2 + 1.75 : -L2 + 0.3, len = L2 - 0.3 - z0;
    B.add('light', new THREE.BoxGeometry(0.16, 0.02, len), sx * 0.62, 3.22, z0 + len / 2);
    const ad = new THREE.PlaneGeometry(len, 0.28); const uv = ad.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 4.8 * (sx > 0 ? 1 : 1));
    B.add('ads', ad, sx * (HW - 0.2), 3.0, z0 + len / 2, 0, -sx * Math.PI / 2, 0); // ad cove
  }
  const ie = new THREE.ShapeGeometry(endShape()); B.add('wall', ie, 0, 0, -L2 + 0.06); B.add('wall', ie, 0, 0, L2 - 0.06, 0, Math.PI);
  // longitudinal bucket bench seats between doors
  const bucket = new RoundedBoxGeometry(0.44, 0.09, 0.46, 2, 0.035);
  const back = new RoundedBoxGeometry(0.06, 0.42, 0.44, 2, 0.025);
  const benchSpans = [[-4.5, -0.7], [0.7, 4.5], [-L2 + 0.3, -5.9], [5.9, L2 - 0.3]];
  let seatIdx = 0; const seats = [];
  for (const sx of [-1, 1]) for (const [a, b] of benchSpans) {
    const lead0 = lead && sx > 0 && a < -6; // cab occupies front right corner of lead car
    if (lead && a < -6) continue;
    const n = Math.floor((b - a) / 0.47), z0 = (a + b) / 2 - (n - 1) * 0.47 / 2;
    B.add('dark', new THREE.BoxGeometry(0.4, 0.36, b - a), sx * (HW - 0.32), CAR.floor + 0.2, (a + b) / 2);
    for (let i = 0; i < n; i++) {
      const key = (seatIdx++ % 2) ? 'seatO' : 'seatY', z = z0 + i * 0.47;
      B.add(key, bucket, sx * (HW - 0.38), CAR.floor + 0.44, z, 0, 0, sx * 0.06);
      B.add(key, back, sx * (HW - 0.14), CAR.floor + 0.7, z, 0, 0, -sx * 0.12);
      seats.push(new THREE.Vector3(sx * (HW - 0.42), CAR.floor, z)); void lead0;
    }
  }
  // poles & grab rails
  const vpole = new THREE.CylinderGeometry(0.019, 0.019, 3.12 - CAR.floor, 10);
  for (const dz of CAR.doors) for (const sx of [-1, 1]) for (const k of [-1, 1]) B.add('pole', vpole, sx * 0.86, (CAR.floor + 3.12) / 2, dz + k * 0.72);
  for (const z of [-2.6, 2.6]) B.add('pole', vpole, 0, (CAR.floor + 3.12) / 2, z);
  const hrail = new THREE.CylinderGeometry(0.016, 0.016, CAR.L - 0.6, 8);
  for (const sx of [-1, 1]) B.add('pole', hrail, sx * 0.74, CAR.floor + 1.95, 0, Math.PI / 2);
  for (const sx of [-1, 1]) for (const [a, b] of benchSpans) { if (lead && a < -6) continue; const h = new THREE.CylinderGeometry(0.016, 0.016, 0.55, 8); for (const z of [a, b]) B.add('pole', h, sx * (HW - 0.4), CAR.floor + 0.62, z, 0, 0, Math.PI / 2); }
  // side route sign "1" in a window
  for (const sx of [-1, 1]) B.add('redSign', new THREE.PlaneGeometry(0.42, 0.42), sx * (HW - 0.06), 2.45, 1.75, 0, sx * Math.PI / 2);
  // front lamps / markers
  for (const sx of [-1, 1]) {
    B.add(lead ? 'head' : (tail ? 'tail' : 'dark'), new THREE.CircleGeometry(0.085, 16), sx * 0.9, 1.33, -L2 - 0.065, 0, Math.PI);
    B.add(tail ? 'tail' : 'dark', new THREE.CircleGeometry(0.085, 16), sx * 0.9, 1.33, L2 + 0.065, 0, 0);
    B.add(lead ? 'marker' : 'dark', new THREE.CircleGeometry(0.045, 12), sx * 1.05, 3.05, -L2 - 0.006, 0, Math.PI);
  }
  if (lead) B.add('redSign', new THREE.PlaneGeometry(0.58, 0.58), (END_HOLES.left[0] + END_HOLES.left[1]) / 2, 2.42, -L2 + 0.09, 0, Math.PI);
  B.build(M, car);
  car.userData.seats = seats;
  return car;
}

export class Train {
  constructor(scene, M) {
    this.M = M; this.cars = []; this.group = new THREE.Group(); scene.add(this.group);
    for (let i = 0; i < CAR.n; i++) {
      const c = buildCar(M, { lead: i === 0, tail: i === CAR.n - 1 });
      c.rotation.order = 'YXZ'; this.group.add(c); this.cars.push(c);
    }
    // number decals + flag on lead car exterior
    const nc = TX.makeCanvas(256, 64), ng = nc.getContext('2d'); ng.fillStyle = '#111'; ng.font = 'bold 48px Helvetica'; ng.fillText('1986', 10, 50);
    const numMat = new THREE.MeshStandardMaterial({ map: TX.tex(nc), transparent: true, metalness: 0.5, roughness: 0.4 });
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), numMat); p.position.set(sx * (HW + 0.03), 3.0, -L2 + 0.6); p.rotation.y = sx * Math.PI / 2; this.cars[0].add(p); }
    // doors: instanced leaves (each car: 3 doors × 2 sides × 2 leaves)
    const ls = new THREE.Shape(); const lw = CAR.doorW / 2; ls.moveTo(-lw / 2, 0); ls.lineTo(lw / 2, 0); ls.lineTo(lw / 2, CAR.doorH); ls.lineTo(-lw / 2, CAR.doorH); ls.closePath();
    ls.holes.push(rectHole(-lw / 2 + 0.12, 0.98, lw / 2 - 0.1, 1.75, 0.05));
    const lg = new THREE.ExtrudeGeometry(ls, { depth: 0.03, bevelEnabled: false }); lg.translate(0, 0, -0.015); lg.rotateY(Math.PI / 2);
    const cnt = CAR.n * 12;
    this.leaves = new THREE.InstancedMesh(lg, M.steel, cnt); this.leaves.castShadow = true;
    const gg = new THREE.PlaneGeometry(lw - 0.22, 0.77); gg.translate(0.01, 1.365, 0); gg.rotateY(Math.PI / 2);
    this.leafGlass = new THREE.InstancedMesh(gg, M.glass, cnt);
    this.leaves.frustumCulled = this.leafGlass.frustumCulled = false;
    this.group.add(this.leaves, this.leafGlass);
    this.doorOpen = 0; this.sFront = 0; this._m = new THREE.Matrix4(); this._v = new THREE.Vector3();
    // headlight
    this.head = new THREE.SpotLight(0xfff1d6, 260, 220, 0.42, 0.65, 1.3);
    this.head.position.set(0, 1.4, -L2 - 0.2); this.head.castShadow = true; this.head.shadow.mapSize.set(1024, 1024); this.head.shadow.camera.near = 0.5; this.head.shadow.camera.far = 120; this.head.shadow.bias = -0.0005;
    this.headTarget = new THREE.Object3D(); this.headTarget.position.set(0, 0.4, -L2 - 40); this.cars[0].add(this.head, this.headTarget); this.head.target = this.headTarget;
  }
  // place cars along the path given front position s (bogie-based so cars follow curves naturally)
  update(sFront, bounce = 0) {
    this.sFront = sFront;
    const A = {}, Bp = {};
    for (let i = 0; i < CAR.n; i++) {
      const front = sFront - i * (CAR.L + CAR.gap);
      pathAt(front - 2.4, A); pathAt(front - CAR.L + 2.4, Bp);
      const c = this.cars[i];
      c.position.set((A.x + Bp.x) / 2, (A.y + Bp.y) / 2 + bounce * (i === 0 ? 1 : 0.6) * Math.sin(i * 1.7 + performance.now() * 0.003) * 0.3, (A.z + Bp.z) / 2);
      const dx = A.x - Bp.x, dz = A.z - Bp.z, dy = A.y - Bp.y;
      c.rotation.y = Math.atan2(-dx, -dz); c.rotation.x = Math.atan2(dy, Math.hypot(dx, dz));
      c.updateMatrix(); c.updateMatrixWorld(true);
    }
    this.updateDoors();
  }
  updateDoors() {
    const m = this._m, lw = CAR.doorW / 2, o = this.doorOpen;
    let k = 0;
    const local = new THREE.Matrix4();
    for (let i = 0; i < CAR.n; i++) {
      const cw = this.cars[i].matrixWorld;
      for (const dz of CAR.doors) for (const sx of [-1, 1]) for (const lr of [-1, 1]) {
        const open = sx > 0 ? o : 0;
        local.makeTranslation(sx * (HW - 0.06 - 0.03 * open), CAR.floor, dz + lr * (lw / 2 + open * (lw - 0.08)));
        m.multiplyMatrices(cw, local); this.leaves.setMatrixAt(k, m); this.leafGlass.setMatrixAt(k, m); k++;
      }
    }
    this.leaves.instanceMatrix.needsUpdate = true; this.leafGlass.instanceMatrix.needsUpdate = true;
  }
  doorWorld(carIdx, doorIdx, out = new THREE.Vector3(), inset = 0) { // world position at threshold of right-side door
    return out.set(HW + inset, CAR.floor, CAR.doors[doorIdx]).applyMatrix4(this.cars[carIdx].matrixWorld);
  }
}
