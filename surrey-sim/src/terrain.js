// Terrain: DEM heightfield with railway earthworks carved in, land-use ground texture painted from OSM areas,
// draped road ribbons, road over/under bridges' ramps.
import * as THREE from 'three';
import { R, LENGTH, pathAt, worldAt, railY, ground, natural, nearestTrack, project, approxDist, terrainBounds, ROADMODS, roadQuery, CESS } from './route.js';
import { makeCanvas, tex, rnd, rr } from './textures.js';

const ROAD_HW = { motorway: 5.5, trunk: 4.2, trunk_link: 3, primary: 3.7, primary_link: 3, secondary: 3.4, tertiary: 3.1, unclassified: 2.7, residential: 2.8, living_street: 2.4, service: 1.9, footway: 0.9, path: 0.7, track: 1.4, pedestrian: 2, cycleway: 1 };
export const roadHW = h => ROAD_HW[h] ?? 2.5;

// ---- road crossings of our line → ROADMODS (ramps / underpasses / level crossings) --------------------
export const CROSSINGS = [];
export function findCrossings() {
  R.roads.forEach((r, ri) => {
    const pts = r.pts.map(([x, y]) => ({ x, z: -y }));
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const p = project(pts[i].x, pts[i].z);
      if (prev && Math.sign(p.u) !== Math.sign(prev.u) && Math.abs(p.u) < 120 && Math.abs(prev.u) < 120 && Math.abs(p.s - prev.s) < 60 && p.s > 5 && p.s < LENGTH - 5) {
        const f = Math.abs(prev.u) / (Math.abs(prev.u) + Math.abs(p.u)), s = prev.s + (p.s - prev.s) * f;
        const cx = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f, cz = pts[i - 1].z + (pts[i].z - pts[i - 1].z) * f;
        const underBridge = R.railBridges.some(([a, b]) => s > a - 4 && s < b + 4);
        const inTunnel = (R.railTunnels || []).some(([a, b]) => s > a - 4 && s < b + 4); // e.g. under Wimbledon station's road deck
        const kind = (r.bridge || r.layer > 0 || inTunnel) ? 'over' : (underBridge || r.tunnel || r.layer < 0) ? 'under' : 'level';
        CROSSINGS.push({ ri, road: r, s, cx, cz, seg: i - 1, f, kind, foot: ['footway', 'path', 'cycleway', 'steps', 'bridleway'].includes(r.h) });
      }
      prev = p;
    }
  });
  CROSSINGS.sort((a, b) => a.s - b.s);
  for (const c of CROSSINGS) {
    if (c.foot && c.kind === 'over') continue;           // footbridges: structure only, no earthworks
    const r = c.road, hw = roadHW(r.h), zr = railY(c.s);
    // resample the road within 160 m of the crossing
    const pts = [], src = r.pts.map(([x, y]) => ({ x, z: -y }));
    const cum = [0]; for (let i = 1; i < src.length; i++) cum.push(cum[i - 1] + Math.hypot(src[i].x - src[i - 1].x, src[i].z - src[i - 1].z));
    const dc = cum[c.seg] + (cum[c.seg + 1] - cum[c.seg]) * c.f;
    for (let d = Math.max(0, dc - 160); d <= Math.min(cum.at(-1), dc + 160); d += 4) {
      let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
      const t = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), x = src[i - 1].x + (src[i].x - src[i - 1].x) * t, z = src[i - 1].z + (src[i].z - src[i - 1].z) * t;
      pts.push({ x, z, dd: Math.abs(d - dc) });
    }
    const nat0 = natural(c.cx, c.cz);
    let fn;
    if (c.kind === 'under') { const tgt = zr - (c.foot ? 3.4 : 5.9), dip = Math.max(0, nat0 - tgt); fn = (p) => natural(p.x, p.z) - dip * (1 - THREE.MathUtils.smoothstep(p.dd, 24, 105)); }
    else if (c.kind === 'over') { const tgt = zr + 6.7, rise = Math.max(0, tgt - nat0); fn = (p) => Math.max(natural(p.x, p.z), natural(p.x, p.z) + rise * (1 - THREE.MathUtils.smoothstep(p.dd, 16, 110))); }
    else { const tgt = zr - 0.02; fn = (p) => { const n = natural(p.x, p.z), w = 1 - THREE.MathUtils.smoothstep(p.dd, 10, 70); return n + (tgt - n) * w; }; }
    for (const p of pts) p.y = fn(p);
    if (c.kind === 'over') { c.deckY = Math.max(zr + 6.7, nat0); }
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z);
    const m = { kind: c.kind === 'level' ? 'level' : c.kind, pts, hw: hw + (c.kind === 'level' ? 0 : 0.4), span: 4.6, bx0: Math.min(...xs) - 60, bx1: Math.max(...xs) + 60, bz0: Math.min(...zs) - 60, bz1: Math.max(...zs) + 60, c };
    if (m.kind === 'level') m.kind = 'under', m.levelFix = true; // ground forced to road level along the road (both ways)
    c.mod = m; ROADMODS.push(m);
  }
  // level crossings must also raise the ground: patch query for levelFix
  for (const m of ROADMODS) if (m.levelFix) m.kind = 'level';
}

