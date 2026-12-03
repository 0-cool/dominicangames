/**
 * ¿Qué tan dominicano eres? — sound effects synthesised with WebAudio (no recorded music, nothing copyrighted).
 * The AudioContext is only created after the player presses a button (browsers forbid autoplay), and every sound
 * can be muted; the choice is kept in this browser.
 */
const KEY_MUTED = 'dg.qtd.muted';

type Tone = { f: number; t: number; d: number; type?: OscillatorType; g?: number };

class TriviaAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted: boolean;

  constructor() {
    let m = false;
    try {
      m = localStorage.getItem(KEY_MUTED) === '1';
    } catch {
      /* private mode */
    }
    this.muted = m;
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem(KEY_MUTED, m ? '1' : '0');
    } catch {
      /* private mode */
    }
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  /** Call from a user gesture (button press) before the first sound. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  private play(tones: Tone[]) {
    if (this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime + 0.01;
    for (const n of tones) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = n.type ?? 'triangle';
      o.frequency.setValueAtTime(n.f, now + n.t);
      const peak = n.g ?? 0.35;
      g.gain.setValueAtTime(0.0001, now + n.t);
      g.gain.exponentialRampToValueAtTime(peak, now + n.t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      o.connect(g).connect(this.master);
      o.start(now + n.t);
      o.stop(now + n.t + n.d + 0.05);
    }
  }

  /** A güira-like scrape: short bursts of filtered noise. */
  private scrape(count: number, gap: number) {
    if (this.muted || !this.ctx || !this.master) return;
    const len = Math.floor(this.ctx.sampleRate * 0.05);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const now = this.ctx.currentTime + 0.01;
    for (let k = 0; k < count; k++) {
      const s = this.ctx.createBufferSource();
      s.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 5000;
      const g = this.ctx.createGain();
      g.gain.value = 0.18;
      s.connect(f).connect(g).connect(this.master);
      s.start(now + k * gap);
    }
  }

  click() {
    this.play([{ f: 660, t: 0, d: 0.06, type: 'square', g: 0.08 }]);
  }
  correct() {
    this.play([
      { f: 784, t: 0, d: 0.12 },
      { f: 1046.5, t: 0.09, d: 0.22 },
    ]);
    this.scrape(2, 0.09);
  }
  wrong() {
    this.play([
      { f: 220, t: 0, d: 0.22, type: 'sawtooth', g: 0.12 },
      { f: 165, t: 0.16, d: 0.35, type: 'sawtooth', g: 0.12 },
    ]);
  }
  streak() {
    this.play([
      { f: 523.25, t: 0, d: 0.12 },
      { f: 659.25, t: 0.1, d: 0.12 },
      { f: 783.99, t: 0.2, d: 0.12 },
      { f: 1046.5, t: 0.3, d: 0.35 },
    ]);
    this.scrape(4, 0.1);
  }
  record() {
    this.play([
      { f: 659.25, t: 0, d: 0.15 },
      { f: 783.99, t: 0.12, d: 0.15 },
      { f: 987.77, t: 0.24, d: 0.15 },
      { f: 1318.5, t: 0.36, d: 0.5 },
    ]);
  }
}

export const triviaAudio = new TriviaAudio();
