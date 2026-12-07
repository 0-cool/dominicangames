import { bikeStats, type BikeConfig, type BikeStats } from './garage.ts';
import { clamp, sincos, TAU } from './math.ts';
import { DX, type Terrain } from './terrain.ts';

/** The game advances the world in ticks of exactly 1/120 s (two physics substeps each). */
export const TICK = 1 / 120;
const SUBSTEPS = 2;
const H = TICK / SUBSTEPS;
export const GRAVITY = 13;
/** A run that takes longer than this ends (timeout). */
export const MAX_TICKS = 300 * 120;

/** Input bits for one tick. */
export const IN_THROTTLE = 1;
export const IN_BRAKE = 2;
export const IN_LEAN_BACK = 4;
export const IN_LEAN_FWD = 8;

export interface Vec {
  x: number;
  y: number;
}

export interface Wheel {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Spin (rad/s, counter-clockwise positive: rolling forward is negative). */
  w: number;
  /** Accumulated rotation for drawing. */
  angle: number;
  contact: boolean;
}

export type MotoEvent =
  | { type: 'coin'; x: number; y: number; total: number }
  | { type: 'land'; impact: number }
  | { type: 'trick'; names: string[]; points: number; combo: number }
  | { type: 'crash' }
  | { type: 'finish'; ticks: number };

export interface RunStats {
  finished: boolean;
  crashed: boolean;
  /** Ticks to the finish line (0 when not finished). */
  ticks: number;
  trickPoints: number;
  tricks: number;
  flips: number;
  bestJumpFlips: number;
  longestWheelieMs: number;
  longestAirMs: number;
  coins: number;
}

/** Local points of the bike and rider (metres, y up, origin at the frame's centre of mass). */
const HEAD = { x: -0.08, y: 1.05, r: 0.2 };
const NECK = { x: -0.02, y: 0.72, r: 0.12 };
/** Points of the frame that slide on the ground without a crash (belly pan). */
const FRAME_PTS = [
  { x: -0.35, y: -0.12 },
  { x: 0.35, y: -0.12 },
  { x: 0, y: -0.18 },
];

const WHEEL_MASS = 9;
const LIMIT_U = 0.04;
const LIMIT_UP = 0.16;
const LIMIT_DOWN = 0.12;
const REST_E = 0.05; // restitution of tyres
const FRAME_E = 0.05;
/** Share of the engine torque that pushes the frame back (lifts the front wheel). */
const REACTION = 0.22;

/**
 * Moto RD physics: a rigid frame (bike + rider) held above two wheels by springs; wheels collide with the terrain
 * polyline with friction coupled to their spin. Deterministic: only exact arithmetic and the functions in math.ts.
 */
export class World {
  readonly stats: BikeStats;
  // frame
  x: number;
  y: number;
  angle = 0;
  vx = 0;
  vy = 0;
  w = 0;
  readonly mass: number;
  readonly inertia: number;
  readonly rear: Wheel;
  readonly front: Wheel;
  private readonly wheelI: number;

  ticks = 0;
  input = 0;
  over = false;
  finished = false;
  crashed = false;
  timeout = false;
  readonly events: MotoEvent[] = [];
  readonly collected: Uint8Array;
  coins = 0;

  // tricks
  trickPoints = 0;
  tricks = 0;
  flips = 0;
  bestJumpFlips = 0;
  longestWheelie = 0;
  longestAir = 0;
  combo = 0;
  private lastTrickTick = -10_000;
  private airTicks = 0;
  private airStartAngle = 0;
  private wheelieTicks = 0;
  private pending: { at: number; names: string[]; points: number } | null = null;
  private coinIdx = 0;

  constructor(
    readonly terrain: Terrain,
    readonly config: BikeConfig,
    startX = 6,
  ) {
    this.stats = bikeStats(config);
    this.mass = this.stats.mass;
    this.inertia = this.mass * 0.2;
    this.wheelI = 0.5 * WHEEL_MASS * this.stats.wheelR * this.stats.wheelR;
    const hb = this.stats.halfBase;
    const r = this.stats.wheelR;
    const gy = Math.max(terrain.heightAt(startX - hb), terrain.heightAt(startX + hb));
    // start resting: wheels on the ground, frame above them (the springs settle in a few ticks)
    this.x = startX;
    this.y = gy + r + 0.3;
    const mk = (dx: number): Wheel => ({ x: startX + dx, y: gy + r + 0.01, vx: 0, vy: 0, w: 0, angle: 0, contact: true });
    this.rear = mk(-hb);
    this.front = mk(hb);
    this.collected = new Uint8Array(terrain.coins.length);
  }

