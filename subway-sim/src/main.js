import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { STATIONS, ROUTE_START, pathAt, stationAt } from './route.js';
import { buildTrackAndTunnel } from './world.js';
import { buildStations } from './stations.js';
import { Train, makeTrainMaterials, CAR, TRAIN_LEN } from './train.js';
import { Cab, CAB } from './cab.js';
import { Sim, NOTCH_LABEL, fmtClock } from './sim.js';
import { Passengers } from './passengers.js';
import { Audio } from './audio.js';
import { setAniso } from './textures.js';
import { buildOutdoor, outdoorness } from './outdoor.js';
import { CUT } from './route.js';
// Out-of-frustum = unlit for directional/spot shadows, so sunlight never leaks into the tunnels
// beyond the sun's shadow box (inside the box, tunnel ceilings cast the shadow).
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {\n\t\tfloat shadow = 1.0;',
  'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {\n\t\tfloat shadow = 0.0;');

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, +(params.get('pr') || 1.5)));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setAniso(renderer.capabilities.getMaxAnisotropy());

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020202);
scene.fog = new THREE.FogExp2(0x060505, 0.0105);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.25;
const hemi = new THREE.HemisphereLight(0x55606a, 0x1a1410, 0.35); scene.add(hemi);

const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.03, 700);
buildTrackAndTunnel(scene);
const stations = buildStations(scene);
const M = makeTrainMaterials();
const train = new Train(scene, M);
const cab = new Cab(train.cars[0]);
const sim = new Sim();
const pax = new Passengers(scene, train, stations);
const audio = new Audio();
const outdoor = buildOutdoor(scene);
scene.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
const FOG_DARK = new THREE.Color(0x060505), FOG_DAY = new THREE.Color(0xa9c0da);
let exposure = 1.05, oCamS = 0;
// pool of station lights shared by the two stations nearest the train (constant light count = no shader recompiles)
const pool = []; for (let i = 0; i < 12; i++) { const l = new THREE.PointLight(0xf2f4ff, 0, 34, 1.7); scene.add(l); pool.push(l); }
// interior light following the passenger-view car
const paxLight = new THREE.PointLight(0xf4f4ff, 0, 9, 1.5); paxLight.position.set(0, 3.0, 0); train.cars[1].add(paxLight);

// --- post-processing: MSAA target + bloom ---
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.32, 0.5, 0.92); composer.addPass(bloom);
composer.addPass(new OutputPass());
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// --- input / camera ---
const keys = {}; let view = params.get('cam') || 'cab', look = { yaw: 0, pitch: -0.06 }, orbit = { yaw: 2.4, pitch: 0.12, r: 11 }, hudOn = true, muted = false, dragging = false;
const VIEWS = { cab: { yaw: 0, pitch: -0.06 }, pax: { yaw: Math.PI, pitch: -0.05 } };
addEventListener('keydown', e => {
  if (e.repeat && !['KeyX'].includes(e.code)) return; keys[e.code] = true;
  if (!started) return;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') sim.notchUp();
  if (e.code === 'KeyS' || e.code === 'ArrowDown') sim.notchDown();
  if (e.code === 'Space') { sim.emergency(); e.preventDefault(); }
  if (e.code === 'KeyO') sim.openDoors();
  if (e.code === 'KeyC') { if (pax.busy()) toast('Boarding in progress — doors will close when it is clear'); sim.closeDoors(); }
  if (e.code === 'Digit1') setView('cab'); if (e.code === 'Digit2') setView('pax'); if (e.code === 'Digit3') setView('ext');
  if (e.code === 'KeyH') { hudOn = !hudOn; document.getElementById('hud').classList.toggle('hidden', !hudOn); }
  if (e.code === 'KeyM') { muted = !muted; audio.setMuted(muted); toast(muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'KeyR' && sim.finished) restart();
});
addEventListener('keyup', e => { keys[e.code] = false; });
function setView(v) { view = v; if (VIEWS[v]) Object.assign(look, VIEWS[v]); toast({ cab: 'Driving cab', pax: 'Passenger car', ext: 'Outside view: drag to orbit, scroll to zoom' }[v]); }
canvas.addEventListener('mousedown', () => { if (!started) return; if (view === 'ext') dragging = true; else canvas.requestPointerLock?.(); });
addEventListener('mouseup', () => (dragging = false));
addEventListener('mousemove', e => {
  if (view === 'ext' && dragging) { orbit.yaw -= e.movementX * 0.005; orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + e.movementY * 0.004, -0.15, 0.9); }
  else if (document.pointerLockElement === canvas) {
    look.yaw -= e.movementX * 0.0022; look.pitch = THREE.MathUtils.clamp(look.pitch - e.movementY * 0.0022, -1.0, 0.8);
    if (view === 'cab') look.yaw = THREE.MathUtils.clamp(look.yaw, -1.9, 1.9);
  }
});
addEventListener('wheel', e => { if (view === 'ext') orbit.r = THREE.MathUtils.clamp(orbit.r + e.deltaY * 0.01, 4, 30); });

