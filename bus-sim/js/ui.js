// User interface: top bar, tools, sidebar lists, inspector panels, dialogs and map interactions.
import { S, emit, on, nextId, checkpoint, undo, redo, stop as getStop, route as getRoute, depot as getDepot, vehicle as getVehicle,
  VEHICLE_TYPES, DEPOT_SIZES, ROUTE_COLORS, DAY_KEYS, DAY_NAMES, defaultSchedule, freshState, loadData, saveLocal, listSaves, deleteSave,
  exportJSON, WEEKDAYS, dayOfWeek, dayType, hourOf, hhmm, money, money2, esc } from './state.js';
import { SIM, rebuildRoute, removeRouteRuntime, replanRoute, createVehicle, sellVehicle, routeStats, waitingAt, nextStopName,
  busesOnRoute, serviceDay, networkChanged, resetSim, alert as simAlert } from './sim.js';
import { map, M, setOverlay, setBaseStyle, pick, snapToRoad, nearbyPlaceName, roadNameAt, refreshAll, refreshRoutes, refreshStops, refreshDepots,
  refreshDraft, refreshBuses, refreshCells, refreshSegments, flyToFeature, fitPoints } from './map.js';
import { D, surveyBBox, resetDemand, COVER_DIST } from './demand.js';
import { fleetRequirement, departures, bphAt } from './schedule.js';
import { searchPlaces, routingStatus } from './routing.js';
import { fastDist, fmtDist, bboxOf } from './geo.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const LHT = new Set('GB IE IM JE GG MT CY AU NZ JP IN PK BD LK NP BT ZA NA BW ZW ZM MW MZ KE UG TZ SZ LS MU SC TH MY SG BN ID TL HK MO JM TT BB BS GY SR FJ PG WS TO'.split(' '));

export const UI = { tool: 'select', tab: 'routes', inspTab: 'path', filter: '' };

// ---------------------------------------------------------------- toasts & modal
export function toast(msg, level = 'info', ms = 3200) {
  const el = document.createElement('div'); el.className = 'toast ' + level; el.textContent = msg;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), ms);
  while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
}
function openModal(html, onMount) {
  $('#modal').innerHTML = html; $('#modal-back').hidden = false; onMount?.($('#modal'));
}
function closeModal() { $('#modal-back').hidden = true; $('#modal').innerHTML = ''; }
function confirmBox(title, text, okLabel = 'Delete') {
  return new Promise(res => {
    openModal(`<div class="mh"><h1>${esc(title)}</h1><p>${esc(text)}</p></div><div class="mb"><div class="btns"><button class="btn danger" id="cf-ok">${esc(okLabel)}</button><button class="btn" id="cf-no">Cancel</button></div></div>`, m => {
      $('#cf-ok', m).onclick = () => { closeModal(); res(true); };
      $('#cf-no', m).onclick = () => { closeModal(); res(false); };
    });
  });
}

// ---------------------------------------------------------------- selection
export function select(type, id, { fly = false } = {}) {
  M.selection = type ? { type, id } : null;
  if (type !== 'bus') M.follow = false;
  if (type === 'route' && UI.inspTabFor !== id) { UI.inspTab = 'path'; UI.inspTabFor = id; }
  renderInspector(); renderSide();
  refreshRoutes(); refreshStops(); refreshBuses();
  if (fly) {
    if (type === 'stop') flyToFeature(getStop(id).p, 16);
    if (type === 'depot') flyToFeature(getDepot(id).p, 15);
    if (type === 'bus' && SIM.buses.get(id)) flyToFeature(SIM.buses.get(id).pos, 16);
    if (type === 'route') { const rt = SIM.rt.get(id); const pts = rt?.patterns?.out?.coords || getRoute(id).nodes.map(n => n.s ? getStop(n.s)?.p : n.w).filter(Boolean); fitPoints(pts); }
  }
}

// ---------------------------------------------------------------- tools
const HINTS = {
  select: '<b>Select</b> — click buses, stops, routes or depots. Drag stops, depots and waypoints to move them.',
  stop: '<b>Stop</b> — click on a road to place a stop; it snaps to the road centreline.',
  route: '<b>Route</b> — click stops (or roads, to create stops) in order. <kbd>Alt</kbd>+click adds a waypoint to steer the path. <kbd>Shift</kbd>+click inserts at the best position. <kbd>Enter</kbd> finishes.',
  depot: '<b>Depot</b> — click near a road to build a depot. Buses start and finish their duties here.',
};
export function setTool(t) {
  UI.tool = t;
  $$('#rail button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  document.body.classList.remove('tool-select', 'tool-stop', 'tool-route', 'tool-depot');
  document.body.classList.add('tool-' + t);
  if (t !== 'route' && M.draft) finishDraft();
  updateHint();
}
function updateHint() {
  let h = HINTS[UI.tool];
  if (UI.tool === 'route' && M.draft) {
    const r = getRoute(M.draft.routeId);
    h = `<b>Editing route ${esc(r?.num)}${M.draft.dir === 'in' ? ' (inbound)' : ''}</b> — click stops in order · <kbd>Alt</kbd>+click waypoint · <kbd>Shift</kbd>+click insert · <kbd>Backspace</kbd> remove last · <kbd>Enter</kbd> done`;
  }
  $('#hint').innerHTML = h;
}

// ---------------------------------------------------------------- edit operations
const rebuildTimers = new Map();
export function scheduleRebuild(rid, delay = 350) {
  clearTimeout(rebuildTimers.get(rid));
  rebuildTimers.set(rid, setTimeout(async () => {
    const r = getRoute(rid); if (!r) return;
    autoName(r);
    await rebuildRoute(r);
    refreshRoutes(); refreshDraft(); refreshStops(); renderSide(); if (M.selection?.id === rid) renderInspector();
    const rt = SIM.rt.get(rid);
    if (rt?.status === 'error') toast(`Route ${r.num}: ${rt.error}`, 'bad', 6000);
    if (rt?.patterns?.out) ensureSurvey(rt.patterns.out.coords);
  }, delay));
}
function autoName(r) {
  if (!r.autoName) return;
  const ids = r.nodes.filter(n => n.s).map(n => n.s);
  if (ids.length < 2) return;
  const a = getStop(ids[0])?.name, b = getStop(ids[ids.length - 1])?.name;
  r.name = r.kind === 'loop' ? `${a} circular` : `${a} – ${b}`;
}
function routesUsingStop(sid) { return S.net.routes.filter(r => r.nodes.some(n => n.s === sid) || r.inNodes?.some(n => n.s === sid)); }

function uniqueStopName(base) {
  const names = new Set(S.net.stops.map(s => s.name));
  if (!names.has(base)) return base;
  for (let i = 1; i < 26; i++) { const n = `${base} (${String.fromCharCode(65 + i)})`; if (!names.has(n)) return n; }
  return base + ' ' + S.net.seq.stop;
}
function createStop(snap) {
  const base = snap.road || nearbyPlaceName(snap.p) || roadNameAt(snap.p, 150) || 'Stop ' + S.net.seq.stop;
  const st = { id: nextId('stop'), name: uniqueStopName(base), p: snap.p, brg: snap.brg, road: snap.road || '' };
  S.net.stops.push(st);
  refreshStops(); renderSide();
  ensureSurvey([st.p]);
  return st;
}
async function deleteStop(sid) {
  const users = routesUsingStop(sid);
  if (users.length && !(await confirmBox('Delete stop?', `It is used by ${users.length} route(s): ${users.map(r => r.num).join(', ')}. It will be removed from them.`))) return;
  checkpoint();
  S.net.stops = S.net.stops.filter(s => s.id !== sid);
  for (const r of users) { r.nodes = r.nodes.filter(n => n.s !== sid); if (r.inNodes) r.inNodes = r.inNodes.filter(n => n.s !== sid); scheduleRebuild(r.id, 0); }
  SIM.waiting.delete(sid);
  if (M.selection?.id === sid) select(null);
  refreshStops(); renderSide();
}
function newRoute() {
  const used = new Set(S.net.routes.map(r => String(r.num)));
  let n = 1; while (used.has(String(n))) n++;
  const r = { id: nextId('route'), num: String(n), name: 'New route', autoName: true, color: ROUTE_COLORS[(S.net.routes.length) % ROUTE_COLORS.length], kind: 'bi',
    nodes: [], inNodes: null, depot: null, vtype: 'single', sched: defaultSchedule() };
  S.net.routes.push(r);
  return r;
}
function startDraft(rid, dir = 'out') {
  M.draft = { routeId: rid, dir };
  if (UI.tool !== 'route') { UI.tool = 'route'; setTool('route'); }
  select('route', rid);
  refreshDraft(); updateHint();
}
function finishDraft() {
  const d = M.draft; M.draft = null; refreshDraft(); updateHint();
  if (!d) return;
  const r = getRoute(d.routeId);
  if (r && r.nodes.filter(n => n.s).length < 2 && !r.nodes.length) { S.net.routes = S.net.routes.filter(x => x !== r); removeRouteRuntime(r.id); select(null); }
  renderInspector(); renderSide();
}
function draftNodes() { const r = getRoute(M.draft.routeId); if (M.draft.dir === 'in') return (r.inNodes ||= [...r.nodes].reverse()); return r.nodes; }
function addNode(node, best) {
  const nodes = draftNodes(); const r = getRoute(M.draft.routeId);
  checkpoint();
  const P = node.s ? getStop(node.s).p : node.w;
  const ptsOf = n => (n.s ? getStop(n.s)?.p : n.w);
  if ((best || node.w) && nodes.length >= 2) {
    let bi = nodes.length, bc = fastDist(ptsOf(nodes[nodes.length - 1]), P);
    if (fastDist(P, ptsOf(nodes[0])) < bc && !node.w) { bi = 0; bc = fastDist(P, ptsOf(nodes[0])); }
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = ptsOf(nodes[i]), b = ptsOf(nodes[i + 1]);
      const c = fastDist(a, P) + fastDist(P, b) - fastDist(a, b);
      if (c < bc) { bc = c; bi = i + 1; }
    }
    nodes.splice(bi, 0, node);
  } else {
    if (node.s && nodes.length && nodes[nodes.length - 1].s === node.s) return;
    nodes.push(node);
  }
  refreshDraft(); scheduleRebuild(r.id); renderInspector();
}
async function deleteRoute(rid) {
  const r = getRoute(rid); if (!r) return;
  if (!(await confirmBox(`Delete route ${r.num}?`, 'Its buses finish their current trip and return to the depot.'))) return;
  checkpoint();
  S.net.routes = S.net.routes.filter(x => x.id !== rid);
  removeRouteRuntime(rid);
  if (M.draft?.routeId === rid) M.draft = null;
  select(null); refreshAll();
}
function createDepot(p) {
  const size = UI.depotSize || 'medium'; const ds = DEPOT_SIZES[size];
  if (S.net.mode === 'management') {
    if (S.net.finance.cash < ds.cost) { toast(`Not enough money — a ${ds.name.toLowerCase()} costs ${money(ds.cost)}`, 'bad'); return; }
    S.net.finance.cash -= ds.cost;
  }
  checkpoint();
  const near = roadNameAt(p, 250) || nearbyPlaceName(p);
  const base = (near ? near + ' ' : '') + 'Depot';
  const d = { id: nextId('depot'), name: S.net.depots.some(x => x.name === base) ? base + ' ' + (S.net.depots.length + 1) : base, p, size, cap: ds.cap, bays: ds.bays };
  S.net.depots.push(d);
  refreshDepots();
  // routes without explicit depot may now route from here
  for (const r of S.net.routes) if (!r.depot) scheduleRebuild(r.id, 50);
  select('depot', d.id);
  toast(`${d.name} built${S.net.mode === 'management' ? ' for ' + money(ds.cost) : ''}`);
}
async function deleteDepot(did) {
  const d = getDepot(did); if (!d) return;
  const vs = S.net.vehicles.filter(v => v.depot === did);
  if (vs.some(v => SIM.buses.has(v.id))) { toast('Buses from this depot are in service — wait until they return.', 'warn'); return; }
  if (!(await confirmBox(`Delete ${d.name}?`, vs.length ? `${vs.length} vehicles will be moved to another depot, or sold if none exists.` : 'Routes using it will switch to the nearest other depot.'))) return;
  checkpoint();
  S.net.depots = S.net.depots.filter(x => x !== d);
  const other = S.net.depots[0];
  for (const v of vs) { if (other) v.depot = other.id; else sellVehicle(v); }
  for (const r of S.net.routes) if (!r.depot || r.depot === did) { r.depot = null; scheduleRebuild(r.id, 50); }
  select(null); refreshDepots(); renderSide();
}

