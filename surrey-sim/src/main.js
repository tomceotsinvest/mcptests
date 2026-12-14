import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadRoute, STATIONS, LENGTH, pathAt, speedLimitAt, stationAt, R } from './route.js';
import { findCrossings, buildLanduseTexture, buildTerrain, buildRoads, CROSSINGS, groundAt } from './terrain.js';
import { trackMaterials, buildTrack, buildRailBridges, buildStructures, buildLevelCrossings, updateLevelCrossings, buildLineside } from './track.js';
import { buildStations } from './stations.js';
import { buildBuildings, buildTrees } from './scenery.js';
import { mergeStatic } from './merge.js';
import { buildSky } from './sky.js';
import { Train, CAR, TRAIN_LEN } from './train.js';
import { Cab, CAB } from './cab.js';
import { Sim, fmtClock } from './sim.js';
import { Passengers } from './passengers.js';
import { Audio } from './audio.js';
import { setAniso } from './textures.js';

const params = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, +(params.get('pr') || 1.5)));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setAniso(renderer.capabilities.getMaxAnisotropy());
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xc9d5df, 0.00072);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 6000);

// ---- build the world (yielding so the loading text updates) ----
const tick = (msg) => new Promise(r => { $('load-msg').textContent = msg; requestAnimationFrame(() => setTimeout(r, 0)); });
const T0 = performance.now();
await tick('Loading route data…');
await loadRoute();
findCrossings();
await tick('Painting land use…'); buildLanduseTexture();
await tick('Shaping terrain and earthworks…'); buildTerrain(scene);
await tick('Laying roads…'); { const n0 = scene.children.length; buildRoads(scene); for (const o of scene.children.slice(n0)) if (o.isGroup) mergeStatic(o, [], 350); }
await tick('Laying track…'); trackMaterials(); { const n0 = scene.children.length; buildTrack(scene); for (const o of scene.children.slice(n0)) if (o.isGroup) mergeStatic(o, [], 300); }
// static world groups get baked into one mesh per material (draw-call budget)
const bake = (fn) => { const n0 = scene.children.length; const r = fn(); for (const o of scene.children.slice(n0)) if (o.isGroup) mergeStatic(o); return r; };
bake(() => buildRailBridges(scene));
await tick('Building bridges and lineside…'); bake(() => buildStructures(scene)); const lcs = buildLevelCrossings(scene); const lineside = bake(() => buildLineside(scene));
await tick('Building stations…'); const stations = bake(() => buildStations(scene));
await tick('Raising houses…'); buildBuildings(scene);
await tick('Planting trees…'); const trees = buildTrees(scene);
await tick('Preparing the train…');
const sky = buildSky(scene, renderer);
const train = new Train(scene);
const cab = new Cab(train.cars[0]);
for (const car of train.cars) mergeStatic(car, [...car.userData.wheels, ...car.userData.doorLeaves, cab.brakeHandle, cab.powerHandle]);
const sim = new Sim();
const pax = new Passengers(scene, train);
const audio = new Audio();
// AWS: clear bell at each signal's magnet, warning horn at each speed-reduction warning board (600 m before)
sim.awsPoints = lineside.signals.map(s => ({ s: s.aws, warn: false }));
{ let prev = speedLimitAt(1); for (let s = 5; s < LENGTH; s += 5) { const l = speedLimitAt(s); if (l < prev) sim.awsPoints.push({ s: s - 600, warn: true }); prev = l; } sim.awsPoints.sort((a, b) => a.s - b.s); }
const buildMs = Math.round(performance.now() - T0);
console.log('build ms', buildMs, 'trees', trees.userData.count);

