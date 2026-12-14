// Draw-call reduction: bake static meshes under `root` into one mesh per material (per map tile when `tile` > 0,
// so that frustum culling still works for things spread along the whole route).
// Meshes inside any object in `keep` (animated parts) are left alone, as are
// instanced meshes, multi-material meshes and mirrored (negative-scale) meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ATTRS = ['position', 'normal', 'uv'];

export function mergeStatic(root, keep = [], tile = 0) {
  const _c = new THREE.Vector3();
  const skip = new Set();
  for (const k of keep) k.traverse(o => skip.add(o));
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4();
  const buckets = new Map(), victims = [];
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || skip.has(o) || Array.isArray(o.material) || o.userData.noMerge) return;
    if (!o.visible || o.geometry.morphAttributes.position) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const g0 = o.geometry; if (!g0.attributes.position || !g0.attributes.normal) return;
    const names = ATTRS.filter(a => g0.attributes[a]);
    let tk = '';
    if (tile) { if (!g0.boundingSphere) g0.computeBoundingSphere(); _c.copy(g0.boundingSphere.center).applyMatrix4(m); tk = Math.floor(_c.x / tile) + ',' + Math.floor(_c.z / tile); }
    const key = [o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder, names.join(','), tk].join('|');
    let g = new THREE.BufferGeometry();
    for (const a of names) g.setAttribute(a, g0.attributes[a]);
    if (g0.index) g.setIndex(g0.index);
    g = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    if (m.determinant() < 0) flipWinding(g);
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, ro: o.renderOrder, geos: [] });
    buckets.get(key).geos.push(g); victims.push(o);
  });
  let before = victims.length, after = 0;
  for (const o of victims) o.parent.remove(o);
  for (const b of buckets.values()) {
    const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos);
    if (!geo) continue;
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.mat); mesh.castShadow = b.cast; mesh.receiveShadow = b.recv; mesh.renderOrder = b.ro;
    root.add(mesh); after++;
  }
  return { before, after };
}

// mirrored transforms reverse triangle winding: swap the 2nd and 3rd vertex of each triangle
function flipWinding(g) {
  for (const a of Object.values(g.attributes)) {
    const arr = a.array, n = a.itemSize;
    for (let t = 0; t + 3 * n <= arr.length; t += 3 * n) for (let k = 0; k < n; k++) { const i = t + n + k, j = t + 2 * n + k, v = arr[i]; arr[i] = arr[j]; arr[j] = v; }
  }
}