  get speed() {
    return Math.sqrt(this.vx * this.vx + this.vy * this.vy);
  }

  /** World position of a local frame point. */
  toWorld(p: Vec, sc = sincos(this.angle)): Vec {
    const [s, c] = sc;
    return { x: this.x + p.x * c - p.y * s, y: this.y + p.x * s + p.y * c };
  }

  private anchor(front: boolean, sc: [number, number]): Vec {
    return this.toWorld({ x: front ? this.stats.halfBase : -this.stats.halfBase, y: -0.28 }, sc);
  }

  /** Advances one tick with the given input bits. */
  step(input: number) {
    if (this.over) return;
    this.input = input;
    let rearC = false;
    let frontC = false;
    let impact = 0;
    for (let i = 0; i < SUBSTEPS; i++) {
      const r = this.substep(input);
      rearC = rearC || r.rear;
      frontC = frontC || r.front;
      if (r.impact > impact) impact = r.impact;
      if (this.crashed) break;
    }
    this.rear.contact = rearC;
    this.front.contact = frontC;
    this.ticks++;
    if (this.crashed) {
      this.pending = null;
      this.endWheelie();
      this.events.push({ type: 'crash' });
      this.over = true;
      return;
    }
    this.tricksTick(rearC, frontC, impact);
    this.coinsTick();
    if (this.x >= this.terrain.finishX) {
      this.endWheelie();
      this.flushPending();
      this.finished = true;
      this.over = true;
      this.events.push({ type: 'finish', ticks: this.ticks });
      return;
    }
    if (this.ticks >= MAX_TICKS) {
      this.timeout = true;
      this.over = true;
    }
  }

  /** Keeps the bike moving after a crash or the finish, for the camera only (never part of a replay). */
  coast() {
    for (let i = 0; i < SUBSTEPS; i++) this.substep(this.finished ? IN_BRAKE : 0, true);
    if (this.finished) {
      // visual only (the run is already over): roll to a stop after the finish arch, never off the end of the route
      const k = this.x > this.terrain.finishX + 12 ? 0.9 : 0.985;
      this.vx *= k;
      for (const wh of [this.rear, this.front]) {
        wh.vx *= k;
        wh.w *= k;
      }
    }
  }

  private substep(input: number, free = false): { rear: boolean; front: boolean; impact: number } {
    const st = this.stats;
    const sc = sincos(this.angle);
    const [s, c] = sc;
    // ── springs between the frame anchors and the wheels ──
    let fx = 0;
    let fy = -GRAVITY * this.mass;
    let tq = 0;
    for (const front of [false, true]) {
      const wh = front ? this.front : this.rear;
      const a = this.anchor(front, sc);
      const rx = a.x - this.x;
      const ry = a.y - this.y;
      const avx = this.vx - this.w * ry;
      const avy = this.vy + this.w * rx;
      // stiffer along the bike, softer across it (suspension travel)
      const dx = a.x - wh.x;
      const dy = a.y - wh.y;
      const dvx = avx - wh.vx;
      const dvy = avy - wh.vy;
      // components in the frame's axes (u = along the bike, v = up the bike)
      const du = dx * c + dy * s;
      const dv = -dx * s + dy * c;
      const dvu = dvx * c + dvy * s;
      const dvv = -dvx * s + dvy * c;
      const fu = st.spring * 4 * du + st.damping * 2 * dvu;
      const fv = st.spring * dv + st.damping * dvv;
      const Fx = fu * c - fv * s;
      const Fy = fu * s + fv * c;
      wh.vx += (Fx / WHEEL_MASS) * H;
      wh.vy += (Fy / WHEEL_MASS - GRAVITY) * H;
      fx -= Fx;
      fy -= Fy;
      tq -= rx * Fy - ry * Fx;
    }
    // ── engine, brakes and lean ──
    const air = !this.rear.contact && !this.front.contact;
    if (!free) {
      const r = st.wheelR;
      if (input & IN_THROTTLE) {
        const surf = -this.rear.w * r;
        if (surf < st.topSpeed) {
          const t = st.torque * (1 - surf / st.topSpeed / 2);
          this.rear.w -= (t / this.wheelI) * H;
          // reaction on the frame lifts the front (wheelies)
          tq += t * REACTION;
        }
      }
      if (input & IN_BRAKE) {
        for (const wh of [this.rear, this.front]) {
          const dw = 60 * H;
          if (wh.w > dw) wh.w -= dw;
          else if (wh.w < -dw) wh.w += dw;
          else wh.w = 0;
        }
        // reverse slowly when stopped
        if (!(input & IN_THROTTLE) && this.speed < 1.2 && this.rear.w * r < 3.5) this.rear.w += 18 * H;
      }
      const lean = (input & IN_LEAN_BACK ? 1 : 0) - (input & IN_LEAN_FWD ? 1 : 0);
      if (lean) this.w += lean * (air ? st.leanAir : st.leanGround) * H;
    }
    // ── integrate ──
    this.vx += (fx / this.mass) * H;
    this.vy += (fy / this.mass) * H;
    this.w += (tq / this.inertia) * H;
    // a little air drag and spin damping (more on the ground)
    this.vx -= this.vx * 0.04 * H;
    this.vy -= this.vy * 0.04 * H;
    this.w -= this.w * (air ? 0.3 : 1.6) * H;
    this.x += this.vx * H;
    this.y += this.vy * H;
    this.angle += this.w * H;
    for (const wh of [this.rear, this.front]) {
      wh.x += wh.vx * H;
      wh.y += wh.vy * H;
      wh.w -= wh.w * 0.15 * H;
      wh.angle += wh.w * H;
    }
    // ── suspension travel limits (rigid stops) ──
    this.travelLimits();
    // ── collisions ──
    const rc = this.wheelContact(this.rear);
    const fc = this.wheelContact(this.front);
    this.frameContacts();
    if (!free && this.headHit()) this.crashed = true;
    return { rear: rc >= 0, front: fc >= 0, impact: Math.max(rc, fc) };
  }