// --- HUD ---
const $ = id => document.getElementById(id);
let toastT = 0; function toast(m) { $('h-msg').textContent = m; $('h-msg').classList.add('show'); toastT = 3.5; }
const total = STATIONS.at(-1).stop - STATIONS[0].stop;
$('h-ticks').innerHTML = STATIONS.map(s => `<span style="left:${(s.stop - STATIONS[0].stop) / total * 100}%"><i>${s.street}</i></span>`).join('');
$('h-notch').innerHTML = [4, 3, 2, 1, 0, -1, -2, -3, -4, -5].map(n => `<b class="${n > 0 ? 'p' : n < 0 ? (n === -5 ? 'e' : 'b') : ''}" data-n="${n}">${NOTCH_LABEL(n)}</b>`).join('');
const notchEls = [...document.querySelectorAll('#h-notch b')];
function hud() {
  const nx = sim.nextStop;
  $('h-speed').textContent = sim.mph.toFixed(0); $('h-limit').textContent = sim.limitMph;
  $('h-next').textContent = sim.finished ? 'Service complete' : sim.atStation ? STATIONS[sim.stationIdx].name : nx ? nx.name : '—';
  const d = Math.max(0, total - (sim.s - STATIONS[0].stop));
  $('h-dist').textContent = sim.atStation ? (sim.stationIdx === STATIONS.length - 1 ? 'Terminal stop. Doors open.' : `At platform · ${pax.busy() ? 'boarding…' : 'ready to close doors'} · ${(d / 1000).toFixed(2)} km to go`)
    : `${Math.max(0, sim.distToStop).toFixed(0)} m to stop · ${(d / 1000).toFixed(2)} km to go`;
  $('h-bar').style.width = `${THREE.MathUtils.clamp((sim.s - STATIONS[0].stop) / total, 0, 1) * 100}%`;
  $('h-clock').textContent = fmtClock(sim.clock);
  const tgt = sim.atStation ? sim.sched[sim.stationIdx].dep : sim.sched[sim.nextIdx]?.arr;
  const delta = sim.atStation ? 0 : sim.clock - tgt;
  $('h-sched').textContent = sim.atStation ? `dep ${fmtClock(tgt).slice(3)}` : `arr ${fmtClock(tgt).slice(3)}`;
  $('h-pax').textContent = `${pax.onboard()}${sim.atStation && !sim.finished ? ` · ${pax.waitingAt(sim.stationIdx)} waiting` : ''}`;
  $('h-comfort').textContent = `${sim.comfort.toFixed(0)}%`;
  $('h-score').textContent = sim.stops.length > 1 ? sim.results().total.toFixed(0) : '—';
  notchEls.forEach(el => el.classList.toggle('on', +el.dataset.n === sim.notch));
  void delta;
}
function showResults() {
  const r = sim.results();
  $('results').innerHTML = `<h1>Service complete</h1><p>34 St–Penn Station → 14 St · ${(sim.distance / 1000).toFixed(2)} km · ${fmtClock(sim.clock - sim.sched[0].dep).slice(3)} running time</p>
  <table><tr><th>Stop</th><th>Stop error</th><th>Arrival</th><th>Accuracy</th></tr>${sim.stops.map(s => `<tr><td>${s.name}</td><td>${s.err >= 0 ? '+' : ''}${s.err.toFixed(1)} m</td><td>${s.arrDelta >= 0 ? '+' : ''}${s.arrDelta.toFixed(0)} s</td><td>${s.acc.toFixed(0)}</td></tr>`).join('')}</table>
  <p>Stopping accuracy <b>${r.acc.toFixed(0)}</b> · Punctuality <b>${r.punct.toFixed(0)}</b> · Comfort <b>${r.comfort.toFixed(0)}</b> · Safety <b>${r.safety.toFixed(0)}</b> (${sim.atpEvents} overspeed interventions)</p>
  <h1 style="font-size:40px">${r.total.toFixed(0)} <span style="font-size:14px;color:#9aa3a0">/ 100</span></h1><button id="again">Restart service (R)</button>`;
  $('results').classList.remove('hidden'); $('again').onclick = restart;
}
function restart() { sim.reset(); pax.populate(); $('results').classList.add('hidden'); announced = {}; started = true; serviced = -1; }

