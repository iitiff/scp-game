// =============================================================
// SoundSystem：以 Web Audio API 程序化生成所有原創音效
// （首次互動後才建立 AudioContext，以符合瀏覽器自動播放限制）
// =============================================================

export class SoundSystem {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null; this.ready = false;
    this.loops = new Set();
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.music = c.createGain(); this.music.connect(this.master);
    // 白噪音緩衝
    const len = c.sampleRate * 2; const buf = c.createBuffer(1, len, c.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.ready = true;
    this.applyVolumes();
    this.startAmbient();
  }

  applyVolumes() {
    if (!this.ready) return;
    const s = this.settings; const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.music.gain.setTargetAtTime(s.music * 0.7, t, 0.05);
  }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  setListener(x, y, z, fx, fz) {
    if (!this.ready) return;
    const L = this.ctx.listener; const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setValueAtTime(x, t); L.positionY.setValueAtTime(y, t); L.positionZ.setValueAtTime(z, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardY.setValueAtTime(0, t); L.forwardZ.setValueAtTime(fz, t);
      L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
    } else { L.setPosition(x, y, z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // 輸出節點（可選擇 3D 定位）
  out(pos, bus = null) {
    const c = this.ctx; const g = c.createGain();
    if (pos) {
      const p = c.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse';
      p.refDistance = 2.5; p.rolloffFactor = 1.3; p.maxDistance = 45;
      if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y ?? 1.2; p.positionZ.value = pos.z; }
      else p.setPosition(pos.x, pos.y ?? 1.2, pos.z);
      g.connect(p); p.connect(bus || this.sfx); g.panner = p;
    } else g.connect(bus || this.sfx);
    return g;
  }

  noise({ dur = 0.2, type = 'lowpass', freq = 1000, Q = 1, gain = 0.5, attack = 0.005, pos = null, rate = 1, freqEnd = null, delay = 0 }) {
    if (!this.ready) return;
    const c = this.ctx; const t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = rate;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = Q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    const o = this.out(pos);
    src.connect(f); f.connect(g); g.connect(o);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }

  tone({ type = 'sine', freq = 440, freqEnd = null, dur = 0.3, gain = 0.3, attack = 0.005, pos = null, delay = 0, detune = 0, bus = null }) {
    if (!this.ready) return;
    const c = this.ctx; const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(this.out(pos, bus)); o.start(t); o.stop(t + dur + 0.05);
  }

  // ---------------- 具體音效 ----------------
  footstep(kind = 'walk', pos = null, surface = 'concrete') {
    const v = kind === 'run' ? 0.5 : kind === 'crouch' ? 0.08 : 0.26;
    const f = surface === 'metal' ? 2200 : surface === 'foam' ? 500 : 1100;
    this.noise({ dur: kind === 'run' ? 0.12 : 0.09, type: 'bandpass', freq: f * (0.85 + Math.random() * 0.3), Q: 1.2, gain: v, pos });
    this.tone({ freq: 70 + Math.random() * 20, freqEnd: 40, dur: 0.1, gain: v * 0.8, pos });
    if (surface === 'metal') this.tone({ type: 'triangle', freq: 900 + Math.random() * 400, dur: 0.06, gain: v * 0.15, pos });
  }
  door(pos, heavy = false) {
    this.noise({ dur: heavy ? 1.2 : 0.7, type: 'lowpass', freq: heavy ? 400 : 900, gain: 0.35, attack: 0.05, pos, freqEnd: heavy ? 150 : 300 });
    for (const f of [180, 287, 463]) this.tone({ type: 'triangle', freq: f * (heavy ? 0.6 : 1), dur: 0.8, gain: 0.08, pos });
    this.tone({ freq: 60, freqEnd: 35, dur: 0.4, gain: 0.4, pos, delay: heavy ? 0.9 : 0.5 });
  }
  denied() { this.tone({ type: 'square', freq: 180, dur: 0.15, gain: 0.12 }); this.tone({ type: 'square', freq: 140, dur: 0.2, gain: 0.12, delay: 0.17 }); }
  beep(ok = true, pos = null) { this.tone({ type: 'square', freq: ok ? 1200 : 300, dur: 0.08, gain: 0.08, pos }); if (ok) this.tone({ type: 'square', freq: 1600, dur: 0.08, gain: 0.08, delay: 0.09, pos }); }
  pickup() { this.tone({ type: 'triangle', freq: 660, freqEnd: 990, dur: 0.15, gain: 0.18 }); }
  click() { this.tone({ type: 'square', freq: 900, dur: 0.03, gain: 0.05 }); }
  flashlight(on) { this.noise({ dur: 0.03, type: 'highpass', freq: 3000, gain: 0.2 }); this.tone({ type: 'square', freq: on ? 2400 : 1800, dur: 0.02, gain: 0.05 }); }
  hurt() { this.noise({ dur: 0.35, type: 'lowpass', freq: 600, gain: 0.7 }); this.tone({ freq: 90, freqEnd: 30, dur: 0.5, gain: 0.7 }); }
  heartbeat(gain = 0.5) { this.tone({ freq: 55, freqEnd: 40, dur: 0.12, gain, bus: this.music }); this.tone({ freq: 50, freqEnd: 38, dur: 0.14, gain: gain * 0.75, delay: 0.2, bus: this.music }); }
  breath(gain = 0.12) { this.noise({ dur: 0.9, type: 'bandpass', freq: 900, Q: 0.7, gain, attack: 0.35 }); }
  alarm(gain = 0.07) { this.tone({ type: 'sawtooth', freq: 520, freqEnd: 880, dur: 0.9, gain, attack: 0.1 }); }
  spark(pos) { for (let i = 0; i < 3; i++) this.noise({ dur: 0.04, type: 'highpass', freq: 3500, gain: 0.25, pos, delay: Math.random() * 0.2 }); }
  success() { [523, 659, 784, 1046].forEach((f, i) => this.tone({ type: 'triangle', freq: f, dur: 0.6, gain: 0.16, delay: i * 0.12, bus: this.music })); }
  sting() { this.tone({ type: 'sawtooth', freq: 70, dur: 2.5, gain: 0.25, attack: 0.02, bus: this.music }); this.tone({ type: 'sawtooth', freq: 73.5, dur: 2.5, gain: 0.25, bus: this.music }); this.noise({ dur: 1.5, type: 'bandpass', freq: 2500, gain: 0.2 }); }
  glitch() { for (let i = 0; i < 5; i++) this.tone({ type: 'square', freq: 200 + Math.random() * 3000, dur: 0.04, gain: 0.05, delay: i * 0.05 }); }
  typing() { this.tone({ type: 'square', freq: 1500 + Math.random() * 500, dur: 0.015, gain: 0.025 }); }

  // 怪物音效
  luxChime(pos) { const f = 1200 + Math.random() * 1400; this.tone({ freq: f, dur: 1.2, gain: 0.12, pos, attack: 0.02 }); this.tone({ freq: f * 1.5, dur: 1.0, gain: 0.06, pos, detune: 12 }); }
  luxDrain(pos) { this.noise({ dur: 0.8, type: 'bandpass', freq: 3200, Q: 4, gain: 0.18, pos, freqEnd: 600 }); this.tone({ freq: 220, freqEnd: 60, dur: 0.8, gain: 0.12, pos }); }
  echoWarble(pos) { const f = 300 + Math.random() * 500; this.tone({ type: 'sine', freq: f, freqEnd: f * (0.6 + Math.random() * 0.8), dur: 0.7, gain: 0.16, pos, attack: 0.1 }); this.noise({ dur: 0.5, type: 'bandpass', freq: f * 2, Q: 8, gain: 0.12, pos }); }
  blankWhisper(pos) { this.noise({ dur: 1.4, type: 'bandpass', freq: 2500 + Math.random() * 1500, Q: 3, gain: 0.16, pos, attack: 0.4, rate: 0.7 }); }
  mawGrowl(pos, scale = 1) { this.tone({ type: 'sawtooth', freq: 48 / scale, freqEnd: 36 / scale, dur: 1.4, gain: 0.35, pos, attack: 0.15 }); this.noise({ dur: 1.2, type: 'lowpass', freq: 260, gain: 0.4, pos, attack: 0.2 }); }
  mawCrunch(pos) { for (let i = 0; i < 6; i++) { this.noise({ dur: 0.12, type: 'bandpass', freq: 600 + Math.random() * 1500, Q: 2, gain: 0.35, pos, delay: i * 0.13 }); this.tone({ type: 'square', freq: 90 + Math.random() * 60, dur: 0.1, gain: 0.12, pos, delay: i * 0.13 }); } }
  mawStep(pos, scale = 1) { this.tone({ freq: 45, freqEnd: 25, dur: 0.3, gain: 0.5 * scale, pos }); this.noise({ dur: 0.2, type: 'lowpass', freq: 300, gain: 0.3, pos }); }
  decoy(kind, pos) {
    if (kind === 'valve') this.noise({ dur: 2.5, type: 'highpass', freq: 1800, gain: 0.35, pos, attack: 0.1 });
    else if (kind === 'speaker') for (let i = 0; i < 4; i++) this.tone({ type: 'square', freq: 700, dur: 0.3, gain: 0.25, pos, delay: i * 0.45 });
    else { this.tone({ type: 'sawtooth', freq: 40, freqEnd: 140, dur: 2.5, gain: 0.3, pos, attack: 0.2 }); this.noise({ dur: 2.5, type: 'lowpass', freq: 500, gain: 0.2, pos }); }
  }
  sample(kind, pos = null, gain = 0.25) {
    if (kind === 'machine') { this.tone({ type: 'sawtooth', freq: 90, dur: 1.0, gain, pos, attack: 0.1 }); this.tone({ type: 'sawtooth', freq: 45, dur: 1.0, gain: gain * 0.7, pos }); }
    else if (kind === 'water') { this.tone({ freq: 1800, freqEnd: 700, dur: 0.12, gain, pos }); }
    else if (kind === 'signal') { for (let i = 0; i < 3; i++) this.tone({ type: 'square', freq: 6500 / (1 + (i % 2)), dur: 0.06, gain: gain * 0.4, pos, delay: i * 0.1 }); }
    else if (kind === 'newsound') { this.sample('water', pos, gain); this.sample('signal', pos, gain); this.tone({ type: 'sawtooth', freq: 90, dur: 0.6, gain: gain * 0.8, pos, delay: 0.3 }); this.tone({ freq: 1200, freqEnd: 300, dur: 1.2, gain: gain * 0.5, pos, delay: 0.2 }); }
  }

  // ---------------- 持續音（環境、機器）----------------
  loop(kind, pos, gain = 0.2) {
    if (!this.ready) return null;
    const c = this.ctx; const g = c.createGain(); g.gain.value = 0;
    const o = this.out(pos); g.connect(o);
    const nodes = [];
    if (kind === 'machine' || kind === 'generator') {
      const a = c.createOscillator(); a.type = 'sawtooth'; a.frequency.value = kind === 'machine' ? 90 : 60;
      const b = c.createOscillator(); b.type = 'sawtooth'; b.frequency.value = (kind === 'machine' ? 90 : 60) * 2.01;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300;
      a.connect(f); b.connect(f); f.connect(g); a.start(); b.start(); nodes.push(a, b);
    } else if (kind === 'hum' || kind === 'field') {
      const a = c.createOscillator(); a.frequency.value = kind === 'field' ? 40 : 120;
      const lfo = c.createOscillator(); lfo.frequency.value = kind === 'field' ? 3 : 0.5; const lg = c.createGain(); lg.gain.value = 0.5;
      const ag = c.createGain(); ag.gain.value = 0.6; lfo.connect(lg); lg.connect(ag.gain);
      a.connect(ag); ag.connect(g); a.start(); lfo.start(); nodes.push(a, lfo);
    } else if (kind === 'lure') {
      [880, 1108, 1318].forEach((f, i) => { const a = c.createOscillator(); a.frequency.value = f; a.detune.value = i * 7; a.connect(g); a.start(); nodes.push(a); });
    } else if (kind === 'newsound') {
      const a = c.createOscillator(); a.type = 'triangle'; a.frequency.value = 1800;
      const lfo = c.createOscillator(); lfo.frequency.value = 2.3; const lg = c.createGain(); lg.gain.value = 900; lfo.connect(lg); lg.connect(a.frequency);
      a.connect(g); a.start(); lfo.start(); nodes.push(a, lfo);
    }
    g.gain.setTargetAtTime(gain, c.currentTime, 0.3);
    const L = { g, nodes, stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.2); setTimeout(() => nodes.forEach(n => { try { n.stop(); } catch (e) {} }), 800); this.loops.delete(L); },
      setGain: (v) => g.gain.setTargetAtTime(v, c.currentTime, 0.2) };
    this.loops.add(L);
    return L;
  }
  stopAllLoops() { for (const L of [...this.loops]) L.stop(); }

  startAmbient() {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = 0.0; g.connect(this.music);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140; f.connect(g);
    for (const fr of [41, 41.6, 61.7]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(f); o.start(); }
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 60; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    this.ambientGain = g;
  }
  setAmbient(v) { if (this.ready) this.ambientGain.gain.setTargetAtTime(v, this.ctx.currentTime, 1.0); }
  creak() { this.tone({ type: 'triangle', freq: 120 + Math.random() * 200, freqEnd: 80 + Math.random() * 100, dur: 1.8, gain: 0.05, attack: 0.4, bus: this.music }); }
}
