// Scenery: buildings extruded from OSM footprints (pitched roofs on houses), trees from OSM woods / tree rows /
// single trees plus lineside vegetation, hedges. Instanced and chunked so off-screen parts are culled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, LENGTH, STATIONS, pathAt, nearestTrack, approxDist, stationAt } from './route.js';
import { groundAt, CROSSINGS, landuseAt } from './terrain.js';
import { makeCanvas, tex, rnd, rr } from './textures.js';

// ---------------------------------------------------------------- buildings
function facadeTex(kind) {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  const base = { brick: '#8a4f3a', render: '#e3dccb', pebble: '#cfc6b2', comm: '#b9b4aa', yellow: '#b8a070' }[kind];
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  if (kind === 'brick' || kind === 'yellow') { for (let y = 0; y < 256; y += 6) for (let x = -12; x < 256; x += 14) { const k = rr(0.82, 1.12); g.fillStyle = `rgba(${kind === 'brick' ? '140,80,58' : '190,165,115'},${0.5 * k})`; g.fillRect(x + ((y / 6) % 2) * 7, y, 13, 5); } }
  else for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${rr(0, 0.06)})`; g.fillRect(rnd() * 256, rnd() * 256, 2, 2); }
  // one storey (2.8 m) per 128 px, window bay every 128 px (≈3 m)
  for (let y = 0; y < 256; y += 128) for (let x = 0; x < 256; x += 128) {
    const wx = x + 34, wy = y + 34, ww = 60, wh = 58;
    g.fillStyle = kind === 'comm' ? '#3a4650' : '#f4f2ec'; g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
    const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, '#5f6f7c'); gr.addColorStop(1, '#27313a'); g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = kind === 'comm' ? '#3a4650' : '#f4f2ec'; g.fillRect(wx + ww / 2 - 2, wy, 4, wh); g.fillRect(wx, wy + 18, ww, 3);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(wx + 3, wy + 3, ww / 2 - 6, 10);
    if (kind !== 'comm') { g.fillStyle = 'rgba(230,225,210,0.6)'; g.fillRect(wx + 2, wy + 2, 8, wh - 4); g.fillRect(wx + ww - 10, wy + 2, 8, wh - 4); } // curtains
  }
  return tex(c);
}
function roofTex(kind) {
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  g.fillStyle = kind === 'slate' ? '#4a4d52' : kind === 'flat' ? '#55524d' : '#7a4434'; g.fillRect(0, 0, 128, 128);
  if (kind !== 'flat') for (let y = 0; y < 128; y += 8) { g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, y, 128, 1.5); for (let x = (y / 8 % 2) * 6; x < 128; x += 12) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rr(0.02, 0.12)})`; g.fillRect(x, y + 1.5, 11, 6.5); } }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(60,70,40,${rr(0.04, 0.15)})`; g.beginPath(); g.arc(rnd() * 128, rnd() * 128, rr(2, 9), 0, 7); g.fill(); } // moss
  return tex(c);
}
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'residential', 'yes', 'bungalow', 'garage', 'shed']);
function obb(pts) { // minimum-area rectangle via rotating calipers over hull edges
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], a = Math.atan2(bz - az, bx - ax), c = Math.cos(a), s = Math.sin(a);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of pts) { const u = x * c + z * s, v = -x * s + z * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v); }
    const A = (x1 - x0) * (z1 - z0); if (!best || A < best.A) best = { A, a, c, s, x0, x1, z0, z1 };
  }
  return best;
}
export function buildBuildings(scene) {
  const group = new THREE.Group(); scene.add(group);
  const kinds = ['brick', 'render', 'pebble', 'comm', 'yellow'], fm = {}, rm = {};
  for (const k of kinds) fm[k] = new THREE.MeshStandardMaterial({ map: facadeTex(k), roughness: 0.85 });
  for (const k of ['tile', 'slate', 'flat']) rm[k] = new THREE.MeshStandardMaterial({ map: roofTex(k), roughness: 0.85, side: THREE.DoubleSide });
  const TILE = 450, tiles = new Map();
  const bucket = (x, z, key) => { const k = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}|${key}`; if (!tiles.has(k)) tiles.set(k, { pos: [], uv: [], idx: [], key }); return tiles.get(k); };
  const push = (B, quads) => { for (const q of quads) { const b = B.pos.length / 3; for (const v of q.v) B.pos.push(...v); B.uv.push(...q.uv); B.idx.push(...(q.v.length === 4 ? [b, b + 1, b + 2, b, b + 2, b + 3] : [b, b + 1, b + 2])); } };
  let n = 0;
  for (const bl of R.buildings) {
    let pts = bl.p.map(([x, y]) => [x, -y]); if (pts.length < 3) continue;
    // avoid footprints on the railway formation (bad data / station canopies)
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const tr = nearestTrack(cx, cz, 6); if (tr) continue;
    let area = 0; for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; area += x1 * z2 - x2 * z1; }
    if (area > 0) pts.reverse(); area = Math.abs(area / 2); if (area < 6) continue;
    const isHouse = HOUSE.has(bl.t) && area < 260, small = bl.t === 'garage' || bl.t === 'shed' || area < 22;
    const lv = bl.lv || (small ? 1 : isHouse ? 2 : area > 1500 ? 3 : 2);
    const wallH = bl.h ? Math.max(3, bl.h - (isHouse ? 2.5 : 0)) : (small ? 2.6 : lv * 2.75 + 0.3);
    let base = Infinity; for (const [x, z] of pts) base = Math.min(base, groundAt(x, z));
    if (!isFinite(base)) continue;
    const h1 = (n * 7919) % 100 / 100; n++;
    const fk = bl.t === 'retail' || bl.t === 'commercial' || bl.t === 'industrial' || bl.t === 'school' || area > 600 ? 'comm' : h1 < 0.42 ? 'brick' : h1 < 0.72 ? 'render' : h1 < 0.88 ? 'pebble' : 'yellow';
    const top = base + wallH;
    const W = bucket(cx, cz, 'w:' + fk), quads = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length], L = Math.hypot(x2 - x1, z2 - z1);
      quads.push({ v: [[x1, base - 0.5, z1], [x2, base - 0.5, z2], [x2, top, z2], [x1, top, z1]], uv: [0, -0.18, L / 6, -0.18, L / 6, wallH / 5.6, 0, wallH / 5.6] });
    }
    push(W, quads);
    // roof
    if (isHouse && !small) {
      const o = obb(pts), rise = Math.min(3.2, (Math.min(o.x1 - o.x0, o.z1 - o.z0)) * 0.42), ov = 0.35;
      const ridgeAlongX = (o.x1 - o.x0) >= (o.z1 - o.z0);
      const toW = (u, v) => [u * o.c - v * o.s, u * o.s + v * o.c];
      const x0 = o.x0 - ov, x1 = o.x1 + ov, z0 = o.z0 - ov, z1 = o.z1 + ov, zm = (z0 + z1) / 2, xm = (x0 + x1) / 2, y0 = top - 0.1, y1 = top + rise;
      const RB = bucket(cx, cz, 'r:' + (h1 < 0.7 ? 'tile' : 'slate')), rq = [], hip = h1 > 0.5;
      const V = (u, v, y) => { const [x, z] = toW(u, v); return [x, y, z]; };
      if (ridgeAlongX) {
        const hx = hip ? Math.min((x1 - x0) * 0.3, (z1 - z0) / 2) : 0;
        rq.push({ v: [V(x0, z0, y0), V(x1, z0, y0), V(x1 - hx, zm, y1), V(x0 + hx, zm, y1)], uv: [0, 0, (x1 - x0) / 4, 0, (x1 - x0) / 4, 1, 0, 1] });
        rq.push({ v: [V(x1, z1, y0), V(x0, z1, y0), V(x0 + hx, zm, y1), V(x1 - hx, zm, y1)], uv: [0, 0, (x1 - x0) / 4, 0, (x1 - x0) / 4, 1, 0, 1] });
        rq.push({ v: [V(x0, z1, y0), V(x0, z0, y0), V(x0 + hx, zm, y1)], uv: [0, 0, 1, 0, 0.5, 1] });
        rq.push({ v: [V(x1, z0, y0), V(x1, z1, y0), V(x1 - hx, zm, y1)], uv: [0, 0, 1, 0, 0.5, 1] });
        if (!hip) for (const xx of [o.x0, o.x1]) push(W, [{ v: [V(xx, o.z0, top), V(xx, o.z1, top), V(xx, (o.z0 + o.z1) / 2, top + rise - 0.1)], uv: [0, 0, (o.z1 - o.z0) / 6, 0, (o.z1 - o.z0) / 12, rise / 5.6] }]);
      } else {
        const hz = hip ? Math.min((z1 - z0) * 0.3, (x1 - x0) / 2) : 0;
        rq.push({ v: [V(x1, z0, y0), V(x1, z1, y0), V(xm, z1 - hz, y1), V(xm, z0 + hz, y1)], uv: [0, 0, (z1 - z0) / 4, 0, (z1 - z0) / 4, 1, 0, 1] });
        rq.push({ v: [V(x0, z1, y0), V(x0, z0, y0), V(xm, z0 + hz, y1), V(xm, z1 - hz, y1)], uv: [0, 0, (z1 - z0) / 4, 0, (z1 - z0) / 4, 1, 0, 1] });
        rq.push({ v: [V(x0, z0, y0), V(x1, z0, y0), V(xm, z0 + hz, y1)], uv: [0, 0, 1, 0, 0.5, 1] });
        rq.push({ v: [V(x1, z1, y0), V(x0, z1, y0), V(xm, z1 - hz, y1)], uv: [0, 0, 1, 0, 0.5, 1] });
        if (!hip) for (const zz of [o.z0, o.z1]) push(W, [{ v: [V(o.x1, zz, top), V(o.x0, zz, top), V((o.x0 + o.x1) / 2, zz, top + rise - 0.1)], uv: [0, 0, (o.x1 - o.x0) / 6, 0, (o.x1 - o.x0) / 12, rise / 5.6] }]);
      }
      push(RB, rq);
      // chimney
      if (h1 > 0.3) { const [chx, chz] = toW(ridgeAlongX ? x0 + (x1 - x0) * 0.2 : xm, ridgeAlongX ? zm : z0 + (z1 - z0) * 0.2); const s = 0.35, cy0 = y1 - 0.8, cy1 = y1 + 0.9; push(W, [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([a, b]) => ({ v: [[chx + (a - b) * s, cy0, chz + (b + a) * s], [chx + (a + b) * s, cy0, chz + (b - a) * s], [chx + (a + b) * s, cy1, chz + (b - a) * s], [chx + (a - b) * s, cy1, chz + (b + a) * s]], uv: [0, 0, 0.1, 0, 0.1, 0.3, 0, 0.3] }))); }
    } else {
      // flat roof (triangulated footprint)
      const RB = bucket(cx, cz, 'r:flat'), shp = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const tris = THREE.ShapeUtils.triangulateShape(shp, []);
      for (const t of tris) push(RB, [{ v: t.map(i => [pts[i][0], top + 0.02, pts[i][1]]).reverse(), uv: t.flatMap(i => [pts[i][0] / 8, pts[i][1] / 8]) }]);
      // parapet edge
      for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; push(W, [{ v: [[x1, top, z1], [x2, top, z2], [x2, top + 0.5, z2], [x1, top + 0.5, z1]], uv: [0, 0, 0.1, 0, 0.1, 0.05, 0, 0.05] }]); }
    }
  }
  for (const B of tiles.values()) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); g.setIndex(B.idx); g.computeVertexNormals();
    const [t, k] = B.key.split(':'); const mesh = new THREE.Mesh(g, t === 'w' ? fm[k] : rm[k]); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  }
  return group;
}