// ---- post-processing ----
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.18, 0.4, 0.95); composer.addPass(bloom);
composer.addPass(new OutputPass());
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ---- input ----
const keys = {}; let view = params.get('cam') || 'cab', hudOn = true, muted = false, dragging = false;
const _camW = new THREE.Vector3();
const look = { yaw: 0, pitch: -0.07 }, orbit = { yaw: 2.5, pitch: 0.18, r: 16 };
const VIEWS = { cab: { yaw: 0.0, pitch: -0.07 }, pax: { yaw: -1.25, pitch: -0.05 } };
let lineCam = null;
addEventListener('keydown', e => {
  if (e.repeat && !['KeyX'].includes(e.code)) return; keys[e.code] = true;
  if (!started) return;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') sim.powerUp();
  if (e.code === 'KeyS' || e.code === 'ArrowDown') sim.powerDown();
  if (e.code === 'KeyE' || e.code === 'ArrowRight') sim.brakeUp();
  if (e.code === 'KeyQ' || e.code === 'ArrowLeft') sim.brakeDown();
  if (e.code === 'Space') { sim.emergency(); e.preventDefault(); }
  if (e.code === 'KeyZ') sim.awsAck();
  if (e.code === 'KeyH') { audio.horn(e.shiftKey); hornAt = sim.s; }
  if (e.code === 'Digit1') setView('cab'); if (e.code === 'Digit2') setView('pax'); if (e.code === 'Digit3') setView('ext'); if (e.code === 'Digit4') setView('line');
  if (e.code === 'KeyN') { mmBig.classList.toggle('open'); drawMinimap(); }
  if (e.code === 'Tab') { hudOn = !hudOn; $('hud').classList.toggle('hidden', !hudOn); e.preventDefault(); }
  if (e.code === 'KeyM') { muted = !muted; audio.setMuted(muted); toast(muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'KeyR' && sim.finished) restart();
});
addEventListener('keyup', e => { keys[e.code] = false; });
function setView(v) { view = v; lineCam = null; if (VIEWS[v]) Object.assign(look, VIEWS[v]); toast({ cab: 'Driving cab', pax: 'Passenger saloon (car 2)', ext: 'Outside view: drag to orbit, scroll to zoom', line: 'Lineside camera' }[v]); }
canvas.addEventListener('mousedown', () => { if (!started) return; if (view === 'ext') dragging = true; else if (view !== 'line') canvas.requestPointerLock?.(); });
addEventListener('mouseup', () => (dragging = false));
addEventListener('mousemove', e => {
  if (view === 'ext' && dragging) { orbit.yaw -= e.movementX * 0.005; orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + e.movementY * 0.004, -0.05, 1.2); }
  else if (document.pointerLockElement === canvas) { look.yaw -= e.movementX * 0.0022; look.pitch = THREE.MathUtils.clamp(look.pitch - e.movementY * 0.0022, -1.0, 0.8); if (view === 'cab') look.yaw = THREE.MathUtils.clamp(look.yaw, -2.2, 2.2); }
});
addEventListener('wheel', e => { if (view === 'ext') orbit.r = THREE.MathUtils.clamp(orbit.r + e.deltaY * 0.02, 5, 80); });

