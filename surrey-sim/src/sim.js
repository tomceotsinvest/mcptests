// Train physics + service logic. Class 455-style separate controllers: power 0–4 (camshaft notches),
// EP brake steps 0–3 plus Emergency. Guard operates the doors and gives the "ready to start" bell.
// Safety systems are simplified: AWS warnings at speed-reduction warning boards, overspeed intervention.
import { STATIONS, LENGTH, pathAt, speedLimitAt } from './route.js';
import { TRAIN_LEN } from './train.js';

const MPH = 2.23694;
const P_ACC = [0, 0.22, 0.4, 0.55, 0.66];      // m/s² at low speed per power notch (approx. 455 performance)
const B_DEC = [0, 0.33, 0.62, 0.9, 1.25];      // EP brake steps 1–3, [4] = emergency
const VMAX = 75 / MPH;
export const fmtClock = t => { t = Math.max(0, Math.round(t)); const h = t / 3600 | 0, m = (t / 60 | 0) % 60, s = t % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; };
export const DEPART_COBHAM = 10 * 3600 + 42 * 60;

// estimated timetable: an idealised run (full power to line speed, 0.65 m/s² braking) + 12 % recovery margin
function estimateRun(s0, s1) {
  let s = s0, v = 0, t = 0; const dt = 0.25;
  while (s < s1 - 0.5 && t < 2000) {
    const lim = Math.min(VMAX, speedLimitAt(s) / MPH, speedLimitAt(s + 200) / MPH + 3) - 0.6;
    const stopD = v * v / (2 * 0.65);
    let a;
    if (s1 - s <= stopD + 2) a = -Math.min(1.0, v * v / (2 * Math.max(0.5, s1 - s)));
    else if (v < lim - 0.5) a = P_ACC[4] * Math.min(1, 9 / Math.max(v, 9)); else if (v > lim + 0.5) a = -0.4; else a = 0;
    v = Math.max(0.3, v + a * dt); s += v * dt; t += dt;
  }
  return t;
}

