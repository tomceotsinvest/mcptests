// Minimal Mapbox Vector Tile (protobuf) decoder.
// Only what the demand survey needs: layer names, feature properties and geometry rings in tile units.

class Reader {
  constructor(buf) { this.buf = buf; this.pos = 0; this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); }
  varint() {
    let r = 0, s = 0, b;
    do {
      b = this.buf[this.pos++];
      if (s < 28) r |= (b & 0x7f) << s; else r += (b & 0x7f) * 2 ** s;
      s += 7;
    } while (b & 0x80);
    return r >>> 0 === r ? r : r;
  }
  svarint() { const n = this.varint(); return n % 2 === 1 ? (n + 1) / -2 : n / 2; }
  bytes() { const len = this.varint(); const b = this.buf.subarray(this.pos, this.pos + len); this.pos += len; return b; }
  string() { return new TextDecoder().decode(this.bytes()); }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error('bad wire type ' + wire);
  }
  packed() { const end = this.varint() + this.pos; const out = []; while (this.pos < end) out.push(this.varint()); return out; }
}

function readValue(r, end) {
  let v = null;
  while (r.pos < end) {
    const tag = r.varint(), f = tag >> 3, w = tag & 7;
    if (f === 1) v = r.string();
    else if (f === 2) { v = r.view.getFloat32(r.pos, true); r.pos += 4; }
    else if (f === 3) { v = r.view.getFloat64(r.pos, true); r.pos += 8; }
    else if (f === 4 || f === 5) v = r.varint();
    else if (f === 6) v = r.svarint();
    else if (f === 7) v = !!r.varint();
    else r.skip(w);
  }
  return v;
}

function decodeGeometry(cmds) {
  const rings = []; let ring = null, x = 0, y = 0, i = 0;
  while (i < cmds.length) {
    const c = cmds[i++], id = c & 7, count = c >> 3;
    if (id === 1 || id === 2) {
      for (let k = 0; k < count; k++) {
        const dx = cmds[i++], dy = cmds[i++];
        x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
        if (id === 1) { ring = []; rings.push(ring); }
        ring.push([x, y]);
      }
    } else if (id === 7 && ring && ring.length) ring.push(ring[0].slice());
  }
  return rings;
}

/** Decode a tile. `want` is an optional Set of layer names to keep. */
export function decodeTile(arrayBuffer, want) {
  const r = new Reader(new Uint8Array(arrayBuffer));
  const layers = {};
  while (r.pos < r.buf.length) {
    const tag = r.varint();
    if ((tag >> 3) !== 3) { r.skip(tag & 7); continue; }
    const end = r.varint() + r.pos;
    const L = { name: '', extent: 4096, keys: [], values: [], raw: [] };
    while (r.pos < end) {
      const t = r.varint(), f = t >> 3, w = t & 7;
      if (f === 1) L.name = r.string();
      else if (f === 2) { const len = r.varint(); L.raw.push([r.pos, r.pos + len]); r.pos += len; }
      else if (f === 3) L.keys.push(r.string());
      else if (f === 4) { const len = r.varint(); L.values.push(readValue(r, r.pos + len)); }
      else if (f === 5) L.extent = r.varint();
      else r.skip(w);
    }
    if (want && !want.has(L.name)) continue;
    L.features = L.raw.map(([s, e]) => {
      r.pos = s; let tags = [], type = 0, geom = [];
      while (r.pos < e) {
        const t = r.varint(), f = t >> 3, w = t & 7;
        if (f === 2) tags = r.packed();
        else if (f === 3) type = r.varint();
        else if (f === 4) geom = r.packed();
        else r.skip(w);
      }
      const props = {};
      for (let k = 0; k < tags.length; k += 2) props[L.keys[tags[k]]] = L.values[tags[k + 1]];
      return { type, props, rings: decodeGeometry(geom) };
    });
    r.pos = end;
    delete L.raw;
    layers[L.name] = L;
  }
  return layers;
}