// ---- HUD ----
let toastT = 0; function toast(m) { $('h-msg').textContent = m; $('h-msg').classList.add('show'); toastT = 4; }
let S0 = STATIONS[0].stop, total = STATIONS.at(-1).stop - S0;
function setTicks() { // progress bar covers the chosen trip only
  S0 = STATIONS[sim.from ?? 0].stop; total = STATIONS[sim.to].stop - S0;
  $('h-ticks').innerHTML = STATIONS.slice(sim.from ?? 0, sim.to + 1).map(s => `<span style="left:${(s.stop - S0) / total * 100}%"><i title="${s.name}">${s.code}</i></span>`).join('');
}
setTicks();
$('h-power').innerHTML = [0, 1, 2, 3, 4].map(n => `<b data-n="${n}">${n ? n : 'OFF'}</b>`).join('');
$('h-brake').innerHTML = [0, 1, 2, 3, 4].map(n => `<b data-n="${n}" class="${n === 4 ? 'e' : ''}">${n === 0 ? 'REL' : n === 4 ? 'EMER' : n}</b>`).join('');
const pEls = [...document.querySelectorAll('#h-power b')], bEls = [...document.querySelectorAll('#h-brake b')];
const GUARD = { boarding: 'Doors open: passengers boarding', closing: 'Guard closing doors', ready: 'Right away (2 bells): you may depart', running: '' };
function hud() {
  const nx = sim.nextStop;
  $('h-speed').textContent = sim.mph.toFixed(0); $('h-limit').textContent = sim.limitMph;
  const nl = sim.nextLimitChange(); $('h-nextlim').textContent = nl ? `${nl.mph} in ${nl.d >= 1000 ? (nl.d / 1000).toFixed(1) + ' km' : Math.round(nl.d / 10) * 10 + ' m'}` : '—';
  $('h-next').textContent = sim.finished ? 'Session complete' : sim.atStation ? STATIONS[sim.stationIdx].name : nx ? nx.name : '—';
  const d = Math.max(0, STATIONS[sim.to].stop - sim.s);
  $('h-dist').textContent = sim.atStation ? (sim.stationIdx === sim.to ? `End of session: ${STATIONS[sim.to].name}` : GUARD[sim.guard] + (pax.busy() ? '…' : '')) : `${Math.max(0, sim.distToStop).toFixed(0)} m to stop marker · ${(d / 1000).toFixed(2)} km to go`;
  $('h-bar').style.width = `${THREE.MathUtils.clamp((sim.s - S0) / total, 0, 1) * 100}%`;
  $('h-clock').textContent = fmtClock(sim.clock);
  const tgt = sim.atStation ? sim.sched[sim.stationIdx].dep : sim.sched[sim.nextIdx]?.arr;
  $('h-sched').textContent = tgt ? `${sim.atStation ? 'dep' : 'arr'} ${fmtClock(tgt).slice(0, 5)}` : '—';
  if (!sim.atStation && tgt) { const eta = (sim.clock + Math.max(0, sim.distToStop) / Math.max(sim.v, 8)) - tgt; $('h-late').textContent = Math.abs(eta) < 30 ? 'on time' : eta > 0 ? `${Math.round(eta / 60 * 10) / 10} min late` : `${Math.round(-eta / 60 * 10) / 10} min early`; } else $('h-late').textContent = '';
  $('h-pax').textContent = `${pax.onboard()}${sim.atStation && !sim.finished ? ` · ${pax.waitingAt(sim.stationIdx)} waiting` : ''}`;
  $('h-comfort').textContent = `${sim.comfort.toFixed(0)}%`;
  $('h-score').textContent = sim.stops.length > 1 ? sim.results().total.toFixed(0) : '—';
  pEls.forEach(el => el.classList.toggle('on', +el.dataset.n === sim.power));
  bEls.forEach(el => el.classList.toggle('on', +el.dataset.n === (sim.eb ? 4 : sim.brake)));
  $('h-aws').className = sim.aws.state === 'warn' ? 'warn' : sim.aws.state === 'tripped' ? 'trip' : '';
  $('h-aws').textContent = sim.aws.state === 'warn' ? 'AWS WARNING: press Z' : sim.aws.state === 'tripped' ? 'AWS brake demand' : 'AWS';
}
function showResults() {
  const r = sim.results();
  $('results').innerHTML = `<h1>Session complete</h1><p>${STATIONS[sim.from].name} → ${STATIONS[sim.to].name} · ${(sim.distance / 1000).toFixed(2)} km · ${fmtClock(sim.clock - sim.sched[sim.from].dep).slice(3)} running time</p>
  <table><tr><th>Stop</th><th>From marker</th><th>Arrival vs timetable</th><th>Accuracy</th></tr>${sim.stops.map(s => `<tr><td>${s.name}</td><td>${s.err >= 0 ? '+' : ''}${s.err.toFixed(1)} m</td><td>${s.arrDelta >= 0 ? '+' : ''}${s.arrDelta.toFixed(0)} s</td><td>${s.acc.toFixed(0)}</td></tr>`).join('')}</table>
  <p>Stopping <b>${r.acc.toFixed(0)}</b> · Punctuality <b>${r.punct.toFixed(0)}</b> · Comfort <b>${r.comfort.toFixed(0)}</b> · Safety <b>${r.safety.toFixed(0)}</b> (${sim.interventions} overspeed, ${sim.awsMissed} AWS, ${sim.wrongStarts} early starts)</p>
  <h1 style="font-size:40px">${r.total.toFixed(0)} <span style="font-size:14px;color:#9aa3a0">/ 100</span></h1><button id="again">Drive again (R)</button>`;
  $('results').classList.remove('hidden'); $('again').onclick = restart;
}
function restart() { $('results').classList.add('hidden'); started = false; showMenu(); } // back to the trip menu

