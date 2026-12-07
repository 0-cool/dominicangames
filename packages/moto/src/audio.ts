/**
 * Moto RD sound: a synthesised engine (two detuned oscillators through a low-pass filter whose pitch follows the
 * rear wheel) and short effects. WebAudio only, nothing recorded. Starts after a key press (no autoplay).
 */
export class MotoAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engine: { a: OscillatorNode; b: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  muted = false;

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.45;
      this.master.connect(ctx.destination);
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      a.type = 'sawtooth';
      b.type = 'square';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      filter.Q.value = 4;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      a.connect(filter);
      b.connect(filter);
      filter.connect(gain).connect(this.master);
      a.start();
      b.start();
      this.engine = { a, b, gain, filter };
    } catch {
      this.ctx = null;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.45, this.ctx.currentTime, 0.02);
  }

  /** rpm 0..1, throttle on/off, running = engine audible at all. */
  engineUpdate(rpm: number, throttle: boolean, running: boolean) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const f = 38 + rpm * 120 + (throttle ? 12 : 0);
    this.engine.a.frequency.setTargetAtTime(f, t, 0.05);
    this.engine.b.frequency.setTargetAtTime(f * 1.51, t, 0.05);
    this.engine.filter.frequency.setTargetAtTime(300 + rpm * 1400 + (throttle ? 400 : 0), t, 0.05);
    this.engine.gain.gain.setTargetAtTime(running ? (throttle ? 0.22 : 0.12) : 0, t, 0.08);
  }

  private tone(f: number, at: number, d: number, type: OscillatorType = 'triangle', g = 0.3, slide = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const gn = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + d);
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(g, t + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(gn).connect(this.master);
    o.start(t);
    o.stop(t + d + 0.05);
  }

  private noise(d: number, g: number, freq: number) {
    if (!this.ctx || !this.master || this.muted) return;
    const len = Math.floor(this.ctx.sampleRate * d);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const gn = this.ctx.createGain();
    gn.gain.value = g;
    s.connect(f).connect(gn).connect(this.master);
    s.start();
  }

  coin() {
    this.tone(1318, 0, 0.08, 'square', 0.12);
    this.tone(1760, 0.06, 0.14, 'square', 0.12);
  }
  land(impact: number) {
    this.noise(0.12, Math.min(0.6, 0.1 + impact * 0.06), 400);
  }
  trick(combo: number) {
    const base = 523 * (1 + (combo - 1) * 0.12);
    [0, 0.08, 0.16, 0.26].forEach((at, i) => this.tone(base * [1, 1.25, 1.5, 2][i], at, 0.18, 'triangle', 0.22));
  }
  crash() {
    this.noise(0.5, 0.6, 900);
    this.tone(160, 0, 0.4, 'sawtooth', 0.2, -100);
  }
  beep(final: boolean) {
    this.tone(final ? 880 : 440, 0, final ? 0.35 : 0.15, 'square', 0.15);
  }
  finish() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, i * 0.11, 0.22, 'triangle', 0.25));
  }
  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
