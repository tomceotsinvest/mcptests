// Simulation core: route runtimes, daily blocks, individual vehicles, passengers, statistics and finance.
import { S, emit, on, stop as getStop, route as getRoute, depot as getDepot, VEHICLE_TYPES, DEPOT_SIZES, COSTS,
  DAY, dayType, hourOf, nextId } from './state.js';
import { routeNodes, buildPattern, speedLimitAt, runtimeProfile, deadheadTime, DECEL, ACCEL } from './routing.js';
import { buildDay, trafficFactor, bphAt } from './schedule.js';
import { along, fastDist } from './geo.js';
import { D, generateTrips, plan, busShare, buildGraph, servedStops, updateCatchment } from './demand.js';

export const SIM = {
  speed: 1, paused: true,
  rt: new Map(),          // routeId -> runtime {patterns, deadheads, status, error, depot}
  days: new Map(),        // service day index -> {blocks}
  buses: new Map(),       // vehicleId -> live bus
  waiting: new Map(),     // stopId -> [pax]
  walkers: [],            // pax walking (access / transfer / egress)
  riders: 0,
  paxSeq: 1,
  genAcc: {},
  stats: null, prevStats: null,
  alerts: [],
  lastSecond: 0,
};
const LEAD = 60;            // seconds early at terminus before departure
const TIMING_EARLY = 60;    // hold at timing points if > this early
const SERVICE_DAY_START = 3 * 3600;

export const now = () => S.net.clock.t;
export const serviceDay = t => Math.floor((t - SERVICE_DAY_START) / DAY);

function newStats(dayIdx) {
  return { day: dayIdx, boardings: 0, journeys: 0, abandoned: 0, lostCover: 0, lostService: 0, walked: 0, other: 0, demand: 0,
    waitSum: 0, waitN: 0, jtSum: 0, transfers: 0, revenue: 0, cost: 0, leftBehind: 0,
    hourly: Array.from({ length: 24 }, () => ({ board: 0, wait: 0, waitN: 0, buses: 0, busesN: 0 })),
    routes: {}, peakBuses: 0, segLoad: new Map() };
}
export function routeStats(rid) {
  const r = SIM.stats.routes;
  return r[rid] ||= { board: 0, rev: 0, cost: 0, km: 0, hours: 0, paxKm: 0, maxLoad: 0, crowded: 0, deps: 0, onTime: 0, lateSum: 0, trips: 0, lostTrips: 0, loadSum: 0, loadN: 0 };
}

// ---------------------------------------------------------------- network → runtime
export const isLHT = () => !!S.net.city?.lht;

function stopNodesOf(nodes) { return nodes.filter(n => n.s).map(n => n.s); }
function nodesToReq(nodes) {
  return nodes.map(n => n.s ? { p: getStop(n.s)?.p, stop: true, id: n.s } : { p: n.w, stop: false }).filter(n => n.p);
}
export function nearestDepot(p) {
  let best = null, bd = Infinity;
  for (const d of S.net.depots) { const x = fastDist(p, d.p); if (x < bd) { bd = x; best = d; } }
  return best;
}
export function routeDepot(r) {
  const first = getStop(stopNodesOf(r.nodes)[0]);
  return getDepot(r.depot) || (first ? nearestDepot(first.p) : null);
}

