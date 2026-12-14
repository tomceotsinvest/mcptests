// Class 455/8-style suburban EMU (DTSO + MSO + TSO + DTSO), run as two coupled 4-car units, in South Western Railway livery.
// Dimensions approximate: 19.92 m cars, 2.82 m wide, 3.79 m high, bogie centres 14.17 m, 2 pairs of doors per side.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { pathAt } from './route.js';
import { makeCanvas, tex, rnd, rr } from './textures.js';

export const CAR = { L: 19.92, W: 2.82, H: 3.79, floor: 1.15, gap: 0.5, bogie: 14.17, doors: [-4.95, 4.95], doorW: 1.32, doorTop: 3.05, n: 8 };
// two 4-car units coupled cab-to-cab: the gap between car 4 and car 5 is the two couplers
export const CAR_TYPES = ['dmF', 'mso', 'tso', 'dmR', 'dmF', 'mso', 'tso', 'dmR'];
export const CAR_OFF = CAR_TYPES.map((t, i) => i * (CAR.L + CAR.gap) + (i >= 4 ? 0.65 : 0)); // distance from the front of the train to the front of each car
export const TRAIN_LEN = CAR_OFF[CAR.n - 1] + CAR.L;
const L2 = CAR.L / 2, HW = CAR.W / 2;
// right half of the body cross-section from the solebar up over the roof to the centre line (x, y above rail)
const HALF = [[1.30, 0.98], [1.37, 1.18], [1.405, 1.45], [HW, 1.8], [HW, 2.5], [HW, 2.96], [1.36, 3.24], [1.22, 3.47], [0.98, 3.64], [0.66, 3.74], [0.3, 3.785], [0, 3.79]];
const SPLIT = 5; // index in HALF where the side skin ends (cantrail) and the roof begins
export const WIN = { y0: 1.98, y1: 2.78 };
const vOf = (side, y) => 1 - ((side > 0 ? 0 : 0.5) + (4 - y) * 100 / 800);

