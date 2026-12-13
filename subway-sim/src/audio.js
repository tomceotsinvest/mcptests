// Procedural, physically driven audio (Web Audio). No sample files.
export class Audio {
  constructor() { this.ok = false; this.joint = 0; this.muted = false; }
  start() {
    if (this.ok) return; const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = 0.8;
    const comp = C.createDynamicsCompressor(); this.master.connect(comp); comp.connect(C.destination);
    // tunnel reverb (generated impulse response)
    const len = C.sampleRate * 2.6, ir = C.createBuffer(2, len, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 800 ? i / 800 : 1); }
    this.verb = C.createConvolver(); this.verb.buffer = ir; this.wet = C.createGain(); this.wet.gain.value = 0.35; this.verb.connect(this.wet); this.wet.connect(this.master);
    this.bus = C.createGain(); this.bus.connect(this.master); this.bus.connect(this.verb);
    const noiseBuf = (brown) => { const b = C.createBuffer(1, C.sampleRate * 3, C.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; l = brown ? (l + 0.02 * w) / 1.02 : w; d[i] = brown ? l * 3.5 : w; } return b; };
    this.white = noiseBuf(false); this.brown = noiseBuf(true);
    const loop = (buf) => { const s = C.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const chain = (src, ...nodes) => { let n = src; for (const x of nodes) { n.connect(x); n = x; } return n; };
    const filt = (type, f, q = 0.7) => { const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const gain = (v = 0) => { const g = C.createGain(); g.gain.value = v; return g; };
    // traction motors: DC-motor growl + gear whine
    this.motorOsc = C.createOscillator(); this.motorOsc.type = 'sawtooth'; this.motorOsc.start();
    this.motorOsc2 = C.createOscillator(); this.motorOsc2.type = 'square'; this.motorOsc2.start();
    this.gearOsc = C.createOscillator(); this.gearOsc.type = 'sine'; this.gearOsc.start();
    this.motorF = filt('lowpass', 600, 2); this.motorG = gain(); this.gearG = gain();
    this.motorOsc.connect(this.motorF); this.motorOsc2.connect(this.motorF); chain(this.motorF, this.motorG, this.bus);
    chain(this.gearOsc, this.gearG, this.bus);
    // wheel/rail roar
    this.rollF = filt('lowpass', 400, 0.8); this.rollG = gain(); chain(loop(this.brown), this.rollF, this.rollG, this.bus);
    this.hissF = filt('bandpass', 1800, 0.6); this.hissG = gain(); chain(loop(this.white), this.hissF, this.hissG, this.bus);
    // flange squeal on curves + brake squeal
    this.sq = C.createOscillator(); this.sq.frequency.value = 2900; this.sq.start(); this.sqG = gain(); chain(this.sq, this.sqG, this.bus);
    this.bsq = C.createOscillator(); this.bsq.type = 'triangle'; this.bsq.frequency.value = 1750; this.bsq.start(); this.bsqG = gain(); chain(this.bsq, this.bsqG, this.bus);
    this.brkF = filt('highpass', 2500); this.brkG = gain(); chain(loop(this.white), this.brkF, this.brkG, this.bus);
    // ventilation + station ambience (crowd murmur)
    this.ventG = gain(0.05); chain(loop(this.brown), filt('lowpass', 300), this.ventG, this.master);
    this.ambF = filt('bandpass', 520, 0.9); this.ambG = gain(); chain(loop(this.brown), this.ambF, this.ambG, this.bus);
    this.ambLfo = C.createOscillator(); this.ambLfo.frequency.value = 0.3; const lg = gain(0.4); this.ambLfo.connect(lg); lg.connect(this.ambF.frequency); this.ambLfo.start();
    // city traffic outside the cut
    this.cityG = gain(); chain(loop(this.brown), filt('lowpass', 650), this.cityG, this.master);
    this.cityHiG = gain(); chain(loop(this.white), filt('bandpass', 1200, 0.4), this.cityHiG, this.master);
    this.filt = filt; this.gain = gain; this.ok = true; this.hornT = 6;
  }
  burst(f0, dur, vol, type = 'bandpass', q = 1) {
    const C = this.ctx, s = C.createBufferSource(); s.buffer = this.white; const b = this.filt(type, f0, q), g = this.gain(0);
    s.connect(b); b.connect(g); g.connect(this.bus); const t = C.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
  }
  tone(f, t0, dur, vol, type = 'sine') {
    const C = this.ctx, o = C.createOscillator(), g = this.gain(0); o.type = type; o.frequency.value = f; o.connect(g); g.connect(this.bus);
    const t = C.currentTime + t0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.start(t); o.stop(t + dur + 0.05);
  }
  clunk() { if (!this.ok) return; this.tone(70, 0, 0.25, 0.5); this.burst(300, 0.12, 0.4, 'lowpass'); }
  doors(open) {
    if (!this.ok) return;
    if (!open) { this.chime(); setTimeout(() => this._doorMove(), 1500); } else this._doorMove();
  }
  _doorMove() { this.burst(2200, 0.6, 0.18); this.burst(900, 1.6, 0.12); setTimeout(() => this.clunk(), 2300); }
  chime() { if (!this.ok) return; [[740, 0], [554, 0.32], [440, 0.64]].forEach(([f, t]) => { this.tone(f, t, 0.9, 0.18); this.tone(f * 2, t, 0.5, 0.04); }); }
  say(text) {
    if (this.muted || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text); u.rate = 0.98; u.pitch = 0.95; u.volume = 0.9;
    const v = speechSynthesis.getVoices().find(v => /en-US/.test(v.lang) && /Samantha|Alex|Google US|Aaron|Nicky/.test(v.name)) || speechSynthesis.getVoices().find(v => /en-US/.test(v.lang));
    if (v) u.voice = v; speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  setMuted(m) { this.muted = m; if (this.ok) this.master.gain.value = m ? 0 : 0.8; if (m && window.speechSynthesis) speechSynthesis.cancel(); }
  update(dt, sim, env) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, v = sim.v, k = v / 13.4, set = (p, val, tc = 0.08) => p.setTargetAtTime(val, t, tc);
    const load = sim.notch > 0 && sim.doorsClosed ? sim.notch / 4 : 0, regen = sim.notch < 0 && v > 0.5 ? 0.4 : 0;
    set(this.motorOsc.frequency, 30 + v * 9.5); set(this.motorOsc2.frequency, 15 + v * 4.75);
    set(this.motorF.frequency, 300 + v * 70 + load * 500); set(this.motorG.gain, (load * 0.16 + regen * 0.05) * Math.min(1, v * 0.5 + 0.35) + (v > 0.1 ? 0.01 : 0));
    set(this.gearOsc.frequency, 60 + v * 41); set(this.gearG.gain, Math.min(0.05, v * 0.006) * (0.5 + load));
    set(this.rollF.frequency, 180 + v * 45); set(this.rollG.gain, Math.min(1.1, Math.pow(k, 0.9) * 0.9) * (env.inTunnel ? 1.25 : 0.8));
    set(this.hissF.frequency, 900 + v * 90); set(this.hissG.gain, k * 0.05);
    set(this.sqG.gain, Math.min(0.03, Math.max(0, sim.lat - 0.25) * 0.05)); set(this.sq.frequency, 2800 + Math.sin(t * 7) * 60);
    const braking = sim.notch < 0 && v > 0.05 ? -sim.notch / 5 : 0;
    set(this.brkG.gain, braking * Math.min(1, k * 2) * 0.06);
    set(this.bsqG.gain, braking && v < 3 && v > 0.1 ? 0.025 * braking * (1 - v / 3) : 0, 0.15); set(this.bsq.frequency, 1700 + v * 120);
    const o = env.outdoor || 0;
    set(this.wet.gain, (env.inTunnel ? 0.55 : 0.28) * (1 - 0.75 * o), 0.5);
    set(this.cityG.gain, o * 0.22, 0.6); set(this.cityHiG.gain, o * 0.015, 0.6);
    if (o > 0.6 && (this.hornT -= dt) < 0) { this.hornT = 8 + Math.random() * 14; const f = 380 + Math.random() * 120; this.tone(f, 0, 0.35, 0.05, 'square'); this.tone(f * 1.26, 0, 0.35, 0.04, 'square'); }
    set(this.ambG.gain, env.stationNear * 0.12, 0.5);
    set(this.ventG.gain, env.view === 'ext' ? 0.0 : 0.045);
    // rail joints: each axle of the lead car passes a joint every 11.9 m
    const AX = [0, 2.1, 11.6, 13.7];
    if (v > 0.3) for (const ax of AX) { const sa = sim.s - ax - 2.4; const j = Math.floor(sa / 11.9); if (this['j' + ax] !== undefined && j !== this['j' + ax]) { this.burst(140 + v * 6, 0.09, Math.min(0.6, k * 0.55), 'lowpass', 1); this.burst(1200, 0.03, k * 0.08); } this['j' + ax] = j; }
  }
}
