// Network state (persisted), event bus, undo history, save/load.

export const VEHICLE_TYPES = {
  midi:   { name: 'Midibus 10 m',        cap: 55,  seats: 30, cost: 170000, perKm: 0.78, colorHint: '#555' },
  single: { name: 'Single-deck 12 m',    cap: 75,  seats: 40, cost: 235000, perKm: 0.95 },
  double: { name: 'Double-deck 11 m',    cap: 90,  seats: 70, cost: 330000, perKm: 1.15 },
  artic:  { name: 'Articulated 18 m',    cap: 120, seats: 50, cost: 410000, perKm: 1.35 },
};

export const DEPOT_SIZES = {
  small:  { name: 'Small depot',  cap: 30,  bays: 2, cost: 450000,  upkeep: 450 },
  medium: { name: 'Medium depot', cap: 70,  bays: 4, cost: 950000,  upkeep: 900 },
  large:  { name: 'Large depot',  cap: 140, bays: 8, cost: 1700000, upkeep: 1600 },
};

export const COSTS = { driverPerHour: 24, startingCash: 3000000, maintenancePerService: 350 };

export const ROUTE_COLORS = ['#d7263d', '#1b76d1', '#0f9d58', '#f29e02', '#7b2cbf', '#00a6a6', '#e85d9e', '#5c6b73', '#a0522d', '#2e4057', '#c2185b', '#00897b'];

export const DAY_KEYS = ['wk', 'sa', 'su'];
export const DAY_NAMES = { wk: 'Mon–Fri', sa: 'Saturday', su: 'Sunday' };

export function defaultSchedule() {
  return {
    wk: { on: true, first: '05:30', last: '23:30', peak: 6, off: 4, eve: 2 },
    sa: { on: true, first: '06:30', last: '23:30', peak: 4, off: 4, eve: 2 },
    su: { on: true, first: '08:00', last: '22:30', peak: 2, off: 2, eve: 1 },
    layover: 5,
  };
}

export function freshState() {
  return {
    v: 1,
    name: 'Untitled network',
    mode: 'sandbox',
    city: null,
    settings: { fare: 2.0, peakAM: [7, 9.5], peakPM: [16, 18.5] },
    stops: [], routes: [], depots: [], vehicles: [],
    finance: { cash: COSTS.startingCash, history: [] },
    clock: { t: 5 * 3600 },
    demand: { tiles: [] },
    seq: { stop: 1, route: 1, depot: 1, veh: 1 },
  };
}

export const S = { net: freshState() };

// ---------- events ----------
const listeners = {};
export function on(ev, fn) { (listeners[ev] ||= []).push(fn); }
export function emit(ev, data) { for (const fn of listeners[ev] || []) { try { fn(data); } catch (e) { console.error(ev, e); } } }

// ---------- lookups ----------
export const byId = (arr, id) => arr.find(x => x.id === id);
export const stop = id => byId(S.net.stops, id);
export const route = id => byId(S.net.routes, id);
export const depot = id => byId(S.net.depots, id);
export const vehicle = id => byId(S.net.vehicles, id);

export function nextId(kind) { const n = S.net.seq[kind]++; return kind[0] + n; }

// ---------- undo ----------
const undoStack = [], redoStack = [];
const snapshot = () => JSON.stringify({ stops: S.net.stops, routes: S.net.routes, depots: S.net.depots, seq: S.net.seq });
export function checkpoint() { undoStack.push(snapshot()); if (undoStack.length > 60) undoStack.shift(); redoStack.length = 0; }
function restore(json) { const o = JSON.parse(json); Object.assign(S.net, o); emit('network', { undo: true }); }
export function undo() { if (!undoStack.length) return false; redoStack.push(snapshot()); restore(undoStack.pop()); return true; }
export function redo() { if (!redoStack.length) return false; undoStack.push(snapshot()); restore(redoStack.pop()); return true; }

// ---------- persistence ----------
const LS_KEY = 'bns.saves.v1';
export function listSaves() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; } }
export function saveLocal(name) {
  const saves = listSaves();
  saves[name] = { at: Date.now(), data: S.net };
  try { localStorage.setItem(LS_KEY, JSON.stringify(saves)); return true; } catch (e) { console.warn(e); return false; }
}
export function deleteSave(name) { const s = listSaves(); delete s[name]; localStorage.setItem(LS_KEY, JSON.stringify(s)); }
export function loadData(data) {
  if (!data || data.v !== 1) throw new Error('Not a network file');
  const base = freshState();
  S.net = { ...base, ...data, settings: { ...base.settings, ...data.settings }, seq: { ...base.seq, ...data.seq } };
  undoStack.length = 0; redoStack.length = 0;
  emit('loaded');
}
export function exportJSON() { return JSON.stringify(S.net); }

// ---------- time helpers ----------
export const DAY = 86400;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const dayIndex = t => Math.floor(t / DAY);
export const dayOfWeek = t => ((dayIndex(t) % 7) + 7) % 7;
export const dayType = t => { const d = dayOfWeek(t); return d === 5 ? 'sa' : d === 6 ? 'su' : 'wk'; };
export const hourOf = t => (((t % DAY) + DAY) % DAY) / 3600;
export function hhmm(t, secs = false) {
  const x = ((t % DAY) + DAY) % DAY;
  const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = Math.floor(x % 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + (secs ? ':' + String(s).padStart(2, '0') : '');
}
export function parseHHMM(str) { const [h, m] = String(str).split(':').map(Number); return (h || 0) * 3600 + (m || 0) * 60; }
export const money = v => (v < 0 ? '−' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 0 });
export const money2 = v => (v < 0 ? '−' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