const building = new Map();
/** (Re)compute road geometry for a route's patterns and deadheads. */
export async function rebuildRoute(r, { replan = true } = {}) {
  const token = {}; building.set(r.id, token);
  const rt = SIM.rt.get(r.id) || { patterns: {}, deadheads: {}, status: 'idle' };
  SIM.rt.set(r.id, rt);
  rt.status = 'routing'; rt.error = null; emit('routes');
  try {
    const sIds = stopNodesOf(r.nodes);
    if (sIds.length < 2) { rt.status = 'draft'; rt.error = 'Add at least two stops'; rt.patterns = {}; networkChanged(); emit('routes'); return; }
    const patterns = {};
    const outNodes = [...r.nodes];
    if (r.kind === 'loop') outNodes.push({ s: sIds[0] });
    patterns.out = await makePattern(outNodes, r.id + ':out');
    if (r.kind === 'bi') {
      const inNodes = r.inNodes?.length ? r.inNodes : [...r.nodes].reverse();
      patterns.in = await makePattern(inNodes, r.id + ':in');
    }
    if (building.get(r.id) !== token) return;
    rt.patterns = patterns;
    // deadheads
    const dep = routeDepot(r);
    rt.depot = dep?.id || null;
    const dh = {};
    if (dep) {
      const ends = new Set();
      for (const p of Object.values(patterns)) { ends.add(p.stops[0].id); ends.add(p.stops[p.stops.length - 1].id); }
      for (const sid of ends) {
        const sp = getStop(sid).p;
        dh['from:' + sid] = await makeDeadhead(dep.p, sp, `dh:${dep.id}>${sid}`);
        dh['to:' + sid] = await makeDeadhead(sp, dep.p, `dh:${sid}>${dep.id}`);
      }
    }
    if (r.kind === 'one') {
      const p = patterns.out;
      dh.reposition = await makeDeadhead(getStop(p.stops[p.stops.length - 1].id).p, getStop(p.stops[0].id).p, `rp:${r.id}`);
    }
    if (building.get(r.id) !== token) return;
    rt.deadheads = dh;
    rt.status = dep ? 'ready' : 'nodepot';
    if (!dep) rt.error = 'Build a depot so buses can enter service';
  } catch (e) {
    console.warn(e);
    if (building.get(r.id) !== token) return;
    rt.status = 'error'; rt.error = e.message || String(e);
  }
  networkChanged();
  if (replan) replanRoute(r);
  emit('routes');
}

async function makePattern(nodes, key) {
  const req = nodesToReq(nodes);
  for (let i = 1; i < req.length; i++) if (req[i].stop && req[i - 1].stop && req[i].id === req[i - 1].id) throw new Error('Same stop twice in a row');
  const raw = await routeNodes(req);
  return buildPattern(raw, req.filter(n => n.stop).map(n => n.id), key);
}
async function makeDeadhead(a, b, key) {
  const raw = await routeNodes([{ p: a, stop: true, id: 'A' }, { p: b, stop: true, id: 'B' }]);
  const p = buildPattern(raw, ['A', 'B'], key); p.dead = true; return p;
}

export function removeRouteRuntime(rid) {
  SIM.rt.delete(rid);
  for (const day of SIM.days.values()) day.blocks = day.blocks.filter(b => b.route !== rid || b.state === 'active');
  for (const bus of SIM.buses.values()) if (bus.block?.route === rid) truncateBlock(bus.block, -Infinity);
  networkChanged();
}

/** Recompute planner graph, served stops and catchment. */
export function networkChanged() {
  const pats = [];
  servedStops.clear();
  for (const r of S.net.routes) {
    const rt = SIM.rt.get(r.id); if (!rt || !rt.patterns?.out) continue;
    for (const [dir, p] of Object.entries(rt.patterns)) {
      const times = runtimeProfile(p, 0.9);
      pats.push({ key: p.key, route: r.id, dir, stops: p.stops.map(s => s.id), times });
      p.stops.forEach(s => servedStops.add(s.id));
    }
  }
  buildGraph(pats);
  updateCatchment();
  emit('network-runtime');
}

// ---------------------------------------------------------------- planning
function blockTimes(b, rt) {
  const first = b.trips[0], last = b.trips[b.trips.length - 1];
  const dOut = rt.deadheads['from:' + first.from], dIn = rt.deadheads['to:' + last.to];
  b.pullOut = first.dep - (dOut ? deadheadTime(dOut) : 600) - 240;
  b.pullIn = last.arr + (dIn ? deadheadTime(dIn) : 600);
  b.depot = rt.depot; b.dh = rt.deadheads;
  for (const tr of b.trips) tr.pat = rt.patterns[tr.dir];
}

export function planDay(dayIdx, fromT = -Infinity) {
  const day = { idx: dayIdx, blocks: [] };
  for (const r of S.net.routes) {
    const rt = SIM.rt.get(r.id); if (rt?.status !== 'ready') continue;
    const { blocks } = buildDay(r, rt, dayIdx, fromT);
    blocks.forEach(b => blockTimes(b, rt));
    day.blocks.push(...blocks);
  }
  const old = SIM.days.get(dayIdx);
  if (old) day.blocks.push(...old.blocks.filter(b => b.state !== 'pending'));
  SIM.days.set(dayIdx, day);
  for (const k of SIM.days.keys()) if (k < dayIdx - 1) SIM.days.delete(k);
}

