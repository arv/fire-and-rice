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

/** Tiles to the side of its horse that a leader walks: 1.1 m, as beside a
 * horse that is a good (LED_ASIDE in art/peopleLayer.ts). */
export const LEADS_ASIDE = 0.275;
/** Tiles from a horse's middle to its nose, and to its tail: 1.2 m. */
export const HORSE_LONG = 0.3;
/** A step on the ground, in tiles. */
export interface Step {
  x: number;
  z: number;
}

/** A horse as whoever leads it sees it: where it is drawn, from his own
 * place, and the way it faces. */
export interface Led extends Step {
  heading: number;
}

/**
 * Where whoever has a horse on the rope is drawn, from his own place (where
 * the sim has him, on the trail): `LEADS_ASIDE` from it, at the horse's
 * shoulder with the horse on his left. The sim has him on the horse's spine,
 * the rope's length ahead of its middle, and walks him through the horse to
 * turn it back; drawn, he keeps that far from his own place whichever way
 * that goes, and so clear of the horse. Where the horse is drawn turned
 * off the sim's way (`body`, the way it faces, against the way it goes),
 * that place may be in it: then he stands out at its side (`clearOf`), and
 * not pressed against it, shuffling.
 *
 * `from` is where he is drawn now (null if he has not been), and `most` how
 * far he may step. He comes to the shoulder round his own place, and round
 * the horse's head, never over its quarters: from its left the long way.
 */
export function atShoulder(
  from: Step | null,
  horse: Led,
  most: number,
  body = horse.heading,
): Step {
  // He looks along (sin, cos) of a heading, and his right is a quarter
  // turn back from it.
  let want = horse.heading - Math.PI / 2;
  let reach = LEADS_ASIDE;
  const spot = {x: Math.sin(want) * reach, z: Math.cos(want) * reach};
  const clear = clearOf(null, {
    x: horse.x - spot.x,
    z: horse.z - spot.z,
    heading: body,
  });
  if (clear.x !== 0 || clear.z !== 0) {
    want = Math.atan2(spot.x + clear.x, spot.z + clear.z);
    reach = Math.hypot(spot.x + clear.x, spot.z + clear.z);
  }
  let out = reach;
  let at = want;
  if (from) {
    const far = Math.hypot(from.x, from.z);
    out = far + Math.max(-most, Math.min(most, reach - far));
    // On his own place he has no side yet: he steps away from the horse.
    const now =
      far > 1e-6
        ? Math.atan2(from.x, from.z)
        : Math.hypot(horse.x, horse.z) > 1e-6
          ? Math.atan2(-horse.x, -horse.z)
          : want;
    // Round from the shoulder: the head is a quarter turn on, the tail a
    // quarter turn back, and past the tail is the long way round.
    let round = angleBetween(want, now);
    if (round < -Math.PI / 2) round += 2 * Math.PI;
    const swing = Math.max(0, most - Math.abs(out - far)) / reach;
    at = want + round - Math.max(-swing, Math.min(swing, round));
  }
  return {x: Math.sin(at) * out, z: Math.cos(at) * out};
}

/**
 * Where somebody is drawn by a horse, from his own place: there, unless
 * that is in the horse; then out to its side, the side he is on (its right,
 * on its spine), as far along it as he was. The horse is as wide as
 * `LEADS_ASIDE` at its middle, for him to be clear of it, and narrows to
 * its nose and its tail, `HORSE_LONG` each way. So one sent to lead it, whom
 * the sim walks on to its very place, comes up beside it; one whom the sim
 * stands in it stands at its side; and its leader, whom the sim walks
 * through it to turn it back, keeps to the side he is on. `from` is where
 * he is drawn now.
 */
export function clearOf(from: Step | null, horse: Led): Step {
  const sin = Math.sin(horse.heading);
  const cos = Math.cos(horse.heading);
  // His own place as the horse has it: to its right, and ahead.
  const right = horse.x * cos - horse.z * sin;
  const ahead = -(horse.x * sin + horse.z * cos);
  const wide =
    LEADS_ASIDE * Math.sqrt(Math.max(0, 1 - (ahead / HORSE_LONG) ** 2));
  if (Math.abs(right) >= wide) return {x: 0, z: 0};
  // The side he is drawn on, which he keeps as the sim walks him across.
  const drawn = from
    ? (from.z - horse.z) * sin - (from.x - horse.x) * cos
    : right;
  const side = (Math.abs(drawn) > 1e-6 ? drawn : right) < 0 ? -1 : 1;
  const out = side * wide - right;
  return {x: -cos * out, z: sin * out};
}

/** Somebody walking, as those it meets see it: where it was last drawn and
 * the way it is going, in tiles and tiles a second. */
export interface Passer {
  id: number;
  drawnX: number;
  drawnZ: number;
  goX: number;
  goZ: number;
}

/** Tiles to the side that somebody steps to let another by: with the same
 * from the other, a body's width between them. */
export const ASIDE = 0.14;
/** Tiles off at which one coming the other way is first made room for, and
 * at which the room is all made. */
const MEETS = 1.4;
const MEETS_CLOSE = 0.7;
/** Tiles within which two going the same way are in each other's way. */
const ABREAST = 0.4;

/**
 * How far to its left somebody walking steps, in tiles (to its right if
 * negative), for those near it. The sim walks everyone down the middle of
 * the tiles and lets those who are not soldiers through each other, so two
 * carriers who meet on a trail would be drawn passing through one another,
 * and one overtaking another as one body with two heads. Drawn, each keeps
 * left for one coming the other way, as on Japan's roads, and of two abreast
 * the one with the lower id.
 */
export function stepAside(
  self: Passer,
  near: Iterable<Passer>,
  /** One it walks with, whom it does not make way for. */
  partner?: number,
): number {
  const pace = Math.hypot(self.goX, self.goZ);
  if (pace === 0) return 0;
  const wayX = self.goX / pace;
  const wayZ = self.goZ / pace;
  let side = 0;
  for (const other of near) {
    if (other === self || other.id === partner) continue;
    const dx = other.drawnX - self.drawnX;
    const dz = other.drawnZ - self.drawnZ;
    const apart = Math.hypot(dx, dz);
    if (apart >= MEETS) continue;
    const otherPace = Math.hypot(other.goX, other.goZ);
    if (otherPace === 0) continue;
    const alike = (wayX * other.goX + wayZ * other.goZ) / otherPace;
    if (alike < -0.3) {
      // Coming the other way, and not yet well behind.
      if (dx * wayX + dz * wayZ < -0.3) continue;
      const t = Math.min(1, (MEETS - apart) / (MEETS - MEETS_CLOSE));
      side = Math.max(side, t * t * (3 - 2 * t));
    } else if (alike > 0.3 && apart < ABREAST) {
      const room = 1 - apart / ABREAST;
      side += self.id < other.id ? room : -room;
    }
  }
  return Math.max(-1, Math.min(1, side)) * ASIDE;
}
