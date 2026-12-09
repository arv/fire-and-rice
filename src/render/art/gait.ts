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
  /** Metres the hips sink over a foot as it takes the weight, below as high
   * as the legs reach: little in a walk, whose leg stays near straight so
   * that the body vaults over it; more in a run, which lands on a bent knee
   * and is thrown up off it. */
  sink: number;
  /** Degrees the toes are up as the heel comes down, and the heel up as the
   * toes push off. */
  strike: number;
  push: number;
  /** Degrees leant forward, the arms swing each way and the elbows are bent,
   * the hips turn with the leg that leads and the shoulders against them. A
   * load on the back keeps the shoulders still. */
  lean: number;
  arms: number;
  elbow: number;
  /** Degrees the arms swing further back than forward: a runner's bent arm
   * would punch, while a walker's nearly straight one swings about as far
   * each way. */
  back: number;
  twist: number;
  shoulders: number;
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
  sink: 0.003,
  strike: 18,
  push: 34,
  lean: 5,
  arms: 16,
  elbow: 16,
  back: 4,
  twist: 11,
  shoulders: 14,
  sway: 0.032,
  roll: 5,
  give: 2.5,
};

/** A jog: the shortest stride a run is drawn with. Every run has the same
 * duty as its longer stride, which it is blended with (see `STRIDES`). */
const run: Gait = {
  cycle: 1.7,
  duty: 0.25,
  ahead: 0.36,
  lift: 0.26,
  tuck: 0.4,
  sink: 0.05,
  strike: 8,
  push: 42,
  lean: 11,
  arms: 30,
  elbow: 80,
  back: 25,
  twist: 10,
  shoulders: 12,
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
    cycle: 1.0,
    sink: 0.006,
    duty: 0.62,
    lean: 14,
    lift: 0.06,
    arms: 16,
    back: 8,
    twist: 6,
    shoulders: 3,
    sway: 0.045,
    roll: 6,
    give: 4,
  },
  haulRun: {
    ...run,
    cycle: 1.6,
    duty: 0.29,
    lean: 17,
    lift: 0.17,
    sink: 0.055,
    arms: 12,
    elbow: 45,
    back: 13,
    twist: 6,
    shoulders: 3,
    sway: 0.036,
    roll: 6,
    give: 6,
  },
  charge: {...run, lean: 14, shoulders: 6},
  // A load held in the arm before the belly, a few steps to a pile: the
  // haul's short steps, upright under it, the arms and shoulders still.
  cradle: {
    ...walk,
    cycle: 1.0,
    duty: 0.62,
    sink: 0.006,
    lean: 3,
    lift: 0.05,
    arms: 0,
    shoulders: 3,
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
  walk: {...walk, cycle: 1.4, ahead: 0.48, lift: 0.1, sink: 0.004, arms: 20},
  run: {
    ...run,
    cycle: 4,
    ahead: 0.42,
    lift: 0.34,
    tuck: 0.38,
    sink: 0.055,
    strike: 10,
    push: 46,
    lean: 14,
    arms: 38,
    elbow: 88,
    back: 29,
    twist: 12,
    shoulders: 14,
    give: 7,
  },
  haul: {...GAITS.haul, cycle: 1.25, lift: 0.08, sink: 0.008},
  cradle: {...GAITS.cradle, cycle: 1.25, lift: 0.07},
  haulRun: {
    ...GAITS.haulRun,
    cycle: 3.4,
    ahead: 0.42,
    lift: 0.27,
    sink: 0.06,
    push: 46,
  },
  charge: {
    ...run,
    cycle: 4,
    ahead: 0.4,
    lift: 0.42,
    tuck: 0.36,
    sink: 0.065,
    strike: 10,
    push: 48,
    lean: 18,
    twist: 12,
    shoulders: 6,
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

/** Steps a second people take in a gait at `v` metres a second. */
export function stepsAt(name: GaitName, v: number): number {
  const [a, b] = CADENCE[name];
  return a + b * v;
}

/** How far from its short stride to its long one a gait is drawn at a pace
 * of `speed` tiles a second, 0..1: the stride its cadence asks for, within
 * the two that are baked. */
export function longShare(name: GaitName, speed: number): number {
  const v = speed * METRES_PER_TILE;
  const cycle = (2 * v) / stepsAt(name, v);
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
 * Walked briskly up to 2.6 m a second, run down to 2.2: people change a
 * little over 2, but those who keep a walking pace on a trail would else
 * break into a run at every bend. */
export const RUN_FROM = 0.66;
export const WALK_UNDER = 0.56;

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

/** Radians of a cycle the arms swing behind the legs, and the forearms
 * behind that. */
const ARM_LAG = 0.04 * TAU;
const FOREARM_LAG = 0.1 * TAU;

/** Moments a cycle at which the hips' height is worked out. */
const HIP_SAMPLES = 128;

interface Leg {
  shape: FootShape;
  thigh: THREE.Vector3;
  reach: number;
  offset: number;
  x: number;
}

/**
 * How high the hips are, `t` cycles into a gait, for legs that are to reach
 * their feet: as high as the legs reach at that moment, less what a foot
 * that is down sinks them as it takes the weight. So a walker vaults over a
 * leg that is near straight and is lowest as the weight goes from one foot to
 * the other, and a runner lands on a bent knee, sinks and is thrown up again.
 * Rounded off at the sharp low points, never higher than the legs reach,
 * nor higher than standing.
 */
function hipsHeights(
  gait: Gait,
  legs: readonly Leg[],
  overAt: (t: number) => number,
  standing: number,
): (t: number) => number {
  const n = HIP_SAMPLES;
  const want = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    let most = standing - 0.005;
    for (const leg of legs) {
      const u = t + leg.offset;
      const foot = footAt(gait, leg.shape, u);
      const dx = leg.x - leg.thigh.x - gait.sway * overAt(t);
      const dz = foot.z - leg.thigh.z;
      const up = Math.sqrt(Math.max(0, leg.reach ** 2 - dx * dx - dz * dz));
      // The hips tip down on the side of the foot in the air, and so up on
      // the side of the foot that is down.
      const tipped =
        leg.thigh.x * Math.sin(THREE.MathUtils.degToRad(gait.roll * overAt(t)));
      let high = foot.y + up - leg.thigh.y - Math.abs(tipped) - 0.002;
      if (foot.down) {
        const s = (u - Math.floor(u)) / gait.duty;
        high -= gait.sink * Math.sin(Math.PI * s);
      }
      most = Math.min(most, high);
    }
    want[i] = most;
  }
  // A walk rises and falls as one smooth wave, twice a cycle: lowest as the
  // weight goes from foot to foot, highest over the foot that is down. A
  // curve clipped to what the legs reach instead sits low through the change
  // and then snaps up onto the straight leg, which looks like a pogo stick.
  if (gait.duty > 0.5) return smoothest(want);
  // Rounded: the lowest within a window, then the mean of that over no
  // wider a one, which is nowhere higher than was wanted.
  const r = Math.max(1, Math.round(n * HIP_EASE));
  const low = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = Infinity;
    for (let k = -r; k <= r; k++) m = Math.min(m, want[(i + k + n) % n]!);
    low[i] = m;
  }
  const heights = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -r; k <= r; k++) {
      const w = r + 1 - Math.abs(k);
      sum += w * low[(i + k + n) % n]!;
      weight += w;
    }
    heights[i] = sum / weight;
  }
  return sampled(heights);
}