function truncateBlock(b, cutT) {
  const keep = b.trips.filter(tr => tr.dep < cutT || tr === b.current);
  b.trips = keep; b.truncated = true;
}

/** Replace a route's remaining service after an edit (geometry, timetable, depot). */
export function replanRoute(r) {
  const t = now(), dIdx = serviceDay(t);
  const rt = SIM.rt.get(r.id);
  const cut = t + 25 * 60;
  for (const day of SIM.days.values()) {
    day.blocks = day.blocks.filter(b => b.route !== r.id || b.state !== 'pending');
    for (const b of day.blocks) if (b.route === r.id && b.state === 'active') truncateBlock(b, cut);
  }
  if (rt?.status !== 'ready') return;
  for (const [idx, day] of SIM.days) {
    if (idx < dIdx) continue;
    const { blocks } = buildDay(r, rt, idx, idx === dIdx ? cut : -Infinity);
    blocks.forEach(b => blockTimes(b, rt));
    day.blocks.push(...blocks);
  }
}

// ---------------------------------------------------------------- vehicles
export function createVehicle(depotId, type = 'single', free = false) {
  const vt = VEHICLE_TYPES[type];
  if (S.net.mode === 'management' && !free) {
    if (S.net.finance.cash < vt.cost) return null;
    S.net.finance.cash -= vt.cost;
  }
  const v = { id: nextId('veh'), no: String(100 + S.net.seq.veh - 1), type, depot: depotId, cond: 1, km: 0, status: 'depot', bought: now() };
  S.net.vehicles.push(v);
  emit('fleet');
  return v;
}
export function sellVehicle(v) {
  if (SIM.buses.has(v.id)) return false;
  if (S.net.mode === 'management') S.net.finance.cash += VEHICLE_TYPES[v.type].cost * 0.55 * v.cond;
  S.net.vehicles = S.net.vehicles.filter(x => x !== v);
  emit('fleet'); return true;
}
export function depotVehicles(did) { return S.net.vehicles.filter(v => v.depot === did); }

function dispatch(b) {
  const dep = getDepot(b.depot); const r = getRoute(b.route); const rt = SIM.rt.get(b.route);
  if (!dep || !r || !rt || rt.status !== 'ready') { b.state = 'cancelled'; return; }
  const avail = S.net.vehicles.filter(v => v.depot === dep.id && v.status === 'depot' && v.cond > 0.2);
  avail.sort((a, c) => (c.type === r.vtype) - (a.type === r.vtype) || c.cond - a.cond);
  let veh = avail[0];
  if (!veh && S.net.mode === 'sandbox') veh = createVehicle(dep.id, r.vtype || 'single', true);
  if (!veh) {
    b.state = 'cancelled';
    routeStats(r.id).lostTrips += b.trips.length;
    alert(`Route ${r.num}: no bus available at ${dep.name} — ${b.trips.length} trips cancelled`, 'warn', 'nobus' + r.id + b.dayIdx);
    return;
  }
  b.state = 'active'; b.veh = veh.id; veh.status = 'service';
  const first = b.trips[0];
  const bus = {
    id: veh.id, veh, block: b, route: r, ti: 0, trip: null, phase: 'pullout', pat: b.dh?.['from:' + first.from],
    s: 0, v: 0, hint: 0, ns: 1, ji: 0, red: null, stopping: null, dwellUntil: 0, layoverUntil: 0, pax: [],
    cap: VEHICLE_TYPES[veh.type].cap, noise: 0.95 + Math.random() * 0.09, delay: 0, pos: dep.p, brg: 0, incidentUntil: 0,
  };
  if (!bus.pat) { b.state = 'cancelled'; veh.status = 'depot'; return; }
  SIM.buses.set(veh.id, bus);
  emit('fleet');
}