// ---- sim events → sound, announcements, passengers ----
let serviced = -1, hornAt = -1e9;
const spoken = st => st ? st.name.replace('&', 'and').replace("d'Abernon", 'Dabernon') : '';
function handleEvents() {
  for (const e of sim.events) {
    if (e.t === 'notch') audio.click();
    if (e.t === 'brakeStep') audio.brakeStep();
    if (e.t === 'doorOpen') audio.doorAlarm(true);
    if (e.t === 'doorClose') audio.doorAlarm(false);
    if (e.t === 'doorReopen') toast('Doors reopened: passenger in the doorway');
    if (e.t === 'bell') { audio.guardBell(); toast('Two bells from the guard: right away'); }
    if (e.t === 'wrongStart') toast('You took power before the guard gave the right away!');
    if (e.t === 'awsBell') audio.awsBell();
    if (e.t === 'awsHorn') { audio.awsHorn(true); toast('AWS warning: speed reduction ahead. Press Z to acknowledge'); }
    if (e.t === 'awsAck') audio.awsHorn(false);
    if (e.t === 'arrive') { const st = STATIONS[e.idx]; toast(`${st.name}: ${sim.stopError() >= 0 ? '+' : ''}${sim.stopError().toFixed(1)} m from the 8-car marker`); setTimeout(() => audio.say(e.idx === sim.to ? `This is ${spoken(st)}. This train terminates here.` : `This is ${spoken(st)}.`), 1500); }
    if (e.t === 'depart') { const nx = STATIONS[e.idx + 1]; setTimeout(() => audio.say(`The next station is ${spoken(nx)}.`), 6000); }
    if (e.t === 'eb') { audio.awsHorn(false); toast(e.reason === 'overspeed' ? 'Overspeed: brake demand' : e.reason === 'aws' ? 'AWS not acknowledged: brake demand. Release with Q once stopped' : e.reason === 'guard' ? 'Emergency brake: no right away from the guard' : 'Emergency brake applied'); }
    if (e.t === 'jolt') toast('Harsh stop: ease off the brake as the train comes to a stand');
    if (e.t === 'msg') toast(e.m);
    if (e.t === 'terminal') setTimeout(() => { sim.finished = true; showResults(); }, 10000);
  }
  sim.events.length = 0;
}

// ---- camera ----
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), P = {};
const susp = { y: 0, vy: 0, pitch: 0, roll: 0 };
const fly = params.get('fly')?.split(',').map(Number);
function updateCamera(dt) {
  if (fly) { camera.position.set(fly[0], fly[1], fly[2]); camera.rotation.set(fly[4] || 0, fly[3] || 0, 0, 'YXZ'); camera.updateProjectionMatrix(); return; }
  const a = sim.realA || 0;
  const rough = (Math.sin(sim.s * 1.3) * 0.5 + Math.sin(sim.s * 3.7 + 1) * 0.3 + Math.sin(sim.s * 9.1) * 0.2) * Math.min(1, sim.v / 15);
  susp.vy += (-susp.y * 50 - susp.vy * 6 + rough * 0.6) * dt; susp.y += susp.vy * dt;
  susp.pitch += ((-a * 0.01) - susp.pitch) * Math.min(1, dt * 3);
  pathAt(sim.s - 3, P); susp.roll += ((-P.curv * sim.v * sim.v * 0.03) - susp.roll) * Math.min(1, dt * 2);
  const vib = sim.v > 0.2 ? (Math.random() - 0.5) * 0.0012 * Math.min(1, sim.v / 15) : 0;
  if (view === 'cab' || view === 'pax') {
    const car = view === 'cab' ? train.cars[0] : train.cars[1];
    const eye = view === 'cab' ? CAB.eye : new THREE.Vector3(0.0, CAR.floor + 1.62, 1.2);
    camera.position.copy(eye).add(tmpV.set(0, susp.y * 0.5 + vib, 0)).applyMatrix4(car.matrixWorld);
    car.getWorldQuaternion(tmpQ);
    camera.quaternion.copy(tmpQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(look.pitch + susp.pitch + vib, look.yaw, susp.roll, 'YXZ')));
    camera.fov = view === 'cab' ? 70 : 68; camera.near = 0.05;
  } else if (view === 'ext') {
    const c = tmpV.set(0, 2.2, -2).applyMatrix4(train.cars[0].matrixWorld);
    const yaw0 = P.yaw;
    const off = new THREE.Vector3(Math.sin(orbit.yaw + yaw0) * Math.cos(orbit.pitch), Math.sin(orbit.pitch), Math.cos(orbit.yaw + yaw0) * Math.cos(orbit.pitch)).multiplyScalar(orbit.r);
    const pos = c.clone().add(off);
    camera.position.copy(pos); camera.lookAt(c); camera.fov = 55; camera.near = 0.2;
  } else if (view === 'line') {
    // trackside camera placed ahead of the train; jumps forward once the train has passed
    if (!lineCam || sim.s - TRAIN_LEN > lineCam.s + 30) { const s = Math.min(LENGTH - 5, sim.s + 260 + Math.random() * 120); pathAt(s, P); const u = (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 6); const lx = P.x + P.rx * u, lz = P.z + P.rz * u; lineCam = { s, pos: new THREE.Vector3(lx, Math.max(P.y + 1.7 + Math.random() * 2, groundAt(lx, lz) + 1.7), lz) }; }
    camera.position.copy(lineCam.pos); camera.lookAt(tmpV.set(0, 2, -6).applyMatrix4(train.cars[0].matrixWorld)); camera.fov = 45; camera.near = 0.2;
  }
  camera.updateProjectionMatrix();
}

