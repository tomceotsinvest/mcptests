// Procedurally generated textures (canvas). No external image assets are required.
import * as THREE from 'three';

let seed = 1337;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const rr = (a, b) => a + (b - a) * rnd();
let maxAniso = 8;
export function setAniso(n) { maxAniso = n; }

export function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function tex(canvas, { repeat = [1, 1], srgb = true, aniso = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso ? maxAniso : 1;
  return t;
}
function speckle(g, w, h, n, alpha, light = false, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = light ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},${rnd() * alpha})`;
    g.fillRect(rnd() * w, rnd() * h, rnd() * size + 0.5, rnd() * size + 0.5);
  }
}
function stains(g, w, h, n, col = '40,32,20', maxA = 0.18, vertical = true) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h * 0.5, len = rr(h * 0.2, h), wd = rr(4, w * 0.08);
    const gr = g.createLinearGradient(0, y, 0, y + len);
    gr.addColorStop(0, `rgba(${col},${rnd() * maxA})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(x, y, vertical ? wd : len, vertical ? len : wd);
  }
}
function blotches(g, w, h, n, col, maxA, maxR) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, r = rr(maxR * 0.2, maxR);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${rnd() * maxA})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}

// White glazed subway tile (3"×6", running bond) with optional coloured trim band rows.
export function tileWall({ base = '#e9e6dc', grout = '#9a958a', band = null, band2 = null, dirt = 0.6, w = 512, h = 512 } = {}) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = grout; g.fillRect(0, 0, w, h);
  const tw = 64, th = 32;
  for (let y = 0, row = 0; y < h; y += th, row++) {
    const off = row % 2 ? tw / 2 : 0;
    for (let x = -tw; x < w + tw; x += tw) {
      let col = base;
      if (band && (row === 2 || row === 3)) col = band;
      if (band2 && row === 1) col = band2;
      g.fillStyle = col; g.fillRect(x + off + 2, y + 2, tw - 4, th - 4);
      const l = rr(-12, 12) | 0;
      g.fillStyle = `rgba(${l > 0 ? 255 : 0},${l > 0 ? 255 : 0},${l > 0 ? 255 : 0},${Math.abs(l) / 255})`;
      g.fillRect(x + off + 2, y + 2, tw - 4, th - 4);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + off + 4, y + 4, tw - 10, 3); // glaze highlight
    }
  }
  stains(g, w, h, 18 * dirt, '60,50,35', 0.22);
  blotches(g, w, h, 10 * dirt, '50,45,35', 0.15, 80);
  return c;
}
export function tileRoughness(w = 512, h = 512) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, w, h);
  const tw = 64, th = 32;
  for (let y = 0, row = 0; y < h; y += th, row++) {
    const off = row % 2 ? tw / 2 : 0;
    for (let x = -tw; x < w + tw; x += tw) { g.fillStyle = `rgb(${50 + rnd() * 30 | 0},0,0)`; g.fillStyle = '#3a3a3a'; g.fillRect(x + off + 2, y + 2, tw - 4, th - 4); }
  }
  return c;
}