// ---------------------------------------------------------------- survey
let surveyTimer = null; const surveyBoxes = [];
function ensureSurvey(points) {
  const bb = bboxOf(points, 0.018);
  surveyBoxes.push(bb);
  clearTimeout(surveyTimer);
  surveyTimer = setTimeout(async () => {
    const boxes = surveyBoxes.splice(0);
    for (const b of boxes) await surveyBBox(b);
    refreshCells();
  }, 600);
}
export async function surveyView() {
  const b = map.getBounds();
  if (map.getZoom() < 11.5) { toast('Zoom in further to survey demand (the area is too large).', 'warn'); return; }
  const n = await surveyBBox([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  refreshCells(); toast(n ? `Surveyed ${n} map tiles` : 'This area is already surveyed');
}
function updateSurveyStatus() {
  const el = $('#survey-status');
  if (D.loading > 0) el.textContent = `Surveying land use… ${D.loading} tiles left`;
  else if (D.list.length) el.textContent = `Demand model: ${Math.round(D.totals.pop).toLocaleString()} residents · ${Math.round(D.totals.jobs).toLocaleString()} jobs (simulated from OSM)`;
  else el.textContent = 'No demand surveyed yet';
}
on('survey', updateSurveyStatus);
on('catchment', () => { refreshCells(); if (UI.tab === 'stats') renderSide(); });

// ---------------------------------------------------------------- map interactions
let drag = null;
export function bindMap() {
  map.on('click', onMapClick);
  map.on('mousemove', e => {
    if (drag) return;
    const hit = pick(e.point, ['buses', 'stops-circle', 'depots', 'draft-nodes', ...(UI.tool === 'select' ? ['routes-line'] : [])]);
    document.body.classList.toggle('hovering', hit.length > 0 && (UI.tool === 'select' || hit[0].layer.id !== 'routes-line'));
  });
  map.on('mousedown', e => {
    if (e.originalEvent.button !== 0) return;
    if (UI.tool !== 'select' && UI.tool !== 'route') return;
    const hit = pick(e.point, ['draft-nodes', 'stops-circle', 'depots'], 7)[0];
    if (!hit) return;
    let target = null;
    if (hit.layer.id === 'draft-nodes' && hit.properties.kind === 'w') target = { kind: 'w', i: hit.properties.i };
    else if (hit.layer.id === 'stops-circle') target = { kind: 's', id: hit.properties.id };
    else if (hit.layer.id === 'depots') target = { kind: 'd', id: hit.properties.id };
    if (!target || (UI.tool === 'route' && target.kind !== 'w')) return;
    e.preventDefault();
    drag = { ...target, start: e.point, moved: false };
    map.dragPan.disable();
  });
  map.on('mousemove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.point.x - drag.start.x, e.point.y - drag.start.y) < 4) return;
    if (!drag.moved) { checkpoint(); drag.moved = true; document.body.classList.add('dragging'); }
    const ll = [e.lngLat.lng, e.lngLat.lat];
    if (drag.kind === 's') { getStop(drag.id).p = ll; refreshStops(); }
    if (drag.kind === 'd') { getDepot(drag.id).p = ll; refreshDepots(); }
    if (drag.kind === 'w') { draftNodes()[drag.i].w = ll; refreshDraft(); }
  });
  map.on('mouseup', e => {
    if (!drag) return;
    const d = drag; drag = null; map.dragPan.enable(); document.body.classList.remove('dragging');
    if (!d.moved) return;
    UI.suppressClick = true; setTimeout(() => { UI.suppressClick = false; }, 50);
    const snap = d.kind !== 'd' ? snapToRoad(e.point) : null;
    if (d.kind === 's') {
      const st = getStop(d.id); if (snap) { st.p = snap.p; st.brg = snap.brg; st.road = snap.road || st.road; }
      for (const r of routesUsingStop(d.id)) scheduleRebuild(r.id);
      refreshStops(); if (M.selection?.id === d.id) renderInspector();
    }
    if (d.kind === 'd') { for (const r of S.net.routes) if (!r.depot || r.depot === d.id) scheduleRebuild(r.id); }
    if (d.kind === 'w') { if (snap) draftNodes()[d.i].w = snap.p; refreshDraft(); scheduleRebuild(M.draft.routeId); }
  });
  map.on('contextmenu', e => {
    if (UI.tool === 'route' && M.draft) {
      const hit = pick(e.point, ['draft-nodes', 'stops-circle'], 7)[0];
      if (!hit) return;
      const nodes = draftNodes(); checkpoint();
      if (hit.layer.id === 'draft-nodes') nodes.splice(hit.properties.i, 1);
      else { const i = nodes.findLastIndex(n => n.s === hit.properties.id); if (i >= 0) nodes.splice(i, 1); }
      refreshDraft(); scheduleRebuild(M.draft.routeId); renderInspector();
    }
  });
}

function onMapClick(e) {
  if (UI.suppressClick) return;
  const ev = e.originalEvent;
  if (UI.tool === 'select') {
    const hit = pick(e.point, ['buses', 'stops-circle', 'depots', 'routes-line'], 6)[0];
    if (!hit) { select(null); return; }
    const id = hit.properties.id;
    if (hit.layer.id === 'buses') select('bus', id);
    else if (hit.layer.id === 'stops-circle') select('stop', id);
    else if (hit.layer.id === 'depots') select('depot', id);
    else select('route', id);
    return;
  }
  if (UI.tool === 'stop') {
    const hit = pick(e.point, ['stops-circle'], 7)[0];
    if (hit) { select('stop', hit.properties.id); return; }
    const snap = snapToRoad(e.point);
    if (!snap) { toast('Click on a road — stops must be on the street network.', 'warn'); return; }
    checkpoint(); const st = createStop(snap); select('stop', st.id);
    return;
  }
  if (UI.tool === 'depot') { createDepot([e.lngLat.lng, e.lngLat.lat]); setTool('select'); return; }
  if (UI.tool === 'route') {
    if (!M.draft) { const r = newRoute(); startDraft(r.id); }
    const hit = pick(e.point, ['stops-circle'], 8)[0];
    if (ev.altKey || M.draft.add === 'w') {
      const snap = snapToRoad(e.point); if (!snap) { toast('Waypoints must be on a road.', 'warn'); return; }
      addNode({ w: snap.p }, true); return;
    }
    if (hit) { addNode({ s: hit.properties.id }, ev.shiftKey); return; }
    const snap = snapToRoad(e.point);
    if (!snap) { toast('Click a stop or a road.', 'warn'); return; }
    checkpoint();
    const st = createStop(snap); addNode({ s: st.id }, ev.shiftKey);
  }
}

// ---------------------------------------------------------------- top bar
export function bindTop() {
  // city search
  const inp = $('#city-search'), ul = $('#city-results');
  bindPlaceSearch(inp, ul, place => goToPlace(place));
  // speeds
  $$('#speeds button').forEach(b => b.onclick = () => setSpeed(+b.dataset.speed));
  // network name
  $('#net-name').onchange = e => { S.net.name = e.target.value.trim() || 'Untitled network'; };
  // menus
  const menus = [['#btn-layers', '#menu-layers'], ['#btn-file', '#menu-file']];
  for (const [b, m] of menus) $(b).onclick = ev => { ev.stopPropagation(); const el = $(m); const open = el.hidden; menus.forEach(([, x]) => { $(x).hidden = true; }); el.hidden = !open; };
  document.addEventListener('click', e => { if (!e.target.closest('.menu')) menus.forEach(([, m]) => { $(m).hidden = true; }); if (!e.target.closest('.search')) ul.hidden = true; });
  $$('#menu-layers [data-ov]').forEach(c => c.onchange = () => {
    setOverlay(c.dataset.ov, c.checked);
    $$('#menu-layers [data-ov]').forEach(x => { x.checked = M.overlays.has(x.dataset.ov); });
    if (c.checked && (c.dataset.ov === 'demand' || c.dataset.ov === 'coverage') && !D.list.length) surveyView();
  });
  $$('#menu-layers [name=base]').forEach(r => r.onchange = () => { setBaseStyle(r.value); document.documentElement.dataset.theme = r.value === 'dark' ? 'dark' : 'light'; try { localStorage.setItem('bns.base', r.value); } catch { /* */ } });
  $('#btn-survey').onclick = () => surveyView();
  $$('#menu-file [data-act]').forEach(b => b.onclick = () => { $('#menu-file').hidden = true; fileAction(b.dataset.act); });
  $('#import-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { loadNetwork(JSON.parse(await f.text())); toast('Network imported'); } catch (err) { toast('Could not import: ' + err.message, 'bad'); }
    e.target.value = '';
  };
  // rail & sidebar
  $$('#rail button').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  $$('#side .tabs button').forEach(b => b.onclick = () => { UI.tab = b.dataset.tab; $$('#side .tabs button').forEach(x => x.classList.toggle('on', x === b)); renderSide(); });
  $('#side-filter').oninput = e => { UI.filter = e.target.value.toLowerCase(); renderSide(); };
  $('#side-toggle').onclick = () => document.body.classList.toggle('side-collapsed');
}

function bindPlaceSearch(inp, ul, onPick) {
  let timer = null, results = [], active = -1;
  const show = () => {
    ul.innerHTML = results.map((r, i) => `<li data-i="${i}" class="${i === active ? 'on' : ''}">${esc(r.label.split(', ')[0])}<small>${esc(r.label.split(', ').slice(1).join(', '))}${r.type ? ' · ' + esc(r.type) : ''}</small></li>`).join('');
    ul.hidden = !results.length;
    $$('li', ul).forEach(li => li.onclick = () => { onPick(results[+li.dataset.i]); ul.hidden = true; inp.value = results[+li.dataset.i].label.split(', ')[0]; });
  };
  inp.oninput = () => {
    clearTimeout(timer); const q = inp.value.trim();
    if (q.length < 3) { results = []; show(); return; }
    timer = setTimeout(async () => { try { results = await searchPlaces(q); active = -1; show(); } catch { toast('Place search unavailable', 'warn'); } }, 300);
  };
  inp.onkeydown = e => {
    if (e.key === 'ArrowDown') { active = Math.min(results.length - 1, active + 1); show(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(0, active - 1); show(); e.preventDefault(); }
    else if (e.key === 'Enter' && results.length) { onPick(results[Math.max(0, active)]); ul.hidden = true; inp.blur(); }
    else if (e.key === 'Escape') { ul.hidden = true; inp.blur(); }
  };
}

function goToPlace(pl) {
  if (pl.extent) map.fitBounds([[pl.extent[0], pl.extent[3]], [pl.extent[2], pl.extent[1]]], { maxZoom: 14.5, duration: 1200 });
  else map.flyTo({ center: pl.center, zoom: 13.5 });
  if (!S.net.stops.length) {
    S.net.city = { name: pl.label.split(', ')[0], center: pl.center, country: pl.country, lht: LHT.has(pl.country) };
    if (S.net.name === 'Untitled network') { S.net.name = S.net.city.name + ' buses'; $('#net-name').value = S.net.name; }
    resetDemand(); refreshCells();
    map.once('moveend', () => surveyAround(pl.center));
    emit('city');
  }
}
function surveyAround(c) { const dLat = 0.03, dLon = 0.045; surveyBBox([c[0] - dLon, c[1] - dLat, c[0] + dLon, c[1] + dLat]).then(refreshCells); }

export function setSpeed(v) {
  if (v === 0) SIM.paused = true; else { SIM.paused = false; SIM.speed = v; }
  $$('#speeds button').forEach(b => b.classList.toggle('on', SIM.paused ? b.dataset.speed === '0' : +b.dataset.speed === SIM.speed));
}

// ---------------------------------------------------------------- file
function fileAction(act) {
  if (act === 'save') { saveLocal(S.net.name) ? toast(`Saved “${S.net.name}” in this browser`) : toast('Save failed — storage full?', 'bad'); }
  if (act === 'load') showLoad();
  if (act === 'export') {
    const blob = new Blob([exportJSON()], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (S.net.name || 'network').replace(/[^\w\- ]+/g, '') + '.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  if (act === 'import') $('#import-file').click();
  if (act === 'new') showStart(true);
  if (act === 'help') showHelp();
}
function showLoad() {
  const saves = listSaves(); const names = Object.keys(saves).sort((a, b) => saves[b].at - saves[a].at);
  openModal(`<div class="mh"><h1>Open a saved network</h1><p>Networks are stored in this browser. Use Export to keep a file.</p></div><div class="mb">
    ${names.length ? `<ul class="saves">${names.map(n => `<li><div class="main"><b>${esc(n)}</b><div class="faint">${new Date(saves[n].at).toLocaleString()} · ${saves[n].data.routes.length} routes · ${saves[n].data.stops.length} stops</div></div><button class="btn primary" data-open="${esc(n)}">Open</button><button class="btn danger" data-del="${esc(n)}">Delete</button></li>`).join('')}</ul>` : '<p class="muted">Nothing saved yet.</p>'}
    <div class="btns"><button class="btn" id="ld-close">Close</button></div></div>`, m => {
    $('#ld-close', m).onclick = closeModal;
    $$('[data-open]', m).forEach(b => b.onclick = () => { closeModal(); loadNetwork(saves[b.dataset.open].data); toast(`Opened “${b.dataset.open}”`); });
    $$('[data-del]', m).forEach(b => b.onclick = () => { deleteSave(b.dataset.del); showLoad(); });
  });
}
function showHelp() {
  const rows = [['Space', 'Pause / resume'], ['1–6', 'Speed 1×, 2×, 5×, 10×, 30×, 60×'], ['V S R D', 'Select · Stop · Route · Depot tool'], ['Alt+click', 'Add a waypoint while editing a route'], ['Shift+click', 'Insert a stop at the best position'], ['Right-click', 'Remove a stop or waypoint from the route being edited'], ['Backspace', 'Remove last point of route being edited'], ['Enter / Esc', 'Finish editing / clear selection'], ['Delete', 'Delete selected stop, route or depot'], ['⌘/Ctrl+Z', 'Undo (⇧ to redo)'], ['F', 'Follow selected bus']];
  openModal(`<div class="mh"><h1>Controls</h1><p>Roads, buildings and land use come from OpenStreetMap. Routes are calculated on real roads with Valhalla's bus profile (OSRM as fallback). Passenger demand is a simulation derived from mapped buildings and facilities — not census data.</p></div>
  <div class="mb"><div class="help-grid">${rows.map(([k, v]) => `<div><kbd>${esc(k)}</kbd></div><div>${esc(v)}</div>`).join('')}</div>
  <p class="muted" style="margin-top:14px">Workflow: place stops → build a route by clicking stops in order → set its timetable → build a depot. Buses leave the depot at the right time, run the timetable and return when their duty ends.</p>
  <div class="btns"><button class="btn primary" id="hp-close">Close</button></div></div>`, m => { $('#hp-close', m).onclick = closeModal; });
}

export function showStart(isNew = false) {
  const auto = listSaves()['Autosave'];
  let mode = 'sandbox';
  openModal(`<div class="mh"><h1>${isNew ? 'New network' : 'Plan a bus network anywhere'}</h1><p>Pick a place, then design stops, routes, timetables and depots on the real street network.</p></div>
  <div class="mb">
    <div class="choices">
      <button class="choice on" data-mode="sandbox"><b>Sandbox</b><span>Unlimited money. Buses are supplied automatically as the timetable needs them.</span></button>
      <button class="choice" data-mode="management"><b>Management</b><span>${money(3000000)} to start. Buy buses, build depots and balance fares against costs.</span></button>
    </div>
    <div class="search" style="width:100%;margin-top:12px"><input id="st-search" type="search" placeholder="Search a town or city…" autocomplete="off" style="padding:10px 12px;font-size:15px"><ul id="st-results" class="dropdown" hidden></ul></div>
    <div class="quick">${[['Watford, UK', [-0.3963, 51.6565], 'GB'], ['Brighton, UK', [-0.1372, 50.8225], 'GB'], ['Fort Collins, US', [-105.0844, 40.5853], 'US'], ['Manresa, Spain', [1.8262, 41.7252], 'ES'], ['Utrecht, NL', [5.1214, 52.0907], 'NL'], ['Christchurch, NZ', [172.6362, -43.5321], 'NZ']].map(([n, c, cc]) => `<button data-q='${JSON.stringify({ label: n, center: c, country: cc })}'>${esc(n)}</button>`).join('')}</div>
    ${!isNew && auto ? `<div class="note" style="margin-top:14px">Continue where you left off: <b>${esc(auto.data.name)}</b> (${auto.data.routes.length} routes) <button class="btn primary" id="st-continue" style="margin-left:8px">Continue</button></div>` : ''}
    <p class="faint" style="margin-top:12px;font-size:12px">Map data © OpenStreetMap contributors. Tiles: OpenFreeMap. Routing: Valhalla/FOSSGIS & OSRM.</p>
  </div>`, m => {
    $$('[data-mode]', m).forEach(b => b.onclick = () => { mode = b.dataset.mode; $$('[data-mode]', m).forEach(x => x.classList.toggle('on', x === b)); });
    const begin = place => {
      closeModal();
      const st = freshState(); st.mode = mode; loadNetwork(st, { quiet: true });
      goToPlace({ ...place, extent: null });
      setSpeed(0);
      toast('Use the Stop tool (S) to place stops, then the Route tool (R).', 'info', 6000);
    };
    bindPlaceSearch($('#st-search', m), $('#st-results', m), begin);
    $$('[data-q]', m).forEach(b => b.onclick = () => begin(JSON.parse(b.dataset.q)));
    const c = $('#st-continue', m); if (c) c.onclick = () => { closeModal(); loadNetwork(auto.data); };
    setTimeout(() => $('#st-search', m)?.focus(), 50);
  });
}

export async function loadNetwork(data, { quiet = false } = {}) {
  loadData(JSON.parse(JSON.stringify(data)));
  resetDemand();
  M.selection = null; M.draft = null;
  $('#net-name').value = S.net.name;
  updateModePill();
  if (S.net.city?.center && !quiet) {
    const pts = S.net.stops.map(s => s.p);
    if (pts.length) fitPoints(pts); else map.jumpTo({ center: S.net.city.center, zoom: 13.5 });
  }
  refreshAll(); renderSide(); renderInspector();
  for (const r of S.net.routes) await rebuildRoute(r, { replan: false });
  networkChanged();
  if (S.net.demand?.tiles?.length) {
    const { restoreSurvey } = await import('./demand.js');
    await restoreSurvey(S.net.demand.tiles, S.net.demand.lat0); refreshCells();
  }
  refreshAll(); renderSide();
}
export function updateModePill() {
  const p = $('#mode-pill'); const mg = S.net.mode === 'management';
  p.textContent = mg ? 'Management' : 'Sandbox'; p.classList.toggle('mgmt', mg);
  $('#cash').hidden = !mg;
}
on('loaded', updateModePill);

// ---------------------------------------------------------------- sidebar
const fmtMin = s => (s == null || !isFinite(s) ? '—' : s < 60 ? Math.round(s) + ' s' : (s / 60).toFixed(s < 600 ? 1 : 0) + ' min');
const pct = v => (v == null || !isFinite(v) ? '—' : Math.round(v * 100) + '%');
const badge = r => `<span class="badge" style="background:${esc(r.color)}">${esc(r.num)}</span>`;
const statusDot = rt => !rt ? '<span class="dot"></span>' : rt.status === 'ready' ? '<span class="dot ok" title="Running"></span>' : rt.status === 'routing' ? '<span class="dot warn" title="Routing"></span>' : `<span class="dot bad" title="${esc(rt.error || rt.status)}"></span>`;
const match = (...xs) => !UI.filter || xs.some(x => String(x ?? '').toLowerCase().includes(UI.filter));

export function renderSide() {
  const el = $('#side-body'); if (!el) return;
  const t = S.net.clock.t, h = hourOf(t), dt = dayType(t);
  const sel = M.selection;
  let html = '';
  if (UI.tab === 'routes') {
    html += `<div class="sec"><span>${S.net.routes.length} routes</span><button class="btn" id="new-route">+ New route</button></div>`;
    if (!S.net.routes.length) html += `<div class="empty"><b>No routes yet.</b><br>Choose <b>Route</b> (R) and click stops — or roads — in order. Each click on a road creates a stop there.</div>`;
    for (const r of S.net.routes) {
      if (!match(r.num, r.name)) continue;
      const rt = SIM.rt.get(r.id); const n = busesOnRoute(r.id).length; const bph = bphAt(r, h, dt);
      html += `<div class="row ${sel?.type === 'route' && sel.id === r.id ? 'on' : ''}" data-sel="route:${r.id}">${badge(r)}<div class="main"><div class="t">${esc(r.name)}</div><div class="s">${statusDot(rt)} ${r.kind === 'bi' ? 'Two-way' : r.kind === 'loop' ? 'Circular' : 'One-way'} · ${rt?.patterns?.out ? fmtDist(rt.patterns.out.length) : '—'}</div></div><div class="r">${n} bus${n === 1 ? '' : 'es'}<br>${bph ? bph + '/h' : 'no service'}</div></div>`;
    }
  } else if (UI.tab === 'stops') {
    html += `<div class="sec"><span>${S.net.stops.length} stops</span><span>waiting</span></div>`;
    if (!S.net.stops.length) html += `<div class="empty"><b>No stops yet.</b><br>Choose <b>Stop</b> (S) and click on roads to place stops.</div>`;
    const counts = new Map(); for (const r of S.net.routes) for (const n of [...r.nodes, ...(r.inNodes || [])]) if (n.s) { if (!counts.has(n.s)) counts.set(n.s, new Set()); counts.get(n.s).add(r); }
    let shown = 0;
    for (const s of S.net.stops) {
      const rs = [...(counts.get(s.id) || [])];
      if (!match(s.name, s.road, ...rs.map(r => r.num))) continue;
      if (++shown > 400) break;
      html += `<div class="row ${sel?.type === 'stop' && sel.id === s.id ? 'on' : ''}" data-sel="stop:${s.id}"><div class="main"><div class="t">${esc(s.name)}</div><div class="s">${rs.length ? rs.map(r => esc(r.num)).join(' · ') : 'Not served'}</div></div><div class="r">${waitingAt(s.id)}</div></div>`;
    }
  } else if (UI.tab === 'depots') {
    html += `<div class="sec"><span>${S.net.depots.length} depots</span><span>vehicles</span></div>`;
    if (!S.net.depots.length) html += `<div class="empty"><b>No depots yet.</b><br>Buses need a depot to start from. Choose <b>Depot</b> (D) and click a site near your routes.</div>`;
    for (const d of S.net.depots) {
      if (!match(d.name)) continue;
      const vs = S.net.vehicles.filter(v => v.depot === d.id); const out = vs.filter(v => SIM.buses.has(v.id)).length;
      html += `<div class="row ${sel?.type === 'depot' && sel.id === d.id ? 'on' : ''}" data-sel="depot:${d.id}"><div class="main"><div class="t">${esc(d.name)}</div><div class="s">${esc(DEPOT_SIZES[d.size]?.name || '')} · ${d.bays} maintenance bays</div></div><div class="r">${vs.length}/${d.cap}<br>${out} out</div></div>`;
    }
  } else if (UI.tab === 'fleet') {
    const total = S.net.vehicles.length, out = SIM.buses.size;
    const req = S.net.routes.reduce((a, r) => a + (fleetRequirement(r, SIM.rt.get(r.id), 'wk').pvr || 0), 0);
    html += `<div class="ib"><div class="kpis"><div class="kpi"><div class="l">In service now</div><div class="v">${out}<small> / ${total}</small></div></div><div class="kpi"><div class="l">Peak requirement</div><div class="v">${req}<small> buses</small></div></div></div>
      ${S.net.mode === 'sandbox' ? '<div class="note">Sandbox: vehicles are added to depots automatically when a duty needs one.</div>' : total < req ? `<div class="note warn">Fleet is ${req - total} short of the weekday peak requirement. Buy buses from a depot's panel.</div>` : ''}</div>`;
    let shown = 0;
    for (const v of S.net.vehicles) {
      const bus = SIM.buses.get(v.id); const r = bus ? getRoute(bus.block.route) : null; const d = getDepot(v.depot);
      if (!match(v.no, VEHICLE_TYPES[v.type].name, d?.name, r?.num)) continue;
      if (++shown > 400) break;
      const status = bus ? (bus.phase === 'pullout' ? 'Leaving depot' : bus.phase === 'pullin' ? 'Returning' : `Route ${esc(r?.num)}`) : v.cond < 0.2 ? 'Needs maintenance' : 'At depot';
      html += `<div class="row ${sel?.type === 'bus' && sel.id === v.id ? 'on' : ''}" data-sel="${bus ? 'bus' : 'depot'}:${bus ? v.id : v.depot}"><div class="main"><div class="t">${esc(v.no)} <span class="faint" style="font-weight:400">· ${esc(VEHICLE_TYPES[v.type].name)}</span></div><div class="s">${status} · ${esc(d?.name || '')}</div></div><div class="r" style="width:64px"><div class="meter ${v.cond < 0.4 ? 'hi' : v.cond < 0.7 ? 'mid' : ''}"><div style="width:${Math.round(v.cond * 100)}%"></div></div><span class="faint">${Math.round(v.km).toLocaleString()} km</span></div></div>`;
    }
    if (!total) html += `<div class="empty">No vehicles yet.</div>`;
  } else if (UI.tab === 'stats') html += statsHTML();
  el.innerHTML = html;
  $$('[data-sel]', el).forEach(row => row.onclick = () => { const [type, id] = row.dataset.sel.split(':'); select(type, id, { fly: true }); });
  const nr = $('#new-route', el); if (nr) nr.onclick = () => { const r = newRoute(); startDraft(r.id); };
}

function statsHTML() {
  const st = SIM.stats; const prev = SIM.prevStats;
  if (!st) return `<div class="empty"><b>No statistics yet.</b><br>Press play — figures build up as the simulated day runs.</div>`;
  const t = S.net.clock.t; const hNow = Math.floor(hourOf(t));
  const routes = S.net.routes.map(r => ({ r, s: st.routes[r.id] })).filter(x => x.s);
  let dep = 0, ont = 0, loadSum = 0, loadN = 0; for (const { s } of routes) { dep += s.deps; ont += s.onTime; loadSum += s.loadSum; loadN += s.loadN; }
  const fleet = S.net.vehicles.length;
  const covPop = D.totals.pop ? D.coveredPop / D.totals.pop : null;
  const profit = st.revenue - st.cost;
  const maxB = Math.max(1, ...st.hourly.map(x => x.board));
  const served = st.boardings ? st.journeys : 0;
  let html = `<div class="ib">
  <div class="kpis">
    <div class="kpi"><div class="l">Passengers today</div><div class="v">${st.boardings.toLocaleString()}</div></div>
    <div class="kpi"><div class="l">Average wait</div><div class="v">${fmtMin(st.waitN ? st.waitSum / st.waitN : null)}</div></div>
    <div class="kpi"><div class="l">On-time departures</div><div class="v">${pct(dep ? ont / dep : null)}</div></div>
    <div class="kpi"><div class="l">Average occupancy</div><div class="v">${pct(loadN ? loadSum / loadN : null)}</div></div>
    <div class="kpi"><div class="l">Fleet utilisation</div><div class="v">${fleet ? pct(SIM.buses.size / fleet) : '—'}<small> ${SIM.buses.size}/${fleet}</small></div></div>
    <div class="kpi"><div class="l">Population within ${COVER_DIST} m</div><div class="v">${pct(covPop)}</div></div>
    <div class="kpi ${profit >= 0 ? 'good' : 'bad'} big"><div class="l">Today: revenue ${money(st.revenue)} · costs ${money(st.cost)}</div><div class="v">${money(profit)} <small>${profit >= 0 ? 'surplus' : 'deficit'}</small></div></div>
  </div>
  <div class="sec" style="padding:0 0 2px"><span>Boardings by hour</span><span>${served.toLocaleString()} journeys completed</span></div>
  <div class="bars">${st.hourly.map((x, i) => `<div class="${i === hNow ? 'now' : x.board ? 'has' : ''}" style="height:${(x.board / maxB) * 100}%" title="${String(i).padStart(2, '0')}:00 — ${x.board} boardings, avg wait ${fmtMin(x.waitN ? x.wait / x.waitN : null)}"></div>`).join('')}</div>
  <div class="bars-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
  <div class="sec" style="padding:14px 0 4px"><span>Demand (simulated trips today)</span></div>
  <div class="kv">
    <span>Trips generated</span><span>${st.demand.toLocaleString()}</span>
    <span>Took the bus</span><span>${(st.demand - st.lostCover - st.lostService - st.walked - st.other).toLocaleString()}</span>
    <span>No stop within walking distance</span><span>${st.lostCover.toLocaleString()}</span>
    <span>No useful service</span><span>${st.lostService.toLocaleString()}</span>
    <span>Walked / used other mode</span><span>${(st.walked + st.other).toLocaleString()}</span>
    <span>Gave up waiting</span><span>${st.abandoned.toLocaleString()}</span>
    <span>Left behind (bus full)</span><span>${st.leftBehind.toLocaleString()}</span>
    <span>Transfers</span><span>${st.transfers.toLocaleString()}</span>
  </div>
  <div class="sec" style="padding:8px 0 4px"><span>Routes today</span></div>
  <table class="t"><tr><th>Route</th><th>Pax</th><th>On time</th><th>Load</th><th>Profit</th></tr>
  ${routes.map(({ r, s }) => `<tr data-sel="route:${r.id}" style="cursor:pointer"><td>${badge(r)}</td><td>${s.board.toLocaleString()}</td><td>${pct(s.deps ? s.onTime / s.deps : null)}</td><td>${pct(s.loadN ? s.loadSum / s.loadN : null)}</td><td style="color:${s.rev - s.cost >= 0 ? 'var(--ok)' : 'var(--bad)'}">${money(s.rev - s.cost)}</td></tr>`).join('')}
  </table>`;
  const hist = S.net.finance.history.slice(-7);
  if (hist.length) html += `<div class="sec" style="padding:14px 0 4px"><span>Previous days</span></div><table class="t"><tr><th>Day</th><th>Pax</th><th>Wait</th><th>Revenue</th><th>Result</th></tr>${hist.map(d => `<tr><td>${WEEKDAYS[d.dow]}</td><td>${d.boardings.toLocaleString()}</td><td>${fmtMin(d.avgWait)}</td><td>${money(d.revenue)}</td><td style="color:${d.revenue - d.cost >= 0 ? 'var(--ok)' : 'var(--bad)'}">${money(d.revenue - d.cost)}</td></tr>`).join('')}</table>`;
  if (prev && !hist.length) void prev;
  html += `<p class="faint" style="font-size:11px;margin-top:12px">Passenger demand is simulated from OpenStreetMap buildings, land use and facilities, with typical trip rates and time-of-day profiles. It is not verified ridership data.</p></div>`;
  return html;
}

// ---------------------------------------------------------------- inspector
export function renderInspector() {
  const sel = M.selection; const box = $('#insp');
  document.body.classList.toggle('no-insp', !sel);
  if (!sel) { box.hidden = true; return; }
  box.hidden = false;
  const body = $('#insp-body');
  if (sel.type === 'route') body.innerHTML = routeHTML(getRoute(sel.id));
  else if (sel.type === 'stop') body.innerHTML = stopHTML(getStop(sel.id));
  else if (sel.type === 'depot') body.innerHTML = depotHTML(getDepot(sel.id));
  else if (sel.type === 'bus') body.innerHTML = busHTML(SIM.buses.get(sel.id));
  if (!body.firstChild || body.innerHTML === 'undefined') { select(null); return; }
  bindInspector(body, sel);
}

function header(title, sub, lead = '') { return `<div class="ih">${lead}<div class="main"><h2>${title}</h2><div class="sub">${sub}</div></div><button class="x" data-close aria-label="Close">×</button></div>`; }

function routeHTML(r) {
  if (!r) return '';
  const rt = SIM.rt.get(r.id);
  const tabs = `<div class="itabs">${[['path', 'Route'], ['timetable', 'Timetable & fleet'], ['perf', 'Performance']].map(([k, l]) => `<button data-itab="${k}" class="${UI.inspTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  let html = header(esc(r.name), `${r.kind === 'bi' ? 'Two-way' : r.kind === 'loop' ? 'Circular' : 'One-way'} · ${r.nodes.filter(n => n.s).length} stops`, badge(r)) + tabs + '<div class="ib">';
  if (UI.inspTab === 'path') {
    const editing = M.draft?.routeId === r.id;
    const statusNote = !rt ? '' : rt.status === 'routing' ? '<div class="note">Calculating road route…</div>' : rt.error ? `<div class="note ${rt.status === 'nodepot' ? 'warn' : rt.status === 'draft' ? '' : 'bad'}">${esc(rt.error)}</div>` : '';
    html += `
    <label class="field"><span>Number</span><input id="r-num" value="${esc(r.num)}" maxlength="6"></label>
    <label class="field"><span>Name</span><input id="r-name" value="${esc(r.name)}"></label>
    <label class="field"><span>Colour</span><span style="display:flex;gap:6px;align-items:center"><input id="r-color" type="color" value="${esc(r.color)}">${ROUTE_COLORS.slice(0, 8).map(c => `<button data-color="${c}" style="width:18px;height:18px;border-radius:50%;border:2px solid var(--panel);box-shadow:0 0 0 1px var(--line2);background:${c};padding:0" aria-label="${c}"></button>`).join('')}</span></label>
    <div class="field"><span>Service type</span><div class="seg">${[['bi', 'Two-way'], ['loop', 'Circular'], ['one', 'One-way']].map(([k, l]) => `<button data-kind="${k}" class="${r.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <label class="field"><span>Depot</span><select id="r-depot"><option value="">Nearest${rt?.depot && !r.depot ? ' (' + esc(getDepot(rt.depot)?.name) + ')' : ''}</option>${S.net.depots.map(d => `<option value="${d.id}" ${r.depot === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
    <label class="field"><span>Vehicle type</span><select id="r-vtype">${Object.entries(VEHICLE_TYPES).map(([k, v]) => `<option value="${k}" ${r.vtype === k ? 'selected' : ''}>${esc(v.name)} · ${v.cap} pax</option>`).join('')}</select></label>
    ${statusNote}
    ${rt?.patterns?.out ? `<div class="kv"><span>Length ${r.kind === 'bi' ? 'out / back' : ''}</span><span>${fmtDist(rt.patterns.out.length)}${rt.patterns.in ? ' / ' + fmtDist(rt.patterns.in.length) : ''}</span><span>Road routing</span><span>${rt.patterns.out.engine === 'valhalla' ? 'Valhalla · bus profile' : 'OSRM · car profile (fallback)'}</span></div>` : ''}
    <div class="btns">${editing ? `<button class="btn primary" id="r-done">Done editing</button>` : `<button class="btn primary" id="r-edit">Edit path on map</button>`}
      ${r.kind === 'bi' ? `<button class="btn" id="r-inbound">${r.inNodes ? 'Mirror inbound' : 'Custom inbound'}</button>` : ''}
      <button class="btn" id="r-reverse">Reverse</button></div>
    ${editing ? `<div class="field"><span>Map clicks add</span><div class="seg">${[['s', 'Stops'], ['w', 'Waypoints']].map(([k, l]) => `<button data-add="${k}" class="${(M.draft.add || 's') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}
    ${editing && r.kind === 'bi' && r.inNodes ? `<div class="seg" style="margin:4px 0">${[['out', 'Edit outbound'], ['in', 'Edit inbound']].map(([k, l]) => `<button data-dir="${k}" class="${M.draft.dir === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
    ${nodeList(r, 'out', r.kind === 'bi' ? 'Outbound' : 'Stops & waypoints')}
    ${r.kind === 'bi' && r.inNodes ? nodeList(r, 'in', 'Inbound') : ''}
    <div class="btns" style="margin-top:14px"><button class="btn danger" id="r-delete">Delete route</button></div>`;
  } else if (UI.inspTab === 'timetable') html += timetableHTML(r, rt);
  else html += routePerfHTML(r);
  return html + '</div>';
}

function nodeList(r, dir, title) {
  const nodes = dir === 'in' ? r.inNodes : r.nodes;
  let k = 0;
  return `<div class="sec" style="padding:10px 0 0"><span>${title}</span><span>${nodes.filter(n => n.s).length} stops</span></div><ul class="nodes">${nodes.map((n, i) => {
    const isS = !!n.s; if (isS) k++;
    return `<li class="${isS ? 's' : 'w'}"><span class="n">${isS ? k : '·'}</span><span class="nm">${isS ? esc(getStop(n.s)?.name) : 'via waypoint'}</span>
    <button data-mv="${dir}:${i}:-1" title="Move up" aria-label="Move up">↑</button><button data-mv="${dir}:${i}:1" title="Move down" aria-label="Move down">↓</button><button data-rm="${dir}:${i}" title="Remove" aria-label="Remove">×</button></li>`;
  }).join('') || '<li class="faint">Click stops on the map to add them.</li>'}</ul>`;
}

function timetableHTML(r, rt) {
  const s = r.sched;
  let html = `<table class="sched"><tr><th></th><th>First</th><th>Last</th><th title="Buses per hour in weekday peaks">Peak</th><th title="Buses per hour, daytime">Day</th><th title="Buses per hour after 19:00">Eve</th></tr>
  ${DAY_KEYS.map(k => `<tr><td><label style="display:flex;gap:5px;align-items:center;white-space:nowrap"><input type="checkbox" data-sc="${k}.on" ${s[k].on ? 'checked' : ''}>${DAY_NAMES[k]}</label></td><td><input data-sc="${k}.first" value="${s[k].first}" pattern="[0-2]?[0-9]:[0-5][0-9]" inputmode="numeric" aria-label="${DAY_NAMES[k]} first departure"></td><td><input data-sc="${k}.last" value="${s[k].last}" pattern="[0-2]?[0-9]:[0-5][0-9]" inputmode="numeric" aria-label="${DAY_NAMES[k]} last departure"></td>
  <td><input type="number" min="0" max="30" data-sc="${k}.peak" value="${s[k].peak}" ${k !== 'wk' ? 'title="Weekend services have no peak"' : ''}></td><td><input type="number" min="0" max="30" data-sc="${k}.off" value="${s[k].off}"></td><td><input type="number" min="0" max="30" data-sc="${k}.eve" value="${s[k].eve}"></td></tr>`).join('')}
  </table>
  <p class="faint" style="font-size:11px;margin:4px 0 10px">Times as HH:MM; frequencies in buses per hour. Weekday peaks ${hhmm(S.net.settings.peakAM[0] * 3600)}–${hhmm(S.net.settings.peakAM[1] * 3600)} and ${hhmm(S.net.settings.peakPM[0] * 3600)}–${hhmm(S.net.settings.peakPM[1] * 3600)}.</p>
  <label class="field"><span>Layover at termini</span><input type="number" min="1" max="30" id="r-layover" value="${s.layover}" style="width:80px"> </label>`;
  if (!rt?.patterns?.out) return html + '<div class="note">Fleet requirement appears once the route has a road path.</div>';
  const dt = UI.ttDay || 'wk';
  const fr = fleetRequirement(r, rt, dt);
  html += `<div class="sec" style="padding:10px 0 4px"><span>Fleet requirement</span><div class="seg">${DAY_KEYS.map(k => `<button data-ttday="${k}" class="${dt === k ? 'on' : ''}">${DAY_NAMES[k]}</button>`).join('')}</div></div>
  <table class="t"><tr><th>Period</th><th>Every</th><th>Run</th><th>Cycle</th><th>Buses</th></tr>
  ${fr.rows.map(x => `<tr><td>${x.period}</td><td>${x.bph ? Math.round(x.headway / 60) + ' min' : '—'}</td><td>${Math.round(x.runOut / 60)}′</td><td>${Math.round(x.cycle / 60)}′</td><td><b>${x.buses || '—'}</b></td></tr>`).join('')}
  <tr class="tot"><td colspan="4">Peak vehicle requirement</td><td>${fr.pvr}</td></tr></table>
  <p class="faint" style="font-size:11px">Cycle = run time each way (with traffic for that time of day and stop dwell) + layover at each terminus. Buses = ⌈cycle ÷ headway⌉.</p>`;
  const dep = getDepot(rt.depot);
  if (dep) {
    const have = S.net.vehicles.filter(v => v.depot === dep.id).length;
    const need = S.net.routes.filter(x => SIM.rt.get(x.id)?.depot === dep.id).reduce((a, x) => a + fleetRequirement(x, SIM.rt.get(x.id), 'wk').pvr, 0);
    html += `<div class="note ${S.net.mode === 'management' && have < need ? 'warn' : ''}">${esc(dep.name)}: ${have} vehicles for ${need} needed at the weekday peak (all its routes).${S.net.mode === 'management' && have < need ? ` <button class="btn" id="r-buy" style="margin-top:6px">Buy ${need - have} × ${esc(VEHICLE_TYPES[r.vtype].name)} (${money((need - have) * VEHICLE_TYPES[r.vtype].cost)})</button>` : ''}</div>`;
  }
  const deps = departures(r, dt);
  html += `<div class="sec" style="padding:10px 0 4px"><span>Departures from ${esc(getStop(rt.patterns.out.stops[0].id)?.name)}</span><span>${deps.length}</span></div><div class="deps">${deps.map(d => `<span>${hhmm(d)}</span>`).join('')}</div>`;
  return html;
}

function routePerfHTML(r) {
  const s = SIM.stats ? routeStats(r.id) : null;
  const buses = busesOnRoute(r.id);
  if (!s) return '<div class="note">Press play to start the simulation.</div>';
  const profit = s.rev - s.cost;
  return `<div class="kpis">
    <div class="kpi"><div class="l">Passengers today</div><div class="v">${s.board.toLocaleString()}</div></div>
    <div class="kpi"><div class="l">Buses out now</div><div class="v">${buses.length}</div></div>
    <div class="kpi"><div class="l">On-time departures</div><div class="v">${pct(s.deps ? s.onTime / s.deps : null)}</div></div>
    <div class="kpi"><div class="l">Average lateness</div><div class="v">${fmtMin(s.deps ? s.lateSum / s.deps : null)}</div></div>
    <div class="kpi"><div class="l">Average occupancy</div><div class="v">${pct(s.loadN ? s.loadSum / s.loadN : null)}</div></div>
    <div class="kpi"><div class="l">Highest load</div><div class="v">${s.maxLoad}<small> / ${VEHICLE_TYPES[r.vtype].cap}</small></div></div>
    <div class="kpi ${profit >= 0 ? 'good' : 'bad'} big"><div class="l">Revenue ${money(s.rev)} · costs ${money(s.cost)}</div><div class="v">${money(profit)}</div></div>
  </div>
  <div class="kv"><span>Trips completed</span><span>${s.trips}</span><span>Trips cancelled (no bus)</span><span>${s.lostTrips}</span><span>Bus-km</span><span>${s.km.toFixed(0)}</span><span>Bus-hours</span><span>${s.hours.toFixed(1)}</span><span>Passenger-km</span><span>${s.paxKm.toFixed(0)}</span><span>Cost per passenger</span><span>${s.board ? money2(s.cost / s.board) : '—'}</span><span>Passengers left behind</span><span>${s.crowded}</span></div>
  <div class="sec" style="padding:6px 0 4px"><span>Vehicles on this route</span></div>
  ${buses.map(b => `<div class="row" data-selbus="${b.id}" style="padding:6px 4px"><div class="main"><div class="t">Bus ${esc(b.veh.no)}</div><div class="s">${esc(nextStopName(b))}</div></div><div class="r">${b.pax.length}/${b.cap}<br>${b.phase === 'service' || b.phase === 'dwell' ? delayText(b.delay) : ''}</div></div>`).join('') || '<p class="faint">None in service right now.</p>'}`;
}
const delayText = d => (Math.abs(d) < 60 ? 'on time' : d > 0 ? `+${Math.round(d / 60)} min late` : `${Math.round(-d / 60)} min early`);

function stopHTML(s) {
  if (!s) return '';
  const rs = routesUsingStop(s.id);
  const t = S.net.clock.t;
  // upcoming scheduled departures
  const ups = [];
  for (const day of SIM.days.values()) for (const b of day.blocks) {
    if (b.state === 'cancelled' || b.state === 'missed' || b.state === 'done') continue;
    for (const tr of b.trips) {
      if (!tr.pat) continue; const idx = tr.pat.idx.get(s.id); if (!idx) continue;
      for (const i of idx) { if (i === tr.pat.stops.length - 1) continue; const at = tr.dep + tr.prof[i]; if (at >= t - 30 && at < t + 3 * 3600) ups.push({ at, r: getRoute(tr.route), to: getStop(tr.to)?.name }); }
    }
  }
  ups.sort((a, b) => a.at - b.at);
  const w = SIM.waiting.get(s.id) || [];
  const longest = w.length ? Math.max(...w.map(p => t - p.waitStart)) : 0;
  return header(esc(s.name), esc(s.road || 'Bus stop')) + `<div class="ib">
    <label class="field"><span>Name</span><input id="s-name" value="${esc(s.name)}"></label>
    <div class="kpis"><div class="kpi"><div class="l">Waiting now</div><div class="v">${w.length}</div></div><div class="kpi"><div class="l">Longest wait</div><div class="v">${fmtMin(longest || null)}</div></div></div>
    <div class="sec" style="padding:4px 0"><span>Routes</span></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${rs.map(r => `<span data-selroute="${r.id}" style="cursor:pointer">${badge(r)}</span>`).join('') || '<span class="faint">Not on any route yet</span>'}</div>
    <div class="sec" style="padding:12px 0 4px"><span>Next departures</span></div>
    <table class="t"><tr><th>Due</th><th>Route</th><th>To</th></tr>${ups.slice(0, 8).map(u => `<tr><td>${hhmm(u.at)}</td><td>${u.r ? badge(u.r) : ''}</td><td style="text-align:left;max-width:150px;overflow:hidden;text-overflow:ellipsis">${esc(u.to)}</td></tr>`).join('') || '<tr><td colspan="3" class="faint">No departures in the next 3 hours</td></tr>'}</table>
    <div class="btns" style="margin-top:14px"><button class="btn danger" id="s-delete">Delete stop</button></div>
    <p class="faint" style="font-size:11px">${s.p[1].toFixed(5)}, ${s.p[0].toFixed(5)} · drag the stop in Select mode to move it</p></div>`;
}

function depotHTML(d) {
  if (!d) return '';
  const vs = S.net.vehicles.filter(v => v.depot === d.id);
  const out = vs.filter(v => SIM.buses.has(v.id)).length;
  const avgCond = vs.length ? vs.reduce((a, v) => a + v.cond, 0) / vs.length : 1;
  const routes = S.net.routes.filter(r => SIM.rt.get(r.id)?.depot === d.id);
  const mg = S.net.mode === 'management';
  return header(esc(d.name), `${esc(DEPOT_SIZES[d.size]?.name)} · capacity ${d.cap} · ${d.bays} maintenance bays`) + `<div class="ib">
    <label class="field"><span>Name</span><input id="d-name" value="${esc(d.name)}"></label>
    ${!mg ? `<label class="field"><span>Size</span><select id="d-size">${Object.entries(DEPOT_SIZES).map(([k, v]) => `<option value="${k}" ${d.size === k ? 'selected' : ''}>${v.name} — ${v.cap} buses</option>`).join('')}</select></label>` : ''}
    <div class="kpis"><div class="kpi"><div class="l">Vehicles</div><div class="v">${vs.length}<small> / ${d.cap}</small></div></div><div class="kpi"><div class="l">Out in service</div><div class="v">${out}</div></div>
    <div class="kpi"><div class="l">Average condition</div><div class="v">${pct(avgCond)}</div></div><div class="kpi"><div class="l">Serviced per night</div><div class="v">${d.bays * 4}</div></div></div>
    <div class="sec" style="padding:4px 0"><span>Routes operated</span></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">${routes.map(r => `<span data-selroute="${r.id}" style="cursor:pointer">${badge(r)}</span>`).join('') || '<span class="faint">None — routes use their nearest depot by default</span>'}</div>
    <div class="sec" style="padding:12px 0 4px"><span>Add vehicles</span>${mg ? `<span>${money(S.net.finance.cash)} available</span>` : ''}</div>
    <div class="btns" style="margin-top:0">${Object.entries(VEHICLE_TYPES).map(([k, v]) => `<button class="btn" data-buy="${k}" ${vs.length >= d.cap ? 'disabled' : ''} title="${v.cap} passengers">+ ${v.name.split(' ')[0]}${mg ? ' · ' + money(v.cost / 1000) + 'k' : ''}</button>`).join('')}</div>
    <div class="sec" style="padding:12px 0 4px"><span>Vehicles</span><span>condition</span></div>
    ${vs.map(v => { const bus = SIM.buses.get(v.id); return `<div class="row" style="padding:6px 2px" ${bus ? `data-selbus="${v.id}"` : ''}><div class="main"><div class="t">${esc(v.no)} <span class="faint" style="font-weight:400">${esc(VEHICLE_TYPES[v.type].name)}</span></div><div class="s">${bus ? 'In service · route ' + esc(getRoute(bus.block.route)?.num) : v.cond < 0.2 ? 'Off road — awaiting maintenance' : 'Available'} · ${Math.round(v.km).toLocaleString()} km</div></div><div class="r" style="width:70px"><div class="meter ${v.cond < 0.4 ? 'hi' : v.cond < 0.7 ? 'mid' : ''}"><div style="width:${Math.round(v.cond * 100)}%"></div></div></div>${bus ? '' : `<button class="x" data-service="${v.id}" title="Service now (${money(350)})" aria-label="Service">⚙</button><button class="x" data-sell="${v.id}" title="${mg ? 'Sell' : 'Remove'}" aria-label="Remove">×</button>`}</div>`; }).join('') || '<p class="faint">No vehicles. In Sandbox mode, buses are added automatically when duties start.</p>'}
    <div class="btns" style="margin-top:14px"><button class="btn danger" id="d-delete">Delete depot</button></div></div>`;
}

function busHTML(b) {
  if (!b) return '';
  const r = getRoute(b.block.route);
  const vt = VEHICLE_TYPES[b.veh.type];
  const lf = b.pax.length / b.cap;
  const tr = b.trip || b.pendingTrip;
  const phase = { pullout: 'Not in service — to first stop', pullin: 'Not in service — returning to depot', reposition: 'Not in service — positioning', layover: 'Layover at terminus', service: 'In service', dwell: 'At stop' }[b.phase];
  return header(`Bus ${esc(b.veh.no)}`, `${esc(vt.name)} · ${esc(getDepot(b.block.depot)?.name || '')}`, r ? badge(r) : '') + `<div class="ib">
    <div class="kpis">
      <div class="kpi"><div class="l">Speed</div><div class="v">${Math.round(b.v * 3.6)}<small> km/h</small></div></div>
      <div class="kpi"><div class="l">Passengers</div><div class="v">${b.pax.length}<small> / ${b.cap}</small></div><div class="meter ${lf > 0.85 ? 'hi' : lf > 0.6 ? 'mid' : ''}" style="margin-top:4px"><div style="width:${Math.round(lf * 100)}%"></div></div></div>
      <div class="kpi big"><div class="l">${esc(phase)}</div><div class="v" style="font-size:15px">${b.phase === 'service' || b.phase === 'dwell' ? 'Next: ' : ''}${esc(nextStopName(b))}</div></div>
    </div>
    <div class="kv">
      <span>Route</span><span>${esc(r?.num)} ${tr ? '→ ' + esc(getStop(tr.to)?.name) : ''}</span>
      <span>Trip departure</span><span>${tr ? hhmm(tr.dep) : '—'}</span>
      <span>Schedule</span><span>${b.trip ? delayText(b.delay) : '—'}</span>
      <span>Duty</span><span>${esc(b.block.id)} · trip ${Math.min(b.ti + 1, b.block.trips.length)} of ${b.block.trips.length}</span>
      <span>Duty ends</span><span>${hhmm(b.block.pullIn)} at depot</span>
      <span>Condition</span><span>${pct(b.veh.cond)}</span>
      <span>Odometer</span><span>${Math.round(b.veh.km).toLocaleString()} km</span>
    </div>
    <div class="btns"><button class="btn ${M.follow ? 'primary' : ''}" id="b-follow">${M.follow ? 'Following' : 'Follow'}</button><button class="btn" id="b-route">Show route</button>${b.block.trips.length > b.ti + 1 ? '<button class="btn" id="b-withdraw">Withdraw after this trip</button>' : ''}</div></div>`;
}

function bindInspector(body, sel) {
  $('[data-close]', body)?.addEventListener('click', () => { if (M.draft) finishDraft(); select(null); });
  $$('[data-itab]', body).forEach(b => b.onclick = () => { UI.inspTab = b.dataset.itab; renderInspector(); });
  $$('[data-selroute]', body).forEach(b => b.onclick = () => select('route', b.dataset.selroute, { fly: true }));
  $$('[data-selbus]', body).forEach(b => b.onclick = () => select('bus', b.dataset.selbus, { fly: true }));
  if (sel.type === 'route') {
    const r = getRoute(sel.id); if (!r) return;
    const set = (k, v, rebuild) => { checkpoint(); r[k] = v; if (rebuild) scheduleRebuild(r.id, 0); renderSide(); refreshRoutes(); refreshBuses(); };
    const on = (id, ev, fn) => { const el = $('#' + id, body); if (el) el[ev] = fn; };
    on('r-num', 'onchange', e => { set('num', e.target.value.trim() || r.num); renderInspector(); });
    on('r-name', 'onchange', e => { r.autoName = false; set('name', e.target.value.trim() || r.name); renderInspector(); });
    on('r-color', 'oninput', e => { r.color = e.target.value; refreshRoutes(); refreshBuses(); renderSide(); });
    $$('[data-color]', body).forEach(b => b.onclick = () => { set('color', b.dataset.color); renderInspector(); });
    $$('[data-kind]', body).forEach(b => b.onclick = () => { set('kind', b.dataset.kind, true); autoName(r); renderInspector(); });
    on('r-depot', 'onchange', e => set('depot', e.target.value || null, true));
    on('r-vtype', 'onchange', e => { set('vtype', e.target.value); renderInspector(); });
    on('r-edit', 'onclick', () => startDraft(r.id));
    on('r-done', 'onclick', () => { finishDraft(); setTool('select'); });
    on('r-inbound', 'onclick', () => { checkpoint(); r.inNodes = r.inNodes ? null : [...r.nodes].reverse(); if (!r.inNodes && M.draft) M.draft.dir = 'out'; scheduleRebuild(r.id, 0); renderInspector(); });
    on('r-reverse', 'onclick', () => { checkpoint(); r.nodes.reverse(); if (r.inNodes) r.inNodes.reverse(); autoName(r); scheduleRebuild(r.id, 0); refreshDraft(); renderInspector(); });
    on('r-delete', 'onclick', () => deleteRoute(r.id));
    $$('[data-add]', body).forEach(b => b.onclick = () => { M.draft.add = b.dataset.add; renderInspector(); });
    $$('[data-dir]', body).forEach(b => b.onclick = () => { M.draft.dir = b.dataset.dir; refreshDraft(); updateHint(); renderInspector(); });
    $$('[data-mv]', body).forEach(b => b.onclick = () => {
      const [dir, i, d] = b.dataset.mv.split(':'); const nodes = dir === 'in' ? r.inNodes : r.nodes; const a = +i, c = a + +d;
      if (c < 0 || c >= nodes.length) return; checkpoint(); [nodes[a], nodes[c]] = [nodes[c], nodes[a]]; autoName(r); scheduleRebuild(r.id); refreshDraft(); renderInspector();
    });
    $$('[data-rm]', body).forEach(b => b.onclick = () => {
      const [dir, i] = b.dataset.rm.split(':'); const nodes = dir === 'in' ? r.inNodes : r.nodes; checkpoint(); nodes.splice(+i, 1); autoName(r); scheduleRebuild(r.id); refreshDraft(); renderInspector();
    });
    // timetable
    let ttTimer = null;
    const replanSoon = () => { clearTimeout(ttTimer); ttTimer = setTimeout(() => { replanRoute(r); networkChanged(); renderSide(); const keep = document.activeElement?.dataset?.sc; renderInspector(); if (keep) $(`[data-sc="${keep}"]`)?.focus(); }, 500); };
    $$('[data-sc]', body).forEach(inp => inp.onchange = () => {
      const [k, f] = inp.dataset.sc.split('.');
      if (f === 'first' || f === 'last') {
        const m = /^(\d{1,2}):(\d{2})$/.exec(inp.value.trim());
        if (!m || +m[1] > 23 || +m[2] > 59) { toast('Use 24-hour HH:MM, e.g. 05:30', 'warn'); inp.value = r.sched[k][f]; return; }
        inp.value = m[1].padStart(2, '0') + ':' + m[2];
      }
      r.sched[k][f] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Math.max(0, Math.min(30, +inp.value || 0)) : inp.value;
      replanSoon();
    });
    on('r-layover', 'onchange', e => { r.sched.layover = Math.max(1, Math.min(30, +e.target.value || 1)); replanSoon(); });
    $$('[data-ttday]', body).forEach(b => b.onclick = () => { UI.ttDay = b.dataset.ttday; renderInspector(); });
    on('r-buy', 'onclick', () => {
      const rt = SIM.rt.get(r.id); const dep = getDepot(rt.depot);
      const have = S.net.vehicles.filter(v => v.depot === dep.id).length;
      const need = S.net.routes.filter(x => SIM.rt.get(x.id)?.depot === dep.id).reduce((a, x) => a + fleetRequirement(x, SIM.rt.get(x.id), 'wk').pvr, 0);
      let bought = 0; for (let i = have; i < Math.min(need, dep.cap); i++) if (createVehicle(dep.id, r.vtype)) bought++;
      toast(bought ? `Bought ${bought} buses` : 'Not enough money or depot space', bought ? 'info' : 'bad'); renderInspector();
    });
  }
  if (sel.type === 'stop') {
    const s = getStop(sel.id);
    $('#s-name', body).onchange = e => { checkpoint(); s.name = e.target.value.trim() || s.name; refreshStops(); renderSide(); for (const r of routesUsingStop(s.id)) autoName(r); };
    $('#s-delete', body).onclick = () => deleteStop(s.id);
  }
  if (sel.type === 'depot') {
    const d = getDepot(sel.id);
    $('#d-name', body).onchange = e => { d.name = e.target.value.trim() || d.name; refreshDepots(); renderSide(); };
    const sz = $('#d-size', body); if (sz) sz.onchange = e => { d.size = e.target.value; d.cap = DEPOT_SIZES[d.size].cap; d.bays = DEPOT_SIZES[d.size].bays; renderInspector(); renderSide(); };
    $$('[data-buy]', body).forEach(b => b.onclick = () => { const v = createVehicle(d.id, b.dataset.buy, S.net.mode === 'sandbox'); if (!v) toast('Not enough money', 'bad'); renderInspector(); renderSide(); });
    $$('[data-sell]', body).forEach(b => b.onclick = () => { const v = getVehicle(b.dataset.sell); if (v && sellVehicle(v)) { renderInspector(); renderSide(); } });
    $$('[data-service]', body).forEach(b => b.onclick = () => { const v = getVehicle(b.dataset.service); if (!v) return; if (S.net.mode === 'management') S.net.finance.cash -= 350; v.cond = 1; renderInspector(); });
    $('#d-delete', body).onclick = () => deleteDepot(d.id);
  }
  if (sel.type === 'bus') {
    const b = SIM.buses.get(sel.id); if (!b) return;
    $('#b-follow', body).onclick = () => { M.follow = !M.follow; renderInspector(); };
    $('#b-route', body).onclick = () => select('route', b.block.route, { fly: true });
    const w = $('#b-withdraw', body); if (w) w.onclick = () => { b.block.trips = b.block.trips.slice(0, b.ti + 1); toast(`Bus ${b.veh.no} will return to the depot after this trip`); renderInspector(); };
  }
}

// ---------------------------------------------------------------- live refresh
export function tick() {
  const t = S.net.clock.t;
  $('#clock-day').textContent = WEEKDAYS[dayOfWeek(t)];
  $('#clock-time').textContent = hhmm(t);
  if (S.net.mode === 'management') { const c = $('#cash'); c.textContent = money(S.net.finance.cash); c.classList.toggle('neg', S.net.finance.cash < 0); }
  const rs = routingStatus; $('#routing-status').textContent = `Routing: ${rs.requests} requests · ${rs.cacheHits} cached${rs.lastError ? ' · Valhalla unavailable, using OSRM' : ''}`;
}
let slowTick = 0;
export function liveRefresh() {
  // re-render live panels without disturbing focused inputs
  const ae = document.activeElement; const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT') && ae.id !== 'side-filter';
  const sel = M.selection;
  if (sel?.type === 'bus') { if (!SIM.buses.get(sel.id)) { select(null); } else renderInspector(); }
  else if (!typing && sel && ((sel.type === 'route' && UI.inspTab === 'perf') || sel.type === 'stop' || (sel.type === 'depot' && slowTick % 4 === 0))) renderInspector();
  if (UI.tab === 'stats' || UI.tab === 'fleet' || UI.tab === 'routes' || (UI.tab === 'stops' && slowTick % 3 === 0) || UI.tab === 'depots') {
    const sb = $('#side-body'); const sc = sb.scrollTop; renderSide(); sb.scrollTop = sc;
  }
  slowTick++;
}

// ---------------------------------------------------------------- keyboard
export function bindKeys() {
  document.addEventListener('keydown', e => {
    if (!$('#modal-back').hidden) { if (e.key === 'Escape' && !$('#st-results:not([hidden])')) closeModal(); return; }
    if (e.target.closest('input, select, textarea')) return;
    const k = e.key;
    if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey ? redo() : undo()) toast(e.shiftKey ? 'Redo' : 'Undo'); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (k === ' ') { e.preventDefault(); setSpeed(SIM.paused ? SIM.speed || 1 : 0); }
    else if ('123456'.includes(k) && k.length === 1) setSpeed([1, 2, 5, 10, 30, 60][+k - 1]);
    else if (k === 'v' || k === 'V') setTool('select');
    else if (k === 's' || k === 'S') setTool('stop');
    else if (k === 'r' || k === 'R') setTool('route');
    else if (k === 'd' || k === 'D') setTool('depot');
    else if (k === 'f' || k === 'F') { if (M.selection?.type === 'bus') { M.follow = !M.follow; renderInspector(); } }
    else if (k === 'Enter' && M.draft) { finishDraft(); setTool('select'); }
    else if (k === 'Escape') { if (M.draft) { finishDraft(); setTool('select'); } else select(null); }
    else if (k === 'Backspace' && M.draft) { const n = draftNodes(); if (n.length) { checkpoint(); n.pop(); refreshDraft(); scheduleRebuild(M.draft.routeId); renderInspector(); } e.preventDefault(); }
    else if (k === 'Delete' || k === 'Backspace') {
      const s = M.selection; if (!s) return;
      if (s.type === 'stop') deleteStop(s.id); else if (s.type === 'route') deleteRoute(s.id); else if (s.type === 'depot') deleteDepot(s.id);
    }
  });
}

on('network', () => { // undo/redo
  for (const r of S.net.routes) scheduleRebuild(r.id, 0);
  for (const rid of [...SIM.rt.keys()]) if (!getRoute(rid)) removeRouteRuntime(rid);
  if (M.selection && M.selection.type !== 'bus' && !({ stop: getStop, route: getRoute, depot: getDepot })[M.selection.type]?.(M.selection.id)) M.selection = null;
  refreshAll(); renderSide(); renderInspector();
});
on('alert', a => { if (a.level !== 'info') toast(a.msg, a.level); });
on('fleet', () => { if (UI.tab === 'fleet' || UI.tab === 'depots') renderSide(); });
on('day', () => { if (SIM.prevStats) { const p = SIM.prevStats; toast(`${WEEKDAYS[((p.day % 7) + 7) % 7]} complete: ${p.boardings.toLocaleString()} passengers, ${money(p.revenue - p.cost)}`, 'info', 6000); } });
export { resetSim, serviceDay, simAlert, refreshSegments };
