// Fictional open-air cutting between 23 St and 18 St: retaining walls, portals, street-level
// city (roads, bridges at 21 St and 20 St, buildings with water tanks), sky, sun with shadows, traffic.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CUT, pathAt, BLOCK_M } from './route.js';
import { XS, sweepChunks, pathMatrix, instanceAlong } from './world.js';
import * as TX from './textures.js';

const { a: A, b: B, wallTop: T } = CUT;
const CROSS = [(34 - 20) * BLOCK_M + 35]; // one overbridge (a fictional 20 St crossing) near the far portal
// skylight fill: outdoor surfaces always receive diffuse sky light (emissive = albedo × k)
function outMat(canvas, { repeat = [1, 1], k = 0.22, rough = 0.9, color = 0xffffff, metal = 0, srgb = true, extra = {} } = {}) {
  const map = TX.tex(canvas, { repeat, srgb });
  return new THREE.MeshStandardMaterial({ map, color, roughness: rough, metalness: metal, emissive: 0xc8d4e0, emissiveMap: map, emissiveIntensity: k * 0.7, ...extra });
}
function panelConcrete() {
  const c = TX.concrete({ base: [150, 146, 138], dirt: 1.6, panels: false, w: 512, h: 512 }), g = c.getContext('2d');
  g.strokeStyle = 'rgba(40,35,30,0.45)'; g.lineWidth = 4; g.beginPath(); g.moveTo(2, 0); g.lineTo(2, 512); g.stroke();
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2; for (let y = 64; y < 512; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(64 + (i % 4) * 128, 32 + (i / 4 | 0) * 128 % 512, 4, 0, 7); g.fill(); } // form-tie holes
  return c;
}
function asphalt(lines = false) {
  const c = TX.makeCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#3a3a3c'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { const v = TX.rnd() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${TX.rnd() * 0.12})`; g.fillRect(TX.rnd() * 256, TX.rnd() * 256, 2, 2); }
  for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(15,15,15,0.5)'; g.lineWidth = 2; g.beginPath(); let x = TX.rnd() * 256, y = TX.rnd() * 256; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += TX.rr(-20, 20); y += TX.rr(-20, 20); g.lineTo(x, y); } g.stroke(); }
  if (lines) { g.fillStyle = 'rgba(240,240,230,0.85)'; g.fillRect(126, 0, 4, 128); }
  return c;
}
function sidewalk() { return TX.floorTiles({ base: [168, 164, 156], size: 128, gum: true, wear: 0.6 }); }
function facade(kind) {
  const c = TX.makeCanvas(256, 256), g = c.getContext('2d');
  const base = { brick: [128, 62, 44], brown: [96, 62, 46], beige: [196, 182, 156], grey: [120, 126, 132] }[kind];
  g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const k = TX.rr(0.8, 1.15); g.fillStyle = `rgba(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0},0.5)`; g.fillRect(TX.rnd() * 256, TX.rnd() * 256, kind === 'grey' ? 1 : 4, kind === 'grey' ? 1 : 2); }
  for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
    const x = bx * 64 + 14, y = fy * 64 + 12, w = 36, h = 42;
    g.fillStyle = kind === 'grey' ? 'rgba(220,220,215,0.9)' : 'rgba(230,220,200,0.8)'; g.fillRect(x - 3, y - 5, w + 6, 5); g.fillRect(x - 3, y + h, w + 6, 4);
    const lit = TX.rnd() < 0.12, gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, lit ? '#d9c690' : '#55687a'); gr.addColorStop(0.5, lit ? '#a89060' : '#1e2a36'); gr.addColorStop(1, lit ? '#c0a870' : '#3a4a5a');
    g.fillStyle = gr; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(240,240,240,0.7)'; g.fillRect(x + w / 2 - 1, y, 2, h); g.fillRect(x, y + h / 2 - 1, w, 2);
  }
  return c;
}
function graffiti(word) {
  const c = TX.makeCanvas(512, 192), g = c.getContext('2d');
  const pal = [['#ff4fa3', '#ffd23f'], ['#3fd2ff', '#2a5cff'], ['#7dff5a', '#14a36b'], ['#ff8a2a', '#ff2a2a'], ['#c77dff', '#5a2aff']][(TX.rnd() * 5) | 0];
  g.font = 'bold 120px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(256, 100); g.rotate(TX.rr(-0.08, 0.08)); g.scale(1, 1.15);
  g.lineJoin = 'round'; g.lineWidth = 26; g.strokeStyle = '#111'; g.strokeText(word, 0, 0);
  g.lineWidth = 12; g.strokeStyle = '#f5f5f5'; g.strokeText(word, 0, 0);
  const gr = g.createLinearGradient(0, -60, 0, 60); gr.addColorStop(0, pal[0]); gr.addColorStop(1, pal[1]); g.fillStyle = gr; g.fillText(word, 0, 0); g.restore();
  for (let i = 0; i < 8; i++) { g.fillStyle = pal[1]; g.fillRect(TX.rr(80, 430), TX.rr(130, 150), 3, TX.rr(10, 40)); }
  return c;
}
function chainLink() {
  const c = TX.makeCanvas(64, 64), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.closePath(); g.stroke(); return c;
}
function skyTexture() {
  const c = TX.makeCanvas(1024, 512), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#2d66c2'); gr.addColorStop(0.7, '#78a8e0'); gr.addColorStop(1, '#c4d8ea');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 256); g.fillStyle = '#c9d3d8'; g.fillRect(0, 256, 1024, 256);
  for (let i = 0; i < 45; i++) { // soft cumulus
    const x = TX.rnd() * 1024, y = TX.rr(60, 220), r = TX.rr(20, 70);
    for (let k = 0; k < 6; k++) { const cx = x + TX.rr(-r, r) * 1.5, cy = y + TX.rr(-r, r) * 0.35, rad = r * TX.rr(0.5, 1); const cg = g.createRadialGradient(cx, cy, 0, cx, cy, rad); cg.addColorStop(0, 'rgba(255,255,255,0.75)'); cg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = cg; g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function setBoxUV(geo, w, h, d, tile = 12) { // world-scaled UVs for facade boxes
  const uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile); }
}
const place = (obj, s, u, y, rot = 0) => { obj.matrixAutoUpdate = false; obj.matrix.copy(pathMatrix(s, u, y, rot)); obj.updateMatrixWorld(true); return obj; };

export function buildOutdoor(scene) {
  const g = new THREE.Group(); g.name = 'outdoor'; scene.add(g);
  const wallMat = outMat(panelConcrete(), { k: 0.14 });
  wallMat.map.center.set(0.5, 0.5); wallMat.map.rotation = Math.PI / 2;
  const copeMat = outMat(TX.concrete({ base: [170, 166, 158], panels: false }), { k: 0.25 });
  const roadMat = outMat(asphalt(), { k: 0.25, rough: 0.95 });
  const walkMat = outMat(sidewalk(), { k: 0.25 });
  const plinthMat = outMat(TX.concrete({ base: [128, 124, 118], panels: false }), { k: 0.22 });
  // retaining walls + coping
  for (const side of [1, -1]) {
    const u = side > 0 ? XS.wallR : XS.wallL;
    sweepChunks(g, [[u, XS.bed], [u, T]], wallMat, A, B, { uv: [3.5, 3.5], shadow: true, chunk: 60 });
    sweepChunks(g, [[u, T], [u + side * 0.55, T], [u + side * 0.55, T + 0.3], [u - side * 0.15, T + 0.3], [u - side * 0.15, T]], copeMat, A, B, { uv: [2, 2], shadow: true, chunk: 60 });
  }
  // street level: sidewalk / road / sidewalk / building plinth, on both sides, beyond the cut too
  const s0 = A - 130, s1 = B + 130;
  for (const side of [1, -1]) {
    const u0 = side > 0 ? XS.wallR + 0.55 : XS.wallL - 0.55, o = x => u0 + side * x;
    const prof = (a, b, y0, y1 = y0) => side > 0 ? [[o(a), y0], [o(b), y1]] : [[o(b), y1], [o(a), y0]];
    sweepChunks(g, prof(0, 3.5, T + 0.15), walkMat, s0, s1, { uv: [3, 3], chunk: 60 });
    sweepChunks(g, [[o(3.5), T + 0.15], [o(3.5), T]], copeMat, s0, s1, { chunk: 60 });
    sweepChunks(g, prof(3.5, 14, T), roadMat, s0, s1, { uv: [5, 5], chunk: 60 });
    sweepChunks(g, [[o(14), T], [o(14), T + 0.15]], copeMat, s0, s1, { chunk: 60 });
    sweepChunks(g, prof(14, 17.5, T + 0.15), walkMat, s0, s1, { uv: [3, 3], chunk: 60 });
    sweepChunks(g, prof(17.5, 90, T + 0.15), plinthMat, s0, s1, { uv: [6, 6], chunk: 60 });
  }
  // avenue surface over the covered tunnel beyond each portal
  for (const [p, q] of [[s0, A], [B, s1]]) sweepChunks(g, [[XS.wallL - 0.55, T + 0.3], [XS.wallR + 0.55, T + 0.3]], roadMat, p, q, { uv: [5, 5], chunk: 60 });
  // portals (headwalls above the tunnel mouths)
  const pw = XS.wallR - XS.wallL + 1.1, ph = T + 0.3 - XS.ceil;
  for (const [s, dir] of [[A, -1], [B, 1]]) {
    const geo = new THREE.BoxGeometry(pw, ph, 1.4); setBoxUV(geo, pw, ph, 1.4, 3.5);
    const m = place(new THREE.Mesh(geo, wallMat), s + dir * 0.7, (XS.wallL + XS.wallR) / 2, XS.ceil + ph / 2); m.castShadow = m.receiveShadow = true; g.add(m);
    const lint = place(new THREE.Mesh(new THREE.BoxGeometry(pw, 0.5, 1.7), copeMat), s + dir * 0.7, (XS.wallL + XS.wallR) / 2, XS.ceil + 0.25); lint.castShadow = true; g.add(lint);
  }
  // chain-link fences + posts on the coping
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x8a8f92, metalness: 0.7, roughness: 0.5, alphaMap: TX.tex(chainLink(), { srgb: false }), alphaTest: 0.4, emissive: 0x404448 });
  const posts = [];
  for (const side of [1, -1]) {
    const u = (side > 0 ? XS.wallR : XS.wallL) + side * 0.2;
    sweepChunks(g, [[u, T + 0.3], [u, T + 2.3]], fenceMat, A, B, { uv: [0.18, 0.18], chunk: 60 });
    for (let s = A + 1; s < B; s += 3) posts.push({ s, u, y: T + 0.3 });
  }
  const postGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6); postGeo.translate(0, 1.0, 0);
  instanceAlong(g, postGeo, new THREE.MeshStandardMaterial({ color: 0x6a6f72, metalness: 0.8, roughness: 0.4, emissive: 0x303336 }), posts);
  // graffiti on the retaining walls
  const words = ['REZO', 'KAPE', 'MILO', 'SNAX', 'DUSK', 'VEXO', 'ORBZ'];
  [[A + 18, 1], [A + 55, -1], [A + 92, 1], [A + 130, -1], [A + 150, 1], [A + 74, -1]].forEach(([s, side], i) => {
    const mat = new THREE.MeshStandardMaterial({ map: TX.tex(graffiti(words[i])), transparent: true, alphaTest: 0.05, roughness: 0.8, emissive: 0xffffff, emissiveIntensity: 0.18 });
    mat.emissiveMap = mat.map; const geo = new THREE.PlaneGeometry(6, 2.25); geo.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.add(place(new THREE.Mesh(geo, mat), s, (side > 0 ? XS.wallR : XS.wallL) - side * 0.03, TX.rr(1.2, 2.2)));
  });
  // overbridges carrying 21 St and 20 St
  const girderMat = outMat(TX.grimePaint('#41624f', 256, 256, 1.2), { k: 0.18, rough: 0.6, metal: 0.3 });
  const span = XS.wallR - XS.wallL + 2.2, uc = (XS.wallL + XS.wallR) / 2;
  for (const s of CROSS) {
    const deck = new THREE.BoxGeometry(span, 0.6, 11); setBoxUV(deck, span, 0.6, 11, 5);
    const d = place(new THREE.Mesh(deck, [copeMat, copeMat, roadMat, girderMat, copeMat, copeMat]), s, uc, T + 0.0); d.castShadow = d.receiveShadow = true; g.add(d);
    for (const e of [-5.3, 5.3]) {
      const gi = place(new THREE.Mesh(new THREE.BoxGeometry(span, 1.3, 0.4), girderMat), s + e, uc, T - 0.9); gi.castShadow = true; g.add(gi);
      for (let k = -7; k <= 7; k++) { const st = place(new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.42), girderMat), s + e, uc + k * 1.15, T - 0.9); g.add(st); }
      const rail = place(new THREE.Mesh(new THREE.BoxGeometry(span, 1.1, 0.12), girderMat), s + e * 1.02, uc, T + 0.85); rail.castShadow = true; g.add(rail);
    }
    for (let k = 0; k <= 2; k++) { const ig = place(new THREE.Mesh(new THREE.BoxGeometry(span, 0.7, 0.3), girderMat), s + k * 2.2 - 2.2, uc, T - 0.6); ig.castShadow = true; g.add(ig); }
    // cross-street pavement on either side
    for (const side of [1, -1]) { const cw = new THREE.BoxGeometry(80, 0.05, 11); const m = place(new THREE.Mesh(cw, roadMat), s, side > 0 ? XS.wallR + 41 : XS.wallL - 41, T + 0.17); m.receiveShadow = true; g.add(m); }
  }
  // buildings (with rooftop water tanks), skipping the cross streets
  const fmats = ['brick', 'brown', 'beige', 'grey', 'brick'].map(k => outMat(facade(k), { k: 0.2, rough: 0.8 }));
  const roofMat = outMat(TX.concrete({ base: [70, 68, 66], panels: false }), { k: 0.15 });
  const corniceMat = outMat(TX.concrete({ base: [150, 140, 125], panels: false }), { k: 0.2 });
  const tankMat = outMat(TX.grimePaint('#6b5138', 128, 128, 1), { k: 0.18 });
  for (const side of [1, -1]) {
    let s = s0 + 5;
    while (s < s1 - 5) {
      const w = TX.rr(9, 22);
      if (CROSS.some(c => Math.abs(s + w / 2 - c) < w / 2 + 6)) { s += 4; continue; }
      const h = TX.rr(14, 58), d = TX.rr(18, 26), uCen = side > 0 ? XS.wallR + 18 + d / 2 : XS.wallL - 18 - d / 2, sc = s + w / 2;
      const geo = new THREE.BoxGeometry(d, h, w); setBoxUV(geo, d, h, w);
      const fm = fmats[(TX.rnd() * fmats.length) | 0];
      const m = place(new THREE.Mesh(geo, [fm, fm, roofMat, roofMat, fm, fm]), sc, uCen, T + 0.15 + h / 2); m.castShadow = m.receiveShadow = true; g.add(m);
      g.add(place(new THREE.Mesh(new THREE.BoxGeometry(d + 0.6, 0.6, w + 0.6), corniceMat), sc, uCen, T + 0.15 + h - 0.3));
      if (TX.rnd() < 0.55) { // NYC wooden water tank on steel legs
        const tg = new THREE.Group(); const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 3.2, 16), tankMat); tank.position.y = 3.6; tank.castShadow = true; tg.add(tank);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.55, 1.0, 16), roofMat); cone.position.y = 5.7; tg.add(cone);
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.0), roofMat); leg.position.set(x * 1.0, 1.0, z * 1.0); tg.add(leg); }
        g.add(place(tg, sc + TX.rr(-w / 4, w / 4), uCen + TX.rr(-d / 4, d / 4), T + 0.15 + h));
      }
      s += w + TX.rr(0, 1.5);
    }
  }
  // street trees along the cut edge: canopies show above the walls from the cab
  const leafC = TX.makeCanvas(128, 128), lg2 = leafC.getContext('2d'); lg2.fillStyle = '#3f6b2a'; lg2.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1600; i++) { lg2.fillStyle = ['#2f5a20', '#5d8a35', '#4a7a2c', '#23461a'][i % 4]; lg2.beginPath(); lg2.arc(TX.rnd() * 128, TX.rnd() * 128, TX.rr(2, 5), 0, 7); lg2.fill(); }
  const leafMat = outMat(leafC, { k: 0.3, rough: 0.9 }), barkMat = outMat(TX.grimePaint('#4a3a2c', 64, 64, 1), { k: 0.2 });
  const crown = mergeGeometries([new THREE.IcosahedronGeometry(2.6, 1).translate(0, 7.2, 0), new THREE.IcosahedronGeometry(2.0, 1).translate(1.3, 6.2, 0.8), new THREE.IcosahedronGeometry(1.9, 1).translate(-1.2, 6.4, -0.6)]);
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 6.0, 8).translate(0, 3.0, 0);
  const trees = [];
  for (let s = A - 60; s < B + 60; s += 11) for (const side of [1, -1]) if (!CROSS.some(c => Math.abs(s - c) < 8)) trees.push({ s: s + (side > 0 ? 0 : 5.5), u: side > 0 ? XS.wallR + 2.3 : XS.wallL - 2.3, y: T + 0.15, rot: TX.rnd() * 6, scale: new THREE.Vector3(1, TX.rr(0.85, 1.15), 1) });
  instanceAlong(g, crown, leafMat, trees, { shadow: true }); instanceAlong(g, trunk, barkMat, trees, { shadow: true });
  // street lamps
  const lampGeo = mergeGeometries([new THREE.CylinderGeometry(0.09, 0.13, 7.5, 8).translate(0, 3.75, 0), new THREE.BoxGeometry(1.8, 0.12, 0.12).translate(-0.85, 7.4, 0), new THREE.BoxGeometry(0.6, 0.18, 0.35).translate(-1.7, 7.3, 0)]);
  const lamps = []; for (let s = s0 + 10; s < s1; s += 26) for (const side of [1, -1]) lamps.push({ s, u: side > 0 ? XS.wallR + 1.2 : XS.wallL - 1.2, y: T + 0.15, rot: side > 0 ? Math.PI : 0 });
  instanceAlong(g, lampGeo, new THREE.MeshStandardMaterial({ color: 0x2f3a34, roughness: 0.5, metalness: 0.5, emissive: 0x1a1e1c }), lamps, { shadow: true });
  // traffic
  const cars = [], carCols = [0xf2c200, 0xf2c200, 0x1a1a1a, 0xe8e8e8, 0x8a8e92, 0x9a1b1b, 0x1f3f7a, 0xf2c200];
  const glass = new THREE.MeshStandardMaterial({ color: 0x1a2228, metalness: 0.8, roughness: 0.1, envMapIntensity: 2 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  carCols.forEach((col, i) => {
    const car = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color: col, metalness: 0.5, roughness: 0.35, envMapIntensity: 1.5, emissive: col, emissiveIntensity: 0.06 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(4.6, 0.75, 1.85, 3, 0.18), paint); body.position.y = 0.62; body.castShadow = true; car.add(body);
    const cab = new THREE.Mesh(new RoundedBoxGeometry(2.5, 0.6, 1.65, 3, 0.15), glass); cab.position.set(-0.2, 1.22, 0); cab.castShadow = true; car.add(cab);
    for (const [x, z] of [[-1.45, -0.85], [1.45, -0.85], [-1.45, 0.85], [1.45, 0.85]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14), tyre); w.rotation.x = Math.PI / 2; w.position.set(x, 0.34, z); car.add(w); }
    if (col === 0xf2c200) { const sign = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.15), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2c0, emissiveIntensity: 0.6 })); sign.position.set(-0.2, 1.6, 0); car.add(sign); }
    car.matrixAutoUpdate = false; g.add(car);
    const onBridge = i < 2;
    cars.push(onBridge ? { car, kind: 'bridge', s: CROSS[0] + (i % 2 ? 2.6 : -2.6), u: TX.rr(-60, 50), dir: i % 2 ? 1 : -1, v: TX.rr(8, 12) }
      : { car, kind: 'avenue', side: i % 2 ? 1 : -1, s: TX.rr(s0, s1), v: TX.rr(7, 13) });
  });
  // sky dome + sun
  const sky = new THREE.Mesh(new THREE.SphereGeometry(640, 32, 16), new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  const mid = pathAt((A + B) / 2, {});
  const sun = new THREE.DirectionalLight(0xfff0dc, 0);
  sun.target.position.set(mid.x, 0, mid.z); sun.position.set(mid.x + 22, 140, mid.z - 30);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -240, right: 240, top: 240, bottom: -240, near: 10, far: 320 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; scene.add(sun, sun.target);
  const tmp = new THREE.Matrix4();
  return {
    sky, sun,
    update(dt, camPos, near) {
      sky.position.copy(camPos);
      sun.shadow.autoUpdate = near;
      if (!near) return;
      for (const c of cars) {
        if (c.kind === 'bridge') { c.u += c.dir * c.v * dt; if (c.u > 60) c.u = -60; if (c.u < -60) c.u = 60; c.car.matrix.copy(pathMatrix(c.s, c.u, T + 0.3, c.dir > 0 ? 0 : Math.PI, tmp)); }
        else { c.s += c.side * c.v * dt; if (c.s > s1) c.s = s0; if (c.s < s0) c.s = s1; const u = c.side > 0 ? XS.wallR + 0.55 + 6.2 : XS.wallL - 0.55 - 6.2; c.car.matrix.copy(pathMatrix(c.s, u, T, c.side > 0 ? -Math.PI / 2 : Math.PI / 2, tmp)); }
        c.car.matrixWorldNeedsUpdate = true;
      }
    },
  };
}
// 0 = fully underground, 1 = open air (ramps across the portals)
export function outdoorness(s) { const d = Math.min(s - A, B - s); return THREE.MathUtils.smoothstep(d, -18, 14); }