function startTrip(bus, tr) {
  bus.trip = tr; bus.block.current = tr; bus.phase = 'service'; bus.pat = tr.pat;
  bus.s = 0; bus.hint = 0; bus.ns = 0; bus.ji = 0; bus.red = null; bus.stopping = null;
  // We are at stop 0 (origin terminus) — boarding happens in 'dwell' at index 0
  bus.phase = 'dwell'; bus.dwellUntil = now(); arriveStop(bus, 0, true);
}

function endBlock(bus) {
  const lastStop = bus.trip?.to || bus.block.trips[0]?.from;
  const dh = bus.block.dh?.['to:' + lastStop];
  bus.trip = null;
  if (dh && bus.phase !== 'pullin') { bus.phase = 'pullin'; bus.pat = dh; bus.s = 0; bus.hint = 0; bus.ji = 0; bus.red = null; bus.v = 0; return; }
  // arrived at depot
  bus.block.state = 'done'; bus.veh.status = 'depot';
  if (bus.pax.length) for (const p of bus.pax) finishPax(p, false);
  SIM.buses.delete(bus.id); emit('fleet');
}

function nextTrip(bus) {
  bus.ti++;
  const tr = bus.block.trips[bus.ti];
  if (!tr || !tr.pat) { endBlock(bus); return; }
  const here = bus.trip?.to ?? null;
  if (here && here !== tr.from) {
    if (!bus.block.dh?.reposition) { endBlock(bus); return; }
    bus.phase = 'reposition'; bus.pat = bus.block.dh.reposition; bus.s = 0; bus.hint = 0; bus.ji = 0; bus.v = 0; bus.pendingTrip = tr; bus.trip = null;
    return;
  }
  bus.phase = 'layover'; bus.pendingTrip = tr;
  bus.layoverUntil = Math.max(tr.dep, now() + 60);
}

// ---------------------------------------------------------------- stops & passengers at stops
function accepts(bus, pax, si) {
  const leg = pax.legs[pax.li];
  if (!leg || leg.type !== 'ride' || leg.from !== bus.pat.stops[si].id) return false;
  const idx = bus.pat.idx.get(leg.to); if (!idx) return false;
  for (const j of idx) if (j > si) return true;
  return false;
}
function wantsToStop(bus, si) {
  const sid = bus.pat.stops[si].id;
  if (si === bus.pat.stops.length - 1) return true;
  for (const p of bus.pax) if (p.legs[p.li]?.to === sid) return true;
  if (bus.pax.length < bus.cap) for (const p of SIM.waiting.get(sid) || []) if (accepts(bus, p, si)) return true;
  // timing point hold
  if (si % 3 === 0 && bus.trip) { const sched = bus.trip.dep + bus.trip.prof[si]; if (sched - now() > TIMING_EARLY) return true; }
  return false;
}

function arriveStop(bus, si, origin = false) {
  const stopId = bus.pat.stops[si].id; const t = now();
  const rid = bus.block.route; const RS = routeStats(rid);
  let alight = 0, board = 0;
  // alight
  const keep = [];
  for (const p of bus.pax) {
    if (p.legs[p.li]?.to === stopId) { alight++; paxAlight(p, stopId, bus); } else keep.push(p);
  }
  bus.pax = keep;
  if (si < bus.pat.stops.length - 1) board = boardWaiting(bus, si);
  let dwell = (alight || board) ? 4 + alight * 1.3 + board * 2.6 + 3 : 0;
  if (!origin && (alight || board)) dwell = Math.max(dwell, 8);
  bus.dwellUntil = t + dwell;
  // timing point hold
  if (bus.trip && !origin && si % 3 === 0) {
    const sched = bus.trip.dep + bus.trip.prof[si];
    if (sched - t > TIMING_EARLY) bus.dwellUntil = Math.max(bus.dwellUntil, sched - 10);
  }
  bus.dwellStop = si;
  void RS;
}

function boardWaiting(bus, si) {
  const stopId = bus.pat.stops[si].id; const list = SIM.waiting.get(stopId); if (!list?.length) return 0;
  const rid = bus.block.route; let n = 0; const rest = [];
  for (const p of list) {
    if (accepts(bus, p, si)) {
      if (bus.pax.length < bus.cap) { paxBoard(p, bus, rid); bus.pax.push(p); n++; }
      else { rest.push(p); if (!p.leftBehind) { p.leftBehind = true; SIM.stats.leftBehind++; routeStats(rid).crowded++; } }
    } else rest.push(p);
  }
  SIM.waiting.set(stopId, rest);
  return n;
}

