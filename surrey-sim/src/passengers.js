// Passengers with destinations: they wait on the platform, walk to the nearest door when the guard opens them,
// take a seat (riding inside the car), and get off at their stop and walk to the platform exit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STATIONS, worldAt } from './route.js';
import { CAR } from './train.js';
import { PLAT_H, EDGE } from './stations.js';
import { rr, rnd } from './textures.js';

const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac];
const CLOTH = [0x1f2a44, 0x2d2d2d, 0x7a1f1f, 0x3c5a3c, 0x6b5b45, 0x334f7a, 0x8a8a8a, 0x5a2d5a, 0xb36b2e, 0x111111];
const PANTS = [0x1a1f2b, 0x2b2b2b, 0x3b3b4f, 0x4a3b2a, 0x22323f];
const colorGeo = (g, c) => { g = g.toNonIndexed(); const col = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
const shade = (fig, on) => fig.traverse(o => { if (o.isMesh) o.castShadow = on; });
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

function makeFigure() {
  const h = rr(1.58, 1.88), sk = SKIN[(rnd() * SKIN.length) | 0], top = CLOTH[(rnd() * CLOTH.length) | 0], pants = PANTS[(rnd() * PANTS.length) | 0];
  const s = h / 1.75, fig = new THREE.Group();
  const torso = new THREE.CapsuleGeometry(0.17 * s, 0.42 * s, 4, 10); torso.scale(1, 1, 0.68); torso.translate(0, 1.2 * s, 0);
  const head = new THREE.SphereGeometry(0.105 * s, 14, 10); head.scale(0.9, 1.08, 1); head.translate(0, 1.6 * s, 0);
  const neck = new THREE.CylinderGeometry(0.05 * s, 0.055 * s, 0.1 * s, 8); neck.translate(0, 1.48 * s, 0);
  const hair = new THREE.SphereGeometry(0.11 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI * (rnd() < 0.3 ? 0.65 : 0.5)); hair.translate(0, 1.62 * s, -0.01);
  const hip = new THREE.CapsuleGeometry(0.16 * s, 0.08 * s, 4, 10); hip.scale(1, 1, 0.7); hip.translate(0, 0.92 * s, 0);
  const parts = [colorGeo(torso, top), colorGeo(head, sk), colorGeo(neck, sk), colorGeo(hair, rnd() < 0.5 ? 0x1a120c : 0x3b2a1a), colorGeo(hip, pants)];
  if (rnd() < 0.5) { const bag = new THREE.BoxGeometry(0.26 * s, 0.34 * s, 0.13 * s); bag.translate(0, 1.18 * s, -0.17 * s); parts.push(colorGeo(bag, 0x222222)); }
  const body = new THREE.Mesh(mergeGeometries(parts), MAT); body.castShadow = true; fig.add(body);
  const limb = (len, r, c, y, x) => {
    const piv = new THREE.Group(); piv.position.set(x, y, 0);
    const g = new THREE.CapsuleGeometry(r, len, 3, 8); g.translate(0, -len / 2 - r, 0);
    const parts = [colorGeo(g, c)];
    if (c === pants) { const shoe = new THREE.BoxGeometry(r * 2.1, r * 1.2, r * 3.6); shoe.translate(0, -len - r * 1.6, r * 0.8); parts.push(colorGeo(shoe, 0x151515)); }
    else { const hand = new THREE.SphereGeometry(r * 1.05, 8, 6); hand.translate(0, -len - r * 1.8, 0); parts.push(colorGeo(hand, sk)); }
    const m = new THREE.Mesh(mergeGeometries(parts), MAT); m.castShadow = true; piv.add(m); fig.add(piv); return piv;
  };
  fig.userData.legs = [limb(0.78 * s, 0.07 * s, pants, 0.9 * s, -0.09 * s), limb(0.78 * s, 0.07 * s, pants, 0.9 * s, 0.09 * s)];
  fig.userData.arms = [limb(0.52 * s, 0.05 * s, top, 1.42 * s, -0.22 * s), limb(0.52 * s, 0.05 * s, top, 1.42 * s, 0.22 * s)];
  return fig;
}


const WALK = 1.25;
export class Passengers {
  constructor(scene, train) { this.scene = scene; this.train = train; this.list = []; this.populate(); }
  clear() { for (const p of this.list) p.fig.parent?.remove(p.fig); this.list = []; }
  populate(from = 0, to = STATIONS.length - 1) {
    this.clear(); this.from = from; this.to = to;
    const seats = []; this.train.cars.forEach((car, ci) => car.userData.seats.forEach((sp, si) => seats.push({ ci, si, sp, used: false }))); this.seats = seats;
    // on board already (from Guildford direction): destinations along the route; most ride on to London
    for (let i = 0; i < 84; i++) { const p = this.make(rnd() < 0.62 ? 99 : from + 1 + (rnd() * (to - from) | 0)); this.sit(p); }
    // waiting on each platform
    STATIONS.forEach((st, si) => {
      if (si < from || si >= to) return;
      const n = si === from ? 14 : 6 + (rnd() * 8 | 0);
      for (let i = 0; i < n; i++) {
        const p = this.make(rnd() < 0.7 ? 99 : si + 1 + (rnd() * (to - si) | 0)); p.from = si; p.state = 'wait';
        const s = THREE.MathUtils.lerp(st.stop - 76, st.stop - 4, rnd()), u = st.side * (EDGE + rr(1.3, 3.2));
        p.pos.copy(worldAt(s, u, PLAT_H)); p.fig.position.copy(p.pos); p.yaw = rnd() * 6.28; this.scene.add(p.fig);
      }
    });
  }
  make(dest) { const fig = makeFigure(); const p = { fig, dest, state: 'none', pos: new THREE.Vector3(), yaw: 0, path: [], phase: rnd() * 6, from: -1 }; this.list.push(p); return p; }
  sit(p) {
    const free = this.seats.filter(s => !s.used); if (!free.length) { p.state = 'gone'; return; }
    const seat = free[(rnd() * free.length) | 0]; seat.used = true; p.seat = seat;
    const car = this.train.cars[seat.ci]; car.add(p.fig);
    const [x, z, r] = seat.sp; p.fig.position.set(x, CAR.floor - 0.42, z + (r ? -0.05 : 0.05)); p.fig.rotation.set(0, r ? 0 : Math.PI, 0);
    for (const l of p.fig.userData.legs) l.rotation.x = -Math.PI / 2 * 0.95; p.state = 'seated'; shade(p.fig, false); // seated riders: no shadow casting (saves a shadow pass draw per limb)
  }
  onboard() { return this.list.filter(p => p.state === 'seated').length; }
  waitingAt(si) { return this.list.filter(p => p.state === 'wait' && p.from === si).length; }
  busy() { return this.list.some(p => ['toDoor', 'board', 'alight', 'step'].includes(p.state)); }
  inDoorway() { return this.list.some(p => p.state === 'board' || p.state === 'step'); }
  // called when the guard opens the doors at station si
  service(si) {
    const st = STATIONS[si], side = st.side, doors = this.train.doorWorld(side), cars = this.train.cars;
    const doorQueue = doors.map(() => 0);
    // alighting first
    for (const p of this.list) if (p.state === 'seated' && (p.dest === si || (si === this.to && p.dest !== 99))) {
      const car = cars[p.seat.ci], local = new THREE.Vector3(...[p.seat.sp[0], CAR.floor, p.seat.sp[1]]);
      const di = p.seat.ci * 2 + (Math.abs(p.seat.sp[1] - CAR.doors[0]) < Math.abs(p.seat.sp[1] - CAR.doors[1]) ? 0 : 1), dl = CAR.doors[di % 2];
      p.fig.getWorldPosition(p.pos); car.remove(p.fig); this.scene.add(p.fig); shade(p.fig, true); p.seat.used = false; p.seat = null;
      for (const l of p.fig.userData.legs) l.rotation.x = 0;
      const inDoor = new THREE.Vector3(0, CAR.floor, dl).applyMatrix4(car.matrix), aisle = new THREE.Vector3(0, CAR.floor, local.z).applyMatrix4(car.matrix);
      const exitS = st.s0 + 12 + rnd() * 8;
      p.path = [aisle, inDoor, doors[di].clone().setY(doors[di].y - CAR.floor + PLAT_H + worldAt(0, 0, 0).y * 0 + 0), worldAt(exitS, side * (EDGE + 2.6), PLAT_H)];
      p.path[2] = (() => { const v = doors[di].clone(); v.y = worldAt(st.stop, 0, PLAT_H).y; return v; })();
      p.delay = doorQueue[di] * 1.3 + rnd() * 1.5; doorQueue[di]++; p.state = 'alight'; p.fig.position.copy(p.pos);
    }
    // then boarding
    for (const p of this.list) if (p.state === 'wait' && p.from === si) {
      let best = 0, bd = 1e9; doors.forEach((d, i) => { const dd = d.distanceTo(p.pos); if (dd < bd) { bd = dd; best = i; } });
      const d = doors[best].clone(); d.y = p.pos.y;
      const approach = d.clone().add(new THREE.Vector3().subVectors(p.pos, d).setY(0).normalize().multiplyScalar(0.9));
      const car = cars[best >> 1], inside = new THREE.Vector3(0, CAR.floor, CAR.doors[best & 1]).applyMatrix4(car.matrix);
      p.path = [approach, d, inside]; p.car = best >> 1; p.delay = 2 + doorQueue[best] * 1.4 + rnd() * 2; doorQueue[best]++; p.state = 'toDoor';
    }
    this.serviceT = 0;
  }
  update(dt, sim) {
    this.serviceT = (this.serviceT || 0) + dt;
    for (const p of this.list) {
      const f = p.fig, moving = ['toDoor', 'alight', 'board', 'step', 'exit'].includes(p.state);
      if (moving) {
        if ((p.delay -= dt) > 0) { this.pose(p, 0, dt); continue; }
        if (sim.door < 0.95 && (p.state === 'toDoor' || p.state === 'board')) { this.pose(p, 0, dt); continue; }
        const tgt = p.path[0]; if (!tgt) { this.finish(p); continue; }
        const d = new THREE.Vector3().subVectors(tgt, p.pos); const dist = d.length();
        const step = WALK * dt * (p.state === 'board' || p.state === 'step' ? 0.8 : 1);
        if (dist < step + 0.02) { p.pos.copy(tgt); p.path.shift(); if (p.state === 'toDoor' && p.path.length === 2) p.state = 'board'; if (p.state === 'alight' && p.path.length === 2) p.state = 'step'; if (p.state === 'step' && p.path.length === 1) p.state = 'exit'; }
        else { p.pos.addScaledVector(d, step / dist); const yaw = Math.atan2(d.x, d.z); let dy = yaw - p.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; p.yaw += dy * Math.min(1, dt * 8); }
        f.position.copy(p.pos); f.rotation.y = p.yaw; this.pose(p, 1, dt);
      } else if (p.state === 'wait') { this.pose(p, 0, dt); f.rotation.y = p.yaw; }
    }
    if (sim.atStation && sim.door > 0.95 && this.serviceT > 6 && !this.busy()) sim.boardingDone = true;
  }
  finish(p) { if (p.state === 'board' || p.state === 'toDoor') { this.scene.remove(p.fig); this.sit(p); } else { this.scene.remove(p.fig); p.state = 'gone'; } }
  pose(p, walking, dt) {
    p.phase += dt * (walking ? 7.5 : 1.2); const a = walking ? Math.sin(p.phase) * 0.5 : Math.sin(p.phase) * 0.03, L = p.fig.userData.legs, A = p.fig.userData.arms;
    L[0].rotation.x = a; L[1].rotation.x = -a; A[0].rotation.x = -a * 0.8; A[1].rotation.x = a * 0.8;
  }
}