// ---- main loop ----
let started = false, last = performance.now(), frame = 0, time = 0;
if (params.has('s')) { sim.s = +params.get('s'); sim.atStation = false; sim.door = 0; sim.doorTarget = 0; sim.brake = 0; sim.guard = 'running'; sim.nextIdx = STATIONS.findIndex(st => st.stop > sim.s - 1); sim.v = +(params.get('v') || 0) / 2.23694; sim.clock = sim.sched[Math.max(0, sim.nextIdx - 1)].dep + 30; for (const w of sim.awsPoints) if (w.s < sim.s) sim.awsPassed.add(w.s); }
if (params.has('yaw')) look.yaw = +params.get('yaw'); if (params.has('pitch')) look.pitch = +params.get('pitch');
if (params.has('oyaw')) orbit.yaw = +params.get('oyaw'); if (params.has('or')) orbit.r = +params.get('or'); if (params.has('opitch')) orbit.pitch = +params.get('opitch');
$('loading').classList.add('hidden'); $('start').classList.remove('hidden');
// ---- minimap: bottom-left, centred on the train; click to expand to the whole route ----
const MAP = (() => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of R.path) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 -= 500; x1 += 500; y0 -= 500; y1 += 500;
  const k = 2600 / Math.max(x1 - x0, y1 - y0), W = Math.ceil((x1 - x0) * k), H = Math.ceil((y1 - y0) * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const X = x => (x - x0) * k, Y = y => (y1 - y) * k;
  const poly = (p, close) => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); if (close) g.closePath(); };
  g.fillStyle = '#e4e8dc'; g.fillRect(0, 0, W, H);
  const AC = { wood: '#b9d0a2', scrub: '#c9d7ad', grass: '#cfe0b8', field: '#dde5c4', water: '#a9c8e6', res: '#e9e4dc', urban: '#e2dcd6', parking: '#dddddd' };
  for (const a of R.areas) if (AC[a.k]) { poly(a.p, true); g.fillStyle = AC[a.k]; g.fill(); }
  g.fillStyle = '#cfc6bb'; for (const b of R.buildings) { poly(b.p, true); g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  const RW = { motorway: 3.2, trunk: 3, primary: 2.6, secondary: 2.2, tertiary: 1.9, residential: 1.3, unclassified: 1.3 };
  for (const r of R.roads) { const w = RW[r.h]; if (!w) continue; poly(r.pts); g.strokeStyle = r.h === 'trunk' || r.h === 'primary' ? '#f2c98a' : '#ffffff'; g.lineWidth = w; g.stroke(); }
  g.strokeStyle = '#6d6d6d'; g.lineWidth = 1.2; for (const t of R.tracks) { poly(t.pts); g.stroke(); }
  poly(R.path); g.strokeStyle = '#c8102e'; g.lineWidth = 3.2; g.stroke();
  return { c, X, Y, k };
})();
const mmEl = $('minimap'), mmBig = $('mapbig'), _mp = {};
function drawTrain(g, px, py, yaw, r) { g.save(); g.translate(px, py); g.rotate(-yaw); g.fillStyle = '#1f4b9c'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.62, r * 0.75); g.lineTo(0, r * 0.38); g.lineTo(-r * 0.62, r * 0.75); g.closePath(); g.fill(); g.stroke(); g.restore(); }
function stationDots(g, tx, ty, sc, labels) {
  STATIONS.forEach((st, i) => { pathAt(st.mid, _mp); const x = tx(MAP.X(_mp.x)), y = ty(MAP.Y(-_mp.z)); const inTrip = i >= sim.from && i <= sim.to;
    g.fillStyle = inTrip ? '#fff' : '#bbb'; g.strokeStyle = inTrip ? '#c8102e' : '#777'; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 5 * sc, 0, 7); g.fill(); g.stroke();
    if (labels) { g.font = `600 ${13 * sc}px Helvetica, Arial`; g.fillStyle = '#16233f'; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 4; g.strokeText(st.name, x + 9 * sc, y - 7 * sc); g.fillText(st.name, x + 9 * sc, y - 7 * sc); } });
}
function drawMinimap() {
  pathAt(sim.s, _mp); const cx = MAP.X(_mp.x), cy = MAP.Y(-_mp.z), yaw = _mp.yaw;
  if (!mmBig.classList.contains('open')) {
    const g = mmEl.getContext('2d'), S = mmEl.width, span = 1400 * MAP.k; // ~1.4 km across
    g.clearRect(0, 0, S, S); g.drawImage(MAP.c, cx - span / 2, cy - span / 2, span, span, 0, 0, S, S);
    const sc = S / span; stationDots(g, x => (x - cx) * sc + S / 2, y => (y - cy) * sc + S / 2, S / 220, true);
    drawTrain(g, S / 2, S / 2, yaw, S * 0.05);
  } else {
    const g = mmBig.getContext('2d'), Wc = mmBig.width, Hc = mmBig.height, sc = Math.min(Wc / MAP.c.width, Hc / MAP.c.height), ox = (Wc - MAP.c.width * sc) / 2, oy = (Hc - MAP.c.height * sc) / 2;
    g.fillStyle = '#e4e8dc'; g.fillRect(0, 0, Wc, Hc); g.drawImage(MAP.c, ox, oy, MAP.c.width * sc, MAP.c.height * sc);
    stationDots(g, x => ox + x * sc, y => oy + y * sc, Wc / 1100, true);
    drawTrain(g, ox + cx * sc, oy + cy * sc, yaw, Wc / 70);
    g.font = `600 ${Wc / 55}px Helvetica, Arial`; g.fillStyle = '#16233f'; g.fillText(`${STATIONS[sim.from].name} → ${STATIONS[sim.to].name}`, Wc * 0.03, Hc * 0.05);
    g.font = `${Wc / 85}px Helvetica, Arial`; g.fillText('Click the map to close · © OpenStreetMap contributors', Wc * 0.03, Hc * 0.05 + Wc / 45);
  }
}
function sizeMaps() { const d = Math.min(2, devicePixelRatio || 1); mmEl.width = mmEl.height = Math.round(190 * d); const s = Math.min(innerWidth, innerHeight) * 0.9; mmBig.width = Math.round(s * d * (innerWidth > innerHeight ? 1.3 : 1)); mmBig.height = Math.round(s * d); mmBig.style.width = mmBig.width / d + 'px'; mmBig.style.height = mmBig.height / d + 'px'; }
sizeMaps(); addEventListener('resize', sizeMaps);
mmEl.addEventListener('click', e => { e.stopPropagation(); mmBig.classList.add('open'); drawMinimap(); });
mmBig.addEventListener('click', e => { e.stopPropagation(); mmBig.classList.remove('open'); });
for (const el of [mmEl, mmBig]) el.addEventListener('mousedown', e => e.stopPropagation());

