// Procedural audio (Web Audio, no samples): DC traction motors with camshaft notching clicks, gear whine,
// wheel/rail roar, wind, EP brake hiss + squeal, two-tone horn, AWS bell/horn, guard's bell, door alarms,
// level-crossing alarm, birdsong ambience at stations. Announcements use the browser's speech synthesis.
export class Audio {
  constructor() { this.ok = false; this.muted = false; }
  start() {
    if (this.ok) return; const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = 0.85;
    const comp = C.createDynamicsCompressor(); this.master.connect(comp); comp.connect(C.destination);
    this.bus = C.createGain(); this.bus.connect(this.master);
    const noiseBuf = (brown) => { const b = C.createBuffer(1, C.sampleRate * 3, C.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; l = brown ? (l + 0.02 * w) / 1.02 : w; d[i] = brown ? l * 3.5 : w; } return b; };
    this.white = noiseBuf(false); this.brown = noiseBuf(true);
    const loop = (buf) => { const s = C.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const chain = (src, ...nodes) => { let n = src; for (const x of nodes) { n.connect(x); n = x; } return n; };
    const filt = (type, f, q = 0.7) => { const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const gain = (v = 0) => { const g = C.createGain(); g.gain.value = v; return g; };
    this.filt = filt; this.gain = gain;
    // traction motors (DC series motors): growl + a whine that rises with speed
    this.mot = C.createOscillator(); this.mot.type = 'sawtooth'; this.mot.start();
    this.mot2 = C.createOscillator(); this.mot2.type = 'triangle'; this.mot2.start();
    this.motF = filt('lowpass', 500, 3); this.motG = gain(); this.mot.connect(this.motF); this.mot2.connect(this.motF); chain(this.motF, this.motG, this.bus);
    this.whine = C.createOscillator(); this.whine.type = 'sine'; this.whine.start(); this.whineG = gain(); chain(this.whine, this.whineG, this.bus);
    // rolling roar + wind
    this.rollF = filt('lowpass', 300, 0.8); this.rollG = gain(); chain(loop(this.brown), this.rollF, this.rollG, this.bus);
    this.windF = filt('bandpass', 700, 0.5); this.windG = gain(); chain(loop(this.white), this.windF, this.windG, this.bus);
    // brakes
    this.brkF = filt('highpass', 2600); this.brkG = gain(); chain(loop(this.white), this.brkF, this.brkG, this.bus);
    this.bsq = C.createOscillator(); this.bsq.type = 'triangle'; this.bsq.frequency.value = 2100; this.bsq.start(); this.bsqG = gain(); chain(this.bsq, this.bsqG, this.bus);
    this.sq = C.createOscillator(); this.sq.frequency.value = 3100; this.sq.start(); this.sqG = gain(); chain(this.sq, this.sqG, this.bus);
    // cab ambience: compressor/fans hum; outdoor: birds + distant traffic
    this.humG = gain(0.03); chain(loop(this.brown), filt('lowpass', 180), this.humG, this.master);
    this.trafG = gain(0.02); chain(loop(this.brown), filt('lowpass', 500), this.trafG, this.master);
    this.birdT = 2; this.joint = {}; this.ok = true;
  }
  burst(f0, dur, vol, type = 'bandpass', q = 1, when = 0) {
    const C = this.ctx, s = C.createBufferSource(); s.buffer = this.white; const b = this.filt(type, f0, q), g = this.gain(0);
    s.connect(b); b.connect(g); g.connect(this.bus); const t = C.currentTime + when;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
  }
  tone(f, t0, dur, vol, type = 'sine', f1 = null) {
    const C = this.ctx, o = C.createOscillator(), g = this.gain(0); o.type = type; o.frequency.value = f; o.connect(g); g.connect(this.bus);
    const t = C.currentTime + t0; if (f1) o.frequency.linearRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.start(t); o.stop(t + dur + 0.05);
  }
  click() { if (this.ok) { this.burst(1800, 0.04, 0.25, 'highpass'); this.tone(120, 0, 0.06, 0.15, 'square'); } }       // camshaft / controller notch
  brakeStep() { if (this.ok) this.burst(900, 0.5, 0.12, 'bandpass', 0.6); }
  horn(long = false) { if (!this.ok) return; const d = long ? 1.1 : 0.55; this.tone(311, 0, d, 0.09, 'sawtooth'); this.tone(370, d * 0.95, d, 0.09, 'sawtooth'); }
  awsBell() { if (!this.ok) return; for (const h of [1, 2.76, 5.4]) this.tone(880 * h, 0, 1.6, 0.06 / h); }
  awsHorn(on) { if (!this.ok) return; if (on && !this.awsOsc) { const o = this.ctx.createOscillator(), g = this.gain(0.07); o.type = 'square'; o.frequency.value = 760; o.connect(g); g.connect(this.bus); o.start(); this.awsOsc = o; } if (!on && this.awsOsc) { this.awsOsc.stop(); this.awsOsc = null; } }
  guardBell() { if (!this.ok) return; for (const t of [0, 0.45]) { this.tone(1250, t, 0.35, 0.07, 'square'); this.tone(1870, t, 0.3, 0.03); } }
  doorAlarm(open) { if (!this.ok) return; for (let i = 0; i < 6; i++) this.tone(open ? 1600 : 1000, i * 0.32, 0.16, 0.05, 'square'); setTimeout(() => { if (this.ok) { this.burst(1500, 1.6, 0.08); this.burst(300, 0.3, 0.2, 'lowpass', 1, 2.2); } }, 200); }
  lcAlarm(on, vol) { if (!this.ok) return; if (on && !this.lc) { const o = this.ctx.createOscillator(), g = this.gain(0), lfo = this.ctx.createOscillator(), lg = this.gain(220); o.type = 'square'; o.frequency.value = 760; lfo.frequency.value = 2.2; lfo.connect(lg); lg.connect(o.frequency); o.connect(g); g.connect(this.bus); o.start(); lfo.start(); this.lc = { o, g, lfo }; } if (this.lc) { this.lc.g.gain.setTargetAtTime(on ? vol : 0, this.ctx.currentTime, 0.2); if (!on && vol === 0) { const l = this.lc; setTimeout(() => { l.o.stop(); l.lfo.stop(); }, 800); this.lc = null; } } }
  bird() { const f = 2400 + Math.random() * 1800; for (let i = 0; i < 3 + Math.random() * 4; i++) this.tone(f * (0.9 + Math.random() * 0.3), i * 0.13, 0.09, 0.012, 'sine', f * (1.1 + Math.random() * 0.3)); }
  say(text) {
    if (this.muted || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text); u.rate = 0.95; u.pitch = 1.0; u.volume = 0.9;
    const vs = speechSynthesis.getVoices(); const v = vs.find(v => /en-GB/.test(v.lang) && /Daniel|Kate|Serena|Google UK/.test(v.name)) || vs.find(v => /en-GB/.test(v.lang));
    if (v) u.voice = v; speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  setMuted(m) { this.muted = m; if (this.ok) this.master.gain.value = m ? 0 : 0.85; if (m && window.speechSynthesis) speechSynthesis.cancel(); }
  update(dt, sim, env) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, v = sim.v, k = Math.min(1.4, v / 30), set = (p, val, tc = 0.08) => p.setTargetAtTime(val, t, tc);
    const load = sim.aTrac > 0.02 ? Math.min(1, sim.aTrac / 0.6) : 0, inside = env.view !== 'ext' ? 1 : 0.6;
    set(this.mot.frequency, 28 + v * 6.2); set(this.mot2.frequency, 14 + v * 3.1);
    set(this.motF.frequency, 260 + v * 30 + load * 600); set(this.motG.gain, load * 0.13 * Math.min(1, 0.3 + v * 0.2));
    set(this.whine.frequency, 90 + v * 52); set(this.whineG.gain, Math.min(0.035, v * 0.0016) * (0.4 + load));
    set(this.rollF.frequency, 150 + v * 18); set(this.rollG.gain, Math.pow(k, 0.85) * 0.75 * inside);
    set(this.windF.frequency, 500 + v * 25); set(this.windG.gain, Math.pow(k, 2) * 0.06);
    const braking = (sim.aBrk || 0) / 1.25;
    set(this.brkG.gain, braking * Math.min(1, v / 4) * 0.05);
    set(this.bsqG.gain, braking > 0.1 && v < 4 && v > 0.15 ? 0.018 * (1 - v / 4) : 0, 0.15); set(this.bsq.frequency, 1900 + v * 90);
    set(this.sqG.gain, Math.min(0.025, Math.max(0, sim.lat - 0.35) * 0.04));
    set(this.humG.gain, env.view === 'cab' ? 0.035 : 0.02); set(this.trafG.gain, 0.015 + env.road * 0.05, 0.5);
    if (env.stationNear > 0.3 && (this.birdT -= dt) < 0) { this.birdT = 1.5 + Math.random() * 5; this.bird(); }
    // welded rail: occasional joints at points/insulated joints, regular beat only at low amplitude
    if (v > 0.5) for (const ax of [0, 2.5, 14.17, 16.67]) { const sa = sim.s - 3 - ax, j = Math.floor(sa / 36); if (this.joint[ax] !== undefined && j !== this.joint[ax]) this.burst(120 + v * 4, 0.07, Math.min(0.25, k * 0.22), 'lowpass', 1); this.joint[ax] = j; }
  }
}
