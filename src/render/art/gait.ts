/**
 * Walking and running on feet that stay where they are put.
 *
 * A foot on the ground is still in the world, so in the walker's own space it
 * goes back at the pace the walker goes forward: one `cycle` of ground in one
 * cycle of the clip. Played at `cycle` metres a cycle (peopleLayer.ts), a foot
 * that is down does not slide. Each foot is placed and the leg bent to it
 * (rig.reach), rather than the joints swung and the foot left where they
 * happen to put it; the hips are kept as high as the legs reach.
 *
 * A foot comes down on its heel, rolls flat, and goes up on its toes. Then it
 * is lifted and carried forward to come down again a cycle on.
 *
 * Every gait has the left heel come down at the start of its cycle, so that
 * one can go over to another at the same moment and the feet stay in step.
 *
 * People are drawn their true size, and the sim's walking pace is a runner's
 * (WALK_SPEED, over 5 m a second): a walk cannot cover that ground at any
 * sane cadence, so those on the move run, and walk only where the going is
 * slowest, on a mountainside, and as they come to a stop.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import type {Mover} from './clips.ts';
import {ramp, vec} from './poseHelpers.ts';
import type {Rig} from './rig.ts';

export interface Gait {
  /** Metres covered in one cycle: two steps. */
  cycle: number;
  /** The share of a cycle each foot is down: over half is a walk, with both
   * feet down at times; under half is a run, with both up. */
  duty: number;
  /** Of a foot's travel on the ground, the share that is ahead of the hips
   * when it comes down. */
  ahead: number;
  /** Metres the foot is lifted, at most, as it is carried forward, and how
   * early in that it is highest (0.5 half way; less, sooner). */
  lift: number;
  tuck: number;
  /** Metres the hips rise and fall: more than 0 highest over a foot, as a
   * walker vaults over it; less, lowest there, as a runner takes the weight.
   * They are never higher than the legs reach. */
  bob: number;
  /** Degrees the toes are up as the heel comes down, and the heel up as the
   * toes push off. */
  strike: number;
  push: number;
  /** Degrees leant forward, the arms swing each way and the elbows are bent,
   * and the hips turn with the leg that leads. */
  lean: number;
  arms: number;
  elbow: number;
  twist: number;
  /** Metres the hips go over the foot that is down, degrees they drop on the
   * other side, and degrees the back gives as each step takes the weight: what
   * makes a body look heavy. */
  sway: number;
  roll: number;
  give: number;
}

const walk: Gait = {
  cycle: 1.2,
  duty: 0.6,
  ahead: 0.45,
  lift: 0.07,
  tuck: 0.45,
  bob: 0.036,
  strike: 18,
  push: 34,
  lean: 5,
  arms: 30,
  elbow: 18,
  twist: 11,
  sway: 0.032,
  roll: 5,
  give: 2.5,
};

/** A jog: the shortest stride a run is drawn with. Every run has the same
 * duty as its longer stride, which it is blended with (see `STRIDES`). */
const run: Gait = {
  cycle: 2.6,
  duty: 0.22,
  ahead: 0.36,
  lift: 0.26,
  tuck: 0.4,
  bob: -0.065,
  strike: 8,
  push: 42,
  lean: 11,
  arms: 40,
  elbow: 74,
  twist: 14,
  sway: 0.026,
  roll: 5,
  give: 5,
};

/** The gaits, by the clip that plays each, at their shortest stride. A load
 * shortens the stride, keeps a foot down longer and bends the back to it;
 * the spearman's charge is a run with the spear levelled. */