function departStop(bus, si) {
  if (!bus.trip) return;
  const sched = bus.trip.dep + bus.trip.prof[si];
  const late = now() - sched;
  bus.delay = late;
  const RS = routeStats(bus.block.route);
  RS.deps++; if (late >= -60 && late <= 300) RS.onTime++; RS.lateSum += Math.max(0, late);
  // load on segment leaving this stop
  const lf = bus.pax.length / bus.cap;
  RS.loadSum += lf; RS.loadN++; RS.maxLoad = Math.max(RS.maxLoad, bus.pax.length);
  if (si < bus.pat.stops.length - 1) {
    const k = bus.pat.stops[si].id + '>' + bus.pat.stops[si + 1].id;
    const e = SIM.stats.segLoad.get(k) || { sum: 0, n: 0, max: 0 }; e.sum += lf; e.n++; e.max = Math.max(e.max, lf); e.t = now();
    SIM.stats.segLoad.set(k, e);
  }
}

// ---------------------------------------------------------------- passengers
function spawnTrips(dtSec) {
  const t = now(), h = hourOf(t), dt = dayType(t);
  if (!D.list.length) return;
  const hourKey = dt + Math.floor(h);
  const bph = rid => { const r = getRoute(rid); const rt = SIM.rt.get(rid); return r && rt?.status === 'ready' ? bphAt(r, h, dt) : 0; };
  for (const trip of generateTrips(t, dtSec, dt, h, SIM.genAcc)) {
    SIM.stats.demand++;
    if (!trip.o.acc.length || !trip.d.acc.length) { SIM.stats.lostCover++; continue; }
    const pl = plan(trip.o, trip.d, hourKey, bph);
    if (!pl || !pl.legs.length) { SIM.stats.lostService++; continue; }
    const direct = fastDist(trip.o.p, trip.d.p);
    const share = busShare(pl.cost, direct);
    if (Math.random() > share) {
      const tw = direct * 1.3 / 1.3; if (tw * (1.6 + tw / 1500) < 1800 + direct / 5 * 1.5) SIM.stats.walked++; else SIM.stats.other++;
      continue;
    }
    const pax = { id: SIM.paxSeq++, o: trip.o, d: trip.d, legs: pl.legs, li: 0, born: t, state: 'walk', at: t + pl.accessD / 1.3, waitTot: 0, egress: pl.egressD, purpose: trip.purpose, paid: false, rides: 0 };
    SIM.walkers.push(pax);
  }
}

function processWalkers() {
  const t = now(); const keep = [];
  for (const p of SIM.walkers) {
    if (p.at > t) { keep.push(p); continue; }
    if (p.state === 'egress') { finishPax(p, true); continue; }
    // arrived at a stop for the next ride leg
    const leg = p.legs[p.li];
    if (!leg) { p.state = 'egress'; p.at = t + p.egress / 1.3; keep.push(p); continue; }
    if (leg.type === 'walk') { p.li++; p.at = t + leg.d / 1.3; keep.push(p); continue; }
    p.state = 'wait'; p.waitStart = t; p.stop = leg.from;
    const l = SIM.waiting.get(leg.from); if (l) l.push(p); else SIM.waiting.set(leg.from, [p]);
  }
  SIM.walkers = keep;
}

