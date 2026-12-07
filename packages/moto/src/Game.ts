import { MotoAudio } from './audio.ts';
import { STOCK_CONFIG, type BikeConfig } from './sim/garage.ts';
import { levelById, levelTerrain, type LevelDef } from './sim/levels.ts';
import { InputRecorder, SIM_VERSION, createWorld } from './sim/replay.ts';
import { IN_BRAKE, IN_LEAN_BACK, IN_LEAN_FWD, IN_THROTTLE, TICK, type RunStats, type World } from './sim/world.ts';
import { Renderer } from './render/Renderer.ts';
import { autopilot } from './sim/autopilot.ts';

export type MotoState = 'idle' | 'ready' | 'playing' | 'paused' | 'crashed' | 'finished';

/** A run the server registered beforehand; `ref` is opaque to the game. */
export interface RunTicket {
  ref: unknown;
}

export interface FinishedRun {
  levelId: string;
  config: BikeConfig;
  ticks: number;
  stats: RunStats;
  inputs: number[];
  simVersion: number;
  ticket: RunTicket | null;
}

export type MotoEvent =
  | { type: 'state'; state: MotoState }
  | { type: 'finished'; run: FinishedRun }
  | { type: 'crashed'; run: FinishedRun }
  | { type: 'restart' }
  | { type: 'pause' }
  | { type: 'muted'; muted: boolean };

export interface MotoOptions {
  canvas: HTMLCanvasElement;
  onEvent?: (e: MotoEvent) => void;
  debug?: boolean;
}

export interface LoadOptions {
  levelId: string;
  config?: BikeConfig;
  paint?: { id: string; color: string };
  bestMs?: number | null;
  /** Called at every (re)start for a server ticket; null plays an unranked run. */
  takeTicket?: () => RunTicket | null;
}

const KEYS: Record<string, number> = {
  ArrowUp: IN_THROTTLE,
  KeyW: IN_THROTTLE,
  ArrowDown: IN_BRAKE,
  KeyS: IN_BRAKE,
  ArrowLeft: IN_LEAN_BACK,
  KeyA: IN_LEAN_BACK,
  ArrowRight: IN_LEAN_FWD,
  KeyD: IN_LEAN_FWD,
};

/**
 * Moto RD: owns the canvas, the fixed-tick loop (1/120 s), keyboard input, the input recorder (for the server
 * replay) and the glue between simulation, renderer and audio.
 */
export class MotoGame {
  state: MotoState = 'idle';
  world: World | null = null;
  readonly renderer: Renderer;
  readonly audio = new MotoAudio();
  private level: LevelDef | null = null;
  private opts: LoadOptions | null = null;
  private recorder = new InputRecorder();
  private ticket: RunTicket | null = null;
  private held = 0;
  /** Debug builds only: a driver that replaces the keyboard (end-to-end tests). */
  driver: ((w: World) => number) | null = null;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private countdown = 0;
  private after = 0;
  private emitted = false;
  private disposed = false;
  private lastBeep = 4;

  constructor(private readonly o: MotoOptions) {
    this.renderer = new Renderer(o.canvas);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.raf = requestAnimationFrame(this.frame);
    if (o.debug) Object.assign(window, { __MOTO__: this, __MOTO_AUTOPILOT__: autopilot });
  }

  private emit(e: MotoEvent) {
    this.o.onEvent?.(e);
  }

  private setState(s: MotoState) {
    this.state = s;
    this.emit({ type: 'state', state: s });
  }

  resize(w: number, h: number, dpr: number) {
    this.renderer.resize(w, h, dpr);
  }

  /** Loads a level and starts its countdown. */
  load(opts: LoadOptions) {
    const def = levelById(opts.levelId);
    if (!def) throw new Error(`Nivel desconocido: ${opts.levelId}`);
    this.level = def;
    this.opts = opts;
    this.renderer.setTheme(def.theme);
    this.renderer.bike = (opts.config ?? STOCK_CONFIG).bike;
    this.renderer.paint = opts.paint?.color ?? '#e8364f';
    this.renderer.paintId = opts.paint?.id ?? 'rojo';
    this.restart(true);
  }

  /** Same level from the start (R). */
  restart(first = false) {
    if (!this.level || !this.opts) return;
    this.world = createWorld(this.level.id, this.opts.config ?? STOCK_CONFIG);
    this.recorder = new InputRecorder();
    this.ticket = this.opts.takeTicket?.() ?? null;
    this.acc = 0;
    this.emitted = false;
    this.after = 0;
    this.countdown = first ? 1.8 : 0.6;
    this.lastBeep = 4;
    this.renderer.clearEffects();
    this.renderer.follow(this.world, 0, true);
    this.setState('ready');
    if (!first) this.emit({ type: 'restart' });
  }

  pause() {
    if (this.state === 'playing' || this.state === 'ready') {
      this.setState('paused');
      this.audio.engineUpdate(0, false, false);
    }
  }
  resume() {
    if (this.state === 'paused') {
      this.last = performance.now();
      this.setState(this.world && this.world.ticks > 0 ? 'playing' : 'ready');
    }
  }

