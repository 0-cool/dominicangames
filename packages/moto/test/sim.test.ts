import { describe, expect, it } from 'vitest';
import {
  BIKES,
  LEVELS,
  MAX_TICKS,
  STOCK_CONFIG,
  bikeStats,
  createWorld,
  datan2,
  decodeInputs,
  encodeInputs,
  InputRecorder,
  levelTerrain,
  replayRun,
  sameResult,
  sincos,
  starsFor,
  validConfig,
  wrapAngle,
  type BikeConfig,
} from '../src/sim/index.ts';
import { autopilot } from './autopilot.ts';

function drive(levelId: string, cfg: BikeConfig = STOCK_CONFIG, flip = false) {
  const w = createWorld(levelId, cfg);
  const rec = new InputRecorder();
  while (!w.over) {
    const bits = autopilot(w, { flip });
    rec.set(w.ticks, bits);
    w.step(bits);
    w.events.length = 0;
  }
  return { w, codes: rec.encode() };
}

describe('Moto RD — deterministic math', () => {
  it('matches Math.sin / cos / atan2 closely', () => {
    for (let i = -2000; i <= 2000; i++) {
      const x = i * 0.0137;
      const [s, c] = sincos(x);
      expect(Math.abs(s - Math.sin(x))).toBeLessThan(1e-12);
      expect(Math.abs(c - Math.cos(x))).toBeLessThan(1e-12);
      const y = (i % 37) - 18.5;
      expect(Math.abs(datan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-12);
    }
    expect(wrapAngle(7)).toBeCloseTo(7 - 2 * Math.PI, 12);
  });
});

describe('Moto RD — levels and physics', () => {
  it('every level is finishable with the stock pasola (test driver) and its stars are reachable', () => {
    for (const l of LEVELS) {
      const { w } = drive(l.id);
      expect(w.finished, `${l.id} not finished (x=${w.x.toFixed(1)})`).toBe(true);
      const sec = w.ticks / 120;
      expect(sec).toBeLessThan(l.stars[0]);
      expect(l.stars[1]).toBeLessThan(l.stars[0]);
      expect(levelTerrain(l.id).coins.length).toBeGreaterThan(15);
    }
  });

  it('upgrades make the bike faster', () => {
    const slow = drive('jarabacoa').w.ticks;
    const fast = drive('jarabacoa', { bike: 'cross', upgrades: { motor: 5, suspension: 5, gomas: 5 } }).w.ticks;
    expect(fast).toBeLessThan(slow);
    expect(bikeStats({ bike: 'pasola', upgrades: { motor: 3, suspension: 0, gomas: 0 } }).torque).toBeGreaterThan(BIKES.pasola.torque);
  });

  it('awards flips and keeps track of tricks', () => {
    const { w } = drive('barahona', STOCK_CONFIG, true);
    expect(w.flips).toBeGreaterThanOrEqual(1);
    expect(w.trickPoints).toBeGreaterThan(0);
  });

  it('crashing ends the run without a finish time', () => {
    const w = createWorld('malecon', STOCK_CONFIG);
    // full throttle and leaning back the whole time: a wheelie that ends on the rider's head
    while (!w.over) w.step(1 | 4);
    expect(w.crashed).toBe(true);
    expect(w.finalStats().ticks).toBe(0);
  });

  it('gives stars by time', () => {
    const l = LEVELS[0];
    expect(starsFor(l, l.stars[1])).toBe(3);
    expect(starsFor(l, l.stars[1] + 0.01)).toBe(2);
    expect(starsFor(l, l.stars[0] + 1)).toBe(1);
  });
});

describe('Moto RD — replays (server verification)', () => {
  it('encodes and decodes input changes', () => {
    const list: [number, number][] = [
      [0, 1],
      [5, 5],
      [130, 9],
      [130, 0],
    ];
    expect(decodeInputs(encodeInputs(list))).toEqual(list);
    expect(decodeInputs([-1])).toBeNull();
    expect(decodeInputs([1.5])).toBeNull();
    expect(decodeInputs([MAX_TICKS * 16 + 99])).toBeNull();
  });

  it('replays a run bit for bit', () => {
    for (const id of ['malecon', 'santiago']) {
      const { w, codes } = drive(id);
      const r = replayRun(id, STOCK_CONFIG, codes, w.ticks)!;
      expect(sameResult(r, { ticks: w.ticks, stats: w.finalStats() })).toBe(true);
    }
  });

  it('detects tampering: other inputs, other bike, other level', () => {
    const { w, codes } = drive('malecon');
    const claimed = { ticks: w.ticks, stats: w.finalStats() };
    const changed = [...codes];
    changed[3] = changed[3] + 16 * 10;
    const a = replayRun('malecon', STOCK_CONFIG, changed, w.ticks);
    expect(a && sameResult(a, claimed)).toBe(false);
    const b = replayRun('malecon', { bike: 'cross', upgrades: { motor: 5, suspension: 5, gomas: 5 } }, codes, w.ticks)!;
    expect(sameResult(b, claimed)).toBe(false);
    expect(replayRun('no-existe', STOCK_CONFIG, codes, w.ticks)).toBeNull();
    expect(sameResult(replayRun('malecon', STOCK_CONFIG, codes, w.ticks)!, { ...claimed, stats: { ...claimed.stats, coins: claimed.stats.coins + 1 } })).toBe(false);
  });

  it('validates bike configs', () => {
    expect(validConfig(STOCK_CONFIG)).toBe(true);
    expect(validConfig({ bike: 'harley', upgrades: { motor: 0, suspension: 0, gomas: 0 } })).toBe(false);
    expect(validConfig({ bike: 'pasola', upgrades: { motor: 6, suspension: 0, gomas: 0 } })).toBe(false);
    expect(validConfig({ bike: 'pasola', upgrades: { motor: 1, suspension: 0 } })).toBe(false);
  });
});