export const GAITS = {
  walk,
  run,
  haul: {
    ...walk,
    cycle: 1.1,
    duty: 0.62,
    lean: 14,
    lift: 0.06,
    arms: 16,
    sway: 0.045,
    roll: 6,
    give: 4,
  },
  haulRun: {
    ...run,
    cycle: 2.3,
    duty: 0.27,
    lean: 17,
    lift: 0.17,
    bob: -0.055,
    arms: 20,
    elbow: 60,
    sway: 0.036,
    roll: 6,
    give: 6,
  },
  charge: {...run, lean: 14},
  // A load held in the arm before the belly, a few steps to a pile: the
  // haul's short steps, upright under it, the arms still.
  cradle: {
    ...walk,
    cycle: 1.0,
    duty: 0.62,
    lean: 3,
    lift: 0.05,
    arms: 0,
    sway: 0.04,
    roll: 5,
    give: 4,
  },
} satisfies Record<string, Gait>;

export type GaitName = keyof typeof GAITS;

/**
 * The same gaits at their longest stride: knees driven high, the heel
 * kicked up behind, a long time in the air and the arms pumping. Each has
 * its short one's duty, so that a foot is down over the same share of both
 * and a blend of the two (peopleLayer.ts) keeps it where it is put.
 */
export const LONG_GAITS: Record<GaitName, Gait> = {
  walk: {...walk, cycle: 1.75, ahead: 0.48, lift: 0.1, bob: 0.042, arms: 38},
  run: {
    ...run,
    cycle: 4,
    ahead: 0.4,
    lift: 0.46,
    tuck: 0.36,
    bob: -0.085,
    strike: 10,
    push: 48,
    lean: 15,
    arms: 52,
    elbow: 84,
    twist: 17,
    give: 7,
  },
  haul: {...GAITS.haul, cycle: 1.55, lift: 0.08},
  cradle: {...GAITS.cradle, cycle: 1.35, lift: 0.07},
  haulRun: {
    ...GAITS.haulRun,
    cycle: 3.4,
    ahead: 0.4,
    lift: 0.27,
    bob: -0.07,
    push: 46,
  },
  charge: {
    ...run,
    cycle: 4,
    ahead: 0.4,
    lift: 0.42,
    tuck: 0.36,
    bob: -0.085,
    strike: 10,
    push: 48,
    lean: 18,
    twist: 12,
    give: 7,
  },
};

/** The name a gait's long stride is baked under. */
export const longName = (name: string): string => `${name}+`;

/**
 * Steps a second at a pace of `v` metres a second, as `a + b·v`: people
 * lengthen their stride as they go faster, and quicken it a little. A
 * runner at the sim's 5.4 m/s takes about 3 steps a second, 1.8 m each.
 */
const CADENCE: Record<GaitName, readonly [number, number]> = {
  walk: [1.35, 0.55],
  haul: [1.45, 0.55],
  cradle: [1.5, 0.55],
  run: [2.45, 0.115],
  charge: [2.45, 0.115],
  haulRun: [2.6, 0.12],
};

/** How far from its short stride to its long one a gait is drawn at a pace
 * of `speed` tiles a second, 0..1: the stride its cadence asks for, within
 * the two that are baked. */
export function longShare(name: GaitName, speed: number): number {
  const v = speed * METRES_PER_TILE;
  const [a, b] = CADENCE[name];
  const cycle = (2 * v) / (a + b * v);
  const short = GAITS[name].cycle;
  const long = LONG_GAITS[name].cycle;
  return Math.min(1, Math.max(0, (cycle - short) / (long - short)));
}

/** Tiles covered in one cycle of a clip, if it is one that goes anywhere,
 * `long` of the way from its short stride to its long one. */
export function cycleTiles(clip: string, long = 0): number | undefined {
  const gait = (GAITS as Record<string, Gait | undefined>)[clip];
  if (!gait) return undefined;
  const far = LONG_GAITS[clip as GaitName].cycle;
  return (gait.cycle + (far - gait.cycle) * long) / METRES_PER_TILE;
}

/** Tiles a second over which somebody on foot runs, and under which it
 * walks again: apart, so that it does not change at every wobble in pace.
 * About where people do change, a little over 2 m a second. */
export const RUN_FROM = 0.58;
export const WALK_UNDER = 0.48;

/** Where a foot is, a share `u` of the way through its own cycle (0 as its
 * heel comes down), in the walker's space: forward, up, and its pitch in
 * degrees (toes up more than 0). `ankle` is where the ankle is standing, and
 * `heel` and `ball` where those are from it. */
