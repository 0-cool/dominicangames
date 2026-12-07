import { type BikeConfig } from './garage.ts';
import { levelById, levelTerrain } from './levels.ts';
import { MAX_TICKS, World, type RunStats } from './world.ts';

/**
 * Run replays. The simulation is deterministic for a level, a bike config and the input bits of every tick, so the
 * server re-runs a submitted run and checks the time, tricks and coins. Bump SIM_VERSION whenever a change alters how
 * a run plays out (physics, levels, bikes).
 */
export const SIM_VERSION = 1;

/** Input changes as compact numbers: value = (ticks since the previous change) × 16 + new input bits. */
export function encodeInputs(changes: readonly (readonly [tick: number, bits: number])[]): number[] {
  const out: number[] = [];
  let prev = 0;
  for (const [tick, bits] of changes) {
    out.push((tick - prev) * 16 + (bits & 15));
    prev = tick;
  }
  return out;
}

export function decodeInputs(codes: readonly number[]): [number, number][] | null {
  const out: [number, number][] = [];
  let tick = 0;
  for (const c of codes) {
    if (!Number.isInteger(c) || c < 0 || c > MAX_TICKS * 16 + 15) return null;
    tick += Math.floor(c / 16);
    out.push([tick, c % 16]);
  }
  return out;
}

/** Records input changes as the game plays (call `set` every tick with the bits used for that tick). */
export class InputRecorder {
  private changes: [number, number][] = [];
  private last = 0;
  set(tick: number, bits: number) {
    if (bits !== this.last) {
      this.changes.push([tick, bits]);
      this.last = bits;
    }
  }
  encode(): number[] {
    return encodeInputs(this.changes);
  }
}

/** Creates the world for a level (grip of its ground included). */
export function createWorld(levelId: string, config: BikeConfig): World {
  const def = levelById(levelId);
  if (!def) throw new Error(`unknown level ${levelId}`);
  const w = new World(levelTerrain(levelId), config);
  w.terrainGrip = def.grip;
  return w;
}

export interface ReplayResult {
  ticks: number;
  stats: RunStats;
}

/** Re-plays a run for exactly `ticks` ticks (or until it ends). Null when the input list is malformed. */
export function replayRun(levelId: string, config: BikeConfig, codes: readonly number[], ticks: number): ReplayResult | null {
  const inputs = decodeInputs(codes);
  if (!inputs || !levelById(levelId)) return null;
  const w = createWorld(levelId, config);
  let i = 0;
  let bits = 0;
  const limit = Math.min(ticks, MAX_TICKS);
  while (!w.over && w.ticks < limit) {
    while (i < inputs.length && inputs[i][0] === w.ticks) bits = inputs[i++][1];
    if (i < inputs.length && inputs[i][0] < w.ticks) return null;
    w.step(bits);
    w.events.length = 0;
  }
  return { ticks: w.ticks, stats: w.finalStats() };
}

/** True when a replay produced exactly the claimed result. */
export function sameResult(r: ReplayResult, claimed: { ticks: number; stats: RunStats }): boolean {
  if (r.ticks !== claimed.ticks) return false;
  const a = r.stats as unknown as Record<string, unknown>;
  const b = claimed.stats as unknown as Record<string, unknown>;
  return Object.keys(a).every((k) => a[k] === b[k]) && Object.keys(b).every((k) => a[k] === b[k]);
}