export function concrete({ base = [118, 112, 104], w = 512, h = 512, dirt = 1, panels = true } = {}) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 60, '255,255,255', 0.06, 90);
  blotches(g, w, h, 60, '0,0,0', 0.12, 90);
  speckle(g, w, h, 9000, 0.25, false, 2); speckle(g, w, h, 4000, 0.15, true, 1.5);
  stains(g, w, h, 30 * dirt, '25,20,15', 0.35);
  if (panels) { g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 2); g.lineTo(w, 2); g.moveTo(2, 0); g.lineTo(2, h); g.stroke(); }
  return c;
}
export function brick({ w = 512, h = 512, base = [92, 52, 40] } = {}) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#3d3530'; g.fillRect(0, 0, w, h);
  const bw = 64, bh = 24;
  for (let y = 0, r = 0; y < h; y += bh, r++) for (let x = -bw; x < w; x += bw) {
    const k = rr(0.6, 1.1); g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
    g.fillRect(x + (r % 2) * bw / 2 + 2, y + 2, bw - 4, bh - 4);
  }
  speckle(g, w, h, 6000, 0.3); stains(g, w, h, 30, '10,8,6', 0.5); blotches(g, w, h, 20, '0,0,0', 0.3, 100);
  return c;
}
export function brushedSteel({ w = 512, h = 256, tone = 168 } = {}) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = `rgb(${tone},${tone + 2},${tone + 5})`; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1600; i++) {
    const v = rnd() < 0.5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${rnd() * 0.07})`;
    g.fillRect(rnd() * w, rnd() * h, rr(40, 300), 1);
  }
  stains(g, w, h, 10, '40,35,30', 0.12);
  return c;
}
export function floorTiles({ base = [120, 116, 108], size = 64, w = 512, h = 512, gum = true, wear = 1 } = {}) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#2e2b28'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
    const k = rr(0.85, 1.08); g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
    g.fillRect(x + 2, y + 2, size - 4, size - 4);
  }
  speckle(g, w, h, 12000, 0.25, false, 1.5);
  blotches(g, w, h, 40 * wear, '20,18,15', 0.3, 60);
  if (gum) for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(30,30,30,${rr(0.3, 0.7)})`; g.beginPath(); g.arc(rnd() * w, rnd() * h, rr(1, 4), 0, 7); g.fill(); }
  return c;
}
export function platformEdge(w = 256, h = 64) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#d9a91a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#b48a10';
  for (let y = 6; y < h; y += 12) for (let x = 6 + (y / 12 % 2) * 6; x < w; x += 12) { g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); }
  speckle(g, w, h, 1500, 0.35); blotches(g, w, h, 8, '40,30,10', 0.3, 40);
  return c;
}
export function trackBed(w = 512, h = 512) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#2b2724'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 30000, 0.5, false, 3); speckle(g, w, h, 8000, 0.18, true, 2);
  blotches(g, w, h, 40, '10,8,5', 0.5, 70); blotches(g, w, h, 20, '70,50,30', 0.15, 50);
  // trash & rust flecks
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${rr(80, 180) | 0},${rr(60, 120) | 0},${rr(40, 90) | 0},0.5)`; g.fillRect(rnd() * w, rnd() * h, rr(2, 8), rr(2, 6)); }
  return c;
}
export function grimePaint(col, w = 256, h = 256, dirt = 1) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = col; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 2500, 0.18, false, 2);
  blotches(g, w, h, 18 * dirt, '20,15,10', 0.35, 50);
  for (let i = 0; i < 30 * dirt; i++) { g.fillStyle = `rgba(90,50,25,${rr(0.1, 0.45)})`; g.beginPath(); g.arc(rnd() * w, rnd() * h, rr(1, 6), 0, 7); g.fill(); }
  stains(g, w, h, 8 * dirt, '20,15,10', 0.35);
  return c;
}
// Mosaic name tablet: text rendered to a low-res grid, then drawn tile by tile with grout.
export function mosaicSign(text, { bg = '#6b3a24', fg = '#efe6cf', border = '#2f5a3a', border2 = '#c9b27a', cols = 120, rows = 30, sup = null } = {}) {
  const lo = makeCanvas(cols, rows), lg = lo.getContext('2d');
  lg.fillStyle = '#000'; lg.fillRect(0, 0, cols, rows);
  lg.fillStyle = '#fff'; lg.textAlign = 'center'; lg.textBaseline = 'middle';
  lg.font = `bold ${rows * 0.55}px Georgia, serif`;
  if (sup) {
    const m1 = lg.measureText(text).width; lg.font = `bold ${rows * 0.3}px Georgia, serif`; const m2 = lg.measureText(sup).width;
    const x0 = cols / 2 - (m1 + m2) / 2; lg.font = `bold ${rows * 0.55}px Georgia, serif`; lg.textAlign = 'left';
    const parts = text.split(' '); // e.g. "23" + sup + " STREET"
    lg.fillText(parts[0], x0, rows * 0.54); const w0 = lg.measureText(parts[0]).width;
    lg.font = `bold ${rows * 0.3}px Georgia, serif`; lg.fillText(sup, x0 + w0 + 1, rows * 0.38);
    lg.font = `bold ${rows * 0.55}px Georgia, serif`; lg.fillText(' ' + parts.slice(1).join(' '), x0 + w0 + m2 + 1, rows * 0.54);
  } else lg.fillText(text, cols / 2, rows * 0.54);
  const data = lg.getImageData(0, 0, cols, rows).data;
  const ts = 8, c = makeCanvas(cols * ts, rows * ts), g = c.getContext('2d');
  g.fillStyle = '#8d877a'; g.fillRect(0, 0, c.width, c.height);
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const B = hex(bg), F = hex(fg), BO = hex(border), B2 = hex(border2);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const edge = Math.min(x, y, cols - 1 - x, rows - 1 - y);
    let col = data[(y * cols + x) * 4] > 110 ? F : B;
    if (edge < 2) col = BO; else if (edge < 3) col = B2;
    else if (edge < 4 && (x + y) % 4 < 2) col = BO;
    const k = rr(0.82, 1.12);
    g.fillStyle = `rgb(${Math.min(255, col[0] * k) | 0},${Math.min(255, col[1] * k) | 0},${Math.min(255, col[2] * k) | 0})`;
    g.fillRect(x * ts + 1, y * ts + 1, ts - 1.6, ts - 1.6);
  }
  blotches(g, c.width, c.height, 12, '30,25,15', 0.2, 120);
  return c;
}
export function blackSign(lines, { w = 512, h = 128, bullet = '1' } = {}) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#121212'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff'; g.fillRect(0, 6, w, 3);
  g.font = `600 ${lines.length > 1 ? h * 0.3 : h * 0.42}px Helvetica, Arial, sans-serif`; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, 18, h * (lines.length > 1 ? 0.37 + i * 0.36 : 0.56)));
  if (bullet) { g.fillStyle = '#ee352e'; g.beginPath(); g.arc(w - h * 0.42, h * 0.56, h * 0.3, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = `bold ${h * 0.4}px Helvetica, Arial`; g.textAlign = 'center'; g.fillText(bullet, w - h * 0.42, h * 0.58); }
  return c;
}
const AD_COPY = [['READ MORE.', 'Lexicon Books — every stop, a story'], ['FEEL BETTER', 'Northside Health Clinics'], ['THE CITY AT NIGHT', 'Harbor Museum — now open late'], ['SLEEP LIKE A ROCK', 'Basalt Mattress Co.'], ['LEARN A LANGUAGE', 'in 15 minutes a day'], ['JUST LANDED.', 'Midtown Bagel Works']];
const AD_COL = ['#1d4e89', '#d1495b', '#00798c', '#edae49', '#30638e', '#66a182'];
export function adPoster(i, w = 256, h = 384) {
  const c = makeCanvas(w, h), g = c.getContext('2d'), k = i % AD_COPY.length;
  g.fillStyle = AD_COL[k]; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.arc(w * 0.7, h * 0.35, w * 0.45, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.font = `bold ${w * 0.12}px Helvetica, Arial`; g.fillText(AD_COPY[k][0], 14, h * 0.72);
  g.font = `${w * 0.06}px Helvetica, Arial`; g.fillText(AD_COPY[k][1], 14, h * 0.82);
  g.strokeStyle = '#ddd'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
  blotches(g, w, h, 6, '0,0,0', 0.2, 60);
  return c;
}
export function interiorAd(i, w = 512, h = 128) {
  const c = makeCanvas(w, h), g = c.getContext('2d'), k = i % AD_COPY.length;
  g.fillStyle = i % 2 ? '#f2efe6' : AD_COL[k]; g.fillRect(0, 0, w, h);
  g.fillStyle = i % 2 ? AD_COL[k] : '#fff'; g.font = `bold ${h * 0.32}px Helvetica, Arial`; g.fillText(AD_COPY[k][0], 16, h * 0.45);
  g.font = `${h * 0.2}px Helvetica, Arial`; g.fillText(AD_COPY[k][1], 16, h * 0.78);
  return c;
}
export function routeBullet(size = 128) {
  const c = makeCanvas(size, size), g = c.getContext('2d');
  g.fillStyle = '#050505'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#ff2a1a'; g.beginPath(); g.arc(size / 2, size / 2, size * 0.46, 0, 7); g.fill();
  g.fillStyle = '#ffffff'; g.font = `bold ${size * 0.62}px Helvetica, Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', size / 2, size * 0.54);
  return c;
}
export function seatTex(col) {
  const c = makeCanvas(128, 128), g = c.getContext('2d');
  g.fillStyle = col; g.fillRect(0, 0, 128, 128);
  const gr = g.createRadialGradient(64, 64, 10, 64, 64, 80); gr.addColorStop(0, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); speckle(g, 128, 128, 300, 0.15);
  return c;
}
export function speckledFloor() {
  const c = makeCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#4d4a47'; g.fillRect(0, 0, 256, 256);
  speckle(g, 256, 256, 6000, 0.5, false, 2); speckle(g, 256, 256, 3000, 0.35, true, 1.5);
  blotches(g, 256, 256, 10, '0,0,0', 0.2, 40);
  return c;
}
export function strideMap(w = 128, h = 128) { // generic small noise for roughness/bump
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); speckle(g, w, h, 3000, 0.4, false, 2); speckle(g, w, h, 3000, 0.4, true, 2);
  return c;
}
export function glassSmudge(w = 256, h = 256) {
  const c = makeCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  blotches(g, w, h, 30, '255,255,255', 0.35, 70); speckle(g, w, h, 800, 0.6, true, 1.5);
  // wiper arc
  g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 3; for (let r = 200; r < 230; r += 15) { g.beginPath(); g.arc(w / 2, h + 20, r, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
  return c;
}