// ---- trip menu: choose where to start and where to finish ----
function fillTripMenu() {
  const opts = (sel) => STATIONS.map((st, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${st.name}</option>`).join('');
  $('trip-from').innerHTML = opts(sim.from ?? 0); $('trip-to').innerHTML = opts(sim.to ?? STATIONS.length - 1);
  const check = () => { const f = +$('trip-from').value, t = +$('trip-to').value, ok = t > f;
    $('go').disabled = !ok; $('trip-info').textContent = ok ? `${t - f} stop${t - f > 1 ? 's' : ''} · ${((STATIONS[t].stop - STATIONS[f].stop) / 1000).toFixed(1)} km` : 'Choose a destination further towards London than the start.'; };
  $('trip-from').onchange = $('trip-to').onchange = check; check();
}
function startTrip(f, t) {
  sim.setTrip(f, t); pax.populate(sim.from, sim.to); serviced = -1; setTicks(); train.update(sim.s);
  for (const w of sim.awsPoints) if (w.s < sim.s) sim.awsPassed.add(w.s);
  $('start').classList.add('hidden'); started = true;
}
function showMenu() { fillTripMenu(); $('start').classList.remove('hidden'); }
fillTripMenu();
$('go').onclick = () => {
  startTrip(+$('trip-from').value, +$('trip-to').value);
  try { audio.start(); } catch (e) { console.warn(e); }
  audio.say(`This is the service to London Waterloo. The next station is ${spoken(STATIONS[sim.nextIdx])}.`);
};
if (params.has('auto')) { if (params.has('from') || params.has('to')) startTrip(+(params.get('from') || 0), +(params.get('to') || STATIONS.length - 1)); $('start').classList.add('hidden'); started = true; }
const TS = +(params.get('ts') || 1);
let lcSound = 0;
// adaptive resolution: if frames run slow (e.g. a laptop on battery) drop the pixel ratio, raise it again when there is headroom
const PR_MAX = Math.min(devicePixelRatio, +(params.get('pr') || 1.5)), PR_MIN = Math.min(PR_MAX, 0.75);
let prNow = PR_MAX, ftAcc = 0, ftN = 0;
function adaptRes(ms) {
  if (params.has('pr')) return; ftAcc += Math.min(ms, 100); if (++ftN < 90) return;
  const avg = ftAcc / ftN; ftAcc = ftN = 0; let next = prNow;
  if (avg > 21 && prNow > PR_MIN) next = Math.max(PR_MIN, prNow - 0.25); else if (avg < 13 && prNow < PR_MAX) next = Math.min(PR_MAX, prNow + 0.25);
  if (next !== prNow) { prNow = next; renderer.setPixelRatio(prNow); composer.setPixelRatio(prNow); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); }
}
function loop(now) {
  adaptRes(now - last);
  const dt = Math.min(0.05, (now - last) / 1000) * TS; last = now; frame++; time += dt;
  if (started) {
    sim.doorHold = pax.inDoorway();
    const n = 4 * Math.ceil(TS); for (let i = 0; i < n; i++) sim.step(dt / n, { reverse: keys.KeyX });
    handleEvents();
  }
  train.doorSide = sim.doorSide; train.doorOpen = sim.door;
  train.update(sim.s);
  if (started && sim.atStation && sim.door > 0.9 && serviced !== sim.stationIdx) { pax.service(sim.stationIdx); serviced = sim.stationIdx; }
  pax.update(dt, sim);
  updateLevelCrossings(lcs, sim.s, sim.s - TRAIN_LEN, dt, time);
  cab.update(dt, { power: sim.power, brake: sim.brake, eb: sim.eb, doorsClosed: sim.doorsClosed, brakeCyl: sim.brakeCyl || 0, mph: sim.mph, limit: sim.limitMph, awsYellow: sim.aws.state === 'warn' || sim.aws.state === 'acked' || sim.aws.state === 'tripped', intervention: sim.eb && sim.v > 0.1 });
  updateCamera(dt);
  if (frame % 10 === 0) trees.userData.update(camera.getWorldPosition(_camW));
  sky.update(camera, tmpV.set(0, 0, -45).applyQuaternion(camera.quaternion).add(camera.position));
  // level-crossing alarm audible as the train approaches
  const lc = lcs.find(l => !l.foot && Math.abs(l.s - sim.s) < 500);
  lcSound = lc ? Math.max(0, 1 - Math.abs(lc.s - camera.position.distanceTo(camera.position) - sim.s) / 500) : 0;
  if (lc && lc.down > 0.05) audio.lcAlarm(true, 0.03 * Math.max(0, 1 - Math.abs(lc.s - sim.s) / 400)); else audio.lcAlarm(false, 0);
  const nearSt = stationAt(sim.s, 60);
  audio.update(dt, sim, { view, stationNear: nearSt ? 1 : 0, road: CROSSINGS.some(c => !c.foot && Math.abs(c.s - sim.s) < 120) ? 1 : 0 });
  if (frame % 6 === 0) hud();
  if (frame % 6 === 3) drawMinimap();
  if (toastT > 0 && (toastT -= dt) <= 0) $('h-msg').classList.remove('show');
  composer.render(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
window.game = { info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }), sim, train, pax, camera, renderer, scene, setView, look, orbit, stations, lcs, buildMs, ready: true, start: () => $('go').click() };
void lcSound; void hornAt;