export interface Foot {
  z: number;
  y: number;
  pitch: number;
  down: boolean;
}

interface FootShape {
  ankle: THREE.Vector3;
  heel: THREE.Vector3;
  ball: THREE.Vector3;
}

/** `v` (y, z) turned by `degrees`, toes up more than 0. */
function pitched(y: number, z: number, degrees: number): [number, number] {
  const a = THREE.MathUtils.degToRad(degrees);
  return [y * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - y * Math.sin(a)];
}

/** The ankle of a foot down with its flat-footed ankle at `flat`, rocked on
 * its heel (pitch over 0) or its toes (under 0). */
function rocked(
  shape: FootShape,
  flat: number,
  pitch: number,
): [number, number] {
  const pivot = pitch >= 0 ? shape.heel : shape.ball;
  const [y, z] = pitched(-pivot.y, -pivot.z, pitch);
  return [y, flat + pivot.z + z];
}

/** Cubic from `a` to `b` leaving at slope `sa` and arriving at slope `sb`. */
function hermite(
  a: number,
  b: number,
  sa: number,
  sb: number,
  s: number,
): number {
  const s2 = s * s;
  const s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * a +
    (s3 - 2 * s2 + s) * sa +
    (-2 * s3 + 3 * s2) * b +
    (s3 - s2) * sb
  );
}

export function footAt(gait: Gait, shape: FootShape, u: number): Foot {
  const {cycle, duty, ahead, strike, push} = gait;
  u -= Math.floor(u);
  const travel = cycle * duty;
  const front = shape.ankle.z + ahead * travel;
  const flatAt = (w: number): number => front - cycle * w;
  /** Toes up as it lands, flat, then up on the toes. */
  const pitchDown = (s: number): number =>
    strike * (1 - ramp(s, 0, 0.22)) - push * ramp(s, 0.6, 1);
  if (u < duty) {
    const pitch = pitchDown(u / duty);
    const [y, z] = rocked(shape, flatAt(u), pitch);
    return {z, y, pitch, down: true};
  }
  // Carried forward, from where it left the ground to where it comes down,
  // still in the world as it goes and as it lands.
  const s = (u - duty) / (1 - duty);
  const [fromY, fromZ] = rocked(shape, flatAt(duty), -push);
  const [toY, toZ] = rocked(shape, flatAt(0), strike);
  const slope = -cycle * (1 - duty) * 0.5;
  const z = hermite(fromZ, toZ, slope, slope, s);
  const high = Math.sin(Math.PI * s ** (Math.log(0.5) / Math.log(gait.tuck)));
  const y = fromY + (toY - fromY) * ramp(s, 0, 1) + gait.lift * high;
  const pitch = -push + (strike + push) * ramp(s, 0.15, 0.95);
  return {z, y, pitch, down: false};
}

const TAU = Math.PI * 2;

/** The pose `t` cycles into a gait, made for one rig, from its own pose:
 * after `rig.reset()` and anything held as it goes. */
