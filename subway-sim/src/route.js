// Route geometry for the 1 line, 34 St–Penn Station → 14 St (southbound local track).
// World units are metres. s = distance travelled south along the track centreline.
//
// SPACING (approximate): The 1 runs straight under Seventh Avenue here. Station centres are
// placed on their named cross streets using the Manhattan grid (20 north–south blocks ≈ 1 mile,
// i.e. ≈ 80.5 m per block). Real platform centres are offset from the street by up to ~50 m
// (e.g. Penn Station's platforms sit nearer 33 St), so treat each figure as ±50 m.
export const BLOCK_M = 1609.34 / 20;
export const PLATFORM_LEN = 172;        // 10 × 51 ft R62A cars ≈ 162 m, plus margin
export const STATIONS = [
  { id: '34', name: '34 St–Penn Station', short: '34 St', street: 34 },
  { id: '28', name: '28 St', short: '28 St', street: 28 },
  { id: '23', name: '23 St', short: '23 St', street: 23 },
  { id: '18', name: '18 St', short: '18 St', street: 18 },
  { id: '14', name: '14 St', short: '14 St', street: 14 },
].map(st => {
  const c = (34 - st.street) * BLOCK_M;
  return { ...st, center: c, start: c - PLATFORM_LEN / 2, end: c + PLATFORM_LEN / 2, stop: c + PLATFORM_LEN / 2 - 4 };
});
// Fictional open-air cutting between 23 St and 18 St (the real line is underground here).
export const CUT = { a: 988, b: 1186, wallTop: 5.6 };
export const inCut = s => s > CUT.a && s < CUT.b;
export const ROUTE_START = STATIONS[0].start - 140;
export const ROUTE_END = STATIONS[4].end + 160;

// Gentle horizontal curves and vertical dips between stations (tunnels run lower than platforms).
// Stations are straight and level. Offsets are fictionalised but realistically gentle (R > 1 km, ≤2% grade).
const CURVE_AMP = [2.6, -3.2, 2.4, -1.8, 2.0, -2.0];
function segInfo(s) {
  const st = STATIONS;
  const edges = [ROUTE_START - 1, ...st.flatMap(x => [x.start, x.end]), ROUTE_END + 1];
  // gaps: [ROUTE_START, st0.start], [st0.end, st1.start] ... [st4.end, ROUTE_END]
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i], b = edges[i + 1];
    if (s >= a && s <= b) return { gap: i / 2, a, b };
  }
  return null;
}
export function offsets(s) {
  const g = segInfo(s);
  if (!g) return { x: 0, y: 0, dx: 0, dy: 0, ddx: 0 };
  const L = g.b - g.a, t = (s - g.a) / L;
  // end gaps only bend away from the station side
  const amp = CURVE_AMP[g.gap] * (g.gap === 0 || g.gap === 5 ? 0.6 : 1);
  const dip = g.gap === 0 || g.gap === 5 ? 0.6 : Math.min(2.2, L / 140);
  const sn = Math.sin(Math.PI * t), cs = Math.cos(Math.PI * t);
  const f = sn * sn, df = 2 * sn * cs * Math.PI / L, ddf = 2 * Math.cos(2 * Math.PI * t) * (Math.PI / L) ** 2;
  return { x: amp * f, y: -dip * f, dx: amp * df, dy: -dip * df, ddx: amp * ddf };
}
export function pathAt(s, out = {}) {
  const o = offsets(s);
  out.x = o.x; out.y = o.y; out.z = -s;
  out.yaw = Math.atan2(-o.dx, 1); // heading rotation about Y (camera looks -z)
  out.pitch = Math.atan(o.dy);
  out.curv = o.ddx; out.grade = o.dy;
  return out;
}
export function stationAt(s, margin = 0) {
  return STATIONS.find(st => s > st.start - margin && s < st.end + margin) || null;
}
