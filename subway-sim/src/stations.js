// Five individually styled stations. Each is an original simplified layout inspired by public
// photographs: column colour, tile frieze, mosaic tablet, platform width, ceiling height, floor,
// furniture, lighting level and signage differ per station.
import * as THREE from 'three';
import { STATIONS, PLATFORM_LEN as L } from './route.js';
import { XS, iBeamGeo } from './world.js';
import * as TX from './textures.js';

export const STYLE = {
  '34': { col: '#c99a32', W: 6.2, ceil: 4.7, tile: '#ecebe4', band: '#b8893a', band2: '#3f6d4e', plaque: { text: '34TH STREET', bg: '#8f6a2c', fg: '#f3ead2', border: '#2f5a3a', border2: '#d8c08a' },
    floor: [128, 126, 120], fsize: 96, benches: 'wood', hang: true, lights: 2, lux: 1.0, colSign: ['34 St', 'Penn Station'], ceilCol: [150, 148, 140], art: null },
  '28': { col: '#1f5fa6', W: 4.3, ceil: 4.35, tile: '#efede6', band: '#5b7d4f', band2: '#8a5a3a', plaque: { text: '28TH STREET', bg: '#6d6a5a', fg: '#f5efe0', border: '#2e5d3a', border2: '#a98a5a' },
    floor: [118, 112, 104], fsize: 48, benches: 'steel', hang: false, lights: 1, lux: 0.85, colSign: ['28', 'Street'], ceilCol: [120, 118, 112], art: 'hats' },
  '23': { col: '#8d2b22', W: 4.0, ceil: 4.15, tile: '#e9e7df', band: '#7b4a2e', band2: '#5a3220', plaque: { text: '23RD STREET', bg: '#6b3a24', fg: '#efe3c8', border: '#3a2618', border2: '#b0884a' },
    floor: [96, 92, 88], fsize: 64, benches: null, hang: false, lights: 1, lux: 0.7, colSign: ['23', 'Street'], ceilCol: [70, 66, 62], art: null },
  '18': { col: '#e0d8bf', W: 3.0, ceil: 3.85, tile: '#e7e0cc', band: '#6e4a2c', band2: '#c9a86a', plaque: { text: '18TH STREET', bg: '#4b3527', fg: '#ecdfc2', border: '#2a1d14', border2: '#c49a5a' },
    floor: [112, 100, 86], fsize: 56, benches: null, hang: false, lights: 1, lux: 0.75, colSign: ['18', 'Street'], ceilCol: [96, 90, 80], art: null },
  '14': { col: '#1b2d57', W: 6.6, ceil: 4.55, tile: '#e6e3da', band: '#9a4e2c', band2: '#24395f', plaque: { text: '14TH STREET', bg: '#8b4a2b', fg: '#f2e6cc', border: '#1f3355', border2: '#d2b07a' },
    floor: [84, 82, 80], fsize: 80, benches: 'wood', hang: true, lights: 2, lux: 0.8, colSign: ['14', 'Street'], ceilCol: [52, 50, 48], art: null },
};

function uvPlane(w, h, tu, tv) {
  const g = new THREE.PlaneGeometry(w, h); const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tu, uv.getY(i) * h / tv);
  return g;
}
const mesh = (g, m, x, y, z, ry = 0, rx = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, 0); o.receiveShadow = true; return o; };
const FACE_TRACK = -Math.PI / 2; // plane faces -x (towards track) in side-local coords

