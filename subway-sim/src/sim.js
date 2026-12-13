// Simplified train physics + service logic (fictional controls & safety systems).
import { STATIONS, pathAt, stationAt } from './route.js';
import { TRAIN_LEN } from './train.js';

const MPH = 2.23694;
const P_ACC = [0, 0.38, 0.62, 0.86, 1.1];   // m/s² max tractive accel per power notch
const B_DEC = [0, 0.4, 0.7, 1.0, 1.3, 1.75]; // per brake notch, [5] = emergency
export const NOTCH_LABEL = n => n > 0 ? 'P' + n : n === 0 ? 'C' : n === -5 ? 'EB' : 'B' + -n;
export const SCHEDULE_START = 8 * 3600 + 12 * 60;
export const fmtClock = t => { t = Math.max(0, Math.round(t)); const h = t / 3600 | 0, m = (t / 60 | 0) % 60, s = t % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; };

export class Sim {
  constructor() { this.reset(); }
  reset() {
    this.s = STATIONS[0].stop; this.v = 0; this.a = 0; this.aPrev = 0; this.jerk = 0; this.lat = 0;
    this.notch = -2; this.atp = false; this.atpEvents = 0; this.brakeCyl = 60;
    this.door = 1; this.doorTarget = 1; this.doorHold = false; // start with doors open at 34 St
    this.stationIdx = 0; this.nextIdx = 1; this.atStation = true; this.clock = SCHEDULE_START - 40; this.departed = false;
    this.comfort = 100; this.stops = []; this.finished = false; this.events = []; this.reversing = false; this.distance = 0;
    // fictional timetable: run time from distance + dwell
    this.sched = [{ arr: SCHEDULE_START - 30, dep: SCHEDULE_START }];
    for (let i = 1; i < STATIONS.length; i++) { const d = STATIONS[i].stop - STATIONS[i - 1].stop, arr = this.sched[i - 1].dep + Math.round(d / 10.5 + 12); this.sched.push({ arr, dep: arr + 25 }); }
  }
  emit(e) { this.events.push(e); }
  get mph() { return this.v * MPH; }
  get limitMph() { return stationAt(this.s, 0) || stationAt(this.s - TRAIN_LEN, 0) ? 20 : 30; }
  get nextStop() { return STATIONS[this.atStation ? this.stationIdx + 1 : this.nextIdx]; }
  get distToStop() { return this.nextStop ? this.nextStop.stop - this.s : 0; }
  get doorsClosed() { return this.door <= 0.001 && this.doorTarget === 0; }
  stopError() { const st = STATIONS[this.nextIdx]; return st ? this.s - st.stop : 0; }
  canOpen() { if (this.v > 0.05 || !this.nextStop || this.atStation) return false; const e = this.stopError(); return e > -6 && e < 4; }
  notchUp() { if (this.finished) return; if (this.notch === -5) this.notch = -4; else this.notch = Math.min(4, this.notch + 1); }
  notchDown() { if (this.finished) return; this.notch = Math.max(-4, this.notch - 1); }
  emergency() { if (this.notch !== -5 && this.v > 0.5) { this.comfort -= 8; this.emit({ t: 'eb' }); } this.notch = -5; }
  openDoors() {
    if (this.atStation && this.doorTarget === 0 && !this.finished) { this.doorTarget = 1; this.emit({ t: 'doorOpen' }); return true; }
    if (!this.canOpen()) { if (this.v < 0.05 && this.nextStop && Math.abs(this.stopError()) < 40) this.emit({ t: 'msg', m: this.stopError() > 0 ? 'Overran stopping point — hold X to back up slowly' : 'Not at platform — move closer to the 10 marker' }); return false; }
    const st = this.nextStop, err = this.stopError();
    const arrDelta = this.clock - this.sched[this.nextIdx].arr;
    this.stops.push({ name: st.short, err, arrDelta, acc: Math.max(0, 100 - Math.abs(err) * 14), punct: Math.max(0, 100 - Math.max(0, Math.abs(arrDelta) - 5) * 1.5) });
    this.stationIdx = this.nextIdx; this.atStation = true; this.doorTarget = 1; this.emit({ t: 'doorOpen' }); this.emit({ t: 'arrive', idx: this.stationIdx });
    if (this.stationIdx === STATIONS.length - 1) this.emit({ t: 'terminal' });
    return true;
  }
  closeDoors() { if (this.doorTarget === 1 && this.stationIdx < STATIONS.length - 1) { this.doorTarget = 0; this.emit({ t: 'doorClose' }); } }
  step(dt, input) {
    if (this.finished) { this.v = Math.max(0, this.v - 1.2 * dt); return; }
    this.clock += dt;
    // doors (held open while a passenger is in the doorway)
    if (this.doorTarget === 0 && this.doorHold) { if (this.door < 0.6) this.emit({ t: 'doorReopen' }); this.door = Math.min(1, this.door + dt / 1.0); }
    else this.door += Math.sign(this.doorTarget - this.door) * Math.min(Math.abs(this.doorTarget - this.door), dt / 2.4);
    if (this.atStation && this.doorsClosed && this.stationIdx < STATIONS.length - 1 && !this.departedFrom) { this.departedFrom = true; }
    if (this.atStation && this.doorsClosed && this.notch > 0) { // departure
      this.atStation = false; this.departedFrom = false; this.nextIdx = this.stationIdx + 1;
      const dd = this.clock - this.sched[this.stationIdx].dep; this.stops.length && (this.stops[this.stops.length - 1].depDelta = dd);
      this.emit({ t: 'depart', idx: this.stationIdx });
    }
    // automatic safety (fictional ATP): overspeed / end-of-service protection / door interlock
    const lim = this.limitMph, over = this.mph > lim + 2;
    if (over && !this.atp) { this.atp = true; this.atpEvents++; this.emit({ t: 'atp' }); }
    if (this.atp && this.mph < lim - 1) this.atp = false;
    let notch = this.notch;
    if (this.atp) notch = Math.min(notch, -3);
    const endS = STATIONS[STATIONS.length - 1].stop; // overrun protection past the final stop
    if (this.s > endS + 2 && this.v > 0) notch = Math.min(notch, this.s > endS + 6 ? -5 : -3);
    if (!this.doorsClosed) notch = Math.min(notch, -2);
    // target acceleration
    let aT;
    if (notch > 0) aT = P_ACC[notch] * Math.min(1, 8.5 / Math.max(this.v, 8.5));
    else aT = -B_DEC[-notch] * (this.v > 0.01 ? 1 : 0);
    const g = pathAt(this.s, {});
    const resist = this.v > 0.01 ? 0.012 + 0.0006 * this.v + 0.00028 * this.v * this.v : 0;
    const jerkLim = notch === -5 ? 3.0 : 0.95;
    const da = aT - this.a; this.a += Math.sign(da) * Math.min(Math.abs(da), jerkLim * dt);
    let acc = this.a - resist - 9.81 * g.grade;
    if (this.v <= 0.01 && notch <= 0) acc = Math.max(0, acc) * 0; // brakes hold the train
    // creep backwards to fix an overrun (fictional assist)
    if (input.reverse && this.v < 0.05 && this.nextStop && this.stopError() > 0.2 && !this.atStation) { this.s -= 0.8 * dt; this.reversing = true; this.comfort -= dt * 0.5; }
    else this.reversing = false;
    const vOld = this.v;
    this.v = Math.max(0, this.v + acc * dt);
    if (vOld > 0.15 && this.v === 0 && this.a < -0.75) { this.comfort -= Math.min(6, (-this.a - 0.75) * 8); this.emit({ t: 'jolt' }); }
    if (this.v === 0) this.a = Math.max(this.a, notch > 0 ? this.a : 0) * (notch > 0 ? 1 : 0.0);
    this.s += this.v * dt; this.distance += this.v * dt;
    this.brakeCyl += ((notch < 0 ? (-notch / 5) * 110 : (this.v < 0.01 ? 60 : 0)) - this.brakeCyl) * Math.min(1, dt * 3);
    // comfort: longitudinal accel, jerk and lateral accel on curves
    const realA = (this.v - vOld) / dt; this.jerk = (realA - this.aPrev) / dt; this.aPrev = realA;
    this.lat = this.v * this.v * Math.abs(g.curv);
    const disc = Math.max(0, Math.abs(realA) - 1.05) * 1.6 + Math.max(0, this.lat - 0.6) * 2;
    this.comfort = Math.max(0, this.comfort - disc * dt * 3);
    this.realA = realA;
  }
  results() {
    const n = this.stops.length || 1;
    const acc = this.stops.reduce((a, s) => a + s.acc, 0) / n, punct = this.stops.reduce((a, s) => a + s.punct, 0) / n;
    const safety = Math.max(0, 100 - this.atpEvents * 15);
    return { acc, punct, comfort: this.comfort, safety, total: (acc * 0.35 + punct * 0.2 + this.comfort * 0.3 + safety * 0.15) };
  }
}
