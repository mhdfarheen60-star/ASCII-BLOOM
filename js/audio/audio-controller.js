/* ==========================================================================
   audio-controller.js
   Optional Web Audio soundscape: a slow, breathing pad, bloom chimes and
   particle transition textures. Silent and uninitialised until the visitor
   makes a gesture.
   ========================================================================== */

export class AudioController {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.padGain = null;
    this.enabled = false;
    this.volume = 0.32;
    this.padStarted = false;
    this.noiseBuffer = null;
    this.ready = false;
  }

  async enable() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return false;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._makeNoise();
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (err) { /* ignored */ }
    }
    this.enabled = true;
    this._startPad();
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(this.volume, now + 1.6);
    return true;
  }

  disable() {
    this.enabled = false;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
    this.master.gain.linearRampToValueAtTime(0.0001, now + 0.55);
  }

  toggle() {
    if (this.enabled) {
      this.disable();
      return Promise.resolve(false);
    }
    return this.enable();
  }

  _makeNoise() {
    const length = Math.floor(this.ctx.sampleRate * 2);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  _startPad() {
    if (this.padStarted || !this.ctx) return;
    this.padStarted = true;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.16;
    this.padGain.connect(this.master);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 860;
    filter.Q.value = 0.6;
    filter.connect(this.padGain);

    const chord = [
      { f: 110.0, type: 'sine', g: 0.5 },
      { f: 164.81, type: 'sine', g: 0.36 },
      { f: 220.0, type: 'triangle', g: 0.26 },
      { f: 329.63, type: 'sine', g: 0.2 },
      { f: 440.0, type: 'sine', g: 0.11 },
    ];

    for (let i = 0; i < chord.length; i++) {
      const note = chord[i];
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = note.type;
      osc.frequency.value = note.f;
      osc.detune.value = (i % 2 === 0 ? -1 : 1) * (3 + i * 1.6);
      g.gain.value = note.g;
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
    }

    /* Breath: a very slow LFO swelling the pad. */
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.055;
    lfoGain.gain.value = 0.055;
    lfo.connect(lfoGain);
    lfoGain.connect(this.padGain.gain);
    lfo.start(now);

    /* Air: a whisper of filtered noise under the chord. */
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer;
    air.loop = true;
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 1800;
    airFilter.Q.value = 0.5;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.012;
    air.connect(airFilter);
    airFilter.connect(airGain);
    airGain.connect(this.master);
    air.start(now);
  }

  _tone(freq, duration, gain, type = 'sine', detune = 0) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  /* Phase cues. Each act gets its own small harmonic gesture. */
  bloomCue(phase) {
    if (!this.enabled) return;
    const notes = {
      1: [392.0, 587.33],
      2: [261.63, 392.0, 523.25],
      3: [329.63, 493.88, 659.25],
      4: [440.0, 587.33, 880.0],
      5: [261.63, 523.25, 783.99],
    };
    const set = notes[phase] || notes[5];
    for (let i = 0; i < set.length; i++) {
      setTimeout(() => {
        this._tone(set[i], 2.4 + i * 0.5, 0.045 / (i + 1), 'sine', (i - 1) * 4);
      }, i * 130);
    }
  }

  chime(index = 0) {
    if (!this.enabled) return;
    const scale = [523.25, 659.25, 783.99, 987.77, 1174.66];
    const f = scale[index % scale.length];
    this._tone(f, 1.5, 0.035, 'sine', (Math.random() - 0.5) * 8);
  }

  scatter() {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + 0.55);
    filter.frequency.exponentialRampToValueAtTime(420, now + 1.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.16, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.7);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 1.8);
  }

  reform() {
    if (!this.enabled) return;
    this._tone(196.0, 1.2, 0.04, 'triangle');
    this._tone(293.66, 1.4, 0.03, 'sine', 3);
  }

  uiTick() {
    if (!this.enabled) return;
    this._tone(880.0, 0.09, 0.018, 'sine');
  }
}
