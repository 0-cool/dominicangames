/**
 * Deterministic math for the Moto RD simulation. JavaScript specifies + − × ÷ and Math.sqrt / floor / round exactly
 * (IEEE-754), but not Math.sin, cos or atan2, which may differ in the last bit between browsers and Node. The physics
 * only uses the functions below, so a run replays bit for bit on the server.
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;
const QUARTER_PI = 0.7853981633974483;

/** sin on [−π/4, π/4] (Taylor to x^15: error < 1e-16 there). */
function sinK(x: number): number {
  const x2 = x * x;
  return x * (1 + x2 * (-1 / 6 + x2 * (1 / 120 + x2 * (-1 / 5040 + x2 * (1 / 362880 + x2 * (-1 / 39916800 + x2 * (1 / 6227020800 + x2 * (-1 / 1307674368000))))))));
}
/** cos on [−π/4, π/4]. */
function cosK(x: number): number {
  const x2 = x * x;
  return 1 + x2 * (-1 / 2 + x2 * (1 / 24 + x2 * (-1 / 720 + x2 * (1 / 40320 + x2 * (-1 / 3628800 + x2 * (1 / 479001600 + x2 * (-1 / 87178291200)))))));
}

/** Returns [sin x, cos x]. */
export function sincos(x: number): [number, number] {
  // reduce to [−π/4, π/4] and a quadrant (exact operations only)
  const q = Math.round(x / HALF_PI);
  const r = x - q * HALF_PI;
  const s = sinK(r);
  const c = cosK(r);
  switch (((q % 4) + 4) % 4) {
    case 0:
      return [s, c];
    case 1:
      return [c, -s];
    case 2:
      return [-s, -c];
    default:
      return [-c, s];
  }
}
export const dsin = (x: number) => sincos(x)[0];
export const dcos = (x: number) => sincos(x)[1];

/** atan on [0, 1] via argument halving + series (|error| < 1e-15). */
function atanK(x: number): number {
  // atan(x) = 2·atan(x / (1 + √(1 + x²))) brings the argument below tan(π/16)
  let k = 0;
  while (x > 0.2) {
    x = x / (1 + Math.sqrt(1 + x * x));
    k++;
  }
  const x2 = x * x;
  let term = x;
  let sum = x;
  for (let n = 3; n <= 31; n += 2) {
    term *= -x2;
    sum += term / n;
  }
  return sum * (1 << k);
}

export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  let a = ax >= ay ? atanK(ay / ax) : HALF_PI - atanK(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

/** Wraps an angle to (−π, π]. */
export function wrapAngle(a: number): number {
  a = a - TAU * Math.round(a / TAU);
  return a <= -PI ? a + TAU : a;
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Small deterministic PRNG (mulberry32: integer operations only). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { QUARTER_PI };
