// Entry point: wires map, UI and the simulation loop together.
import { S, listSaves, saveLocal } from './state.js';
import { SIM, step } from './sim.js';
import { initMap, map, M, refreshBuses, refreshStops, refreshSegments, setBaseStyle } from './map.js';
import { bindTop, bindMap, bindKeys, setTool, setSpeed, renderSide, renderInspector, showStart, tick, liveRefresh, loadNetwork, updateModePill } from './ui.js';

let base = 'light';
try { base = localStorage.getItem('bns.base') || 'light'; } catch { /* */ }
M.style = base;
document.documentElement.dataset.theme = base === 'dark' ? 'dark' : 'light';
document.querySelectorAll('#menu-layers [name=base]').forEach(r => { r.checked = r.value === base; });

initMap('map');
bindTop(); bindKeys(); setTool('select'); setSpeed(0);
document.getElementById('net-name').value = S.net.name;
renderSide(); renderInspector(); updateModePill();
void setBaseStyle;

let ready = false;
map.once('load', () => {
  bindMap(); ready = true;
  const auto = listSaves()['Autosave'];
  showStart(false);
  void auto;
});

// ---- main loop
let last = performance.now(), acc500 = 0, acc5000 = 0, busDirty = true;
function frame(now) {
  const real = Math.min(0.1, (now - last) / 1000); last = now;
  if (ready) {
    if (!SIM.paused) { step(real * SIM.speed); busDirty = true; }
    if (busDirty) { refreshBuses(); busDirty = SIM.buses.size > 0 && !SIM.paused; }
    acc500 += real; acc5000 += real;
    if (acc500 >= 0.5) { acc500 = 0; tick(); refreshStops(); liveRefresh(); }
    if (acc5000 >= 5) { acc5000 = 0; if (M.overlays.has('frequency') || M.overlays.has('crowding')) refreshSegments(); }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- autosave every minute (only once there is something to save)
setInterval(() => { if (S.net.stops.length || S.net.routes.length) saveLocal('Autosave'); }, 60000);
window.addEventListener('beforeunload', () => { if (S.net.stops.length) saveLocal('Autosave'); });

// debugging handle
window.busway = { S, SIM, map, loadNetwork };