function paxBoard(p, bus, rid) {
  const t = now();
  const w = t - p.waitStart; p.waitTot += w;
  SIM.stats.waitSum += w; SIM.stats.waitN++;
  const H = SIM.stats.hourly[Math.floor(hourOf(t))]; H.board++; H.wait += w; H.waitN++;
  SIM.stats.boardings++;
  const RS = routeStats(rid); RS.board++;
  if (!p.paid) { p.paid = true; const fare = +S.net.settings.fare || 0; RS.rev += fare; SIM.stats.revenue += fare; if (S.net.mode === 'management') S.net.finance.cash += fare; }
  else SIM.stats.transfers++;
  p.state = 'ride'; p.bus = bus.id; p.boardS = bus.s; p.boardPat = bus.pat; p.rides++;
}
function paxAlight(p, stopId, bus) {
  const RS = routeStats(bus.block.route);
  if (p.boardPat === bus.pat) RS.paxKm += Math.max(0, bus.s - p.boardS) / 1000;
  p.li++; p.bus = null;
  const leg = p.legs[p.li];
  if (!leg) { p.state = 'egress'; p.at = now() + p.egress / 1.3; SIM.walkers.push(p); return; }
  if (leg.type === 'walk') { p.state = 'walk'; p.li++; p.at = now() + leg.d / 1.3; SIM.walkers.push(p); return; }
  p.state = 'wait'; p.waitStart = now(); p.leftBehind = false;
  const l = SIM.waiting.get(leg.from); if (l) l.push(p); else SIM.waiting.set(leg.from, [p]);
}
function finishPax(p, ok) {
  if (ok) { SIM.stats.journeys++; SIM.stats.jtSum += now() - p.born; }
  p.state = 'done';
}
function checkAbandon() {
  const t = now();
  for (const [sid, list] of SIM.waiting) {
    if (!list.length) continue;
    const keep = [];
    for (const p of list) { if (t - p.waitStart > 40 * 60) { SIM.stats.abandoned++; p.state = 'gone'; } else keep.push(p); }
    SIM.waiting.set(sid, keep);
  }
}

// ---------------------------------------------------------------- vehicle physics
const P_RED = 0.33;
function stepBus(bus, dt, followGap) {
  const t = now();
  if (bus.phase === 'dwell') {
    if (t < bus.dwellUntil) return;
    // late runners: anyone who arrived meanwhile
    const extra = bus.dwellStop < bus.pat.stops.length - 1 ? boardWaiting(bus, bus.dwellStop) : 0;
    if (extra) { bus.dwellUntil = t + extra * 2.6 + 2; return; }
    if (bus.ns === 0 && bus.trip && t < bus.trip.dep) return; // origin: wait for departure time
    if (bus.dwellStop === bus.pat.stops.length - 1) { tripDone(bus); return; }
    departStop(bus, bus.dwellStop);
    bus.ns = bus.dwellStop + 1; bus.stopping = null; bus.phase = 'service';
    return;
  }
  if (bus.phase === 'layover') {
    const tr = bus.pendingTrip;
    if (t >= bus.layoverUntil - LEAD) { bus.pendingTrip = null; startTrip(bus, tr); }
    return;
  }
  if (t < bus.incidentUntil) { bus.v = 0; return; }
  const p = bus.pat;
  const tf = trafficFactor(hourOf(t), dayType(t)) * bus.noise;
  const lim = speedLimitAt(p, bus.s, bus.hint); bus.hint = lim.i;
  let target = p.length; // default: end of pattern
  if (bus.phase === 'service') {
    // stop decisions
    while (bus.ns < p.stops.length) {
      const st = p.stops[bus.ns];
      const dStop = st.s - bus.s;
      if (bus.stopping === null && dStop < (bus.v * bus.v) / (2 * DECEL) + 45) bus.stopping = wantsToStop(bus, bus.ns);
      if (bus.stopping === false && dStop <= 0) { departStop(bus, bus.ns); bus.ns++; bus.stopping = null; continue; }
      if (bus.stopping) target = st.s;
      else if (bus.stopping === null) target = Math.min(target, st.s + 1e9);
      break;
    }
  }
  // junctions / signals
  while (bus.ji < p.junctions.length && p.junctions[bus.ji] < bus.s - 2) { bus.ji++; bus.red = null; }
  if (bus.ji < p.junctions.length) {
    const js = p.junctions[bus.ji];
    if (bus.red === null && js - bus.s < 90) {
      const peak = 1 - tf;
      bus.red = Math.random() < P_RED + peak * 0.3 ? t + 4 + Math.random() * 32 : 0;
    }
    if (bus.red && t < bus.red && js > bus.s - 0.5) target = Math.min(target, js - 3);
  }
  let vt = Math.min(lim.v * tf, Math.sqrt(2 * DECEL * Math.max(0, target - bus.s - 0.4)));
  if (followGap < Infinity) vt = Math.min(vt, Math.sqrt(2 * DECEL * Math.max(0, followGap - 4)));
  bus.v = bus.v < vt ? Math.min(vt, bus.v + ACCEL * dt) : Math.max(vt, bus.v - 3 * dt);
  const ds = bus.v * dt;
  bus.s = Math.min(p.length, bus.s + ds);
  accrueDistance(bus, ds);
  // arrival conditions
  if (bus.phase === 'service' && bus.stopping && bus.ns < p.stops.length && bus.s >= p.stops[bus.ns].s - 0.8 && bus.v < 0.6) {
    bus.s = p.stops[bus.ns].s; bus.v = 0; bus.phase = 'dwell'; arriveStop(bus, bus.ns);
  } else if (bus.s >= p.length - 0.5 && bus.v < 0.8) {
    bus.v = 0;
    if (bus.phase === 'pullout') { bus.phase = 'layover'; bus.pendingTrip = bus.block.trips[0]; bus.ti = 0; bus.layoverUntil = Math.max(bus.pendingTrip.dep, t + 30); }
    else if (bus.phase === 'reposition') { bus.phase = 'layover'; bus.layoverUntil = Math.max(bus.pendingTrip.dep, t + 60); }
    else if (bus.phase === 'pullin') endBlock(bus);
    else if (bus.phase === 'service') { bus.ns = p.stops.length - 1; bus.phase = 'dwell'; arriveStop(bus, bus.ns); }
  }
  // random minor defects depend on vehicle condition
  if (ds > 0 && Math.random() < ds * 0.0000012 * (1 + 8 * (1 - bus.veh.cond) ** 2)) {
    bus.incidentUntil = t + 120 + Math.random() * 300;
    alert(`Bus ${bus.veh.no}: minor defect, delayed`, 'info', null);
  }
}

