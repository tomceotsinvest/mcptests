// Geometry helpers. Coordinates are [lon, lat]; distances in metres.
export const R_EARTH = 6371008.8;
const RAD = Math.PI / 180;

export function dist(a, b) {
  const dLat = (b[1] - a[1]) * RAD, dLon = (b[0] - a[0]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Fast local distance (equirectangular), fine below ~50 km. */
export function fastDist(a, b) {
  const k = Math.cos(((a[1] + b[1]) / 2) * RAD);
  const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy) * RAD * R_EARTH;
}

export function bearing(a, b) {
  const y = Math.sin((b[0] - a[0]) * RAD) * Math.cos(b[1] * RAD);
  const x = Math.cos(a[1] * RAD) * Math.sin(b[1] * RAD) - Math.sin(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.cos((b[0] - a[0]) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function angleDiff(a, b) { let d = ((b - a + 540) % 360) - 180; return d; }

/** Decode Google-style polyline with given precision (Valhalla uses 6). Returns [[lon,lat]]. */
export function decodePolyline(str, precision = 6) {
  const f = 10 ** precision, out = [];
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let b, shift = 0, result = 0;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d; else lon += d;
    }
    out.push([lon / f, lat / f]);
  }
  return out;
}

export function encodePolyline(coords, precision = 6) {
  const f = 10 ** precision; let out = '', pLat = 0, pLon = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [lon, lat] of coords) {
    const la = Math.round(lat * f), lo = Math.round(lon * f);
    out += enc(la - pLat) + enc(lo - pLon); pLat = la; pLon = lo;
  }
  return out;
}

/** Cumulative distance array for a polyline. */
export function cumulative(coords) {
  const c = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) c[i] = c[i - 1] + fastDist(coords[i - 1], coords[i]);
  return c;
}

/** Binary search: index i such that cum[i] <= s < cum[i+1]. */
export function segIndex(cum, s, hint = 0) {
  const n = cum.length;
  if (hint > 0 && hint < n - 1 && cum[hint] <= s && s < cum[hint + 1]) return hint;
  if (hint >= 0 && hint < n - 2 && cum[hint + 1] <= s && s < cum[hint + 2]) return hint + 1;
  let lo = 0, hi = n - 2;
  if (s <= 0) return 0;
  if (s >= cum[n - 1]) return n - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s) lo = m; else hi = m - 1; }
  return lo;
}

/** Point and bearing at distance s along polyline. */
export function along(coords, cum, s, hint = 0) {
  const i = segIndex(cum, s, hint);
  const a = coords[i], b = coords[Math.min(i + 1, coords.length - 1)];
  const L = cum[i + 1] - cum[i] || 1;
  const t = Math.max(0, Math.min(1, (s - cum[i]) / L));
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], brg: bearing(a, b), i };
}

/** Project point p onto segment ab (lon/lat, local planar). Returns {p, t, d}. */
export function projectOnSegment(p, a, b) {
  const k = Math.cos(p[1] * RAD);
  const ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = p[0] * k, py = p[1];
  const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
  const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { p: q, t, d: fastDist(p, q) };
}

/** Nearest position along a polyline: {s, d, p}. Optional window [s0,s1]. */
export function locateOnLine(coords, cum, p, s0 = 0, s1 = Infinity) {
  let best = { s: 0, d: Infinity, p: coords[0] };
  for (let i = 0; i < coords.length - 1; i++) {
    if (cum[i + 1] < s0 || cum[i] > s1) continue;
    const r = projectOnSegment(p, coords[i], coords[i + 1]);
    if (r.d < best.d) best = { s: cum[i] + r.t * (cum[i + 1] - cum[i]), d: r.d, p: r.p };
  }
  return best;
}

export function offsetPoint(p, brgDeg, metres) {
  const b = brgDeg * RAD, dLat = (metres * Math.cos(b)) / R_EARTH / RAD;
  const dLon = (metres * Math.sin(b)) / (R_EARTH * Math.cos(p[1] * RAD)) / RAD;
  return [p[0] + dLon, p[1] + dLat];
}

export function bboxOf(points, pad = 0) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of points) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w - pad, s - pad, e + pad, n + pad];
}

/** Slippy tile maths */
export function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(lat * RAD) + 1 / Math.cos(lat * RAD)) / Math.PI) / 2) * n);
  return [x, y];
}
export function tilePxToLonLat(z, tx, ty, px, py, extent) {
  const n = 2 ** z, x = tx + px / extent, y = ty + py / extent;
  const lon = (x / n) * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD;
  return [lon, lat];
}

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return a / 2;
}

export const fmtDist = m => (m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : Math.round(m) + ' m');