  /**
   * Keeps each wheel within the travel of its fork: along the bike ±LIMIT_U, up into the frame LIMIT_UP and down
   * LIMIT_DOWN from its anchor. When a stop is hit, the relative velocity along that axis is removed with an impulse
   * shared by the wheel and the frame.
   */
  private travelLimits() {
    const sc = sincos(this.angle);
    const [s, c] = sc;
    for (const front of [false, true]) {
      const wh = front ? this.front : this.rear;
      const a = this.anchor(front, sc);
      const ox = wh.x - a.x;
      const oy = wh.y - a.y;
      const u = ox * c + oy * s;
      const v = -ox * s + oy * c;
      const cu = clamp(u, -LIMIT_U, LIMIT_U);
      const cv = clamp(v, -LIMIT_DOWN, LIMIT_UP);
      if (cu === u && cv === v) continue;
      // move the wheel back inside the limits
      wh.x = a.x + cu * c - cv * s;
      wh.y = a.y + cu * s + cv * c;
      const rx = a.x - this.x;
      const ry = a.y - this.y;
      for (const [nx, ny, hit] of [
        [c, s, cu !== u],
        [-s, c, cv !== v],
      ] as [number, number, boolean][]) {
        if (!hit) continue;
        const avx = this.vx - this.w * ry;
        const avy = this.vy + this.w * rx;
        const vrel = (wh.vx - avx) * nx + (wh.vy - avy) * ny;
        const rn = rx * ny - ry * nx;
        const j = -vrel / (1 / WHEEL_MASS + 1 / this.mass + (rn * rn) / this.inertia);
        wh.vx += (j / WHEEL_MASS) * nx;
        wh.vy += (j / WHEEL_MASS) * ny;
        this.vx -= (j / this.mass) * nx;
        this.vy -= (j / this.mass) * ny;
        this.w -= (rn * j) / this.inertia;
      }
    }
  }