/** Heights through a cycle, from `n` samples. */
function sampled(heights: Float64Array): (t: number) => number {
  const n = heights.length;
  return t => {
    const at = (t - Math.floor(t)) * n;
    const i = Math.floor(at);
    const a = heights[i % n]!;
    return a + (heights[(i + 1) % n]! - a) * (at - i);
  };
}

/** Most metres a walk's hips rise and fall, and the steps tried up to it. */
const BOB_MOST = 0.08;
const BOB_STEPS = 80;
/** Moments a cycle tried for the lowest point of the wave. */
const BOB_PHASES = 32;

/**
 * The wave `top - bob·(1 + cos 2·τ(t - low)) / 2`, twice a cycle, that is
 * nowhere above `want` and stands as high as it can on the whole: the
 * smallest rise and fall the legs allow, at the moment that suits them.
 */
function smoothest(want: Float64Array): (t: number) => number {
  const n = want.length;
  let best = {mean: -Infinity, top: 0, bob: 0, low: 0};
  for (let p = 0; p < BOB_PHASES; p++) {
    const low = p / BOB_PHASES / 2;
    for (let b = 0; b <= BOB_STEPS; b++) {
      const bob = (BOB_MOST * b) / BOB_STEPS;
      let top = Infinity;
      for (let i = 0; i < n; i++) {
        const w = (1 + Math.cos(2 * TAU * (i / n - low))) / 2;
        top = Math.min(top, want[i]! + bob * w);
      }
      const mean = top - bob / 2;
      if (mean > best.mean) best = {mean, top, bob, low};
    }
  }
  const heights = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = (1 + Math.cos(2 * TAU * (i / n - best.low))) / 2;
    heights[i] = best.top - best.bob * w;
  }
  return sampled(heights);
}

/** The share of a cycle over which the hips' rise and fall is rounded. */
const HIP_EASE = 0.04;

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
  /** 1 as the weight is all on the left foot, -1 on the right. */
  const overAt = (t: number): number => Math.cos(TAU * (t - gait.duty / 2));
  const hipsAt = hipsHeights(gait, sides, overAt, hips.y);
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
    rig.shift(gait.sway * over, hipsAt(t) - hips.y, 0);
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
    const shoulders = gait.shoulders * Math.cos(a);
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
      // The arm hangs from the shoulder and swings a moment after the legs,
      // and the forearm a moment after that.
      rig.turn(
        `upperarm_${side}`,
        'x',
        (sign * gait.arms * Math.cos(a - ARM_LAG) + gait.back) * much,
      );
      // Out from the sides as the elbows bend, so that the hands pass the
      // chest, not meet before it.
      rig.turn(`upperarm_${side}`, 'z', sign * gait.elbow * 0.06 * much);
      rig.turn(
        `lowerarm_${side}`,
        'x',
        -(
          gait.elbow +
          0.3 * gait.arms * (1 - sign * Math.cos(a - FOREARM_LAG))
        ) * much,
      );
    }
  };
}
