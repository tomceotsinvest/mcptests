// Small set of articulated passengers with destinations. Waypoint-based movement keeps them on
// platform/car floor areas (no wall crossing); per-door queues prevent overlap; heading is
// smoothed so they never spin.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { STATIONS } from './route.js';
import { XS } from './world.js';
import { CAR } from './train.js';
import { rr, rnd } from './textures.js';

const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac];
const CLOTH = [0x1f2a44, 0x2d2d2d, 0x7a1f1f, 0x3c5a3c, 0x6b5b45, 0x334f7a, 0x8a8a8a, 0x5a2d5a, 0xb36b2e, 0x111111];
const PANTS = [0x1a1f2b, 0x2b2b2b, 0x3b3b4f, 0x4a3b2a, 0x22323f];
const colorGeo = (g, c) => { g = g.toNonIndexed(); const col = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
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

export class Passengers {
  constructor(scene, train, stations) {
    this.scene = scene; this.train = train; this.stations = stations; this.list = [];
    this.seatUsed = train.cars.map(c => c.userData.seats.map(() => false));
    this.doorBusy = new Map(); this.tmp = new THREE.Vector3();
    this.populate();
  }
  populate() {
    for (const p of this.list) p.fig.parent && p.fig.parent.remove(p.fig);
    this.list = []; this.seatUsed.forEach(a => a.fill(false));
    // riders already aboard when the service starts
    for (let k = 0; k < 4; k++) this.addOnboard(1 + (k % 4), (k % 3) + 0);
    STATIONS.forEach((st, i) => {
      const n = i === STATIONS.length - 1 ? 3 : 5 + (i % 2);
      for (let k = 0; k < n; k++) {
        const fig = makeFigure();
        // spread along the front four cars' worth of platform, away from the edge
        const s = st.stop - 4 - k * (60 / n) - rr(0, 6), u = XS.platformEdge + rr(1.2, Math.min(2.6, 1.2 + (STATIONS[i].id === '18' ? 1.2 : 2.4)));
        fig.position.set(u, 1.12, -s); fig.rotation.y = -Math.PI / 2 + rr(-0.5, 0.5); this.scene.add(fig);
        const dest = i === STATIONS.length - 1 ? -1 : Math.min(STATIONS.length - 1, i + 1 + ((rnd() * (STATIONS.length - 1 - i)) | 0));
        this.list.push({ fig, state: 'waiting', station: i, dest, path: [], speed: rr(1.1, 1.45), phase: rnd() * 6, wait: 0, yaw: fig.rotation.y });
      }
    });
  }
  addOnboard(dest, car) {
    const fig = makeFigure(), seats = this.train.cars[car].userData.seats, free = this.seatUsed[car].findIndex((u, j) => !u && seats[j].x > 0 && (j * 7) % 3 === 0);
    const idx = free >= 0 ? free : this.seatUsed[car].indexOf(false);
    this.seatUsed[car][idx] = true;
    const p = { fig, state: 'seated', station: -1, dest, car, seat: idx, path: [], speed: rr(1.1, 1.4), phase: 0, wait: 0 };
    this.train.cars[car].add(fig); this.sitAt(p); this.list.push(p);
  }
  sitAt(p) {
    const seat = this.train.cars[p.car].userData.seats[p.seat], sx = Math.sign(seat.x);
    p.fig.position.set(seat.x - sx * 0.02, seat.y - 0.38, seat.z); p.fig.rotation.set(0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
    p.fig.userData.legs.forEach(l => (l.rotation.x = -1.45)); p.fig.userData.arms.forEach(a => (a.rotation.x = -0.4));
    p.yaw = p.fig.rotation.y;
  }
  onboard() { return this.list.filter(p => p.state === 'seated' || p.state === 'boardInside').length; }
  waitingAt(i) { return this.list.filter(p => p.station === i && (p.state === 'waiting' || p.state === 'toDoor')).length; }
  busy() { return this.list.some(p => ['toDoor', 'boardInside', 'alightInside', 'threshold'].includes(p.state)); }
  inDoorway() { return this.list.some(p => p.state === 'threshold' || (p.state === 'toDoor' && p.path.length <= 2) || p.state === 'alightInside'); }
  // called when doors are open at station i
  service(i) {
    this.curStation = i;
    const tr = this.train;
    let delay = 0.3;
    for (const p of this.list) if (p.state === 'seated' && (p.dest === i || i === STATIONS.length - 1)) {
      const seat = tr.cars[p.car].userData.seats[p.seat];
      const door = CAR.doors.reduce((b, d, k) => Math.abs(d - seat.z) < Math.abs(CAR.doors[b] - seat.z) ? k : b, 0);
      p.door = door; p.state = 'alightInside'; p.wait = delay; delay += 1.1;
      this.seatUsed[p.car][p.seat] = false;
      p.fig.userData.legs.forEach(l => (l.rotation.x = 0)); p.fig.position.y = CAR.floor;
      p.path = [new THREE.Vector3(seat.x * 0.4, CAR.floor, seat.z), new THREE.Vector3(0.4, CAR.floor, CAR.doors[door]), new THREE.Vector3(CAR.W / 2 + 0.05, CAR.floor, CAR.doors[door])];
    }
    if (i === STATIONS.length - 1) return;
    const st = this.stations[i];
    for (const p of this.list) if (p.state === 'waiting' && p.station === i) {
      // nearest door among cars 0..3
      let best = null, bd = 1e9;
      for (let c = 0; c < 4; c++) for (let d = 0; d < 3; d++) { const w = tr.doorWorld(c, d, this.tmp); const dist = w.distanceTo(p.fig.position) + (this.doorBusy.get(c * 3 + d) || 0) * 3; if (dist < bd) { bd = dist; best = [c, d]; } }
      const [c, d] = best; this.doorBusy.set(c * 3 + d, (this.doorBusy.get(c * 3 + d) || 0) + 1);
      const q = this.doorBusy.get(c * 3 + d) - 1;
      const outside = tr.doorWorld(c, d, new THREE.Vector3(), 0.9 + q * 0.0), thr = tr.doorWorld(c, d, new THREE.Vector3(), 0.0);
      const seats = tr.cars[c].userData.seats; let si = -1;
      for (let j = 0; j < seats.length; j++) if (!this.seatUsed[c][j] && Math.abs(seats[j].z - CAR.doors[d]) < 4.5) { si = j; break; }
      if (si < 0) si = this.seatUsed[c].indexOf(false);
      this.seatUsed[c][si] = true;
      p.car = c; p.door = d; p.seat = si; p.state = 'toDoor'; p.wait = 1.8 + q * 1.3 + rr(0, 0.4);
      const off = (q % 2 ? 1 : -1) * 0.55;
      p.path = [outside.clone().add(new THREE.Vector3(0.35, 0, off)), outside, thr];
      void st;
    }
  }
  update(dt, sim, frontS) {
    this.doorHoldReq = false;
    for (const p of this.list) {
      const f = p.fig, ud = f.userData;
      // visibility: only animate near the train front
      if (p.state === 'waiting' || p.state === 'exit') {
        const ds = -f.position.z - frontS; f.visible = ds > -230 && ds < 320;
        if (p.state === 'waiting') { ud.arms.forEach((a, k) => (a.rotation.x = Math.sin(performance.now() * 0.001 + p.phase + k) * 0.03)); continue; }
      }
      if (p.state === 'seated' || p.state === 'gone') continue;
      if (p.wait > 0) { p.wait -= dt; this.idle(p); continue; }
      if (sim.door < 0.85 && (p.state === 'toDoor' && p.path.length <= 2)) { this.idle(p); continue; } // wait for doors
      const tgt = p.path[0];
      if (!tgt) { this.arrive(p); continue; }
      const d = this.tmp.copy(tgt).sub(f.position); d.y = 0; const dist = d.length();
      const sp = p.speed * (p.state === 'boardInside' || p.state === 'alightInside' ? 0.75 : 1);
      if (dist < 0.06) { p.path.shift(); if (p.state === 'toDoor' && p.path.length === 0) this.enterCar(p); else if (p.state === 'alightInside' && p.path.length === 0) this.leaveCar(p); continue; }
      const want = Math.atan2(d.x, d.z); let dy = want - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.yaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * 5); f.rotation.y = p.yaw;
      const step = Math.min(dist, sp * dt * Math.max(0.25, Math.cos(dy)));
      f.position.addScaledVector(d.normalize(), step);
      p.phase += step * 5.2;
      ud.legs[0].rotation.x = Math.sin(p.phase) * 0.55; ud.legs[1].rotation.x = -Math.sin(p.phase) * 0.55;
      ud.arms[0].rotation.x = -Math.sin(p.phase) * 0.4; ud.arms[1].rotation.x = Math.sin(p.phase) * 0.4;
      f.position.y = (p.state === 'boardInside' || p.state === 'alightInside' ? CAR.floor : 1.12) + Math.abs(Math.sin(p.phase)) * 0.025;
    }
  }
  idle(p) { const ud = p.fig.userData; ud.legs.forEach(l => (l.rotation.x *= 0.85)); ud.arms.forEach(a => (a.rotation.x *= 0.85)); }
  enterCar(p) {
    const car = this.train.cars[p.car]; car.attach(p.fig); p.yaw = p.fig.rotation.y; p.fig.rotation.x = p.fig.rotation.z = 0;
    const seat = car.userData.seats[p.seat];
    p.state = 'boardInside';
    p.path = [new THREE.Vector3(0.5, CAR.floor, CAR.doors[p.door]), new THREE.Vector3(seat.x * 0.4, CAR.floor, seat.z), new THREE.Vector3(seat.x - Math.sign(seat.x) * 0.02, CAR.floor, seat.z)];
    this.doorBusy.set(p.car * 3 + p.door, Math.max(0, (this.doorBusy.get(p.car * 3 + p.door) || 1) - 1));
  }
  leaveCar(p) {
    this.scene.attach(p.fig); p.yaw = p.fig.rotation.y; p.fig.rotation.x = p.fig.rotation.z = 0; p.fig.position.y = 1.12;
    const st = this.stations[this.curStation];
    const stair = st.stairs.reduce((b, s) => s.distanceTo(p.fig.position) < b.distanceTo(p.fig.position) ? s : b);
    p.state = 'exit';
    const mid = new THREE.Vector3(XS.platformEdge + Math.min(1.8, st.S.W - 0.8), 1.12, p.fig.position.z);
    p.path = [mid, new THREE.Vector3(mid.x, 1.12, stair.z + (Math.random() - 0.5) * 0.8), stair.clone().setY(1.12), stair.clone().add(new THREE.Vector3(0.9, 0, 0)).setY(1.12)];
  }
  arrive(p) {
    if (p.state === 'boardInside') { p.state = 'seated'; this.sitAt(p); }
    else if (p.state === 'exit') { p.state = 'gone'; p.fig.visible = false; }
  }
}
