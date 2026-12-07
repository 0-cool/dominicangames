import { dcos, PI } from './math.ts';

/** Horizontal distance between terrain samples (m). */
export const DX = 0.5;

export interface Coin {
  x: number;
  y: number;
}

/**
 * A level's ground: a height for every DX metres (a polyline, y up). Ground is a function of x, so there are no
 * loops or overhangs; a cliff is a very steep segment. Built once per level, identically on client and server.
 */
export class Terrain {
  constructor(
    readonly ys: Float64Array,
    readonly coins: readonly Coin[],
    readonly finishX: number,
    /** Positions (x) of decorative signs and flags with a label, for the renderer. */
    readonly signs: readonly { x: number; text: string }[],
  ) {}

  get length() {
    return (this.ys.length - 1) * DX;
  }

  /** Ground height at x (clamped to the ends). */
  heightAt(x: number): number {
    const n = this.ys.length - 1;
    if (x <= 0) return this.ys[0];
    if (x >= n * DX) return this.ys[n];
    const i = Math.floor(x / DX);
    const t = (x - i * DX) / DX;
    return this.ys[i] + (this.ys[i + 1] - this.ys[i]) * t;
  }

  /** Index range of the segments that may touch [x0, x1]. */
  segRange(x0: number, x1: number): [number, number] {
    const n = this.ys.length - 1;
    let a = Math.floor(x0 / DX);
    let b = Math.floor(x1 / DX);
    if (a < 0) a = 0;
    if (b > n - 1) b = n - 1;
    return [a, b];
  }
}

/** Smooth 0→1 ease (cosine), deterministic. */
const ease = (t: number) => (1 - dcos(PI * t)) / 2;

/**
 * Builds a terrain feature by feature, moving a pen along x. Every feature function only uses deterministic math.
 */
export class TerrainBuilder {
  private ys: number[] = [0];
  private coins: Coin[] = [];
  private signs: { x: number; text: string }[] = [];
  private finish = 0;

  /** Current pen position. */
  get x() {
    return (this.ys.length - 1) * DX;
  }
  get y() {
    return this.ys[this.ys.length - 1];
  }

  private push(y: number) {
    this.ys.push(y);
  }

  /** Samples `f(s)` (s = metres from the start of the feature) over `len` metres. */
  private run(len: number, f: (s: number) => number) {
    const n = Math.max(1, Math.round(len / DX));
    for (let i = 1; i <= n; i++) this.push(f(i * DX));
    return this;
  }

  flat(len: number) {
    const y = this.y;
    return this.run(len, () => y);
  }

  /** Smooth climb (dy > 0) or descent over `len`. */
  slope(len: number, dy: number) {
    const y = this.y;
    return this.run(len, (s) => y + dy * ease(s / len));
  }

  /** Straight ramp (constant gradient). */
  ramp(len: number, dy: number) {
    const y = this.y;
    return this.run(len, (s) => y + (dy * s) / len);
  }

  /** Rolling hills that start and end at the current height. */
  hills(count: number, wavelength: number, amp: number) {
    const y = this.y;
    return this.run(count * wavelength, (s) => y + (amp * (1 - dcos((2 * PI * s) / wavelength))) / 2);
  }

  /** Valleys (the inverse of hills). */
  dips(count: number, wavelength: number, depth: number) {
    const y = this.y;
    return this.run(count * wavelength, (s) => y - (depth * (1 - dcos((2 * PI * s) / wavelength))) / 2);
  }

  /** Small bumps (rough road). */
  bumps(len: number, amp: number, wavelength = 1.5) {
    return this.hills(Math.max(1, Math.round(len / wavelength)), wavelength, amp);
  }

  /** A kicker: a curved ramp up `h` over `len`, then a sharp lip that drops back to `dropTo` below the lip. */
  kicker(len: number, h: number, dropTo = h) {
    const y = this.y;
    this.run(len, (s) => y + h * (s / len) * (s / len));
    this.push(y + h - dropTo);
    return this;
  }

  /** Up ramp, flat top, down ramp (a tabletop jump). */
  tabletop(h: number, up: number, top: number, down: number) {
    return this.ramp(up, h).flat(top).ramp(down, -h);
  }

  /** Instant change of height (a kerb or a ledge). */
  step(dy: number) {
    this.push(this.y + dy);
    return this;
  }

  /** `n` coins `h` metres above the ground, every `gap` metres, starting `ahead` metres from the pen. */
  coinRow(n: number, ahead = 2, gap = 2, h = 1.2) {
    // placed later (when the ground under them exists): store relative to the pen
    for (let i = 0; i < n; i++) this.pendingCoins.push({ x: this.x + ahead + i * gap, h });
    return this;
  }
  private pendingCoins: { x: number; h: number }[] = [];

  /** Coins along an arc (the flight over a jump): from the pen, `len` metres long, `peak` metres high. */
  coinArc(n: number, len: number, peak: number, base = this.y + 1.5) {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : i / (n - 1);
      this.coins.push({ x: this.x + 1 + t * len, y: base + 4 * peak * t * (1 - t) });
    }
    return this;
  }

  sign(text: string, ahead = 0) {
    this.signs.push({ x: this.x + ahead, text });
    return this;
  }

  /** Marks the finish line at the pen. */
  finishLine() {
    this.finish = this.x;
    return this;
  }

  build(): Terrain {
    const t = new Terrain(Float64Array.from(this.ys), [], this.finish, this.signs);
    const coins = [...this.coins, ...this.pendingCoins.map((c) => ({ x: c.x, y: t.heightAt(c.x) + c.h }))].sort((a, b) => a.x - b.x);
    return new Terrain(t.ys, coins, this.finish, this.signs);
  }
}