// ground() helper that also honours level-crossing mods (set ground = road profile along the road)
export function groundAt(x, z) {
  let h = ground(x, z);
  for (const m of ROADMODS) {
    if (m.kind !== 'level' || x < m.bx0 || x > m.bx1 || z < m.bz0 || z > m.bz1) continue;
    const q = roadQuery(m, x, z); if (q && q.d < m.hw + 1) h = q.y; else if (q && q.d < m.hw + 12) h += (q.y - h) * (1 - (q.d - m.hw - 1) / 11);
  }
  return h;
}

// ---- land-use canvas ---------------------------------------------------------------------------
const LU = { px: 4 };
const COLORS = {
  base: '#62783f', field: '#8a9a55', grass: '#6a8c44', wood: '#3f4a2a', scrub: '#5d6a38', res: '#68824a', urban: '#8a877f', parking: '#6d6c68', water: '#4b5b5e',
};
export function buildLanduseTexture() {
  const b = terrainBounds(), W = Math.ceil((b.x1 - b.x0) / LU.px), H = Math.ceil((b.y1 - b.y0) / LU.px);
  LU.b = b; LU.W = W; LU.H = H;
  const c = makeCanvas(W, H), g = c.getContext('2d');
  const P = (x, y) => [(x - b.x0) / LU.px, (b.y1 - y) / LU.px];
  g.fillStyle = COLORS.base; g.fillRect(0, 0, W, H);
  // mottled base
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '40,60,20' : '140,150,80'},${rr(0.03, 0.12)})`; const r = rr(4, 30); g.beginPath(); g.arc(rnd() * W, rnd() * H, r, 0, 7); g.fill(); }
  const order = ['field', 'res', 'grass', 'urban', 'parking', 'scrub', 'wood', 'water'];
  for (const k of order) for (const a of R.areas) {
    if (a.k !== k) continue;
    g.beginPath(); a.p.forEach(([x, y], i) => { const [u, v] = P(x, y); i ? g.lineTo(u, v) : g.moveTo(u, v); }); g.closePath();
    g.fillStyle = COLORS[k]; g.fill();
    if (k === 'field') { g.save(); g.clip(); g.strokeStyle = 'rgba(60,70,30,0.12)'; g.lineWidth = 1; const ang = rnd() * 3; for (let i = -400; i < 400; i += 3) { g.beginPath(); const [u, v] = P(a.p[0][0], a.p[0][1]); g.moveTo(u + Math.cos(ang) * -500 + Math.sin(ang) * i, v + Math.sin(ang) * -500 - Math.cos(ang) * i); g.lineTo(u + Math.cos(ang) * 500 + Math.sin(ang) * i, v + Math.sin(ang) * 500 - Math.cos(ang) * i); g.stroke(); } g.restore(); }
  }
  // gardens: lighter lawns around houses
  g.fillStyle = 'rgba(120,160,80,0.35)';
  for (const bl of R.buildings) { const [u, v] = P(bl.p[0][0], bl.p[0][1]); g.beginPath(); g.arc(u, v, 5, 0, 7); g.fill(); }
  // roads (painted; nearby ones also get mesh ribbons)
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of R.roads) {
    const hw = roadHW(r.h); const foot = ['footway', 'path', 'track', 'cycleway', 'bridleway'].includes(r.h);
    g.strokeStyle = foot ? 'rgba(150,135,105,0.8)' : '#55575a'; g.lineWidth = Math.max(1, (hw * 2) / LU.px);
    g.beginPath(); r.pts.forEach(([x, y], i) => { const [u, v] = P(x, y); i ? g.lineTo(u, v) : g.moveTo(u, v); }); g.stroke();
  }
  // building footprints (dark ground under buildings)
  g.fillStyle = '#4a4a46';
  for (const bl of R.buildings) { g.beginPath(); bl.p.forEach(([x, y], i) => { const [u, v] = P(x, y); i ? g.lineTo(u, v) : g.moveTo(u, v); }); g.closePath(); g.fill(); }
  const t = tex(c, { repeat: [1, 1] }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  LU.canvas = c; LU.g = g; LU.tex = t;
  return LU;
}
export function landuseAt(x, z) { // sample canvas colour class (for vegetation placement)
  if (!LU.data) LU.data = LU.g.getImageData(0, 0, LU.W, LU.H).data;
  const u = Math.floor((x - LU.b.x0) / LU.px), v = Math.floor((LU.b.y1 + z) / LU.px);
  if (u < 0 || v < 0 || u >= LU.W || v >= LU.H) return null;
  const i = (v * LU.W + u) * 4, d = LU.data; return [d[i], d[i + 1], d[i + 2]];
}

// grass detail texture
function detailTex() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { const v = rr(90, 175) | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(rnd() * 256, rnd() * 256, 1, rr(1, 4)); }
  for (let i = 0; i < 60; i++) { const x = rnd() * 256, y = rnd() * 256, r = rr(8, 40), gr = g.createRadialGradient(x, y, 0, x, y, r); const v = rnd() < 0.5 ? '60,60,60' : '200,200,200'; gr.addColorStop(0, `rgba(${v},0.25)`); gr.addColorStop(1, `rgba(${v},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  return tex(c, { srgb: false });
}
export function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ map: LU.tex, vertexColors: true, roughness: 0.97, metalness: 0 });
  const det = detailTex();
  m.onBeforeCompile = sh => {
    sh.uniforms.detail = { value: det };
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float dA = texture2D(detail, vWPos.xz * 0.35).r, dB = texture2D(detail, vWPos.xz * 0.045).r;
      float dC = texture2D(detail, vWPos.xz * 0.006 + 0.37).r;
      diffuseColor.rgb *= (0.6 + 0.8 * dA) * (0.75 + 0.5 * dB);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.08, 0.78), smoothstep(0.45, 0.75, dC) * 0.6);`).replace('void main() {', 'uniform sampler2D detail; varying vec3 vWPos;\nvoid main() {');
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vWPos;\nvoid main() {').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  };
  return m;
}

// colour a vertex: ballast/cess near track, rougher grass on earthwork slopes
const C_CESS = new THREE.Color(0x6f655a), C_SLOPE = new THREE.Color(0x8a8f5a), C_W = new THREE.Color(1, 1, 1), _c = new THREE.Color();
function vcol(x, z, y, out) {
  const t = nearestTrack(x, z, 30, true);
  _c.copy(C_W);
  if (t) {
    const f = t.y - CESS;
    if (t.d < 4.2) _c.lerp(C_CESS, 0.85 * (1 - THREE.MathUtils.smoothstep(t.d, 3.4, 4.2)));
    else if (Math.abs(y - f) > 0.6 && t.d < 30) _c.lerp(C_SLOPE, 0.45);
  }
  out.push(_c.r, _c.g, _c.b);
}
function uvOf(x, z, out) { out.push((x - LU.b.x0) / (LU.W * LU.px), 1 - (LU.b.y1 + z) / (LU.H * LU.px)); }

// ---- terrain meshes: a fine ribbon along our line + a coarse DEM grid around it -------------------
const U = [0, 1.8, 3.1, 4.2, 5.4, 6.8, 8.4, 10.3, 12.6, 15.3, 18.6, 22.6, 27.5, 33.5, 41, 50, 61, 75, 92, 113, 138, 165];
export const RIBBON_W = 165;
export function buildTerrain(scene) {
  const mat = terrainMaterial(), group = new THREE.Group(); scene.add(group);
  const cols = [...U.slice(1).reverse().map(u => -u), ...U];
  const STEP = 5, rows = Math.floor(LENGTH / STEP) + 1, CH = 40;
  const P = {};
  for (let r0 = 0; r0 < rows - 1; r0 += CH) {
    const r1 = Math.min(rows - 1, r0 + CH), pos = [], col = [], uv = [], idx = [];
    for (let r = r0; r <= r1; r++) {
      pathAt(r * STEP, P);
      for (const u of cols) {
        const x = P.x + P.rx * u, z = P.z + P.rz * u, y = groundAt(x, z);
        pos.push(x, y, z); vcol(x, z, y, col); uvOf(x, z, uv);
      }
    }
    const nc = cols.length;
    for (let r = 0; r < r1 - r0; r++) for (let i = 0; i < nc - 1; i++) { const a = r * nc + i, b = a + 1, c = a + nc, d = c + 1; idx.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
  }
  // coarse grid (40 m) out to ~700 m; cells fully inside the ribbon are skipped, vertices under it are sunk
  const T = R.terrain, G = 40, TILE = 12;
  const vy = new Float32Array(T.nx * T.ny), vu = new Float32Array(T.nx * T.ny), have = new Uint8Array(T.nx * T.ny);
  for (let j = 0; j < T.ny; j++) for (let i = 0; i < T.nx; i++) {
    const id = j * T.nx + i; if (T.h[id] <= -9000) continue;
    const x = T.x0 + i * G, z = -(T.y0 + j * G), pr = approxDist(x, z);
    const inside = pr.d < RIBBON_W - 18 && pr.s > 10 && pr.s < LENGTH - 10;
    vy[id] = groundAt(x, z) - (inside ? 4 : 0); vu[id] = inside ? 1 : 0; have[id] = 1;
  }
  for (let tj = 0; tj < T.ny - 1; tj += TILE) for (let ti = 0; ti < T.nx - 1; ti += TILE) {
    const pos = [], col = [], uv = [], idx = [], map = new Map();
    const vid = (i, j) => { const k = j * T.nx + i; if (map.has(k)) return map.get(k); const x = T.x0 + i * G, z = -(T.y0 + j * G); map.set(k, pos.length / 3); pos.push(x, vy[k], z); col.push(1, 1, 1); uvOf(x, z, uv); return map.get(k); };
    for (let j = tj; j < Math.min(T.ny - 1, tj + TILE); j++) for (let i = ti; i < Math.min(T.nx - 1, ti + TILE); i++) {
      const ids = [j * T.nx + i, j * T.nx + i + 1, (j + 1) * T.nx + i, (j + 1) * T.nx + i + 1];
      if (ids.some(k => !have[k])) continue;
      if (ids.every(k => vu[k])) continue;
      const a = vid(i, j), b = vid(i + 1, j), c = vid(i, j + 1), d = vid(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
  }
  return group;
}

// ---- roads: draped asphalt ribbons near the line, bridge decks over the railway ------------------------
function asphaltTex() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#4a4b4d'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 14000; i++) { const v = rr(30, 110) | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(rnd() * 256, rnd() * 256, 1.5, 1.5); }
  for (let i = 0; i < 20; i++) { const x = rnd() * 256, y = rnd() * 256, r = rr(10, 50), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(20,20,20,0.2)'); gr.addColorStop(1, 'rgba(20,20,20,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
  return tex(c);
}
export function buildRoads(scene) {
  const group = new THREE.Group(); scene.add(group);
  const mat = new THREE.MeshStandardMaterial({ map: asphaltTex(), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const footMat = new THREE.MeshStandardMaterial({ color: 0x8a7f6c, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xdedbd0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const bufs = { road: [[], [], []], foot: [[], [], []], line: [[], [], []] };
  const modOf = new Map(); for (const c of CROSSINGS) if (c.mod) modOf.set(c.ri, (modOf.get(c.ri) || []).concat(c.mod));
  R.roads.forEach((r, ri) => {
    const foot = ['footway', 'path', 'track', 'cycleway', 'bridleway', 'steps'].includes(r.h); const hw = roadHW(r.h);
    // keep only roads near our line
    const near = r.pts.some(([x, y]) => approxDist(x, -y).d < (foot ? 120 : 420));
    if (!near) return;
    const pts = []; for (let i = 0; i < r.pts.length - 1; i++) { const [ax, ay] = r.pts[i], [bx, by] = r.pts[i + 1], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d / 5)); for (let j = 0; j < n; j++) pts.push([ax + (bx - ax) * j / n, -(ay + (by - ay) * j / n)]); }
    pts.push([r.pts.at(-1)[0], -r.pts.at(-1)[1]]);
    const mods = modOf.get(ri) || [];
    const ys = pts.map(([x, z]) => { for (const m of mods) { const q = roadQuery(m, x, z); if (q && q.d < 0.5) return q.y + 0.06; } return groundAt(x, z) + 0.06; });
    // footways over the railway are handled by footbridge models
    const B = foot ? bufs.foot : bufs.road;
    let dist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = -dz / l * hw, nz = dx / l * hw;
      if (foot && r.bridge) continue;
      const base = B[0].length / 3;
      B[0].push(ax + nx, ys[i], az + nz, ax - nx, ys[i], az - nz, bx + nx, ys[i + 1], bz + nz, bx - nx, ys[i + 1], bz - nz);
      B[1].push(0, dist / 6, 1, dist / 6, 0, (dist + l) / 6, 1, (dist + l) / 6);
      B[2].push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      // centre dashes on wider roads
      if (!foot && hw >= 2.7 && (Math.floor(dist / 4.5) % 2 === 0)) {
        const L = bufs.line, b2 = L[0].length / 3, w = 0.06 / hw, e = 0.55;
        L[0].push(ax + nx * w, ys[i] + 0.01, az + nz * w, ax - nx * w, ys[i] + 0.01, az - nz * w, ax + dx * e + nx * w, ys[i] + 0.01 + (ys[i + 1] - ys[i]) * e, az + dz * e + nz * w, ax + dx * e - nx * w, ys[i] + 0.01 + (ys[i + 1] - ys[i]) * e, az + dz * e - nz * w);
        L[1].push(0, 0, 0, 0, 0, 0, 0, 0); L[2].push(b2, b2 + 2, b2 + 1, b2 + 1, b2 + 2, b2 + 3);
      }
      dist += l;
    }
  });
  for (const [k, m] of [['road', mat], ['foot', footMat], ['line', lineMat]]) {
    const [p, u, i] = bufs[k]; if (!i.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setIndex(i); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; group.add(mesh);
  }
  return group;
}
export { LU };
void worldAt; void rr;
