// Timetables, traffic model, fleet requirement and vehicle block (duty) building.
import { S, parseHHMM, DAY, hourOf, dayType } from './state.js';
import { runtimeProfile, deadheadTime } from './routing.js';

/** Traffic speed factor (1 = free flow) by hour of day and day type. */
export function trafficFactor(h, dt) {
  const g = (mu, sd) => Math.exp(-(((h - mu) / sd) ** 2) / 2);
  if (dt === 'wk') return 1 - 0.06 * (h > 6.5 && h < 20 ? 1 : 0) - 0.24 * g(8.1, 0.8) - 0.26 * g(17.4, 1.0) - 0.06 * g(13, 1.5);
  if (dt === 'sa') return 1 - 0.08 * (h > 9 && h < 19 ? 1 : 0) - 0.12 * g(13.5, 2.2);
  return 1 - 0.05 * (h > 10 && h < 18 ? 1 : 0) - 0.06 * g(14, 2.0);
}

/** Buses-per-hour for a route at hour h on a day type. */
export function bphAt(route, h, dt) {
  const d = route.sched?.[dt];
  if (!d || !d.on) return 0;
  const first = parseHHMM(d.first) / 3600, last = parseHHMM(d.last) / 3600;
  if (h < first || h > last + 0.01) return 0;
  const { peakAM, peakPM } = S.net.settings;
  if (dt === 'wk' && ((h >= peakAM[0] && h < peakAM[1]) || (h >= peakPM[0] && h < peakPM[1]))) return +d.peak || 0;
  if (h >= 19) return +d.eve || 0;
  if (h < 7) return Math.min(+d.off || 0, Math.max(+d.eve || 0, 1));
  return +d.off || 0;
}

export function periodName(h, dt) {
  const { peakAM, peakPM } = S.net.settings;
  if (dt === 'wk' && h >= peakAM[0] && h < peakAM[1]) return 'AM peak';
  if (dt === 'wk' && h >= peakPM[0] && h < peakPM[1]) return 'PM peak';
  if (h >= 19) return 'Evening';
  if (h < 7) return 'Early';
  return 'Off-peak';
}

/** Generate departure times (seconds from midnight) for one direction. */
export function departures(route, dt) {
  const d = route.sched?.[dt];
  if (!d || !d.on) return [];
  const first = parseHHMM(d.first), last = parseHHMM(d.last);
  const out = []; let t = first, guard = 0;
  while (t <= last && guard++ < 500) {
    out.push(Math.round(t / 60) * 60);
    const bph = bphAt(route, t / 3600, dt);
    if (!bph) { // gap in service: jump to next hour with service
      let h = Math.floor(t / 3600) + 1; while (h < 24 && !bphAt(route, h, dt)) h++;
      if (h >= 24) break; t = h * 3600; continue;
    }
    t += 3600 / bph;
  }
  return out;
}

/** Endpoints (stop ids) of route patterns. */
export function patternEnds(route, rt) {
  const res = {};
  for (const dir of ['out', 'in']) {
    const p = rt?.patterns?.[dir];
    if (p) res[dir] = { from: p.stops[0].id, to: p.stops[p.stops.length - 1].id };
  }
  return res;
}

/**
 * Fleet requirement per period from cycle time and headway.
 * rt: runtime object for route with patterns. Returns rows [{period, bph, headway, cycle, buses}].
 */
export function fleetRequirement(route, rt, dt = 'wk') {
  if (!rt?.patterns?.out) return { rows: [], pvr: 0 };
  const lay = (route.sched.layover || 0) * 60;
  const samples = dt === 'wk' ? [[6, 'Early'], [8, 'AM peak'], [12, 'Off-peak'], [17, 'PM peak'], [21, 'Evening']] : [[8, 'Early'], [12, 'Daytime'], [21, 'Evening']];
  const rows = [];
  for (const [h, name] of samples) {
    const bph = bphAt(route, h, dt);
    const f = trafficFactor(h, dt);
    const tOut = lastOf(runtimeProfile(rt.patterns.out, f));
    let cycle;
    if (route.kind === 'bi' && rt.patterns.in) cycle = tOut + lastOf(runtimeProfile(rt.patterns.in, f)) + 2 * lay;
    else if (route.kind === 'one' && rt.deadheads?.reposition) cycle = tOut + lay + deadheadTime(rt.deadheads.reposition, f) + lay;
    else cycle = tOut + lay;
    const headway = bph ? 3600 / bph : 0;
    rows.push({ period: name, bph, headway, cycle, runOut: tOut, buses: bph ? Math.ceil(cycle / headway - 1e-6) : 0 });
  }
  return { rows, pvr: Math.max(0, ...rows.map(r => r.buses)) };
}
const lastOf = a => a[a.length - 1] || 0;

/**
 * Build trips and blocks for one route on a given day (day index).
 * existing: [{vehId, loc, ready}] vehicles already in service to be reused first (optional)
 * fromT: only trips departing at/after this absolute time.
 */
export function buildDay(route, rt, dayIdx, fromT = -Infinity) {
  const dayStart = dayIdx * DAY;
  const dt = dayType(dayStart + 43200);
  const lay = Math.max(1, route.sched.layover || 0) * 60;
  const trips = [];
  const dirs = route.kind === 'bi' && rt.patterns.in ? ['out', 'in'] : ['out'];
  for (const dir of dirs) {
    const p = rt.patterns[dir];
    for (const dep0 of departures(route, dt)) {
      const dep = dayStart + dep0;
      if (dep < fromT) continue;
      const f = trafficFactor(dep0 / 3600, dt);
      const prof = runtimeProfile(p, f);
      trips.push({ id: `${route.id}-${dayIdx}-${dir}-${dep0}`, route: route.id, dir, dep, arr: dep + lastOf(prof), prof, from: p.stops[0].id, to: p.stops[p.stops.length - 1].id });
    }
  }
  trips.sort((a, b) => a.dep - b.dep);
  // Positioning time between termini
  const posTime = (a, b) => {
    if (a === b) return 0;
    if (rt.deadheads?.reposition && route.kind === 'one') return deadheadTime(rt.deadheads.reposition);
    return Infinity;
  };
  const MAX_IDLE = 75 * 60;
  const vehicles = [];
  for (const tr of trips) {
    let best = null;
    for (const v of vehicles) {
      if (v.closed) continue;
      const pt = posTime(v.loc, tr.from);
      const avail = v.ready + pt + (pt ? lay : 0);
      if (avail <= tr.dep + 1) {
        if (tr.dep - avail > MAX_IDLE) { v.closed = true; continue; }
        if (!best || v.ready < best.ready) best = v;
      }
    }
    if (!best) { best = { trips: [], loc: tr.from, ready: -Infinity }; vehicles.push(best); }
    best.trips.push(tr); best.loc = tr.to; best.ready = tr.arr + lay;
  }
  return { trips, blocks: vehicles.map((v, i) => ({ id: `${route.id}/${dayIdx}/${i + 1}`, route: route.id, dayIdx, trips: v.trips, state: 'pending', veh: null })) };
}

/** Peak vehicle requirement from blocks given pull-out and pull-in deadhead times. */
export function blocksPVR(blocks, pullOut = 600, pullIn = 600) {
  const ev = [];
  for (const b of blocks) { ev.push([b.trips[0].dep - pullOut, 1]); ev.push([b.trips[b.trips.length - 1].arr + pullIn, -1]); }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, max = 0; for (const [, d] of ev) { cur += d; max = Math.max(max, cur); }
  return max;
}

export { hourOf };