export class Sim {
  constructor() { this.buildTimetable(); this.reset(); }
  buildTimetable() {
    this.sched = [{ arr: DEPART_COBHAM - 60, dep: DEPART_COBHAM }];
    for (let i = 1; i < STATIONS.length; i++) {
      const run = estimateRun(STATIONS[i - 1].stop, STATIONS[i].stop) * 1.12 + 10;
      const arr = Math.ceil((this.sched[i - 1].dep + run) / 30) * 30;
      this.sched.push({ arr, dep: arr + 60 });
    }
  }
  // trip: start at STATIONS[from], terminate at STATIONS[to] (set by the trip menu)
  setTrip(from, to) { this.from = Math.max(0, Math.min(from, STATIONS.length - 2)); this.to = Math.max(this.from + 1, Math.min(to, STATIONS.length - 1)); this.reset(); }
  reset() {
    const f = this.from ?? 0; if (this.to === undefined) this.to = STATIONS.length - 1;
    this.s = STATIONS[f].stop; this.v = 0; this.a = 0; this.realA = 0; this.aPrev = 0; this.lat = 0;
    this.power = 0; this.brake = 3; this.eb = false; this.notchFx = 0;
    this.door = 1; this.doorTarget = 1; this.doorHold = false; this.doorSide = STATIONS[f].side;
    this.stationIdx = f; this.nextIdx = f + 1; this.atStation = true; this.clock = this.sched[f].dep - 75;
    this.guard = 'boarding'; this.guardT = 0; this.rightAway = false;
    this.comfort = 100; this.stops = []; this.finished = false; this.events = []; this.distance = 0; this.reversing = false;
    this.overspeedT = 0; this.interventions = 0; this.wrongStarts = 0; this.ebUses = 0; this.awsMissed = 0;
    this.aws = { state: 'idle', t: 0 }; this.awsPassed = new Set(); this.sigPassed = new Set();
    this.boardingDone = false;
  }
  emit(e) { this.events.push(e); }
  get mph() { return this.v * MPH; }
  get limitMph() { let l = 999; for (let x = this.s; x >= this.s - TRAIN_LEN; x -= 10) l = Math.min(l, speedLimitAt(x)); return Math.min(l, speedLimitAt(this.s - TRAIN_LEN)); }
  nextLimitChange() { const cur = speedLimitAt(this.s); for (let x = this.s + 10; x < this.s + 2500; x += 10) { const l = speedLimitAt(x); if (l !== cur) return { d: x - this.s, mph: l }; } return null; }
  get nextStop() { return STATIONS[this.atStation ? this.stationIdx + 1 : this.nextIdx]; }
  get distToStop() { return this.nextStop ? this.nextStop.stop - this.s : 0; }
  get doorsClosed() { return this.door <= 0.001 && this.doorTarget === 0; }
  stopError() { const st = STATIONS[this.nextIdx]; return st ? this.s - st.stop : 0; }
  inPlatform() { const st = STATIONS[this.nextIdx]; return st && this.s <= st.s1 + 0.5 && this.s - TRAIN_LEN >= st.s0 - 0.5; }
  powerUp() { if (this.finished) return; if (this.brake > 0 || this.eb) { this.emit({ t: 'msg', m: 'Release the brake before taking power' }); return; } this.power = Math.min(4, this.power + 1); this.emit({ t: 'notch' }); }
  powerDown() { if (this.power > 0) { this.power--; this.emit({ t: 'notch' }); } }
  brakeUp() { if (this.finished) return; this.power = 0; if (this.brake < 3) { this.brake++; this.emit({ t: 'brakeStep' }); } }
  brakeDown() { if (this.eb) { if (this.v > 0.05) { this.emit({ t: 'msg', m: 'Emergency brake: wait until the train has stopped' }); return; } this.eb = false; this.brake = 3; this.emit({ t: 'brakeStep' }); return; } if (this.brake > 0) { this.brake--; this.emit({ t: 'brakeStep' }); } }
  emergency(reason) { if (!this.eb) { this.eb = true; this.power = 0; if (this.v > 0.5) { this.ebUses += reason ? 0 : 1; this.comfort -= 6; } this.emit({ t: 'eb', reason }); } }
  awsAck() { if (this.aws.state === 'warn') { this.aws = { state: 'acked', t: 0 }; this.emit({ t: 'awsAck' }); } }
  step(dt, input) {
    if (this.finished) { this.v = Math.max(0, this.v - 1.0 * dt); return; }
    this.clock += dt;
    // --- doors / guard
    if (this.doorTarget === 0 && this.doorHold && this.door > 0) { this.door = Math.min(1, this.door + dt / 1.2); if (this.door > 0.3) { this.doorTarget = 1; this.emit({ t: 'doorReopen' }); this.guardT = -3; } }
    else this.door += Math.sign(this.doorTarget - this.door) * Math.min(Math.abs(this.doorTarget - this.door), dt / 2.6);
    if (this.atStation && !this.finished) {
      this.guardT += dt;
      if (this.guard === 'boarding' && this.boardingDone && this.clock >= this.sched[this.stationIdx].dep - 8 && this.stationIdx < this.to) { this.guard = 'closing'; this.doorTarget = 0; this.guardT = 0; this.emit({ t: 'doorClose' }); }
      if (this.guard === 'closing' && this.doorTarget === 1) { this.guard = 'boarding'; }
      if (this.guard === 'closing' && this.doorsClosed && this.guardT > 4.5) { this.guard = 'ready'; this.rightAway = true; this.emit({ t: 'bell' }); }
    }
    if (!this.atStation && this.v < 0.05 && this.nextStop && !this.reversing && this.guard === 'running') {
      // stopped: guard checks the train is fully in the platform, then releases the doors
      if (this.inPlatform() && (this.brake > 0 || this.eb)) { this.guardT += dt; if (this.guardT > 2.2) this.arrive(); }
      else this.guardT = 0;
    }
    // departure
    if (this.atStation && this.power > 0 && this.v > 0.05 || (this.atStation && this.power > 0 && this.doorsClosed)) {
      if (!this.rightAway) { this.wrongStarts++; this.emit({ t: 'wrongStart' }); this.emergency('guard'); }
      else this.depart();
    }
    // --- AWS: warning at each speed-reduction warning board, acknowledge within 2.7 s
    for (const w of this.awsPoints || []) if (this.s >= w.s && w.s > this.s - 40 && !this.awsPassed.has(w.s)) { /* only on crossing it, not for magnets behind the start point */ this.awsPassed.add(w.s); if (w.warn) { this.aws = { state: 'warn', t: 0 }; this.emit({ t: 'awsHorn' }); } else { this.aws = { state: 'clear', t: 0 }; this.emit({ t: 'awsBell' }); } }
    if (this.aws.state === 'warn') { this.aws.t += dt; if (this.aws.t > 2.7) { this.awsMissed++; this.aws = { state: 'tripped', t: 0 }; this.emergency('aws'); } }
    // --- overspeed intervention (simplified)
    const lim = this.limitMph;
    if (this.mph > lim + 3) this.overspeedT += dt; else this.overspeedT = Math.max(0, this.overspeedT - dt * 2);
    if (this.mph > lim + 8 || this.overspeedT > 6) { if (!this.eb) { this.interventions++; this.emergency('overspeed'); } this.overspeedT = 0; }
    // --- traction / braking
    let power = this.power, brake = this.eb ? 4 : this.brake;
    if (!this.doorsClosed) power = 0;
    if (brake > 0) power = 0;
    const endS = STATIONS.at(-1).s1 + 30; if (this.s > endS) brake = 4;
    const g = pathAt(this.s - TRAIN_LEN / 2, {});
    let aT = 0;
    if (power > 0) aT = P_ACC[power] * Math.min(1, 9.5 / Math.max(this.v, 9.5)) * (this.v > VMAX ? 0 : 1);
    const aB = brake > 0 && this.v > 0.01 ? B_DEC[brake] : 0;
    const tau = brake === 4 ? 0.35 : 1.1; // EP brake application/release lag, camshaft progression
    this.aTrac = (this.aTrac || 0) + (aT - (this.aTrac || 0)) * Math.min(1, dt / 1.6);
    this.aBrk = (this.aBrk || 0) + (aB - (this.aBrk || 0)) * Math.min(1, dt / tau);
    const resist = this.v > 0.01 ? 0.011 + 0.00045 * this.v + 0.00019 * this.v * this.v : 0;
    let acc = this.aTrac - this.aBrk - resist - 9.81 * g.grade;
    if (this.v <= 0.01 && acc < 0 && (brake > 0 || Math.abs(9.81 * g.grade) < 0.05)) acc = 0;
    // fictional assist: creep back after an overrun
    if (input.reverse && this.v < 0.05 && !this.atStation && this.nextStop && this.stopError() > 0.3) { this.s -= 0.7 * dt; this.reversing = true; this.comfort -= dt * 0.4; }
    else this.reversing = false;
    const vOld = this.v;
    this.v = Math.max(0, this.v + acc * dt);
    if (vOld > 0.2 && this.v === 0 && this.aBrk > 0.7) { this.comfort -= Math.min(5, (this.aBrk - 0.7) * 9); this.emit({ t: 'jolt' }); }
    this.s += this.v * dt; this.distance += this.v * dt;
    this.brakeCyl = this.aBrk / 1.25 * 3.6; // bar (approx.)
    const realA = (this.v - vOld) / dt; this.jerk = (realA - this.aPrev) / dt; this.aPrev = realA; this.realA = realA;
    this.lat = Math.max(0, this.v * this.v * Math.abs(g.curv) - 0.65); // uncompensated by cant (~100 mm)
    const disc = Math.max(0, Math.abs(realA) - 0.95) * 1.6 + Math.max(0, this.lat - 0.7) * 1.5;
    this.comfort = Math.max(0, this.comfort - disc * dt * 3);
  }
  arrive() {
    const st = STATIONS[this.nextIdx], err = this.stopError(), arrDelta = this.clock - this.sched[this.nextIdx].arr;
    this.stops.push({ name: st.short, err, arrDelta, acc: Math.max(0, 100 - Math.abs(err) * 9), punct: Math.max(0, 100 - Math.max(0, Math.abs(arrDelta) - 15) * 0.9) });
    this.stationIdx = this.nextIdx; this.atStation = true; this.doorSide = st.side; this.doorTarget = 1; this.guard = 'boarding'; this.guardT = 0; this.rightAway = false; this.boardingDone = false;
    this.emit({ t: 'doorOpen' }); this.emit({ t: 'arrive', idx: this.stationIdx });
    if (this.stationIdx === this.to) this.emit({ t: 'terminal' });
  }
  depart() {
    this.atStation = false; this.nextIdx = this.stationIdx + 1; this.guard = 'running'; this.guardT = 0; this.rightAway = false;
    const dd = this.clock - this.sched[this.stationIdx].dep; if (this.stops.length) this.stops.at(-1).depDelta = dd;
    this.emit({ t: 'depart', idx: this.stationIdx });
  }
  results() {
    const n = this.stops.length || 1;
    const acc = this.stops.reduce((a, s) => a + s.acc, 0) / n, punct = this.stops.reduce((a, s) => a + s.punct, 0) / n;
    const safety = Math.max(0, 100 - this.interventions * 20 - this.wrongStarts * 25 - this.awsMissed * 20 - this.ebUses * 5);
    return { acc, punct, comfort: this.comfort, safety, total: acc * 0.3 + punct * 0.25 + this.comfort * 0.25 + safety * 0.2 };
  }
}
void LENGTH;