function hatArt() { // original mosaic-style figure art for 28 St
  const c = TX.makeCanvas(256, 384), g = c.getContext('2d');
  g.fillStyle = '#eeebe2'; g.fillRect(0, 0, 256, 384);
  const T = (x, y, w, h, col) => { g.fillStyle = col; for (let i = x; i < x + w; i += 6) for (let j = y; j < y + h; j += 6) { g.globalAlpha = TX.rr(0.8, 1); g.fillRect(i, j, 5, 5); } g.globalAlpha = 1; };
  T(100, 120, 56, 130, '#3f6fb5'); T(108, 250, 18, 110, '#1e3f7a'); T(132, 250, 18, 110, '#1e3f7a');
  T(112, 80, 32, 36, '#e0a070'); T(96, 60, 64, 14, '#c0392b'); T(110, 30, 36, 30, '#c0392b');
  T(60, 120, 40, 14, '#e0a070'); T(156, 120, 40, 14, '#e0a070');
  [['#f1c40f', 30, 40], ['#e67e22', 190, 20], ['#9b59b6', 200, 90], ['#27ae60', 20, 100]].forEach(([col, x, y]) => { T(x, y + 14, 44, 10, col); T(x + 10, y, 24, 16, col); });
  T(80, 300, 100, 8, '#c0392b');
  return c;
}