// ---------------------------------------------------------------- trees
function treeGeos(lod) {
  const col = (g, c, jit = 0.1) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); const cc = new THREE.Color(c); for (let i = 0; i < n; i++) { const y = g.attributes.position.getY(i), k = 0.72 + 0.28 * Math.min(1, Math.max(0, y / 12)) + (Math.random() - 0.5) * jit; a.set([cc.r * k, cc.g * k, cc.b * k], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const det = lod ? 0 : 1;
  const blob = (r, x, y, z, c) => { const g = new THREE.IcosahedronGeometry(r, det); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i); const n = 1 + (Math.sin(v.x * 3.1 + v.y * 1.7) * 0.5 + Math.sin(v.z * 2.3 - v.y * 2.9) * 0.5) * 0.2; p.setXYZ(i, v.x * n + x, v.y * n * 0.82 + y, v.z * n + z); } g.deleteAttribute('uv'); if (g.index) return col(g.toNonIndexed(), c, 0.22); return col(g, c, 0.22); };
  const trunk = (h, r, c = 0x4f4436) => { const g = new THREE.CylinderGeometry(r * 0.6, r, h, lod ? 4 : 6, 1, true).translate(0, h / 2, 0); g.deleteAttribute('uv'); return col(g.index ? g.toNonIndexed() : g, c, 0.05); };
  const B = (arr) => mergeGeometries(lod ? [arr[0], arr[1]] : arr);
  return {
    decid: B([trunk(5.5, 0.22), blob(3.3, 0, 7.6, 0, 0x4e6330), blob(2.5, 1.9, 6.6, 0.8, 0x56693a), blob(2.4, -1.7, 6.8, -0.9, 0x465a2b), blob(2.2, 0.3, 9.6, -0.4, 0x5b7040)]),
    oak: B([trunk(4.5, 0.3, 0x4a3f33), blob(4.2, 0, 7.6, 0, 0x435429), blob(3.0, 2.8, 6.4, 1.2, 0x4d5e2f), blob(3.0, -2.6, 6.8, -1.4, 0x3f4f26), blob(2.6, 0.8, 10, 0.6, 0x546838)]),
    pine: B([trunk(11, 0.2, 0x7a5a40), blob(2.6, 0, 12.6, 0, 0x34472a), blob(2.0, 1.6, 11.7, 0.6, 0x30422a), blob(1.8, -1.3, 12.0, -0.7, 0x3a4d2f)]),
    birch: B([trunk(7.5, 0.12, 0xd8d3c8), blob(1.9, 0, 7.6, 0, 0x71883f), blob(1.5, 0.6, 9.2, 0.3, 0x7b924a), blob(1.4, -0.5, 6.0, -0.2, 0x687e3a)]),
    shrub: B([blob(1.5, 0, 1.0, 0, 0x4f6331), blob(1.2, 1.1, 0.8, 0.3, 0x5a6d3a), blob(1.0, -0.9, 0.7, -0.2, 0x4a5c2e)]),
  };
}
export function buildTrees(scene) {
  const group = new THREE.Group(); scene.add(group);
  const G = treeGeos(false), GF = treeGeos(true), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const items = { decid: [], oak: [], pine: [], birch: [], shrub: [] };
  let seed = 9; const rn = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const isFree = (x, z) => { const c = landuseAt(x, z); if (!c) return false; if (Math.abs(c[0] - c[1]) < 8 && Math.abs(c[1] - c[2]) < 8 && c[0] < 110) return false; return true; }; // not road/building/urban grey
  const clearOfTrack = (x, z, d = 6.5) => !nearestTrack(x, z, d);
  const add = (type, x, z, sc = 1) => { if (!clearOfTrack(x, z)) return; const y = groundAt(x, z); items[type].push([x, y - 0.3, z, sc * (0.75 + rn() * 0.55), rn() * 6.28]); };
  const pickWood = (x, z) => { const pr = approxDist(x, z); const heath = pr.s > 2300 && pr.s < 4600; const r = rn(); return heath ? (r < 0.45 ? 'pine' : r < 0.7 ? 'birch' : 'decid') : (r < 0.55 ? 'decid' : r < 0.8 ? 'oak' : 'birch'); };
  // 1. lineside vegetation belt on cuttings/embankments, both sides
  const P = {};
  for (let s = 0; s < LENGTH; s += 3.2) {
    if (stationAt(s, 25)) continue;
    pathAt(s, P);
    for (const sd of [-1, 1]) {
      if (rn() < 0.32) continue;
      let ext = 0; for (let u = 3; u < 26; u += 1.5) { const t = nearestTrack(P.x + P.rx * u * sd, P.z + P.rz * u * sd, 1.2); if (t) ext = u; }
      const u = (ext + 7.5 + Math.pow(rn(), 1.6) * 26) * sd, x = P.x + P.rx * u, z = P.z + P.rz * u;
      if (CROSSINGS.some(c => Math.abs(c.s - s) < 14)) continue;
      if (!isFree(x, z)) continue;
      add(rn() < 0.18 ? 'shrub' : pickWood(x, z), x, z, 1);
    }
  }
  // 2. OSM woods / scrub / residential gardens within 650 m
  const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  for (const a of R.areas) {
    if (!['wood', 'scrub', 'res', 'grass'].includes(a.k)) continue;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of a.p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const area = (x1 - x0) * (y1 - y0);
    const spacing = a.k === 'wood' ? 11 : a.k === 'scrub' ? 14 : a.k === 'res' ? 26 : 40;
    const n = Math.min(6000, area / (spacing * spacing));
    for (let i = 0; i < n; i++) {
      const x = x0 + rn() * (x1 - x0), y = y0 + rn() * (y1 - y0);
      if (!inPoly(x, y, a.p)) continue;
      const d = approxDist(x, -y).d;
      if (d > 650) continue; if (d > 160 && rn() < (d - 160) / 600) continue;
      if (!isFree(x, -y)) continue;
      add(a.k === 'scrub' ? (rn() < 0.5 ? 'shrub' : 'birch') : a.k === 'wood' ? pickWood(x, -y) : (rn() < 0.6 ? 'decid' : rn() < 0.5 ? 'birch' : 'oak'), x, -y, a.k === 'wood' ? 1.1 : 0.9);
    }
  }
  // 3. tree rows, hedges, single trees
  for (const l of R.lines) {
    if (l.k !== 'treerow' && l.k !== 'hedge') continue;
    for (let i = 0; i < l.pts.length - 1; i++) { const [ax, ay] = l.pts[i], [bx, by] = l.pts[i + 1], d = Math.hypot(bx - ax, by - ay); for (let t = 0; t < d; t += l.k === 'hedge' ? 2.2 : 7) { const x = ax + (bx - ax) * t / d, y = ay + (by - ay) * t / d; if (approxDist(x, -y).d < 500) add(l.k === 'hedge' ? 'shrub' : (rn() < 0.6 ? 'oak' : 'decid'), x, -y, l.k === 'hedge' ? 0.8 : 1.1); } }
  }
  for (const [x, y] of R.trees) add(rn() < 0.5 ? 'oak' : 'decid', x, -y, 1.15);
  // chunked instancing with two levels of detail (near: detailed crowns, far: single low-poly crown)
  const CH = 150, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  let total = 0; const chunks = [];
  for (const [type, arr] of Object.entries(items)) {
    const ch = new Map();
    for (const it of arr) { const k = `${Math.floor(it[0] / CH)},${Math.floor(it[2] / CH)}`; if (!ch.has(k)) ch.set(k, []); ch.get(k).push(it); }
    for (const list of ch.values()) {
      const near = new THREE.InstancedMesh(G[type], mat, list.length), far = new THREE.InstancedMesh(GF[type], mat, list.length);
      const c = new THREE.Vector3();
      list.forEach(([x, y, z, sc, r], i) => { m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, r), new THREE.Vector3(sc * (0.85 + rn() * 0.3), sc * (0.9 + rn() * 0.2), sc * (0.85 + rn() * 0.3))); near.setMatrixAt(i, m4); far.setMatrixAt(i, m4); const k = 0.88 + rn() * 0.24; tint.setRGB(k * (0.96 + rn() * 0.08), k, k * (0.92 + rn() * 0.1)); near.setColorAt(i, tint); far.setColorAt(i, tint); c.x += x / list.length; c.y += y / list.length; c.z += z / list.length; });
      for (const im of [near, far]) { im.computeBoundingSphere(); im.receiveShadow = true; group.add(im); }
      near.castShadow = true; far.visible = false;
      chunks.push({ c, near, far }); total += list.length;
    }
  }
  group.userData.update = (cam) => { for (const k of chunks) { const d = k.c.distanceTo(cam); k.near.visible = d < 280; k.far.visible = d >= 280 && d < 1700; } };
  group.userData.count = total;
  return group;
}
void STATIONS; void rr;
