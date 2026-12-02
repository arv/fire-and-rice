/**
 * How a person is drawn going between the places the sim gives it: along its
 * path with the corners rounded off, and turning to face its way with a
 * start and an end to the turn.
 *
 * The sim walks everyone from the middle of one tile to the middle of the
 * next, in eight directions, so a path is a line of straight pieces meeting
 * at 45 or 90 degrees; and a soldier in a crowd is nudged aside by its
 * neighbours (sim/systems/separation.ts) a little every tick. Drawn as it
 * stands, that is a walker who jerks round at each tile and wobbles in a
 * crowd. Drawn here, the way it goes changes over a short time, so the
 * corners are cut in a curve and the nudges are smoothed away, and its
 * heading eases in and out of every turn. None of this goes back to the sim.
 */

/** Seconds (of game time) the drawn place lags the sim's: on a straight
 * piece a walker is drawn this far behind (a tenth of a tile at a walk, about
 * the length of a foot), and round a corner its way bends over about this
 * long, on the inside. */
export const CORNER = 0.1;
/** Tiles off the sim's place past which a person is put back on it at once:
 * out of a building, or back in view. */
const SNAP = 1.5;

/** Seconds a turn takes to come most of the way round: a critically damped
 * spring, so that it starts and stops without a kick. */
export const TURN = 0.16;
/** Radians a second, the fastest anyone turns, and radians a second each
 * second, the quickest a turn gathers or loses pace: an aim that jumps (from
 * the way it walks to the man it fights) is still turned to with a start. */
export const MOST_TURN = 9;
export const MOST_TURN_GAIN = 40;

/** Where somebody is drawn, in tiles. */
export interface Follow {
  x: number;
  z: number;
}

/**
 * Moves the drawn place `dt` seconds on after the sim's place (`sx`, `sz`).
 * Where the sim's way bends at a point, the drawn one bends in a curve, and
 * a nudge is drawn as a slide.
 */
export function follow(f: Follow, sx: number, sz: number, dt: number): void {
  if (Math.hypot(sx - f.x, sz - f.z) > SNAP) {
    f.x = sx;
    f.z = sz;
    return;
  }
  if (dt <= 0) return;
  const close = 1 - Math.exp(-dt / CORNER);
  f.x += (sx - f.x) * close;
  f.z += (sz - f.z) * close;
}

export interface Turning {
  /** Radians about y, as three.js turns. */
  heading: number;
  /** Radians a second it is turning at. */
  turning: number;
}

/** The angle from `from` to `to`, the short way round. */
export function angleBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * Turns `dt` seconds on towards `aim`, the short way round, or with no aim
 * comes to rest. A turn begins slowly, is quickest half way, and settles
 * without going past a still aim (the smooth damp of Game Programming Gems
 * 4, 1.10), which holds whatever the frame's length.
 */
export function turnToward(t: Turning, aim: number | null, dt: number): void {
  if (dt <= 0) return;
  const omega = 2 / TURN;
  if (aim === null) {
    // Nothing to face: a turn under way runs down.
    t.heading = angleBetween(0, t.heading + t.turning * dt);
    t.turning *= Math.exp(-omega * dt);
    return;
  }
  const target = t.heading + angleBetween(t.heading, aim);
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  // No faster than the fastest turn.
  const most = MOST_TURN * TURN;
  const change = Math.max(-most, Math.min(most, t.heading - target));
  const goal = t.heading - change;
  const swing = (t.turning + omega * change) * dt;
  const turning = (t.turning - omega * swing) * decay;
  const gain = MOST_TURN_GAIN * dt;
  if (Math.abs(turning - t.turning) <= gain) {
    t.turning = turning;
    t.heading = goal + (change + swing) * decay;
  } else {
    t.turning += Math.sign(turning - t.turning) * gain;
    t.heading += t.turning * dt;
  }
  // Kept within one turn, which changes nothing drawn.
  t.heading = angleBetween(0, t.heading);
}