export function buildStations(scene) {
  const out = [];
  const shared = {
    tube: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xf4f6ff, emissiveIntensity: 3.2 }),
    housing: new THREE.MeshStandardMaterial({ color: 0xcfd0cc, roughness: 0.5, metalness: 0.5 }),
    edge: new THREE.MeshStandardMaterial({ map: TX.tex(TX.platformEdge(), {}), roughness: 0.7 }),
    face: new THREE.MeshStandardMaterial({ map: TX.tex(TX.concrete({ base: [60, 58, 54], dirt: 2 }), {}), roughness: 0.95 }),
    black: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4, metalness: 0.3 }),
    wood: new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#7a5230', 128, 128, 0.4), {}), roughness: 0.55 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.9 }),
    day: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xdfe8ff, emissiveIntensity: 2.5 }),
    step: new THREE.MeshStandardMaterial({ map: TX.tex(TX.concrete({ base: [110, 106, 100], panels: false }), {}), roughness: 0.9 }),
    can: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6, metalness: 0.5 }),
    exit: new THREE.MeshStandardMaterial({ map: TX.tex(TX.blackSign(['Exit', 'Seventh Av'], { bullet: null, w: 256, h: 96 })), emissive: 0xffffff, emissiveIntensity: 0.25, emissiveMap: null }),
  };
  shared.exit.emissiveMap = shared.exit.map;
  const tubeGeo = new THREE.BoxGeometry(0.07, 0.05, 1.2), housingGeo = new THREE.BoxGeometry(0.3, 0.08, 1.3);
  const posterMats = [0, 1, 2, 3, 4, 5].map(i => new THREE.MeshStandardMaterial({ map: TX.tex(TX.adPoster(i)), roughness: 0.35 }));

  for (const st of STATIONS) {
    const S = STYLE[st.id];
    const root = new THREE.Group(); root.name = 'station-' + st.id; root.position.set(0, 0, -st.center); scene.add(root);
    const tileMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.tileWall({ base: S.tile })), roughnessMap: TX.tex(TX.tileRoughness(), { srgb: false }), roughness: 1, metalness: 0.0 });
    const bandMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.tileWall({ base: S.band, grout: '#6b6256', dirt: 0.3 })), roughness: 0.35 });
    const band2Mat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.tileWall({ base: S.band2, grout: '#5b5246', dirt: 0.3 })), roughness: 0.35 });
    const floorMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.floorTiles({ base: S.floor, size: S.fsize })), roughness: 0.8 });
    const colMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint(S.col, 256, 256, 1.2)), roughness: 0.55, metalness: 0.2 });
    const ceilMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.concrete({ base: S.ceilCol, dirt: 1.5 })), roughness: 0.95, side: THREE.DoubleSide });
    const plaqueMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.mosaicSign(S.plaque.text, S.plaque)), roughness: 0.4 });
    const colSignMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.blackSign(S.colSign, { w: 256, h: 160, bullet: null })), roughness: 0.4 });
    const hangMat = new THREE.MeshStandardMaterial({ map: TX.tex(TX.blackSign([st.name], { w: 1024, h: 128 })), roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.15 });
    hangMat.emissiveMap = hangMat.map;
    const artMat = S.art ? new THREE.MeshStandardMaterial({ map: TX.tex(hatArt()), roughness: 0.4 }) : null;
    const H = S.ceil, PT = 1.12, W = S.W;
    const colGeo = iBeamGeo(H - PT, 0.3, 0.34, 0.035);
    const colGeoFull = iBeamGeo(H - XS.bed, 0.28, 0.3, 0.03);

    // --- one platform side (built in side-local coords: x away from track edge) ---
    const buildSide = (isMain) => {
      const g = new THREE.Group();
      // slab
      g.add(mesh(uvPlane(W, L, 1.4, 1.4), floorMat, W / 2, PT, 0, 0, -Math.PI / 2));
      g.add(mesh(uvPlane(0.6, L, 0.6, 1.2), shared.edge, 0.3, PT + 0.002, 0, 0, -Math.PI / 2));
      g.children.at(-1).position.x = 0.3;
      g.add(mesh(uvPlane(L, PT - XS.bed, 3, 3), shared.face, 0, (PT + XS.bed) / 2, 0, FACE_TRACK));
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, L), shared.black); lip.position.set(0.02, PT - 0.03, 0); g.add(lip);
      // back wall with stair openings
      const stairs = [-L * 0.27, L * 0.22], gapW = 3.2;
      let z0 = -L / 2; const segs = [];
      for (const sz of [...stairs, L / 2 + gapW / 2]) { segs.push([z0, sz - gapW / 2]); z0 = sz + gapW / 2; }
      for (const [a, b] of segs) {
        const len = b - a, zc = (a + b) / 2;
        g.add(mesh(uvPlane(len, H - PT, 1.22, 1.22), tileMat, W, (H + PT) / 2, zc, FACE_TRACK));
        g.add(mesh(uvPlane(len, 0.36, 1.22, 0.6), bandMat, W - 0.01, PT + 2.55, zc, FACE_TRACK));
        g.add(mesh(uvPlane(len, 0.1, 1.22, 0.3), band2Mat, W - 0.012, PT + 2.79, zc, FACE_TRACK));
        g.add(mesh(uvPlane(len, 0.12, 1.22, 0.3), band2Mat, W - 0.012, PT + 0.18, zc, FACE_TRACK));
        for (let z = a + 4; z < b - 3; z += 11) {
          const pl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 2.5), [plaqueMat, plaqueMat, shared.face, shared.face, shared.face, shared.face]);
          pl.material = [shared.face, plaqueMat, shared.face, shared.face, shared.face, shared.face];
          pl.position.set(W - 0.03, PT + 1.85, z); g.add(pl);
          if (z + 5.5 < b - 2) {
            const art = S.art && ((z / 11) | 0) % 2 === 0;
            const frame = new THREE.Mesh(new THREE.BoxGeometry(0.04, art ? 1.9 : 1.25, art ? 1.25 : 0.86), shared.steel); frame.position.set(W - 0.025, PT + (art ? 1.4 : 1.5), z + 5.5); g.add(frame);
            g.add(mesh(new THREE.PlaneGeometry(art ? 1.18 : 0.8, art ? 1.8 : 1.18), art ? artMat : posterMats[(z * 7 + st.center | 0) % 6], W - 0.05, PT + (art ? 1.4 : 1.5), z + 5.5, FACE_TRACK));
          }
        }
      }
      // stair alcoves (passenger entrances) climbing away from the platform
      for (const sz of stairs) {
        const sg = new THREE.Group(); sg.position.set(W, 0, sz); g.add(sg);
        const steps = 22, rise = 0.17, run = 0.28;
        for (let i = 0; i < steps; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(run, rise * (i + 1), gapW - 0.4), shared.step); b.position.set(0.6 + i * run + run / 2, PT + rise * (i + 1) / 2, 0); b.receiveShadow = true; sg.add(b); }
        const len = 0.6 + steps * run + 1.2;
        for (const sd of [-1, 1]) {
          const sw = mesh(uvPlane(len, H + steps * rise - PT, 1.22, 1.22), tileMat, len / 2, (H + steps * rise + PT) / 2, sd * gapW / 2, sd > 0 ? Math.PI : 0); sg.add(sw);
          const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, Math.hypot(steps * run, steps * rise)), shared.steel);
          rail.rotation.z = Math.PI / 2 - Math.atan2(steps * rise, steps * run); rail.position.set(0.6 + steps * run / 2, PT + 0.9 + steps * rise / 2, sd * (gapW / 2 - 0.12)); sg.add(rail);
        }
        const top = mesh(new THREE.PlaneGeometry(gapW, 3), shared.day, len - 0.4, PT + steps * rise + 1.5, 0, FACE_TRACK); sg.add(top);
        const sc = new THREE.Mesh(new THREE.PlaneGeometry(len + 1, gapW), ceilMat); sc.rotation.set(Math.PI / 2, 0, -Math.atan2(steps * rise, steps * run) * 0.6); sc.position.set(len / 2, H + steps * rise * 0.5, 0); sg.add(sc);
        const ex = mesh(new THREE.PlaneGeometry(1.4, 0.52), shared.exit, -0.02, H - 0.45, 0, FACE_TRACK); sg.add(ex);
        if (isMain) out.stairsTmp.push(new THREE.Vector3(1.58 + W + 0.2, PT, -st.center - sz));
      }
      // platform columns near the edge, with name signs
      let ci = 0;
      for (let z = -L / 2 + 3; z < L / 2 - 2; z += 4.6, ci++) {
        if (stairs.some(sz => Math.abs(z - sz) < 1)) continue;
        const c = new THREE.Mesh(colGeo, colMat); c.position.set(0.95, PT, z); c.castShadow = true; c.receiveShadow = true; g.add(c);
        if (S.W > 5 && ci % 2) { const c2 = c.clone(); c2.position.x = W - 1.6; g.add(c2); }
        if (ci % 3 === 1) { const sn = mesh(new THREE.PlaneGeometry(0.34, 0.22), colSignMat, 0.78, PT + 1.95, z, FACE_TRACK); g.add(sn); const sn2 = sn.clone(); sn2.position.x = 1.12; sn2.rotation.y = -FACE_TRACK; g.add(sn2); }
        // furniture between columns
        if (ci % 5 === 2 && S.benches) {
          const bench = new THREE.Group();
          if (S.benches === 'wood') { for (let k = 0; k < 4; k++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 2.4), shared.wood); sl.position.set(-0.17 + k * 0.11, 0.45, 0); bench.add(sl); } const back = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.4, 2.4), shared.wood); back.position.set(0.24, 0.72, 0); bench.add(back); }
          else { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 1.8), shared.steel); sl.position.set(0, 0.45, 0); bench.add(sl); }
          for (const lz of [-0.9, 0.9]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.06), shared.black); leg.position.set(0, 0.225, lz); bench.add(leg); }
          bench.position.set(Math.min(W - 0.6, 2.4), PT, z + 2.3); bench.traverse(o => { o.castShadow = o.receiveShadow = true; }); g.add(bench);
        }
        if (ci % 6 === 4) { const can = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.25, 0.85, 14), shared.can); can.position.set(W - 0.4, PT + 0.425, z + 2); can.castShadow = true; g.add(can); }
      }
      // fluorescent fixtures
      const rows = S.lights === 2 ? [1.0, W - 1.4] : [Math.min(1.3, W / 2)];
      for (const x of rows) for (let z = -L / 2 + 2; z < L / 2 - 1; z += 2.6) {
        const h = new THREE.Mesh(housingGeo, shared.housing); h.position.set(x, H - 0.05, z); g.add(h);
        for (const dx of [-0.06, 0.06]) { const t = new THREE.Mesh(tubeGeo, shared.tube); t.position.set(x + dx, H - 0.1, z); g.add(t); }
      }
      if (S.hang) for (let z = -L / 2 + 20; z < L / 2 - 10; z += 34) {
        const hs = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 3.2), [shared.black, shared.black, shared.black, shared.black, hangMat, hangMat]);
        hs.material = [hangMat, hangMat, shared.black, shared.black, shared.black, shared.black];
        hs.position.set(1.6, H - 0.75, z); g.add(hs);
        for (const dz of [-1.4, 1.4]) { const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.55), shared.black); rod.position.set(1.6, H - 0.28, z + dz); g.add(rod); }
      }
      return g;
    };
    out.stairsTmp = [];
    const right = buildSide(true); right.position.x = XS.platformEdge; root.add(right);
    const left = buildSide(false); left.position.x = XS.localNB - XS.platformEdge; left.rotation.y = Math.PI; root.add(left);
    // ceiling over the whole station box
    const uL = XS.localNB - XS.platformEdge - W, uR = XS.platformEdge + W;
    root.add(mesh(uvPlane(uR - uL, L, 3, 3), ceilMat, (uL + uR) / 2, H, 0, 0, Math.PI / 2));
    // centre column rows (station colour) between tracks
    for (let z = -L / 2 + 1.5; z < L / 2; z += 4.6) for (const u of [XS.colLocal, XS.colMid, XS.colNB]) {
      const c = new THREE.Mesh(colGeoFull, colMat); c.position.set(u, XS.bed, z); c.castShadow = true; c.receiveShadow = true; root.add(c);
    }
    // end bulkheads joining tunnel to station box
    for (const sgn of [-1, 1]) {
      const z = sgn * L / 2, ry = sgn > 0 ? Math.PI : 0;
      const sideW = uR - XS.wallR;
      root.add(mesh(uvPlane(sideW, H - XS.bed, 3, 3), shared.face, XS.wallR + sideW / 2, (H + XS.bed) / 2, z, ry));
      const lw = XS.wallL - uL; if (lw > 0) root.add(mesh(uvPlane(lw, H - XS.bed, 3, 3), shared.face, uL + lw / 2, (H + XS.bed) / 2, z, ry));
      if (H > XS.ceil) root.add(mesh(uvPlane(XS.wallR - XS.wallL, H - XS.ceil, 3, 3), shared.face, (XS.wallR + XS.wallL) / 2, (H + XS.ceil) / 2, z, ry));
      if (H < XS.ceil) root.add(mesh(uvPlane(XS.wallR - XS.wallL, XS.ceil - H, 3, 3), shared.face, (XS.wallR + XS.wallL) / 2, (H + XS.ceil) / 2, z, ry + Math.PI));
      // platform-end gate
      const gate = new THREE.Mesh(new THREE.BoxGeometry(W, 1.0, 0.04), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, wireframe: true }));
      gate.position.set(XS.platformEdge + W / 2, PT + 0.5, z - sgn * 0.3); root.add(gate);
    }
    // stop-position marker: "10" car marker sign at the stop point (train front)
    const mk = TX.makeCanvas(128, 128), mg = mk.getContext('2d'); mg.fillStyle = '#fff'; mg.fillRect(0, 0, 128, 128); mg.fillStyle = '#000'; mg.font = 'bold 76px Helvetica'; mg.textAlign = 'center'; mg.fillText('10', 64, 92);
    const marker = mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshStandardMaterial({ map: TX.tex(mk), emissive: 0xffffff, emissiveIntensity: 0.3 }), XS.platformEdge + 0.82, PT + 2.3, -(st.stop - st.center) - 0.6, FACE_TRACK);
    marker.material.emissiveMap = marker.material.map; root.add(marker);
    root.traverse(o => { if (o.isMesh) { o.matrixAutoUpdate = true; } });
    // light anchor positions (world) for the dynamic light pool
    const lights = []; for (let z = -L / 2 + 12; z < L / 2; z += L / 6) lights.push(new THREE.Vector3(XS.platformEdge + W * 0.55, H - 0.25, -st.center + z));
    out.push({ st, S, root, lights, stairs: out.stairsTmp.slice() });
  }
  delete out.stairsTmp;
  return out;
}
