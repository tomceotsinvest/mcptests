// Driver's cab: a physical 3D space in the front-right corner of the lead car.
// Controls are fictional/simplified (one combined power/brake lever).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as TX from './textures.js';
import { CAR, END_HOLES } from './train.js';

const L2 = CAR.L / 2, F = CAR.floor;
export const CAB = { x0: 0.3, x1: 1.24, z0: -L2 + 0.05, z1: -L2 + 1.6, eye: new THREE.Vector3(0.8, F + 1.42, -L2 + 1.22) };

function dial(canvas) { const t = TX.tex(canvas); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; }
function mk(geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; }

export class Cab {
  constructor(car) {
    const g = new THREE.Group(); g.name = 'cab'; car.add(g); this.group = g;
    const paint = new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#9c9d92', 256, 256, 0)), roughness: 0.75 });
    const console_ = new THREE.MeshStandardMaterial({ map: TX.tex(TX.grimePaint('#2b2c2e', 256, 256, 0.6)), roughness: 0.6, metalness: 0.3 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x9a9ea2, metalness: 0.9, roughness: 0.35 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.35 });
    const rubber = new THREE.MeshStandardMaterial({ map: TX.tex(TX.floorTiles({ base: [38, 38, 38], size: 16, gum: false, wear: 0.3 })), roughness: 0.9 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.85 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb01010, roughness: 0.4 });
    const W = CAB.x1 - CAB.x0, D = CAB.z1 - CAB.z0, xc = (CAB.x0 + CAB.x1) / 2, zc = (CAB.z0 + CAB.z1) / 2;
    // shell: back wall with window, partition with door, side panel with window opening, ceiling, floor
    const back = new THREE.Shape(); back.moveTo(-W / 2, 0); back.lineTo(W / 2, 0); back.lineTo(W / 2, 1.92); back.lineTo(-W / 2, 1.92); back.closePath();
    const bh = new THREE.Path(); bh.moveTo(-0.15, 1.15); bh.lineTo(0.25, 1.15); bh.lineTo(0.25, 1.6); bh.lineTo(-0.15, 1.6); bh.closePath(); back.holes.push(bh);
    mk(new THREE.ExtrudeGeometry(back, { depth: 0.04, bevelEnabled: false }), paint, xc, F, CAB.z1 - 0.04, 0, 0, 0, g);
    const part = new THREE.Shape(); part.moveTo(0, 0); part.lineTo(D, 0); part.lineTo(D, 1.92); part.lineTo(0, 1.92); part.closePath();
    mk(new THREE.ExtrudeGeometry(part, { depth: 0.04, bevelEnabled: false }), paint, CAB.x0, F, CAB.z0, 0, -Math.PI / 2, 0, g);
    const sideS = new THREE.Shape(); sideS.moveTo(0, 0); sideS.lineTo(D, 0); sideS.lineTo(D, 1.92); sideS.lineTo(0, 1.92); sideS.closePath();
    const sw = new THREE.Path(); sw.moveTo(0.43, 0.84); sw.lineTo(1.32, 0.84); sw.lineTo(1.32, 1.73); sw.lineTo(0.43, 1.73); sw.closePath(); sideS.holes.push(sw);
    mk(new THREE.ExtrudeGeometry(sideS, { depth: 0.03, bevelEnabled: false }), paint, CAB.x1 - 0.02, F, CAB.z0, 0, -Math.PI / 2, 0, g);
    mk(new THREE.BoxGeometry(W, 0.04, D), paint, xc, F + 1.9, zc, 0, 0, 0, g);
    mk(new THREE.PlaneGeometry(W, D), rubber, xc, F + 0.005, zc, -Math.PI / 2, 0, 0, g);
    // front wall inner face around windscreen (covers interior liner)
    const fw = new THREE.Shape(); fw.moveTo(CAB.x0, F); fw.lineTo(CAB.x1, F); fw.lineTo(CAB.x1, F + 1.92); fw.lineTo(CAB.x0, F + 1.92); fw.closePath();
    const wh = new THREE.Path(); wh.moveTo(END_HOLES.right[0], 1.95); wh.lineTo(END_HOLES.right[1], 1.95); wh.lineTo(END_HOLES.right[1], 2.9); wh.lineTo(END_HOLES.right[0], 2.9); wh.closePath(); fw.holes.push(wh);
    mk(new THREE.ShapeGeometry(fw), paint, 0, 0, CAB.z0 + 0.02, 0, 0, 0, g);
    // window frame trims
    for (const [x, y, w, h] of [[(END_HOLES.right[0] + END_HOLES.right[1]) / 2, 1.93, 0.72, 0.05], [(END_HOLES.right[0] + END_HOLES.right[1]) / 2, 2.92, 0.72, 0.05], [END_HOLES.right[0] - 0.02, 2.425, 0.05, 1.0], [END_HOLES.right[1] + 0.02, 2.425, 0.05, 1.0]])
      mk(new THREE.BoxGeometry(w, h, 0.06), black, x, y, CAB.z0 + 0.04, 0, 0, 0, g);
    // sun visor (tinted roller blind)
    mk(new THREE.PlaneGeometry(0.7, 0.16), new THREE.MeshStandardMaterial({ color: 0x1a1408, transparent: true, opacity: 0.75, roughness: 0.3 }), 0.76, 2.82, CAB.z0 + 0.07, 0, 0, 0, g);

    // --- console desk ---
    mk(new THREE.BoxGeometry(W - 0.04, 0.8, 0.42), console_, xc, F + 0.4, CAB.z0 + 0.23, 0, 0, 0, g);
    const desk = mk(new RoundedBoxGeometry(W - 0.04, 0.06, 0.5, 2, 0.02), console_, xc, F + 0.83, CAB.z0 + 0.3, 0.22, 0, 0, g);
    void desk;
    mk(new THREE.BoxGeometry(W - 0.04, 0.035, 0.04), metal, xc, F + 0.79, CAB.z0 + 0.56, 0, 0, 0, g); // grab edge
    // tall instrument column left of windscreen, angled to driver
    const col = new THREE.Group(); col.position.set(CAB.x0 + 0.14, F + 0.85, CAB.z0 + 0.16); col.rotation.y = 0.62; g.add(col);
    mk(new RoundedBoxGeometry(0.27, 1.05, 0.16, 2, 0.02), console_, 0, 0.52, -0.06, 0, 0, 0, col);
    // speedometer
    this.speedCanvas = TX.makeCanvas(256, 256); this.speedTex = dial(this.speedCanvas);
    const gaugeMat = new THREE.MeshStandardMaterial({ map: this.speedTex, emissive: 0xffffff, emissiveMap: this.speedTex, emissiveIntensity: 0.55, roughness: 0.25 });
    mk(new THREE.CircleGeometry(0.1, 40), gaugeMat, 0, 0.86, 0.025, 0, 0, 0, col);
    mk(new THREE.TorusGeometry(0.104, 0.012, 8, 40), metal, 0, 0.86, 0.026, 0, 0, 0, col);
    this.brakeCanvas = TX.makeCanvas(256, 256); this.brakeTex = dial(this.brakeCanvas);
    const bMat = new THREE.MeshStandardMaterial({ map: this.brakeTex, emissive: 0xffffff, emissiveMap: this.brakeTex, emissiveIntensity: 0.35, roughness: 0.25 });
    mk(new THREE.CircleGeometry(0.075, 40), bMat, 0, 0.6, 0.025, 0, 0, 0, col);
    mk(new THREE.TorusGeometry(0.078, 0.01, 8, 40), metal, 0, 0.6, 0.026, 0, 0, 0, col);
    // indicator lamps
    this.lamps = {};
    [['doors', 0x29ff6a, -0.07], ['brake', 0xffb020, 0], ['atp', 0xff2a1a, 0.07]].forEach(([k, c, x]) => {
      const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 0.1 });
      mk(new THREE.CylinderGeometry(0.018, 0.02, 0.02, 16), m, x, 0.42, 0.03, Math.PI / 2, 0, 0, col); this.lamps[k] = m;
    });
    for (let i = 0; i < 6; i++) mk(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 8), metal, -0.08 + (i % 3) * 0.08, 0.25 + (i / 3 | 0) * 0.07, 0.03, Math.PI / 2 - 0.4, 0, 0, col); // toggles
    // operator display on desk
    this.dispCanvas = TX.makeCanvas(512, 192); this.dispTex = dial(this.dispCanvas);
    const dMat = new THREE.MeshStandardMaterial({ map: this.dispTex, emissive: 0xffffff, emissiveMap: this.dispTex, emissiveIntensity: 1.0, roughness: 0.15 });
    const dp = new THREE.Group(); dp.position.set(0.98, F + 0.92, CAB.z0 + 0.16); dp.rotation.set(-0.55, -0.15, 0); g.add(dp);
    mk(new RoundedBoxGeometry(0.31, 0.13, 0.04, 2, 0.01), black, 0, 0, -0.022, 0, 0, 0, dp);
    mk(new THREE.PlaneGeometry(0.28, 0.105), dMat, 0, 0, 0.001, 0, 0, 0, dp);
    // master controller (combined power/brake lever) on the left of the desk
    const mc = new THREE.Group(); mc.position.set(0.5, F + 0.88, CAB.z0 + 0.36); g.add(mc);
    mk(new RoundedBoxGeometry(0.16, 0.08, 0.3, 2, 0.02), console_, 0, 0, 0, 0, 0, 0, mc);
    const qc = TX.makeCanvas(128, 256), qg = qc.getContext('2d'); qg.fillStyle = '#1a1a1a'; qg.fillRect(0, 0, 128, 256); qg.fillStyle = '#ddd'; qg.font = 'bold 18px Helvetica';
    ['P4', 'P3', 'P2', 'P1', 'C', 'B1', 'B2', 'B3', 'B4', 'EB'].forEach((t, i) => { qg.fillStyle = i < 4 ? '#7fd1ff' : i === 4 ? '#fff' : i === 9 ? '#ff5040' : '#ffc040'; qg.fillText(t, 70, 22 + i * 24); qg.fillRect(40, 15 + i * 24, 22, 2); });
    qg.fillStyle = '#000'; qg.fillRect(18, 8, 10, 240);
    const qMat = new THREE.MeshStandardMaterial({ map: TX.tex(qc), roughness: 0.5, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.25 }); qMat.emissiveMap = qMat.map;
    mk(new THREE.PlaneGeometry(0.15, 0.28), qMat, 0, 0.041, 0, -Math.PI / 2, 0, 0, mc);
    this.lever = new THREE.Group(); this.lever.position.set(-0.04, 0.04, 0); mc.add(this.lever);
    mk(new THREE.CylinderGeometry(0.012, 0.014, 0.2, 10), metal, 0, 0.1, 0, 0, 0, 0, this.lever);
    mk(new RoundedBoxGeometry(0.12, 0.035, 0.035, 2, 0.012), black, 0, 0.2, 0, 0, 0, 0, this.lever);
    // brake-valve style handle + emergency plunger + horn
    const bv = new THREE.Group(); bv.position.set(1.08, F + 0.9, CAB.z0 + 0.38); g.add(bv);
    mk(new THREE.CylinderGeometry(0.06, 0.07, 0.06, 20), metal, 0, 0, 0, 0, 0, 0, bv);
    this.bvHandle = new THREE.Group(); this.bvHandle.position.y = 0.04; bv.add(this.bvHandle);
    mk(new THREE.BoxGeometry(0.03, 0.02, 0.2), metal, 0, 0, 0.09, 0, 0, 0, this.bvHandle);
    mk(new THREE.SphereGeometry(0.025, 12, 10), black, 0, 0, 0.2, 0, 0, 0, this.bvHandle);
    this.ebButton = mk(new THREE.CylinderGeometry(0.035, 0.03, 0.035, 20), red, 0.82, F + 0.9, CAB.z0 + 0.48, 0.22, 0, 0, g);
    mk(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 16), black, 0.7, F + 0.9, CAB.z0 + 0.5, 0.22, 0, 0, g);
    // door control panel on the side wall
    const dcp = new THREE.Group(); dcp.position.set(CAB.x1 - 0.05, F + 1.0, CAB.z0 + 1.1); dcp.rotation.y = -Math.PI / 2; g.add(dcp);
    mk(new RoundedBoxGeometry(0.22, 0.3, 0.05, 2, 0.01), console_, 0, 0, 0, 0, 0, 0, dcp);
    this.doorBtn = [0x2aff6a, 0xff3020].map((c, i) => { const m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 0.15 }); mk(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 16), m, 0, 0.07 - i * 0.12, 0.03, Math.PI / 2, 0, 0, dcp); return m; });
    // overhead panel with switches and dome light
    const oh = new THREE.Group(); oh.position.set(xc, F + 1.86, CAB.z0 + 0.22); oh.rotation.x = 0.35; g.add(oh);
    mk(new RoundedBoxGeometry(W - 0.1, 0.05, 0.3, 2, 0.015), console_, 0, 0, 0, 0, 0, 0, oh);
    for (let i = 0; i < 7; i++) mk(new THREE.CylinderGeometry(0.007, 0.007, 0.04, 6), metal, -0.33 + i * 0.11, -0.035, 0.06, 0.4, 0, 0, oh);
    for (let i = 0; i < 5; i++) mk(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 12), new THREE.MeshStandardMaterial({ color: 0x111, emissive: [0xff3020, 0x30ff60, 0xffb020, 0x30a0ff, 0xffffff][i], emissiveIntensity: 0.6 }), -0.25 + i * 0.12, -0.028, -0.08, 0, 0, 0, oh);
    // driver's seat
    const seat = new THREE.Group(); seat.position.set(0.8, F, CAB.z0 + 1.18); g.add(seat);
    mk(new THREE.CylinderGeometry(0.035, 0.05, 0.72, 12), metal, 0, 0.36, 0, 0, 0, 0, seat);
    mk(new RoundedBoxGeometry(0.44, 0.09, 0.42, 3, 0.04), seatMat, 0, 0.76, 0, 0, 0, 0, seat);
    mk(new RoundedBoxGeometry(0.42, 0.5, 0.08, 3, 0.04), seatMat, 0, 1.08, 0.2, -0.12, 0, 0, seat);
    // radio handset, extinguisher, clipboard
    mk(new RoundedBoxGeometry(0.06, 0.2, 0.05, 2, 0.02), black, CAB.x0 + 0.05, F + 1.35, CAB.z0 + 0.9, 0, 0, 0, g);
    mk(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 14), red, CAB.x1 - 0.12, F + 0.25, CAB.z1 - 0.14, 0, 0, 0, g);
    const clip = TX.makeCanvas(128, 160), cg = clip.getContext('2d'); cg.fillStyle = '#efefe6'; cg.fillRect(0, 0, 128, 160); cg.fillStyle = '#333'; cg.font = '10px monospace'; ['SVC 1 SB LOCAL', '34 St  dep 08:12', '28 St  08:13:30', '23 St  08:15:00', '18 St  08:16:30', '14 St  arr 08:18'].forEach((t, i) => cg.fillText(t, 6, 18 + i * 16));
    mk(new THREE.PlaneGeometry(0.16, 0.2), new THREE.MeshStandardMaterial({ map: TX.tex(clip), roughness: 0.8 }), CAB.x0 + 0.045, F + 1.15, CAB.z0 + 1.1, 0, Math.PI / 2, 0, g);
    // windscreen: smudged glass + subtle reflection layer of the illuminated instruments
    const wx = (END_HOLES.right[0] + END_HOLES.right[1]) / 2, ww = END_HOLES.right[1] - END_HOLES.right[0];
    const sm = TX.tex(TX.glassSmudge(), { srgb: false });
    mk(new THREE.PlaneGeometry(ww, 0.95), new THREE.MeshStandardMaterial({ color: 0x9aa4a8, alphaMap: sm, transparent: true, opacity: 0.1, roughness: 0.2, depthWrite: false }), wx, 2.425, CAB.z0 - 0.0, 0, 0, 0, g).castShadow = false;
    const rc = TX.makeCanvas(256, 256), rg = rc.getContext('2d');
    const glow = (x, y, r, c) => { const gr = rg.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); rg.fillStyle = gr; rg.fillRect(0, 0, 256, 256); };
    rg.fillStyle = '#000'; rg.fillRect(0, 0, 256, 256);
    glow(30, 210, 70, 'rgba(255,240,200,0.55)'); glow(40, 160, 40, 'rgba(255,240,200,0.35)'); glow(200, 235, 60, 'rgba(255,180,60,0.5)'); glow(120, 250, 90, 'rgba(160,170,180,0.25)');
    rg.fillStyle = 'rgba(200,210,220,0.10)'; rg.fillRect(0, 0, 256, 8); rg.fillRect(0, 0, 6, 256);
    this.reflMat = new THREE.MeshBasicMaterial({ map: TX.tex(rc), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6 });
    mk(new THREE.PlaneGeometry(ww, 0.95), this.reflMat, wx, 2.425, CAB.z0 + 0.003, 0, 0, 0, g).castShadow = false;
    // side window glass with reflection layer
    mk(new THREE.PlaneGeometry(0.89, 0.89), new THREE.MeshStandardMaterial({ color: 0x9aa4a8, alphaMap: sm, transparent: true, opacity: 0.18, depthWrite: false }), CAB.x1 + 0.03, F + 1.285, CAB.z0 + 0.875, 0, -Math.PI / 2, 0, g).castShadow = false;
    // exterior wiper
    this.wiper = new THREE.Group(); this.wiper.position.set(wx + 0.25, 1.98, CAB.z0 - 0.06); g.add(this.wiper);
    mk(new THREE.BoxGeometry(0.012, 0.6, 0.01), black, 0, 0.3, 0, 0, 0, 0, this.wiper); this.wiper.rotation.z = 1.25;
    // cab lighting: dim dome light casting shadows + instrument glow
    this.dome = new THREE.SpotLight(0xffe2b8, 1.6, 4, 1.1, 0.8, 2); this.dome.position.set(0.75, F + 1.86, CAB.z0 + 1.0);
    this.dome.castShadow = true; this.dome.shadow.mapSize.set(1024, 1024); this.dome.shadow.bias = -0.002; this.dome.shadow.camera.near = 0.05;
    const dt = new THREE.Object3D(); dt.position.set(0.7, F + 0.8, CAB.z0 + 0.2); g.add(this.dome, dt); this.dome.target = dt;
    this.glow = new THREE.PointLight(0xc8ffd8, 0.25, 1.2, 2); this.glow.position.set(CAB.x0 + 0.3, F + 1.7, CAB.z0 + 0.35); g.add(this.glow);
    mk(new THREE.CircleGeometry(0.06, 20), new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffe2b8, emissiveIntensity: 1.5 }), 0.75, F + 1.879, CAB.z0 + 1.0, Math.PI / 2, 0, 0, g);
    this.t = 0; this.lastDisp = 0;
  }
  update(dt, st) {
    this.t += dt;
    // lever: notch -5..4 maps to angle
    const target = -st.notch * 0.13;
    this.lever.rotation.x += (target - this.lever.rotation.x) * Math.min(1, dt * 14);
    this.bvHandle.rotation.y += ((st.notch < 0 ? -st.notch * 0.2 : 0) - this.bvHandle.rotation.y) * Math.min(1, dt * 10);
    this.lamps.doors.emissiveIntensity = st.doorsClosed ? 3 : 0.1;
    this.lamps.brake.emissiveIntensity = st.brakeCyl > 5 ? 3 : 0.1;
    this.lamps.atp.emissiveIntensity = st.atp ? (Math.sin(this.t * 12) > 0 ? 4 : 0.5) : 0.1;
    this.doorBtn[0].emissiveIntensity = st.canOpen ? 1.5 + Math.sin(this.t * 6) : 0.15;
    this.doorBtn[1].emissiveIntensity = st.doorsClosed ? 0.15 : 1.5;
    this.ebButton.position.y = CAB.eye.y - 1.4 + 0.9 - (st.notch === -5 ? 0.012 : 0);
    this.drawSpeed(st); this.drawBrake(st);
    if (this.t - this.lastDisp > 0.25) { this.lastDisp = this.t; this.drawDisplay(st); }
  }
  drawSpeed(st) {
    const c = this.speedCanvas, g = c.getContext('2d'), cx = 128, cy = 128;
    g.fillStyle = '#0b0d0c'; g.fillRect(0, 0, 256, 256);
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, max = 50, ang = v => a0 + (a1 - a0) * Math.min(v, max) / max;
    g.lineWidth = 10; g.strokeStyle = 'rgba(255,60,40,0.9)'; g.beginPath(); g.arc(cx, cy, 100, ang(st.limitMph), a1); g.stroke();
    g.strokeStyle = '#e8f3e0'; g.fillStyle = '#e8f3e0'; g.font = 'bold 20px Helvetica'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= max; v += 5) {
      const a = ang(v), r0 = v % 10 ? 98 : 90; g.lineWidth = v % 10 ? 2 : 4;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * 108, cy + Math.sin(a) * 108); g.stroke();
      if (v % 10 === 0) g.fillText(v, cx + Math.cos(a) * 72, cy + Math.sin(a) * 72);
    }
    g.font = '12px Helvetica'; g.fillText('MPH', cx, cy + 40);
    g.font = 'bold 26px monospace'; g.fillStyle = '#9dffb0'; g.fillText(st.mph.toFixed(0).padStart(2, '0'), cx, cy + 70);
    const a = ang(st.mph); g.strokeStyle = '#ffb030'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx - Math.cos(a) * 14, cy - Math.sin(a) * 14); g.lineTo(cx + Math.cos(a) * 95, cy + Math.sin(a) * 95); g.stroke();
    g.fillStyle = '#333'; g.beginPath(); g.arc(cx, cy, 10, 0, 7); g.fill();
    this.speedTex.needsUpdate = true;
  }
  drawBrake(st) {
    const c = this.brakeCanvas, g = c.getContext('2d'), cx = 128, cy = 128;
    g.fillStyle = '#efeadc'; g.fillRect(0, 0, 256, 256);
    const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2, ang = v => a0 + (a1 - a0) * v / 150;
    g.strokeStyle = '#222'; g.fillStyle = '#222'; g.font = 'bold 20px Helvetica'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let v = 0; v <= 150; v += 10) { const a = ang(v); g.lineWidth = v % 50 ? 2 : 4; g.beginPath(); g.moveTo(cx + Math.cos(a) * (v % 50 ? 100 : 92), cy + Math.sin(a) * (v % 50 ? 100 : 92)); g.lineTo(cx + Math.cos(a) * 110, cy + Math.sin(a) * 110); g.stroke(); if (v % 50 === 0) g.fillText(v, cx + Math.cos(a) * 74, cy + Math.sin(a) * 74); }
    g.font = '14px Helvetica'; g.fillText('BRAKE CYL  PSI', cx, cy + 50);
    const draw = (v, col, w) => { const a = ang(v); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 96, cy + Math.sin(a) * 96); g.stroke(); };
    draw(110, '#c02020', 3); draw(st.brakeCyl, '#111', 5);
    this.brakeTex.needsUpdate = true;
  }
  drawDisplay(st) {
    const c = this.dispCanvas, g = c.getContext('2d');
    g.fillStyle = '#050805'; g.fillRect(0, 0, 512, 192);
    g.fillStyle = '#ffb030'; g.font = 'bold 30px monospace';
    g.fillText(`NEXT ${st.nextName.toUpperCase()}`.slice(0, 26), 14, 40);
    g.font = '26px monospace'; g.fillText(`${st.distToStop.toFixed(0).padStart(4)} m   LIM ${st.limitMph} MPH`, 14, 88);
    g.fillText(`${st.notchLabel.padEnd(3)}  ${st.schedule}`, 14, 132);
    g.fillStyle = st.doorsClosed ? '#40ff80' : '#ff5050'; g.fillText(st.doorsClosed ? 'DOORS CLOSED' : 'DOORS OPEN', 14, 176);
    this.dispTex.needsUpdate = true;
  }
}