  setMuted(m: boolean) {
    this.audio.setMuted(m);
    this.emit({ type: 'muted', muted: m });
  }

  private onBlur = () => {
    this.held = 0;
    if (this.state === 'playing') this.pause();
  };

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.state === 'idle') return;
    this.audio.unlock();
    const bit = KEYS[e.code];
    if (bit) {
      this.held |= bit;
      e.preventDefault();
      return;
    }
    if (e.code === 'Space') {
      this.held |= IN_THROTTLE;
      e.preventDefault();
    } else if (e.code === 'KeyR' && (this.state === 'playing' || this.state === 'ready' || this.state === 'crashed' || this.state === 'paused')) {
      this.restart();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.state === 'paused') this.resume();
      else if (this.state === 'playing' || this.state === 'ready') {
        this.pause();
        this.emit({ type: 'pause' });
      }
    } else if (e.code === 'KeyM') {
      this.setMuted(!this.audio.muted);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    const bit = KEYS[e.code] ?? (e.code === 'Space' ? IN_THROTTLE : 0);
    if (bit) this.held &= ~bit;
  };

  private run(): FinishedRun {
    const w = this.world!;
    return { levelId: this.level!.id, config: this.opts!.config ?? STOCK_CONFIG, ticks: w.ticks, stats: w.finalStats(), inputs: this.recorder.encode(), simVersion: SIM_VERSION, ticket: this.ticket };
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 0);
    this.last = now;
    const w = this.world;
    if (!w || !this.level) return;
    if (this.state === 'ready') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown / 0.6);
      if (n < this.lastBeep && n >= 0) {
        this.lastBeep = n;
        this.audio.beep(n === 0);
      }
      if (this.countdown <= 0) this.setState('playing');
    } else if (this.state === 'playing') {
      this.acc += dt;
      let n = 0;
      while (this.acc >= TICK && n < 12 && !w.over) {
        this.acc -= TICK;
        n++;
        const bits = this.driver ? this.driver(w) : this.held;
        this.recorder.set(w.ticks, bits);
        w.step(bits);
        this.handleEvents(w);
      }
      if (w.over) this.setState(w.finished ? 'finished' : 'crashed');
    } else if (this.state === 'crashed' || this.state === 'finished') {
      this.after += dt;
      w.coast();
      if (!this.emitted && this.after > (this.state === 'crashed' ? 1.3 : 1.1)) {
        this.emitted = true;
        this.emit(this.state === 'finished' ? { type: 'finished', run: this.run() } : { type: 'crashed', run: this.run() });
      }
    }
    // engine sound and dust
    const running = this.state === 'playing' || this.state === 'ready';
    const rpm = Math.min(1, (-w.rear.w * w.stats.wheelR) / w.stats.topSpeed);
    this.audio.engineUpdate(Math.max(0, rpm), running && (this.held & IN_THROTTLE) !== 0, running);
    if (this.state === 'playing' && w.rear.contact && this.held & IN_THROTTLE && Math.random() < 0.6) this.renderer.dust(w.rear.x - 0.2, w.rear.y - w.stats.wheelR * 0.8, 1);
    this.renderer.follow(w, dt);
    const terrain = levelTerrain(this.level.id);
    this.renderer.draw(w, terrain, {
      levelName: `${this.level.n}. ${this.level.name}`,
      timeMs: Math.round((w.ticks * 1000) / 120),
      bestMs: this.opts?.bestMs ?? null,
      coins: w.coins,
      coinsTotal: terrain.coins.length,
      trickPoints: w.trickPoints,
      combo: w.combo,
      progress: w.x / terrain.finishX,
      speed: w.speed,
      countdown: this.state === 'ready' ? this.countdown / 0.6 : null,
      muted: this.audio.muted,
      paused: this.state === 'paused',
    }, this.state === 'paused' ? 0 : dt);
  };

  private handleEvents(w: World) {
    for (const e of w.events) {
      switch (e.type) {
        case 'coin':
          this.audio.coin();
          this.renderer.sparkle(e.x, e.y);
          break;
        case 'land':
          if (e.impact > 2) {
            this.audio.land(e.impact);
            this.renderer.dust(w.x, w.y - 0.6, Math.min(14, Math.round(e.impact * 2)), undefined, 1.5);
          }
          break;
        case 'trick':
          this.audio.trick(e.combo);
          this.renderer.popup(e.names.join(' + '), `+${e.points.toLocaleString('es-DO')}${e.combo > 1 ? `  ·  combo ×${e.combo}` : ''}`, e.combo > 1 ? '#ffb020' : '#ffffff');
          break;
        case 'crash':
          this.audio.crash();
          this.renderer.popup('¡Te caíste!', 'R para intentarlo otra vez', '#ff5470');
          break;
        case 'finish':
          this.audio.finish();
          this.renderer.popup('¡Llegaste!', '', '#7dffa8');
          break;
      }
    }
    w.events.length = 0;
  }

  /** Stops input and sound (back to menus). */
  stop() {
    this.setState('idle');
    this.held = 0;
    this.audio.engineUpdate(0, false, false);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.audio.dispose();
  }
}