function tripDone(bus) {
  const RS = routeStats(bus.block.route); RS.trips++;
  departStop(bus, bus.pat.stops.length - 1);
  nextTrip(bus);
}

function accrueDistance(bus, ds) {
  if (ds <= 0) return;
  const vt = VEHICLE_TYPES[bus.veh.type];
  const km = ds / 1000;
  const c = vt.perKm * km * (1 + (1 - bus.veh.cond) * 0.6);
  bus.veh.km += km;
  bus.veh.cond = Math.max(0, bus.veh.cond - km * 0.00045);
  const RS = routeStats(bus.block.route); RS.km += km; RS.cost += c;
  SIM.stats.cost += c;
  if (S.net.mode === 'management') S.net.finance.cash -= c;
}

// ---------------------------------------------------------------- main step
let lastAbandonCheck = 0, lastStatSample = 0;
export function step(dtSim) {
  let remaining = dtSim;
  while (remaining > 1e-6) {
    const dt = Math.min(0.5, remaining); remaining -= dt;
    S.net.clock.t += dt;
    const t = now();
    // service day rollover
    const sd = serviceDay(t);
    if (!SIM.stats || SIM.stats.day !== sd) rollover(sd);
    // dispatch blocks
    for (const day of SIM.days.values()) for (const b of day.blocks) if (b.state === 'pending' && b.pullOut <= t) {
      if (b.trips.length && b.trips[b.trips.length - 1].dep < t - 600) { b.state = 'missed'; continue; }
      dispatch(b);
    }
    // vehicle following gaps per pattern
    const groups = new Map();
    for (const bus of SIM.buses.values()) {
      if (bus.phase === 'layover') continue;
      let g = groups.get(bus.pat); if (!g) groups.set(bus.pat, g = []); g.push(bus);
    }
    for (const g of groups.values()) {
      g.sort((a, b) => a.s - b.s);
      for (let i = 0; i < g.length; i++) {
        const ahead = g[i + 1];
        const gap = ahead && (ahead.phase === 'dwell' || ahead.v < g[i].v + 2) ? ahead.s - g[i].s - 13 : Infinity;
        stepBus(g[i], dt, gap);
      }
    }
    for (const bus of SIM.buses.values()) if (bus.phase === 'layover') stepBus(bus, dt, Infinity);
    // driver costs
    const dc = COSTS.driverPerHour * dt / 3600;
    for (const bus of SIM.buses.values()) {
      const RS = routeStats(bus.block.route); RS.cost += dc; RS.hours += dt / 3600; SIM.stats.cost += dc;
      if (S.net.mode === 'management') S.net.finance.cash -= dc;
    }
    // passengers
    spawnTrips(dt);
    if (t - SIM.lastSecond >= 1) { SIM.lastSecond = t; processWalkers(); }
    if (t - lastAbandonCheck >= 30) { lastAbandonCheck = t; checkAbandon(); }
    if (t - lastStatSample >= 60) {
      lastStatSample = t;
      const H = SIM.stats.hourly[Math.floor(hourOf(t))]; H.buses += SIM.buses.size; H.busesN++;
      SIM.stats.peakBuses = Math.max(SIM.stats.peakBuses, SIM.buses.size);
    }
  }
  for (const bus of SIM.buses.values()) {
    const a = along(bus.pat.coords, bus.pat.cum, bus.s, bus.hint);
    bus.pos = a.p; bus.brg = a.brg;
  }
}