// --- events from the sim → audio/announcements/passengers ---
let announced = {}, serviced = -1;
function handleEvents() {
  for (const e of sim.events) {
    if (e.t === 'doorOpen') { audio.doors(true); }
    if (e.t === 'doorClose') { audio.doors(false); const nx = STATIONS[sim.stationIdx + 1]; setTimeout(() => audio.say(`Please stand clear of the doors. Next stop, ${spoken(nx)}.`), 120); }
    if (e.t === 'doorReopen') toast('Doors reopened: passenger in the doorway');
    if (e.t === 'arrive') { const st = STATIONS[e.idx]; audio.say(e.idx === STATIONS.length - 1 ? `This is ${spoken(st)}. This train is now out of service. Thank you for riding with us.` : `This is ${spoken(st)}. Transfer here for street level exits.`); toast(`Arrived ${st.name}: stop error ${sim.stopError() >= 0 ? '+' : ''}${sim.stopError().toFixed(1)} m`); }
    if (e.t === 'depart') { const nx = STATIONS[e.idx + 1]; setTimeout(() => audio.say(`This is a downtown 1 local. The next stop is ${spoken(nx)}.`), 4000); }
    if (e.t === 'atp') toast('Overspeed: automatic brake applied');
    if (e.t === 'eb') toast('Emergency brake applied');
    if (e.t === 'jolt') toast('Harsh stop: ease the brake as you stop');
    if (e.t === 'msg') toast(e.m);
    if (e.t === 'terminal') setTimeout(() => { sim.finished = true; showResults(); }, 9000);
  }
  sim.events.length = 0;
}
const spoken = st => !st ? 'the next station' : st.id === '34' ? '34th Street, Penn Station' : `${st.street}th Street`.replace('23th', '23rd').replace('28th', '28th');

// --- main loop ---
let started = false, last = performance.now(), envI = 0.25, frame = 0;
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), P = {};
const susp = { y: 0, vy: 0, pitch: 0, roll: 0 };
if (params.has('s')) { sim.s = +params.get('s'); sim.atStation = false; sim.door = 0; sim.doorTarget = 0; sim.notch = 0; sim.nextIdx = STATIONS.findIndex(st => st.stop > sim.s); sim.v = +(params.get('v') || 0); }
if (params.has('yaw')) look.yaw = +params.get('yaw');
if (params.has('pitch')) look.pitch = +params.get('pitch');
if (params.has('oyaw')) orbit.yaw = +params.get('oyaw');
if (params.has('or')) orbit.r = +params.get('or');
if (params.has('opitch')) orbit.pitch = +params.get('opitch');
$('go').onclick = () => { $('start').classList.add('hidden'); started = true; try { audio.start(); } catch (e) { console.warn(e); } if (sim.atStation) { audio.say('This is a downtown 1 local. Please let passengers off the train first.'); } };
if (params.has('auto')) { $('start').classList.add('hidden'); started = true; }

