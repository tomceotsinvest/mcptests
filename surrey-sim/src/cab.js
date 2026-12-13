// Driving cab of the leading car (driver on the left, central gangway door). Layout is inspired by BR-era
// Southern Region EMU cabs: brake controller under the left hand, power controller (T-handle) under the right,
// speedometer, brake gauge, AWS "sunflower", indicator lamps. Not an exact replica.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CAR, CAB_HOLES } from './train.js';
import { makeCanvas, tex, rnd, rr } from './textures.js';

const L2 = CAR.L / 2, F = CAR.floor, Z0 = -L2;
export const CAB = { eye: new THREE.Vector3(-0.83, F + 1.38, Z0 + 0.72) };
function mk(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; }
const dialTex = c => { const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
function grain(col, n = 4000, a = 0.05) { const c = makeCanvas(256, 256), g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 256, 256); for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},${rr(0, a)})`; g.fillRect(rnd() * 256, rnd() * 256, 2, 2); } return tex(c); }

export class Cab {
  constructor(car) {
    const g = new THREE.Group(); car.add(g); this.group = g;
    const paint = new THREE.MeshStandardMaterial({ map: grain('#b8b5a8'), roughness: 0.8 });
    const desk = new THREE.MeshStandardMaterial({ map: grain('#3a3c3f', 6000, 0.08), roughness: 0.7 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0f1012, roughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xa8acb0, roughness: 0.3, metalness: 0.9 });
    const floorM = new THREE.MeshStandardMaterial({ map: grain('#2c2d2f', 8000, 0.1), roughness: 0.95 });
    const seatM = new THREE.MeshStandardMaterial({ map: grain('#1f2a44', 6000, 0.08), roughness: 0.9 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb0140f, roughness: 0.4 });
    // partition behind the cab (with a door), floor, ceiling
    const pz = Z0 + 1.9;
    const part = new THREE.Shape(); part.moveTo(-1.36, 0); part.lineTo(1.36, 0); part.lineTo(1.36, 2.45); part.lineTo(-1.36, 2.45); part.closePath();
    mk(new THREE.ShapeGeometry(part), paint, 0, F, pz, 0, Math.PI, 0, g);
    mk(new THREE.BoxGeometry(0.75, 1.95, 0.04), new THREE.MeshStandardMaterial({ color: 0x8e8b80, roughness: 0.7 }), -0.2, F + 0.98, pz - 0.03, 0, 0, 0, g);
    mk(new THREE.PlaneGeometry(2.7, 1.9), floorM, 0, F + 0.01, Z0 + 0.95, -Math.PI / 2, 0, 0, g);
    mk(new THREE.BoxGeometry(2.7, 0.04, 1.95), paint, 0, F + 2.42, Z0 + 0.95, 0, 0, 0, g);
    // inner skin around the front windows (behind the raked face)
    const fw = new THREE.Shape(); fw.moveTo(-1.38, 0.55); fw.lineTo(1.38, 0.55); fw.lineTo(1.38, 2.7); fw.lineTo(-1.38, 2.7); fw.closePath();
    for (const [x0, x1, y0, y1] of CAB_HOLES) { const h = new THREE.Path(); h.moveTo(x0, y0 - F); h.lineTo(x1, y0 - F); h.lineTo(x1, y1 - F); h.lineTo(x0, y1 - F); h.closePath(); fw.holes.push(h); }
    mk(new THREE.ShapeGeometry(fw), paint, 0, F, Z0 + 0.1, -0.02, 0, 0, g);
    // window frames (rubber)
    for (const [x0, x1, y0, y1] of CAB_HOLES.slice(0, 2)) for (const [x, y, w, h] of [[(x0 + x1) / 2, y0, x1 - x0 + 0.06, 0.05], [(x0 + x1) / 2, y1, x1 - x0 + 0.06, 0.05], [x0, (y0 + y1) / 2, 0.05, y1 - y0], [x1, (y0 + y1) / 2, 0.05, y1 - y0]]) mk(new THREE.BoxGeometry(w, h, 0.05), black, x, y, Z0 + 0.12, 0, 0, 0, g);
    // sun visor blind + interior wiper arm (seen through the glass)
    mk(new THREE.PlaneGeometry(0.8, 0.12), new THREE.MeshStandardMaterial({ color: 0x1c1a14, transparent: true, opacity: 0.7, roughness: 0.4 }), -0.865, 2.98, Z0 + 0.17, 0, 0, 0, g);
    // --- driver's desk (left) ---
    mk(new THREE.BoxGeometry(0.95, 0.78, 0.5), desk, -0.86, F + 0.39, Z0 + 0.36, 0, 0, 0, g);
    const panel = new THREE.Group(); panel.position.set(-0.86, F + 0.84, Z0 + 0.3); panel.rotation.x = -0.85; g.add(panel);
    mk(new RoundedBoxGeometry(0.95, 0.5, 0.06, 2, 0.02), desk, 0, 0, -0.03, 0, 0, 0, panel);
    mk(new THREE.BoxGeometry(0.95, 0.05, 0.36), desk, 0, -0.07, 0.38, 0.62, 0, 0, panel); // flat desk top towards driver
    // speedometer (0–90 mph) in front of the driver, brake gauge to its left, AWS sunflower to its right
    this.speedCanvas = makeCanvas(256, 256); this.speedTex = dialTex(this.speedCanvas);
    mk(new THREE.CircleGeometry(0.095, 48), new THREE.MeshStandardMaterial({ map: this.speedTex, emissive: 0xffffff, emissiveMap: this.speedTex, emissiveIntensity: 0.35, roughness: 0.3 }), 0.08, 0.05, 0.002, 0, 0, 0, panel);
    mk(new THREE.TorusGeometry(0.098, 0.01, 8, 48), metal, 0.08, 0.05, 0.003, 0, 0, 0, panel);
    this.brakeCanvas = makeCanvas(256, 256); this.brakeTex = dialTex(this.brakeCanvas);
    mk(new THREE.CircleGeometry(0.075, 48), new THREE.MeshStandardMaterial({ map: this.brakeTex, emissive: 0xffffff, emissiveMap: this.brakeTex, emissiveIntensity: 0.25, roughness: 0.3 }), -0.2, 0.06, 0.002, 0, 0, 0, panel);
    mk(new THREE.TorusGeometry(0.078, 0.009, 8, 48), metal, -0.2, 0.06, 0.003, 0, 0, 0, panel);
    this.awsCanvas = makeCanvas(128, 128); this.awsTex = dialTex(this.awsCanvas);
    mk(new THREE.CircleGeometry(0.035, 32), new THREE.MeshStandardMaterial({ map: this.awsTex }), 0.3, 0.1, 0.003, 0, 0, 0, panel);
    // indicator lamps: doors closed (pilot), AWS, brake, TPWS, line light
    this.lamps = {};
    [['pilot', 0xff9a00, 0.26], ['brake', 0x40ff60, 0.32], ['tpws', 0xff2a1a, 0.38]].forEach(([k, c, x]) => {
      const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 0.05 }); mk(new THREE.CylinderGeometry(0.014, 0.016, 0.02, 16), m, x, -0.06, 0.01, Math.PI / 2, 0, 0, panel); this.lamps[k] = m;
    });
    // AWS acknowledge button (black, large) + DRA (red)
    this.awsBtn = mk(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 20), black, 0.18, -0.14, 0.03, Math.PI / 2, 0, 0, panel);
    mk(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 20), red, -0.34, -0.14, 0.03, Math.PI / 2, 0, 0, panel);
    for (let i = 0; i < 5; i++) mk(new THREE.CylinderGeometry(0.008, 0.008, 0.035, 8), metal, -0.15 + i * 0.05, -0.17, 0.03, Math.PI / 2 - 0.4, 0, 0, panel);
    // brake controller (left hand): handle on a quadrant
    const bq = new THREE.Group(); bq.position.set(-1.2, F + 0.8, Z0 + 0.62); g.add(bq);
    mk(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 24, 1, false, 0, Math.PI), desk, 0, 0, 0, 0, 0, Math.PI / 2, bq);
    const bqc = makeCanvas(128, 64), bqg = bqc.getContext('2d'); bqg.fillStyle = '#202124'; bqg.fillRect(0, 0, 128, 64); bqg.fillStyle = '#ddd'; bqg.font = 'bold 12px Helvetica'; ['REL', '1', '2', '3', 'EMER'].forEach((t, i) => { bqg.fillStyle = i === 4 ? '#ff5040' : '#ddd'; bqg.fillText(t, 6 + i * 25, 40); });
    mk(new THREE.PlaneGeometry(0.2, 0.06), new THREE.MeshStandardMaterial({ map: tex(bqc) }), 0.0, 0.035, 0.02, -Math.PI / 2, 0, 0, bq);
    this.brakeHandle = new THREE.Group(); bq.add(this.brakeHandle);
    mk(new THREE.CylinderGeometry(0.012, 0.014, 0.2, 10), metal, 0, 0.1, 0, 0, 0, 0, this.brakeHandle);
    mk(new THREE.SphereGeometry(0.03, 16, 12), black, 0, 0.21, 0, 0, 0, 0, this.brakeHandle);
    // power controller (right hand): T-handle deadman that rotates forward through notches
    const pq = new THREE.Group(); pq.position.set(-0.5, F + 0.8, Z0 + 0.64); g.add(pq);
    mk(new RoundedBoxGeometry(0.12, 0.06, 0.24, 2, 0.02), desk, 0, 0, 0, 0, 0, 0, pq);
    const pqc = makeCanvas(64, 128), pqg = pqc.getContext('2d'); pqg.fillStyle = '#202124'; pqg.fillRect(0, 0, 64, 128); pqg.fillStyle = '#ddd'; pqg.font = 'bold 13px Helvetica'; ['4', '3', '2', '1', 'OFF'].forEach((t, i) => pqg.fillText(t, 22, 18 + i * 24));
    mk(new THREE.PlaneGeometry(0.06, 0.12), new THREE.MeshStandardMaterial({ map: tex(pqc) }), 0.035, 0.032, 0, -Math.PI / 2, 0, 0, pq);
    this.powerHandle = new THREE.Group(); this.powerHandle.position.set(-0.02, 0.03, 0.06); pq.add(this.powerHandle);
    mk(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 10), metal, 0, 0.08, 0, 0, 0, 0, this.powerHandle);
    mk(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 12), black, 0, 0.16, 0, 0, 0, Math.PI / 2, this.powerHandle);
    // horn lever + windscreen wiper switch
    mk(new THREE.BoxGeometry(0.02, 0.07, 0.02), metal, -0.35, F + 0.99, Z0 + 0.48, 0.4, 0, 0, g);
    // driver's seat
    const seat = new THREE.Group(); seat.position.set(-0.86, F, Z0 + 1.12); g.add(seat);
    mk(new THREE.CylinderGeometry(0.05, 0.08, 0.5, 10), metal, 0, 0.25, 0, 0, 0, 0, seat);
    mk(new RoundedBoxGeometry(0.5, 0.1, 0.48, 2, 0.04), seatM, 0, 0.55, 0, 0, 0, 0, seat);
    mk(new RoundedBoxGeometry(0.48, 0.6, 0.1, 2, 0.04), seatM, 0, 0.92, 0.24, -0.12, 0, 0, seat);
    // second-man side: desk with handbrake wheel, cupboard
    mk(new THREE.BoxGeometry(0.95, 0.74, 0.62), desk, 0.86, F + 0.37, Z0 + 0.42, 0, 0, 0, g);
    mk(new THREE.TorusGeometry(0.12, 0.015, 8, 24), metal, 0.86, F + 1.02, Z0 + 0.5, -Math.PI / 2 + 0.3, 0, 0, g);
    mk(new THREE.BoxGeometry(0.6, 1.6, 0.5), paint, 1.0, F + 0.8, Z0 + 1.55, 0, 0, 0, g);
    // gangway door from inside (centre)
    mk(new THREE.BoxGeometry(0.7, 1.9, 0.05), new THREE.MeshStandardMaterial({ color: 0x8e8b80, roughness: 0.7 }), 0, F + 0.97, Z0 + 0.13, 0, 0, 0, g);
    // cab dome light
    const dome = new THREE.PointLight(0xfff2dc, 0.0, 3, 2); dome.position.set(-0.4, F + 2.3, Z0 + 1.0); g.add(dome); this.dome = dome;
    this.t = 0; this.drawSpeed(0, 75); this.drawBrake(0, 7.2); this.drawAws('black');
  }
  drawSpeed(mph, limit) {
    const c = this.speedCanvas, g = c.getContext('2d'); g.fillStyle = '#0d0e10'; g.fillRect(0, 0, 256, 256);
    g.translate(128, 128); const a0 = -Math.PI * 1.25, span = Math.PI * 1.5, A = v => a0 + span * v / 90;
    g.strokeStyle = '#f2f2ea'; g.fillStyle = '#f2f2ea'; g.font = 'bold 20px Helvetica'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= 90; v += 5) { const a = A(v), r0 = v % 10 ? 98 : 90; g.lineWidth = v % 10 ? 2 : 4; g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * 112, Math.sin(a) * 112); g.stroke(); if (v % 10 === 0) g.fillText(v, Math.cos(a) * 70, Math.sin(a) * 70); }
    g.strokeStyle = '#ff7a1a'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 118, A(limit), A(Math.min(90, limit + 0.6))); g.stroke();
    g.font = '13px Helvetica'; g.fillStyle = '#aaa'; g.fillText('MPH', 0, 40);
    const a = A(Math.min(92, mph)); g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.moveTo(-Math.cos(a) * 16, -Math.sin(a) * 16); g.lineTo(Math.cos(a) * 100, Math.sin(a) * 100); g.stroke();
    g.fillStyle = '#333'; g.beginPath(); g.arc(0, 0, 10, 0, 7); g.fill(); g.setTransform(1, 0, 0, 1, 0, 0); this.speedTex.needsUpdate = true;
  }
  drawBrake(cyl, mr) {
    const c = this.brakeCanvas, g = c.getContext('2d'); g.fillStyle = '#f0eee6'; g.fillRect(0, 0, 256, 256); g.translate(128, 128);
    const a0 = -Math.PI * 1.25, span = Math.PI * 1.5, A = v => a0 + span * v / 10;
    g.strokeStyle = '#111'; g.fillStyle = '#111'; g.font = 'bold 22px Helvetica'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= 10; v++) { const a = A(v); g.lineWidth = 3; g.beginPath(); g.moveTo(Math.cos(a) * 92, Math.sin(a) * 92); g.lineTo(Math.cos(a) * 112, Math.sin(a) * 112); g.stroke(); if (v % 2 === 0) g.fillText(v, Math.cos(a) * 72, Math.sin(a) * 72); }
    g.font = '14px Helvetica'; g.fillText('BAR', 0, 44);
    for (const [v, col] of [[mr, '#c01010'], [cyl, '#111']]) { const a = A(v); g.strokeStyle = col; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 100, Math.sin(a) * 100); g.stroke(); }
    g.setTransform(1, 0, 0, 1, 0, 0); this.brakeTex.needsUpdate = true;
  }
  drawAws(state) { // 'black' or 'yellow' sunflower segments
    const c = this.awsCanvas, g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
    if (state === 'yellow') { g.fillStyle = '#ffd400'; for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(64, 64); g.arc(64, 64, 58, i * Math.PI / 6, i * Math.PI / 6 + Math.PI / 12); g.closePath(); g.fill(); } }
    this.awsTex.needsUpdate = true; this.awsState = state;
  }
  update(dt, st) {
    this.t += dt;
    this.brakeHandle.rotation.z = THREE.MathUtils.lerp(this.brakeHandle.rotation.z, 0.9 - (st.eb ? 4 : st.brake) * 0.42, Math.min(1, dt * 12));
    this.powerHandle.rotation.x = THREE.MathUtils.lerp(this.powerHandle.rotation.x, -st.power * 0.22, Math.min(1, dt * 12));
    if (this.t > 1 / 15) { this.t = 0; this.drawSpeed(st.mph, st.limit); this.drawBrake(st.brakeCyl, 7.0 + Math.sin(performance.now() / 4000) * 0.15); }
    const aws = st.awsYellow ? 'yellow' : 'black'; if (aws !== this.awsState) this.drawAws(aws);
    this.lamps.pilot.emissiveIntensity = st.doorsClosed ? 2.5 : 0.05;
    this.lamps.brake.emissiveIntensity = st.brake > 0 || st.eb ? 1.5 : 0.05;
    this.lamps.tpws.emissiveIntensity = st.intervention ? (Math.sin(performance.now() / 120) > 0 ? 3 : 0.2) : 0.05;
  }
}