function perimeter(pts) { const p = [0]; for (let i = 1; i < pts.length; i++) p.push(p[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return p; }
// straight sweep of a 2D profile along -Z (front) … +Z, with UV = (along-length m, perimeter m)
function sweepZ(profile, z0, z1, uvU = null) {
  const per = uvU || perimeter(profile), pos = [], uv = [], idx = [], np = profile.length;
  for (const z of [z0, z1]) for (let j = 0; j < np; j++) { pos.push(profile[j][0], profile[j][1], z); uv.push(z + L2, per[j]); }
  for (let j = 0; j < np - 1; j++) { const a = j, b = j + 1, c = j + np, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ---- livery texture: canvas x = metres along the car (100 px/m), y = height above rail (y=0 at top = 4 m) -----
// South Western Railway suburban livery: red body, individual windows with black surrounds, grey roof,
// yellow doors, blue wrap-round at the cab ends.
export const SWR = { red: '#d3263a', blue: '#1f4b9c', yellow: '#f5c400', black: '#15171b', grey: '#a9adb0' };
const PXM = 100, TH = 400, _livery = {};
function liveryCanvas(type, interior = false) {
  const key = type + (interior ? 'i' : ''); if (_livery[key]) return _livery[key];
  const c = makeCanvas(2048, TH * 2), g = c.getContext('2d'); // top half: right side (+x), bottom half: left side
  for (const side of [0, 1]) {
    const oy = side * TH, Y = y => oy + (4 - y) * PXM, X = z => (z + L2) * PXM;
    // text drawn so it reads correctly from outside (the right-hand side runs mirrored in the canvas)
    const text = (str, z, y, px, col) => { g.save(); g.fillStyle = col; g.font = `600 ${px}px Helvetica, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.translate(X(z), Y(y)); if (side === 0) g.scale(-1, 1); g.fillText(str, 0, 0); g.restore(); };
    if (interior) { g.fillStyle = '#dcdad3'; g.fillRect(0, oy, 2048, TH); g.fillStyle = '#6f747b'; g.fillRect(0, Y(1.62), 2048, (1.62 - 1.15) * PXM); }
    else {
      g.fillStyle = SWR.red; g.fillRect(0, oy, 2048, TH);
      g.fillStyle = SWR.grey; g.fillRect(0, oy, 2048, (4 - 3.0) * PXM);                         // cantrail / roof edge
      g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, Y(1.12), 2048, 0.14 * PXM);                   // solebar shadow line
      g.fillStyle = 'rgba(40,20,10,0.10)'; for (let i = 0; i < 40; i++) g.fillRect(rnd() * 2048, Y(1.3), rr(20, 140), rr(2, 30)); // road dirt
    }
    // windows between doors: black rounded surrounds, glass cut out (alpha 0)
    const doors = CAR.doors;
    const bays = [[-L2 + 0.7, doors[0] - CAR.doorW / 2 - 0.35], [doors[0] + CAR.doorW / 2 + 0.35, doors[1] - CAR.doorW / 2 - 0.35], [doors[1] + CAR.doorW / 2 + 0.35, L2 - 0.7]];
    if (type === 'dmF') bays[0][0] = -L2 + 2.25;
    if (type === 'dmR') bays[2][1] = L2 - 2.25;
    for (const [a, b] of bays) {
      const n = Math.max(1, Math.round((b - a) / 1.75)), w = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const z0 = a + i * w + 0.07, z1 = a + (i + 1) * w - 0.07;
        if (!interior) { g.fillStyle = SWR.black; g.beginPath(); g.roundRect(X(z0 - 0.06), Y(WIN.y1 + 0.07), (z1 - z0 + 0.12) * PXM, (WIN.y1 - WIN.y0 + 0.14) * PXM, 14); g.fill(); }
        g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.roundRect(X(z0), Y(WIN.y1), (z1 - z0) * PXM, (WIN.y1 - WIN.y0) * PXM, 10); g.fill(); g.restore();
      }
    }
    if (!interior) {
      // door surrounds: thin black seal and yellow reveal either side of each aperture
      for (const d of doors) { g.fillStyle = SWR.yellow; g.fillRect(X(d - CAR.doorW / 2 - 0.09), Y(CAR.doorTop + 0.05), 0.09 * PXM, (CAR.doorTop - 1.0) * PXM); g.fillRect(X(d + CAR.doorW / 2), Y(CAR.doorTop + 0.05), 0.09 * PXM, (CAR.doorTop - 1.0) * PXM); }
      text('South Western Railway', 0, 1.62, 15, '#ffffff');
      const num = { dmF: '77852', mso: '62785', tso: '71690', dmR: '77851' }[type];
      text(num, L2 - 3.0, 1.32, 17, '#f4f4f4');
    }
    // cab side window + cab door + blue wrap-round (driving cars)
    if (!interior && (type === 'dmF' || type === 'dmR')) {
      const e = type === 'dmF' ? -1 : 1, zc = e * (L2 - 1.05), Z = dz => X(e * (L2 - dz));
      g.fillStyle = SWR.blue; g.beginPath(); g.moveTo(Z(0), Y(4)); g.lineTo(Z(1.75), Y(4)); g.lineTo(Z(1.75), Y(3.0));
      g.bezierCurveTo(Z(1.1), Y(2.6), Z(0.5), Y(2.0), Z(0.32), Y(0.95)); g.lineTo(Z(0), Y(0.95)); g.closePath(); g.fill();
      g.fillStyle = SWR.yellow; g.beginPath(); g.moveTo(Z(0), Y(1.85)); g.lineTo(Z(0.2), Y(1.85)); g.lineTo(Z(0.26), Y(0.95)); g.lineTo(Z(0), Y(0.95)); g.closePath(); g.fill();
      g.fillStyle = SWR.black; g.beginPath(); g.roundRect(X(zc - 0.48), Y(2.8), 0.96 * PXM, 0.88 * PXM, 12); g.fill();
      g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.roundRect(X(zc - 0.42), Y(2.74), 0.84 * PXM, 0.76 * PXM, 9); g.fill(); g.restore();
      g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = 3; g.strokeRect(X(zc - 0.5), Y(3.0), PXM, 1.95 * PXM);
    }
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; return (_livery[key] = t);
}

const MAT = {};
function mats() {
  if (MAT.under) return MAT;
  MAT.roof = new THREE.MeshStandardMaterial({ color: 0xa3a7aa, roughness: 0.55, metalness: 0.25 });
  MAT.roofBlue = new THREE.MeshStandardMaterial({ color: 0x1f4b9c, roughness: 0.4, metalness: 0.15 });
  MAT.under = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.8, metalness: 0.3 });
  MAT.bogie = new THREE.MeshStandardMaterial({ color: 0x1e1f21, roughness: 0.7, metalness: 0.4 });
  MAT.wheel = new THREE.MeshStandardMaterial({ color: 0x5b5550, roughness: 0.45, metalness: 0.8 });
  MAT.glass = new THREE.MeshPhysicalMaterial({ color: 0x8a9aa2, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
  MAT.dark = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.6 });
  MAT.yellow = new THREE.MeshStandardMaterial({ color: 0xf0c000, roughness: 0.45, metalness: 0.1 });
  MAT.black = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.45 });
  MAT.floor = new THREE.MeshStandardMaterial({ color: 0x4b4f55, roughness: 0.85 });
  MAT.seat = new THREE.MeshStandardMaterial({ map: seatTex(), roughness: 0.9 });
  MAT.seatFrame = new THREE.MeshStandardMaterial({ color: 0x7d8288, roughness: 0.5, metalness: 0.6 });
  MAT.pole = new THREE.MeshStandardMaterial({ color: 0xffd23a, roughness: 0.35, metalness: 0.3 });
  MAT.ceilLight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8ec, emissiveIntensity: 1.4 });
  MAT.door = new THREE.MeshStandardMaterial({ map: doorTex(), roughness: 0.45, metalness: 0.15, transparent: true, alphaTest: 0.5 });
  MAT.doorIn = new THREE.MeshStandardMaterial({ color: 0xd9d6cc, roughness: 0.6 });
  MAT.head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 3 });
  MAT.tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1800, emissiveIntensity: 3 });
  MAT.off = new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.2, metalness: 0.5 });
  return MAT;
}
function seatTex() { const c = makeCanvas(64, 64), g = c.getContext('2d'); g.fillStyle = '#23356b'; g.fillRect(0, 0, 64, 64); for (let i = 0; i < 300; i++) { g.fillStyle = ['#c22b3a', '#5a74b8', '#101a3a'][i % 3]; g.fillRect(rnd() * 64, rnd() * 64, 2, 1); } return tex(c); }
function doorTex() {
  // yellow door leaf, blue line along both edges (reads as a blue centre line when closed), tall window
  const c = makeCanvas(128, 256), g = c.getContext('2d'); g.fillStyle = SWR.yellow; g.fillRect(0, 0, 128, 256);
  g.fillStyle = SWR.blue; g.fillRect(0, 0, 9, 256); g.fillRect(119, 0, 9, 256);
  g.fillStyle = SWR.black; g.beginPath(); g.roundRect(22, 256 * (1 - (2.82 - 1.15) / 1.9) - 5, 84, 256 * 0.98 / 1.9 + 10, 10); g.fill();
  g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.roundRect(27, 256 * (1 - (2.82 - 1.15) / 1.9), 74, 256 * 0.98 / 1.9, 8); g.fill(); g.restore();
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, 128, 5);
  return tex(c);
}

// ---- one car --------------------------------------------------------------------------------
function buildCar(type, idx, unitNo) {
  const M = mats(), car = new THREE.Group(); car.name = `car${idx}`;
  const right = HALF, left = HALF.map(([x, y]) => [-x, y]);
  // exterior skin: roof (continuous) + side skins split around door apertures
  const ext = new THREE.MeshStandardMaterial({ map: liveryCanvas(type), roughness: 0.38, metalness: 0.15, alphaTest: 0.5, side: THREE.DoubleSide, envMapIntensity: 1.2 });
  const roofProf = [...left.slice(SPLIT), ...right.slice(SPLIT, -1).reverse()]; // left cantrail → over → right cantrail
  // roof; the cab cars have the blue dome over the cab end
  const r0 = type === 'dmF' ? -L2 + 1.75 : -L2, r1 = type === 'dmR' ? L2 - 1.75 : L2;
  car.add(new THREE.Mesh(sweepZ(roofProf, r0, r1), M.roof));
  if (type === 'dmF') car.add(new THREE.Mesh(sweepZ(roofProf, -L2, r0), M.roofBlue));
  if (type === 'dmR') car.add(new THREE.Mesh(sweepZ(roofProf, r1, L2), M.roofBlue));
  const segs = []; let z = -L2; for (const d of CAR.doors) { segs.push([z, d - CAR.doorW / 2]); z = d + CAR.doorW / 2; } segs.push([z, L2]);
  for (const side of [1, -1]) {
    const prof = HALF.slice(0, SPLIT + 1).map(([x, y]) => [x * side, y]);
    const per = prof.map(([, y]) => vOf(side, y)); // v = height in the livery canvas
    const ordered = side > 0 ? prof.slice().reverse() : prof, perO = side > 0 ? per.slice().reverse() : per;
    for (const [a, b] of segs) { const m = new THREE.Mesh(sweepZ(ordered, a, b, perO), ext); m.castShadow = true; car.add(m); }
    // above-door lintels close the skin over each aperture
    for (const d of CAR.doors) { const top = prof.filter(([, y]) => y >= CAR.doorTop - 0.01); if (top.length > 1) { const pp = top.map(([, y]) => vOf(side, y)); car.add(new THREE.Mesh(sweepZ(side > 0 ? top.slice().reverse() : top, d - CAR.doorW / 2, d + CAR.doorW / 2, side > 0 ? pp.slice().reverse() : pp), ext)); } }
  }
  // texture v mapping: sweepZ puts (z+L2) in uv.x (m) → scale into [0,1] of 2048 px canvas
  car.traverse(o => { if (o.isMesh && o.material === ext) { const uv = o.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * PXM / 2048); uv.needsUpdate = true; } });
  // glass strips in the window band
  for (const side of [1, -1]) { const gl = new THREE.Mesh(new THREE.PlaneGeometry(CAR.L - 0.6, WIN.y1 - WIN.y0), M.glass); gl.position.set(side * (HW - 0.012), (WIN.y0 + WIN.y1) / 2, 0); gl.rotation.y = side * Math.PI / 2; car.add(gl); }
  // interior liner (inset profile, windows cut out) + floor + ceiling lights
  const inner = new THREE.MeshStandardMaterial({ map: liveryCanvas(type, true), roughness: 0.7, alphaTest: 0.5, side: THREE.BackSide });
  for (const side of [1, -1]) {
    const prof = HALF.slice(1, SPLIT + 1).map(([x, y]) => [(x - 0.07) * side, y]); const per = prof.map(([, y]) => vOf(side, y));
    const ordered = side > 0 ? prof.slice().reverse() : prof, perO = side > 0 ? per.slice().reverse() : per;
    for (const [a, b] of segs) { const g = sweepZ(ordered, a + 0.02, b - 0.02, perO); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * PXM / 2048); car.add(new THREE.Mesh(g, inner)); }
  }
  const ceil = new THREE.Mesh(sweepZ(roofProf.map(([x, y]) => [x * 0.95, y - 0.1]), -L2 + 0.1, L2 - 0.1), new THREE.MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.8, side: THREE.DoubleSide }));
  car.add(ceil);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(CAR.W - 0.14, 0.1, CAR.L - 0.1), M.floor); floor.position.y = CAR.floor - 0.05; car.add(floor);
  for (const x of [-0.55, 0.55]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, CAR.L - 2), M.ceilLight); l.position.set(x, 3.52, 0); car.add(l); }
  // seats: 2+2 bays facing each other between the doors
  const seatGeo = mergeGeometries([new RoundedBoxGeometry(0.46, 0.12, 0.46, 2, 0.04).translate(0, 0.47, 0), new RoundedBoxGeometry(0.46, 0.68, 0.1, 2, 0.04).translate(0, 0.85, 0.2)]);
  const seatPos = [];
  const cabLen = type === 'dmF' || type === 'dmR' ? 1.9 : 0;
  const zones = [[-L2 + 0.4 + (type === 'dmF' ? cabLen : 0), CAR.doors[0] - 1.25], [CAR.doors[0] + 1.25, CAR.doors[1] - 1.25], [CAR.doors[1] + 1.25, L2 - 0.4 - (type === 'dmR' ? cabLen : 0)]];
  for (const [a, b] of zones) { let k = 0; for (let zz = a + 0.35; zz < b - 0.2; zz += 0.86, k++) for (const x of [-1.03, -0.56, 0.56, 1.03]) seatPos.push([x, zz, k % 2 ? 0 : Math.PI]); }
  const seats = new THREE.InstancedMesh(seatGeo, M.seat, seatPos.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  seatPos.forEach(([x, zz, r], i) => seats.setMatrixAt(i, m4.compose(new THREE.Vector3(x, CAR.floor - 0.02, zz), q.setFromAxisAngle(up, r), new THREE.Vector3(1, 1, 1))));
  car.add(seats); car.userData.seats = seatPos;
  // vestibule draught screens + yellow grab poles
  for (const d of CAR.doors) for (const sd of [-1, 1]) for (const x of [-0.95, 0.95]) { const sc = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 0.04), new THREE.MeshStandardMaterial({ color: 0xbfc4c8, roughness: 0.2, transparent: true, opacity: 0.5 })); sc.position.set(x, CAR.floor + 1.0, d + sd * 0.95); car.add(sc); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.35, 8), M.pole); p.position.set(x * 0.72, CAR.floor + 1.17, d + sd * 0.95); car.add(p); }
  // ends: bulkheads with gangway openings (non-cab ends) — drawn as a plate with a dark doorway
  for (const end of [-1, 1]) {
    if ((type === 'dmF' && end === -1) || (type === 'dmR' && end === 1)) continue;
    const sh = new THREE.Shape(); const outline = [...left.slice().reverse(), ...right]; outline.forEach(([x, y], i) => i ? sh.lineTo(x, y) : sh.moveTo(x, y));
    const hole = new THREE.Path(); hole.moveTo(-0.42, CAR.floor); hole.lineTo(0.42, CAR.floor); hole.lineTo(0.42, CAR.floor + 1.95); hole.lineTo(-0.42, CAR.floor + 1.95); hole.closePath(); sh.holes.push(hole);
    const e = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshStandardMaterial({ color: 0x9a9da0, roughness: 0.6, side: THREE.DoubleSide })); e.position.z = end * L2; car.add(e);
    const bel = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.3, CAR.gap / 2 + 0.02), M.black); bel.position.set(0, CAR.floor + 1.0, end * (L2 + CAR.gap / 4)); car.add(bel);
  }
  // underframe: solebar skirt, equipment cases, bogies with wheelsets and collector shoes
  const uf = new THREE.Mesh(new THREE.BoxGeometry(CAR.W - 0.3, 0.3, CAR.L - 0.6), M.under); uf.position.y = 0.95; car.add(uf);
  const boxes = []; for (let zz = -L2 + 4.5; zz < L2 - 4.5; zz += rr(1.4, 2.4)) boxes.push(new THREE.BoxGeometry(rr(1.6, 2.3), rr(0.35, 0.6), rr(0.8, 1.5)).translate(rr(-0.2, 0.2), 0.62, zz));
  car.add(new THREE.Mesh(mergeGeometries(boxes), M.under));
  car.userData.wheels = [];
  for (const bz of [-CAR.bogie / 2, CAR.bogie / 2]) {
    const bg = new THREE.Group(); bg.position.z = bz; car.add(bg);
    const fr = mergeGeometries([new THREE.BoxGeometry(0.18, 0.32, 2.9).translate(-1.02, 0.55, 0), new THREE.BoxGeometry(0.18, 0.32, 2.9).translate(1.02, 0.55, 0), new THREE.BoxGeometry(2.0, 0.22, 0.4).translate(0, 0.58, 0)]);
    bg.add(new THREE.Mesh(fr, M.bogie));
    for (const az of [-1.25, 1.25]) {
      const ws = new THREE.Group(); ws.position.set(0, 0.42, az); bg.add(ws);
      const ax = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8), M.wheel); ax.rotation.z = Math.PI / 2; ws.add(ax);
      for (const x of [-0.7525, 0.7525]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.13, 20), M.wheel); w.rotation.z = Math.PI / 2; w.position.x = x; ws.add(w); const sp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.75, 0.08), M.bogie); sp.position.x = x + Math.sign(x) * 0.07; ws.add(sp); }
      car.userData.wheels.push(ws);
    }
    if (type !== 'tso') for (const sd of [-1, 1]) { const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.06, 0.4), M.bogie); shoe.position.set(sd * 1.17, 0.06, 1.65 * Math.sign(bz)); bg.add(shoe); }
  }
  // door leaves (two per aperture per side), animated by Train.update
  car.userData.doorLeaves = [];
  const leafGeo = new THREE.BoxGeometry(0.04, CAR.doorTop - CAR.floor, CAR.doorW / 2); leafGeo.translate(0, (CAR.doorTop - CAR.floor) / 2 + CAR.floor, 0);
  for (const side of [1, -1]) for (const d of CAR.doors) for (const k of [-1, 1]) {
    const leaf = new THREE.Mesh(leafGeo, [MAT.door, MAT.door, MAT.door, MAT.door, MAT.door, MAT.door]); leaf.castShadow = true;
    leaf.userData = { side, d, k }; car.add(leaf); car.userData.doorLeaves.push(leaf);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(CAR.doorW / 2 * 0.75, 0.9), M.glass); glass.rotation.y = Math.PI / 2; glass.position.set(0, 2.3 - CAR.floor + CAR.floor, 0); leaf.add(glass);
  }
  // door frames (dark seals around apertures)
  for (const side of [1, -1]) for (const d of CAR.doors) for (const k of [-1, 1]) { const fr = new THREE.Mesh(new THREE.BoxGeometry(0.06, CAR.doorTop - CAR.floor + 0.05, 0.05), M.black); fr.position.set(side * (HW + 0.005), (CAR.doorTop + CAR.floor) / 2, d + k * (CAR.doorW / 2 + 0.02)); car.add(fr); }
  if (type === 'dmF' || type === 'dmR') buildFront(car, type === 'dmF' ? -1 : 1, unitNo);
  return car;
}

// windscreen / gangway-door openings in the cab end (x0, x1, y0, y1 in car coordinates)
export const CAB_HOLES = [[-1.27, -0.4, 1.9, 3.06], [0.4, 1.27, 1.9, 3.06], [-0.26, 0.26, 2.05, 2.92]];

// small text panel on the cab front (inside the mirrored end group: scale.x = -end keeps it reading correctly)
function frontText(str, w, h, fg, bg, glow, end, font = 600) {
  const c = makeCanvas(512, Math.round(512 * h / w)), g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = fg; g.font = `${font} ${c.height * 0.62}px Helvetica, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(str, c.width / 2, c.height * 0.54, c.width * 0.92);
  if (glow) { g.fillStyle = 'rgba(0,0,0,0.35)'; for (let x = 0; x < c.width; x += 4) g.fillRect(x, 0, 1, c.height); for (let y = 0; y < c.height; y += 4) g.fillRect(0, y, c.width, 1); } // LED dot grid
  const t = tex(c), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, ...(glow ? { emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.9 } : {}) }));
  m.rotation.y = Math.PI; m.scale.x = -end; return m;
}

// cab end (SWR 455): blue upper front and roof dome, black window surrounds, black gangway surround,
// yellow lower warning panel with red base strip, LED destination displays, lamp clusters, unit number
function buildFront(car, end, unitNo) {
  const M = MAT, z0 = end * L2, g = new THREE.Group(); g.position.z = z0; g.scale.z = -end; car.add(g); // g local -Z = outward
  const outline = [...HALF.map(([x, y]) => [-x, y]).reverse(), ...HALF.slice(1)];
  const face = new THREE.Shape(); outline.forEach(([x, y], i) => i ? face.lineTo(x, y) : face.moveTo(x, y));
  const holes = CAB_HOLES;
  for (const [x0, x1, y0, y1] of holes) { const h = new THREE.Path(); h.moveTo(x0, y0); h.lineTo(x1, y0); h.lineTo(x1 - 0.04, y1); h.lineTo(x0 + 0.04, y1); h.closePath(); face.holes.push(h); }
  const faceG = new THREE.ShapeGeometry(face, 12), p = faceG.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, -0.18 * Math.max(0, (y - 1.9) / 1.9)); }
  faceG.computeVertexNormals();
  // face paint: canvas u = (x + HW) / W, v = y / 4
  const S = 512, fc = makeCanvas(S, S), fg = fc.getContext('2d'), FX = x => (x + HW) / CAR.W * S, FY = y => (1 - y / 4) * S;
  const box = (x0, x1, y0, y1, col, r = 0) => { fg.fillStyle = col; fg.beginPath(); fg.roundRect(FX(x0), FY(y1), FX(x1) - FX(x0), FY(y0) - FY(y1), r); fg.fill(); };
  box(-2, 2, 0, 4, SWR.yellow);
  box(-2, 2, 1.86, 4, SWR.blue);
  box(-2, 2, 0.9, 1.06, SWR.red);
  for (const [x0, x1, y0, y1] of holes.slice(0, 2)) box(x0 - 0.06, x1 + 0.06, y0 - 0.07, y1 + 0.06, SWR.black, 10);
  box(-0.44, 0.44, 0.9, 3.42, '#26292e', 8);                                   // gangway surround
  fg.fillStyle = 'rgba(0,0,0,0.10)'; for (let i = 0; i < 30; i++) fg.fillRect(rnd() * S, FY(1.5) + rnd() * 50, rr(5, 40), rr(2, 10));
  const uv = faceG.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + HW) / CAR.W, p.getY(i) / 4);
  const fm = new THREE.MeshStandardMaterial({ map: tex(fc), roughness: 0.38, metalness: 0.1, side: THREE.BackSide }); // shape faces inward: show its outer side only (not through the cab)
  const fMesh = new THREE.Mesh(faceG, fm); fMesh.position.z = -0.01; fMesh.castShadow = true; g.add(fMesh);
  for (const [x0, x1, y0, y1] of holes.slice(0, 2)) { const gl = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), M.glass); gl.position.set((x0 + x1) / 2, (y0 + y1) / 2, -0.02 - 0.18 * ((y0 + y1) / 2 - 1.9) / 1.9); gl.rotation.x = -0.095; g.add(gl); }
  // gangway door: red base strip, yellow lower half, blue upper half with a window
  const dc = makeCanvas(128, 256), dg = dc.getContext('2d'); dg.fillStyle = SWR.blue; dg.fillRect(0, 0, 128, 256); dg.fillStyle = SWR.yellow; dg.fillRect(0, 256 * 0.55, 128, 256 * 0.45); dg.fillStyle = SWR.red; dg.fillRect(0, 256 * 0.95, 128, 256 * 0.05);
  dg.fillStyle = '#ffffff'; dg.fillRect(54, 256 * 0.42, 20, 16);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.95, 0.03), new THREE.MeshStandardMaterial({ map: tex(dc), roughness: 0.45 })); door.position.set(0, 2.0, -0.03); g.add(door);
  const dw = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), M.glass); dw.position.set(0, 2.55, -0.05); g.add(dw);
  // LED destination displays along the top of each windscreen
  const led = '#ffc46b';
  const dL = frontText('Waterloo', 0.62, 0.12, led, '#060606', true, end); dL.position.set(-end * 0.84, 2.94, -0.12); /* viewer's left as you face the cab */ dL.rotation.x = 0.095; g.add(dL);
  const dR = frontText('Via Cobham', 0.62, 0.12, led, '#060606', true, end); dR.position.set(end * 0.84, 2.94, -0.12); dR.rotation.x = 0.095; g.add(dR);
  // unit number on the yellow panel under each windscreen
  for (const sd of [-1, 1]) { const n = frontText(unitNo, 0.3, 0.1, '#111111', SWR.yellow, false, end, 700); n.position.set(sd * 0.68, 1.72, -0.016); g.add(n); }
  // lamp clusters: outer headlight, inner marker / tail light, on a dark backing plate
  const lamps = { head: [], tail: [] };
  for (const sd of [-1, 1]) {
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.22, 0.04, 2, 0.05), M.black); plate.position.set(sd * 0.96, 1.42, -0.02); g.add(plate);
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 20), MAT.off); hl.rotation.x = Math.PI / 2; hl.position.set(sd * 1.07, 1.42, -0.045); g.add(hl); lamps.head.push(hl);
    const ml = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16), MAT.off); ml.rotation.x = Math.PI / 2; ml.position.set(sd * 0.86, 1.42, -0.045); g.add(ml); lamps.head.push(ml); lamps.tail.push(ml);
  }
  // coupler, valance, handrails, wipers, roof horn pod
  const cp = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 0.55), M.black); cp.position.set(0, 0.9, -0.3); g.add(cp);
  const val = new THREE.Mesh(new THREE.BoxGeometry(CAR.W - 0.2, 0.35, 0.12), M.black); val.position.set(0, 0.8, -0.02); g.add(val);
  for (const sd of [-1, 1]) { const hr = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.9, 8), MAT.off); hr.position.set(sd * 0.4, 2.0, -0.06); g.add(hr); }
  for (const sd of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.62, 0.02), M.black); w.position.set(sd * 0.86, 2.42, -0.07); w.rotation.z = sd * 0.5; g.add(w); }
  const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 12), M.black); horn.position.set(0, 3.8, 0.35); g.add(horn);
  car.userData.lamps = lamps;
}

