import { datan2 } from './math.ts';
import { IN_BRAKE, IN_LEAN_BACK, IN_LEAN_FWD, IN_THROTTLE, type World } from './world.ts';

/** A simple driver for tests and the debug hook (never used in normal play): full throttle, lean to keep the bike parallel to the ground (or the landing ahead). */
export function autopilot(w: World, opts: { flip?: boolean } = {}): number {
  const t = w.terrain;
  const air = !w.rear.contact && !w.front.contact;
  const look = air ? Math.max(2, w.vx * 0.5) : 1.2;
  const x = w.x + (air ? look : 0);
  const slope = datan2(t.heightAt(x + 1) - t.heightAt(x - 1), 2);
  let bits = IN_THROTTLE;
  const err = w.angle - slope;
  if (opts.flip && air && w.y - t.heightAt(w.x) > 3) return bits | IN_LEAN_BACK;
  if (err > 0.18 || (err > 0.05 && w.w > 0.5)) bits |= IN_LEAN_FWD;
  else if (err < -0.18 || (err < -0.05 && w.w < -0.5)) bits |= IN_LEAN_BACK;
  // nose too high: ease off the throttle
  if (!air && err > 0.45) bits &= ~IN_THROTTLE;
  // too fast down a steep descent: brake a bit
  if (!air && slope < -0.5 && w.vx > 14) bits = (bits & ~IN_THROTTLE) | IN_BRAKE;
  return bits;
}