const TS = +(params.get('ts') || 1);
const fly = params.get('fly')?.split(',').map(Number);
function updateCamera(dt) {
  if (fly) { camera.position.set(fly[0], fly[1], -fly[2]); camera.rotation.set(fly[4] || 0, fly[3] || 0, 0, 'YXZ'); camera.fov = 70; camera.updateProjectionMatrix(); return; }
  const a = sim.realA || 0;
  // suspension: spring-damper driven by accel + speed-scaled track irregularity
  const rough = (Math.sin(sim.s * 2.1) * 0.5 + Math.sin(sim.s * 5.3 + 1) * 0.3 + Math.sin(sim.s * 11.7) * 0.2) * Math.min(1, sim.v / 10);
  susp.vy += (-(susp.y) * 60 - susp.vy * 7 + rough * 0.9) * dt; susp.y += susp.vy * dt;
  susp.pitch += ((-a * 0.012) - susp.pitch) * Math.min(1, dt * 3);
  pathAt(sim.s - 3, P); susp.roll += ((-P.curv * sim.v * sim.v * 0.05) - susp.roll) * Math.min(1, dt * 2);
  const vib = sim.v > 0.2 ? (Math.random() - 0.5) * 0.0018 * Math.min(1, sim.v / 8) : 0;
  if (view === 'cab' || view === 'pax') {
    const car = view === 'cab' ? train.cars[0] : train.cars[1];
    const eye = view === 'cab' ? CAB.eye : new THREE.Vector3(-0.85, CAR.floor + 1.22, -0.2);
    camera.position.copy(eye).add(tmpV.set(0, susp.y * 0.6 + vib, 0)).applyMatrix4(car.matrixWorld);
    car.getWorldQuaternion(tmpQ);
    camera.quaternion.copy(tmpQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(look.pitch + susp.pitch + vib, look.yaw, susp.roll, 'YXZ')));
    camera.fov = view === 'cab' ? 70 : 72;
  } else {
    const car = train.cars[0]; const c = tmpV.set(0, 2.0, -2).applyMatrix4(car.matrixWorld);
    pathAt(sim.s - 5, P);
    const off = new THREE.Vector3(Math.sin(orbit.yaw) * Math.cos(orbit.pitch), Math.sin(orbit.pitch), Math.cos(orbit.yaw) * Math.cos(orbit.pitch)).multiplyScalar(orbit.r);
    const pos = c.clone().add(off);
    // keep the camera inside the tunnel/station box
    const sCam = -pos.z; pathAt(sCam, P); const st = stationAt(sCam, -2);
    const uMax = st ? 1.58 + stations[STATIONS.indexOf(st)].S.W - 0.4 : 1.9, uMin = -12.5;
    const u = (pos.x - P.x) * Math.cos(P.yaw); pos.x = P.x + THREE.MathUtils.clamp(u, uMin, uMax);
    pos.y = THREE.MathUtils.clamp(pos.y, P.y + 0.3, P.y + (st ? stations[STATIONS.indexOf(st)].S.ceil - 0.3 : 4.0));
    camera.position.lerp(pos, frame < 3 ? 1 : Math.min(1, dt * 6)); camera.lookAt(c); camera.fov = 60;
  }
  camera.updateProjectionMatrix();
}
function updateLights(dt) {
  const s = sim.s;
  const near = stations.map((x, i) => ({ x, i, d: Math.max(x.st.start - s - 40, s - TRAIN_LEN - x.st.end, 0) })).sort((a, b) => a.d - b.d).slice(0, 2);
  let k = 0;
  for (const n of near) for (const p of n.x.lights) { const l = pool[k++]; if (!l) break; l.position.copy(p); l.intensity = n.d < 400 ? 22 * n.x.S.lux : 0; }
  const inSt = stationAt(s + 30, 0) || stationAt(s - 10, 0);
  // daylight: camera outdoorness drives eye adaptation + haze; train outdoorness drives sky fill on the train
  const oCam = outdoorness(-camera.position.z); oCamS += (oCam - oCamS) * Math.min(1, dt * 1.5);
  const oTrain = Math.max(0, Math.min(s, CUT.b) - Math.max(s - TRAIN_LEN, CUT.a)) / TRAIN_LEN;
  const nearCut = -camera.position.z > CUT.a - 260 && -camera.position.z < CUT.b + 260;
  outdoor.sun.intensity = nearCut ? 5.5 : 0; outdoor.update(dt, camera.position, nearCut);
  exposure += ((1.05 - 0.42 * oCamS) - exposure) * Math.min(1, dt * 0.9); renderer.toneMappingExposure = exposure;
  scene.fog.color.copy(FOG_DARK).lerp(FOG_DAY, oCamS); scene.fog.density = 0.0105 - 0.0085 * oCamS;
  envI += ((inSt ? 0.42 : 0.12) + 0.5 * Math.max(oCamS, oTrain) - envI) * Math.min(1, dt * 1.2); scene.environmentIntensity = envI;
  hemi.intensity = (inSt ? 0.45 : 0.18) + 0.9 * oTrain;
  paxLight.intensity = view === 'pax' ? 1.2 : 0;
  cab.reflMat.opacity = inSt ? 0.25 : 0.6;
  return { outdoor: oCamS, inTunnel: !inSt && oCamS < 0.5, stationNear: Math.max(0, 1 - near[0].d / 120) * (sim.atStation ? 1 : 0.7) };
}
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * TS; last = now; frame++;
  if (started) {
    sim.doorHold = pax.inDoorway();
    const n = 4 * Math.ceil(TS); for (let i = 0; i < n; i++) sim.step(dt / n, { reverse: keys.KeyX });
    handleEvents();
  }
  train.doorOpen = sim.door;
  train.update(sim.s, 0);
  if (started && sim.atStation && sim.door > 0.85 && serviced !== sim.stationIdx) { pax.service(sim.stationIdx); serviced = sim.stationIdx; }
  pax.update(dt, sim, sim.s);
  cab.update(dt, { notch: sim.notch, doorsClosed: sim.doorsClosed, brakeCyl: sim.brakeCyl, atp: sim.atp, canOpen: sim.canOpen(), mph: sim.mph, limitMph: sim.limitMph, nextName: sim.nextStop ? sim.nextStop.short : 'END', distToStop: Math.max(0, sim.distToStop), notchLabel: NOTCH_LABEL(sim.notch), schedule: fmtClock(sim.clock) });
  const env = updateLights(dt); env.view = view;
  audio.update(dt, sim, env);
  updateCamera(dt);
  if (frame % 6 === 0) hud();
  if (toastT > 0 && (toastT -= dt) <= 0) $('h-msg').classList.remove('show');
  composer.render(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
window.game = { sim, train, pax, camera, renderer, scene, setView, look, orbit, stations, start: () => $('go').click() };
void ROUTE_START;