export class Train {
  constructor(scene) {
    this.group = new THREE.Group(); scene.add(this.group);
    this.cars = CAR_TYPES.map((t, i) => { const c = buildCar(t, i, i < 4 ? '5852' : '5868'); c.matrixAutoUpdate = false; this.group.add(c); return c; });
    this.doorOpen = 0; this.doorSide = -1; this.wheelRot = 0; this.lastS = null;
    // lead car lamps on, tail lamps on the rear car
    for (const l of this.cars[0].userData.lamps.head) l.material = MAT.head;
    for (const l of this.cars[CAR.n - 1].userData.lamps.tail) l.material = MAT.tail;
  }
  update(sFront) {
    const A = {}, B = {}, v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    if (this.lastS !== null) this.wheelRot += (sFront - this.lastS) / 0.42; this.lastS = sFront;
    this.cars.forEach((car, i) => {
      const sc = sFront - L2 - CAR_OFF[i];
      pathAt(sc + CAR.bogie / 2, A); pathAt(sc - CAR.bogie / 2, B);
      v1.set(A.x, A.y, A.z); v2.set(B.x, B.y, B.z);
      const mid = v1.clone().add(v2).multiplyScalar(0.5), d = v1.clone().sub(v2);
      const yaw = Math.atan2(-d.x, -d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      const roll = -THREE.MathUtils.clamp((A.curv + B.curv) / 2 * 60, -0.03, 0.03); // small cant into curves
      e.set(pitch, yaw, roll, 'YXZ'); q.setFromEuler(e); m.compose(mid, q, new THREE.Vector3(1, 1, 1)); car.matrix.copy(m); car.matrixWorldNeedsUpdate = true;
      for (const w of car.userData.wheels) w.rotation.x = -this.wheelRot;
      for (const leaf of car.userData.doorLeaves) {
        const { side, d, k } = leaf.userData, open = side === this.doorSide ? this.doorOpen : 0;
        const slide = THREE.MathUtils.smoothstep(open, 0.15, 1) * (CAR.doorW / 2 - 0.02), inward = Math.min(1, open / 0.15) * 0.06;
        leaf.position.set(side * (HW - 0.015 - inward), 0, d + k * (CAR.doorW / 4 + slide));
      }
    });
  }
  // world positions of the door centres on one side (for passengers)
  doorWorld(side) {
    const out = [];
    for (const car of this.cars) for (const d of CAR.doors) out.push(new THREE.Vector3(side * (HW + 0.4), CAR.floor, d).applyMatrix4(car.matrix));
    return out;
  }
}