export function striding(
  rig: Rig,
  gait: Gait,
  mover: Mover,
): (t: number) => void {
  rig.reset();
  const hips = rig.where('pelvis');
  const sides = (['l', 'r'] as const).map(side => {
    const ankle = rig.where(`foot_${side}`);
    const ball = rig.where(`ball_${side}`);
    const thigh = rig.where(`thigh_${side}`);
    const reach =
      (thigh.distanceTo(rig.where(`calf_${side}`)) +
        rig.where(`calf_${side}`).distanceTo(ankle)) *
      0.995;
    // The heel is on the ground under the ankle, a little behind it; the ball
    // on the ground where the toes bend.
    const shape: FootShape = {
      ankle,
      heel: vec(0, -ankle.y, -0.045),
      ball: vec(0, -ankle.y, ball.z - ankle.z),
    };
    return {
      side,
      shape,
      thigh: thigh.sub(hips),
      reach,
      flat: rig.quaternion(`foot_${side}`),
      // The left foot comes down at the start, the right half a cycle on.
      offset: side === 'l' ? 0 : 0.5,
      x: ankle.x * 0.85,
    };
  });
  // How high the hips may be at each moment for both feet to be reached,
  // and the bob under that.
  const bobAt = (t: number): number =>
    gait.bob * Math.cos(2 * TAU * (t - gait.duty / 2));
  /** 1 as the weight is all on the left foot, -1 on the right. */
  const overAt = (t: number): number => Math.cos(TAU * (t - gait.duty / 2));
  let base = Infinity;
  for (let i = 0; i < 64; i++) {
    const t = i / 64;
    for (const s of sides) {
      const foot = footAt(gait, s.shape, t + s.offset);
      const dx = s.x - s.thigh.x - gait.sway * overAt(t);
      const dz = foot.z - s.thigh.z;
      const up = Math.sqrt(Math.max(0, s.reach ** 2 - dx * dx - dz * dz));
      base = Math.min(base, foot.y + up - s.thigh.y - bobAt(t));
    }
  }
  // Never up on straight legs, even on the side that drops, nor higher than
  // standing.
  const dropped = 0.1 * Math.sin(THREE.MathUtils.degToRad(gait.roll));
  base = Math.min(base - 0.004 - dropped, hips.y - Math.abs(gait.bob) - 0.01);
  const turned = new THREE.Quaternion();
  const across = vec(1, 0, 0);
  const swing = {l: mover.swing.l, r: mover.swing.r};
  return t => {
    const a = t * TAU;
    // The hips turn with the leg that leads, the shoulders against them.
    const yaw = -gait.twist * Math.cos(a);
    const over = overAt(t);
    rig.turn('pelvis', 'y', yaw);
    // The side whose foot is in the air hangs lower.
    rig.turn('pelvis', 'z', gait.roll * over);
    rig.shift(gait.sway * over, base + bobAt(t) - hips.y, 0);
    for (const s of sides) {
      const foot = footAt(gait, s.shape, t + s.offset);
      rig.reach(
        `thigh_${s.side}`,
        `calf_${s.side}`,
        `foot_${s.side}`,
        vec(s.x, foot.y, foot.z),
        // The knee looks ahead, and a little out.
        vec(s.side === 'l' ? 0.12 : -0.12, 0, 1),
      );
      turned.setFromAxisAngle(across, -THREE.MathUtils.degToRad(foot.pitch));
      rig.face(`foot_${s.side}`, turned.clone().multiply(s.flat));
    }
    // The back gives a moment after the weight comes on, and the head after
    // that.
    const bent = gait.give * Math.cos(2 * TAU * (t - gait.duty / 2 - 0.05));
    const nod = gait.give * Math.cos(2 * TAU * (t - gait.duty / 2 - 0.12));
    rig.turn('spine_01', 'x', gait.lean + bent);
    // The shoulders stay level, or tip a little against the hips.
    rig.turn('spine_01', 'z', -gait.roll * 1.5 * over);
    const shoulders = gait.twist * 1.8 * Math.cos(a);
    rig.turn('spine_02', 'y', shoulders);
    rig.turn('neck_01', 'x', -gait.lean * 0.7 - bent + nod * 0.5);
    rig.turn('neck_01', 'z', gait.roll * 0.5 * over);
    // The head looks where it goes.
    rig.turn('neck_01', 'y', -(yaw + shoulders));
    // Each arm goes against the leg on its side: the left back as the left
    // foot comes down.
    for (const [side, sign] of [
      ['l', 1],
      ['r', -1],
    ] as const) {
      const much = swing[side];
      if (much === 0) continue;
      rig.turn(
        `upperarm_${side}`,
        'x',
        (sign * gait.arms * Math.cos(a) + gait.elbow * 0.2) * much,
      );
      rig.turn(
        `lowerarm_${side}`,
        'x',
        -(gait.elbow + 0.3 * gait.arms * (1 - sign * Math.cos(a))) * much,
      );
    }
  };
}
