// All sound is synthesised at run time with WebAudio: no recordings, no files.
// Every action gets its own small voice, so feedback is instant and the entry
// carries no audio assets of anyone else's.

export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.lastPlayed = {};
    this.muted = false;
  }

  // Holding the mouse button mines a block a frame; without this guard the same
  // voice stacks faster than it decays and the output clips. Each action still
  // answers at once, it just cannot retrigger inside its own attack.
  guard(key, seconds) {
    const now = performance.now();
    if (now - (this.lastPlayed[key] || 0) < seconds * 1000) return false;
    this.lastPlayed[key] = now;
    return true;
  }

  // The context can only be created from a gesture, so the first click on PLAY
  // builds it. Everything after that reuses the same graph.
  ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.24;
      // A soft limiter in front of the speakers: a shard collected while a
      // landing and a footstep overlap would otherwise sum past full scale.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.18;
      this.master.connect(limiter);
      limiter.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  // One oscillator with a shaped envelope. `wobble` swaps the pitch sweep for a
  // vibrato LFO, which is what makes the gravity-flip voice sound unstable.
  tone(freq, { end = freq, dur = 0.12, type = 'sine', gain = 0.3, delay = 0, wobble = 0 } = {}) {
    if (this.muted || !this.ensure()) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (wobble) {
      const lfo = ctx.createOscillator();
      const lfoAmp = ctx.createGain();
      lfo.frequency.value = 9;
      lfoAmp.gain.value = wobble;
      lfo.connect(lfoAmp);
      lfoAmp.connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.02);
    } else {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), t0 + dur);
    }
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp);
    amp.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  // One shared buffer of white noise, filtered per voice. Rebuilding it for
  // every footstep would allocate a 0.4 s buffer ten times a second.
  noise(dur = 0.1, gain = 0.25, cut = 800) {
    if (this.muted || !this.ensure()) return;
    const ctx = this.ctx;
    if (!this.noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 0.4);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cut;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(amp);
    amp.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  // Each material answers in its own voice: stone cracks, wood knocks, leaves
  // rustle. One generic dig sound made every block feel like the same block.
  breakBlock(timbre = 'loam') {
    if (!this.guard('break-' + timbre, 0.05)) return;
    if (timbre === 'stone') {
      this.noise(0.11, 0.34, 2400);
      this.tone(240, { end: 90, dur: 0.09, type: 'square', gain: 0.14 });
    } else if (timbre === 'wood') {
      this.noise(0.07, 0.2, 900);
      this.tone(150, { end: 95, dur: 0.13, type: 'triangle', gain: 0.24 });
    } else if (timbre === 'leaf') {
      this.noise(0.18, 0.2, 4200);
      this.tone(420, { end: 300, dur: 0.07, type: 'sine', gain: 0.06 });
    } else {
      this.noise(0.13, 0.3, 1100);
      this.tone(190, { end: 70, dur: 0.1, type: 'square', gain: 0.12 });
    }
  }

  // A landing thud scaled by how hard the body hit, so a long drop is felt.
  land(speed = 10) {
    if (!this.guard('land', 0.08)) return;
    const intensity = Math.min(1, Math.max(0.1, speed / 26));
    this.noise(0.1, 0.16 * intensity + 0.05, 320);
    this.tone(96, { end: 52, dur: 0.14, type: 'sine', gain: 0.16 * intensity });
  }

  // Hitting the lake is wetter and softer than hitting the isle.
  splash(speed = 10) {
    if (!this.guard('splash', 0.1)) return;
    const intensity = Math.min(1, Math.max(0.15, speed / 22));
    this.noise(0.22, 0.12 * intensity + 0.05, 1900);
    this.tone(340, { end: 120, dur: 0.22, type: 'sine', gain: 0.1 * intensity });
  }

  // Footsteps: a quiet scuff paced by the body's own stride, so the isles are
  // audible underfoot and a sprint is heard as a faster run.
  step(inWater = false, speed = 5) {
    if (!this.guard('step', inWater ? 0.34 : 0.22)) return;
    const weight = Math.min(1, 0.5 + speed / 18);
    if (inWater) {
      this.noise(0.13, 0.075 * weight, 900);
      this.tone(210, { end: 150, dur: 0.1, type: 'sine', gain: 0.05 * weight });
    } else {
      this.noise(0.055, 0.045 * weight, 620);
      this.tone(104, { end: 66, dur: 0.07, type: 'sine', gain: 0.055 * weight });
    }
  }

  placeBlock() {
    if (!this.guard('place', 0.04)) return;
    this.tone(160, { end: 260, dur: 0.09, type: 'triangle', gain: 0.26 });
    this.noise(0.05, 0.12, 2200);
  }

  jump() {
    if (!this.guard('jump', 0.05)) return;
    this.tone(320, { end: 470, dur: 0.08, type: 'sine', gain: 0.1 });
  }

  // Three rising notes and a bell above them: the one sound that has to feel
  // like progress, because each shard also flips the world over.
  collect() {
    if (!this.guard('collect', 0.06)) return;
    [660, 880, 1180].forEach((f, i) => this.tone(f, { dur: 0.16, type: 'triangle', gain: 0.2, delay: i * 0.055 }));
    this.tone(2640, { dur: 0.3, type: 'sine', gain: 0.06, delay: 0.08 });
  }

  flip() {
    if (!this.guard('flip', 0.15)) return;
    this.tone(520, { end: 90, dur: 0.5, type: 'sawtooth', gain: 0.13, wobble: 90 });
    this.tone(120, { end: 420, dur: 0.55, type: 'sine', gain: 0.18 });
    this.noise(0.35, 0.14, 600);
  }

  fell() {
    if (!this.guard('fell', 0.5)) return;
    this.tone(300, { end: 40, dur: 1.1, type: 'sine', gain: 0.24 });
    this.tone(150, { end: 30, dur: 1.3, type: 'triangle', gain: 0.16, delay: 0.1 });
  }

  win() {
    if (!this.guard('win', 0.5)) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, { dur: 0.34, type: 'triangle', gain: 0.2, delay: i * 0.13 }));
    this.tone(2093, { dur: 0.8, type: 'sine', gain: 0.08, delay: 0.55 });
  }

  click() {
    if (!this.guard('click', 0.03)) return;
    this.tone(700, { end: 900, dur: 0.06, type: 'square', gain: 0.08 });
  }
}