  /**
   * Closest point of the terrain to p within `reach`: [signed distance, nx, ny, px, py] (distance < 0 when p is
   * under the ground; the normal always points out of the ground) or null.
   */
  private closest(px: number, py: number, reach: number): [number, number, number, number, number] | null {
    const t = this.terrain;
    const [a, b] = t.segRange(px - reach, px + reach);
    let best: [number, number, number, number, number] | null = null;
    let bestD2 = Infinity;
    for (let i = a; i <= b; i++) {
      const x0 = i * DX;
      const y0 = t.ys[i];
      const ex = DX;
      const ey = t.ys[i + 1] - y0;
      const len2 = ex * ex + ey * ey;
      const u = clamp(((px - x0) * ex + (py - y0) * ey) / len2, 0, 1);
      const cx = x0 + ex * u;
      const cy = y0 + ey * u;
      const dx = px - cx;
      const dy = py - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = [0, dx, dy, cx, cy];
      }
    }
    if (!best) return null;
    // the ground is a height field: "under" is simply below the height at px
    const under = py < t.heightAt(px);
    const d = Math.sqrt(bestD2);
    let nx = best[1];
    let ny = best[2];
    if (d > 1e-9) {
      nx /= d;
      ny /= d;
      if (under) {
        nx = -nx;
        ny = -ny;
      }
    } else {
      nx = 0;
      ny = 1;
    }
    // a point under the ground whose closest point is far to the side: push it up instead
    if (under && ny < 0.2) {
      const h = t.heightAt(px);
      return [py - h, 0, 1, px, h];
    }
    return [under ? -d : d, nx, ny, best[3], best[4]];
  }

  /** Resolves one wheel against the ground; returns the impact speed (≥ 0) when touching, −1 otherwise. */
  private wheelContact(wh: Wheel): number {
    const r = this.stats.wheelR;
    const hit = this.closest(wh.x, wh.y, r + DX);
    if (!hit) return -1;
    const [d, nx, ny] = hit;
    if (d > r + 0.015) return -1;
    if (d < r) {
      wh.x += nx * (r - d);
      wh.y += ny * (r - d);
    }
    const vn = wh.vx * nx + wh.vy * ny;
    let jn = 0;
    if (vn < 0) {
      jn = -(1 + REST_E) * vn * WHEEL_MASS;
      wh.vx += (jn / WHEEL_MASS) * nx;
      wh.vy += (jn / WHEEL_MASS) * ny;
    }
    // friction couples the wheel's spin to the ground (tangent t points "forward" along the ground)
    const tx = ny;
    const ty = -nx;
    const slip = wh.vx * tx + wh.vy * ty + wh.w * r;
    const k = 1 / WHEEL_MASS + (r * r) / this.wheelI;
    let jt = -slip / k;
    // normal load: the bounce impulse plus the weight the spring puts on the wheel this substep
    const load = jn + (this.mass / 2 + WHEEL_MASS) * GRAVITY * H;
    const lim = this.stats.grip * this.terrainGrip * load;
    jt = clamp(jt, -lim, lim);
    wh.vx += (jt / WHEEL_MASS) * tx;
    wh.vy += (jt / WHEEL_MASS) * ty;
    wh.w += (r * jt) / this.wheelI;
    return vn < 0 ? -vn : 0;
  }

  /** Surface grip of the level (sand < 1). */
  terrainGrip = 1;

  /** The belly of the bike slides on the ground instead of passing through it. */
  private frameContacts() {
    const sc = sincos(this.angle);
    for (const p of FRAME_PTS) {
      const wp = this.toWorld(p, sc);
      const hit = this.closest(wp.x, wp.y, DX);
      if (!hit || hit[0] > 0) continue;
      const [d, nx, ny] = hit;
      this.x -= nx * d;
      this.y -= ny * d;
      const rx = wp.x - this.x;
      const ry = wp.y - this.y;
      const pvx = this.vx - this.w * ry;
      const pvy = this.vy + this.w * rx;
      const vn = pvx * nx + pvy * ny;
      if (vn >= 0) continue;
      const rn = rx * ny - ry * nx;
      const j = (-(1 + FRAME_E) * vn) / (1 / this.mass + (rn * rn) / this.inertia);
      this.vx += (j / this.mass) * nx;
      this.vy += (j / this.mass) * ny;
      this.w += (rn * j) / this.inertia;
      // sliding friction
      const tx = ny;
      const ty = -nx;
      const vt = pvx * tx + pvy * ty;
      const rt = rx * ty - ry * tx;
      let jt = -vt / (1 / this.mass + (rt * rt) / this.inertia);
      jt = clamp(jt, -0.5 * j, 0.5 * j);
      this.vx += (jt / this.mass) * tx;
      this.vy += (jt / this.mass) * ty;
      this.w += (rt * jt) / this.inertia;
    }
  }

  /** The rider's head or neck touches the ground: crash. */
  private headHit(): boolean {
    const sc = sincos(this.angle);
    for (const p of [HEAD, NECK]) {
      const wp = this.toWorld(p, sc);
      const hit = this.closest(wp.x, wp.y, p.r + DX);
      if (hit && hit[0] < p.r) return true;
    }
    return false;
  }

  // ───────────── tricks ─────────────

  private tricksTick(rear: boolean, front: boolean, impact: number) {
    const air = !rear && !front;
    if (air) {
      if (this.airTicks === 0) this.airStartAngle = this.angle;
      this.airTicks++;
      this.endWheelie();
    } else {
      if (this.airTicks >= 8) this.landed(impact);
      this.airTicks = 0;
      // wheelie: only the rear wheel on the ground, moving forward
      if (rear && !front && this.vx > 3) this.wheelieTicks++;
      else this.endWheelie();
    }
    if (this.pending && this.ticks >= this.pending.at) this.flushPending();
  }

  private landed(impact: number) {
    const rot = this.angle - this.airStartAngle;
    const abs = rot < 0 ? -rot : rot;
    const flips = Math.floor((abs + 0.55) / TAU);
    const airMs = Math.round((this.airTicks * 1000) / 120);
    if (airMs > this.longestAir) this.longestAir = airMs;
    this.events.push({ type: 'land', impact });
    const names: string[] = [];
    let points = 0;
    if (flips > 0) {
      const back = rot > 0;
      const base = back ? 300 : 350;
      names.push(flips === 1 ? (back ? 'Mortal hacia atrás' : 'Mortal hacia adelante') : `${flips === 2 ? 'Doble' : flips === 3 ? 'Triple' : `${flips}×`} mortal ${back ? 'hacia atrás' : 'hacia adelante'}`);
      points += base * flips * flips;
    }
    if (airMs >= 1200) {
      names.push(airMs >= 2500 ? '¡Vuelo largo!' : '¡Vuelo!');
      points += Math.round(airMs / 10);
    }
    if (!names.length) return;
    // awarded a moment later, if the landing holds (no crash)
    this.flushPending();
    this.pending = { at: this.ticks + 30, names, points };
    this.pendingFlips = flips;
  }
  private pendingFlips = 0;

  private endWheelie() {
    const t = this.wheelieTicks;
    this.wheelieTicks = 0;
    if (t < 120) return;
    const ms = Math.round((t * 1000) / 120);
    if (ms > this.longestWheelie) this.longestWheelie = ms;
    this.award([ms >= 4000 ? '¡Caballito eterno!' : 'Caballito'], Math.round(ms / 10), 0);
  }

  private flushPending() {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.award(p.names, p.points, this.pendingFlips);
  }

  private award(names: string[], points: number, flips: number) {
    this.combo = this.ticks - this.lastTrickTick <= 480 ? Math.min(5, this.combo + 1) : 1;
    this.lastTrickTick = this.ticks;
    const total = points * this.combo;
    this.trickPoints += total;
    this.tricks += 1;
    this.flips += flips;
    if (flips > this.bestJumpFlips) this.bestJumpFlips = flips;
    this.events.push({ type: 'trick', names, points: total, combo: this.combo });
  }

  // ───────────── coins ─────────────

  private coinsTick() {
    const coins = this.terrain.coins;
    // coins are sorted by x: skip the ones far behind
    while (this.coinIdx < coins.length && coins[this.coinIdx].x < this.x - 4) this.coinIdx++;
    for (let i = this.coinIdx; i < coins.length && coins[i].x < this.x + 4; i++) {
      if (this.collected[i]) continue;
      const cn = coins[i];
      for (const p of [{ x: this.x, y: this.y }, this.rear, this.front, this.toWorld(HEAD)]) {
        const dx = p.x - cn.x;
        const dy = p.y - cn.y;
        if (dx * dx + dy * dy < 0.8 * 0.8) {
          this.collected[i] = 1;
          this.coins++;
          this.events.push({ type: 'coin', x: cn.x, y: cn.y, total: this.coins });
          break;
        }
      }
    }
  }

  finalStats(): RunStats {
    return {
      finished: this.finished,
      crashed: this.crashed,
      ticks: this.finished ? this.ticks : 0,
      trickPoints: this.trickPoints,
      tricks: this.tricks,
      flips: this.flips,
      bestJumpFlips: this.bestJumpFlips,
      longestWheelieMs: this.longestWheelie,
      longestAirMs: this.longestAir,
      coins: this.coins,
    };
  }
}