function rollover(sd) {
  if (SIM.stats) {
    const st = SIM.stats;
    // nightly maintenance and fixed costs
    let fixed = 0;
    for (const d of S.net.depots) {
      fixed += DEPOT_SIZES[d.size || 'medium'].upkeep;
      const vs = S.net.vehicles.filter(v => v.depot === d.id && v.status === 'depot' && v.cond < 0.85).sort((a, b) => a.cond - b.cond);
      const n = Math.min(vs.length, (d.bays || 4) * 4);
      for (let i = 0; i < n; i++) { vs[i].cond = 1; fixed += COSTS.maintenancePerService; vs[i].serviced = now(); }
    }
    fixed += S.net.vehicles.length * 18; // insurance & licensing per vehicle-day
    st.cost += fixed; st.fixed = fixed;
    if (S.net.mode === 'management') S.net.finance.cash -= fixed;
    const summary = { day: st.day, dow: ((st.day % 7) + 7) % 7, boardings: st.boardings, journeys: st.journeys, revenue: st.revenue, cost: st.cost,
      avgWait: st.waitN ? st.waitSum / st.waitN : 0, abandoned: st.abandoned, peakBuses: st.peakBuses, demand: st.demand };
    S.net.finance.history.push(summary); if (S.net.finance.history.length > 60) S.net.finance.history.shift();
    SIM.prevStats = st;
  }
  SIM.stats = newStats(sd);
  if (!SIM.days.has(sd)) planDay(sd, now() + 5 * 60);
  emit('day', sd);
}

// ---------------------------------------------------------------- alerts
const alertKeys = new Set();
export function alert(msg, level = 'info', key = null) {
  if (key) { if (alertKeys.has(key)) return; alertKeys.add(key); }
  SIM.alerts.unshift({ msg, level, t: now() }); if (SIM.alerts.length > 50) SIM.alerts.pop();
  emit('alert', { msg, level });
}

// ---------------------------------------------------------------- queries for UI
export function waitingAt(sid) { return SIM.waiting.get(sid)?.length || 0; }
export function busesOnRoute(rid) { return [...SIM.buses.values()].filter(b => b.block.route === rid); }
export function nextStopName(bus) {
  if (bus.phase === 'pullout') return 'Not in service (to start)';
  if (bus.phase === 'pullin') return 'Not in service (to depot)';
  if (bus.phase === 'reposition') return 'Not in service (positioning)';
  if (bus.phase === 'layover') return 'Layover at ' + (getStop(bus.pendingTrip?.from)?.name || 'terminus');
  const i = bus.phase === 'dwell' ? bus.dwellStop : bus.ns;
  return getStop(bus.pat.stops[Math.min(i, bus.pat.stops.length - 1)]?.id)?.name || '—';
}
export function resetSim() {
  SIM.buses.clear(); SIM.days.clear(); SIM.waiting.clear(); SIM.walkers = []; SIM.stats = null; SIM.prevStats = null; SIM.genAcc = {};
  for (const v of S.net.vehicles) v.status = 'depot';
}

on('loaded', () => { resetSim(); SIM.rt.clear(); });
