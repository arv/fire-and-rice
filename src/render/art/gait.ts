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
}

const walk: Gait = {
  cycle: 1.2,
  duty: 0.58,
  ahead: 0.45,
  lift: 0.07,
  tuck: 0.45,
  bob: 0.025,
  strike: 16,
  push: 30,
  lean: 4,
  arms: 22,
  elbow: 16,
  twist: 7,
};

const run: Gait = {
  cycle: 2.4,
  duty: 0.27,
  ahead: 0.33,
  lift: 0.17,
  tuck: 0.4,
  bob: -0.02,
  strike: 6,
  push: 40,
  lean: 9,
  arms: 26,
  elbow: 55,
  twist: 9,
};

/** The gaits, by the clip that plays each. A load shortens the stride and
 * bends the back to it; a charge is a dash. */
export const GAITS = {
  walk,
  run,
  haul: {...walk, cycle: 1.1, duty: 0.6, lean: 11, lift: 0.06, arms: 14},
  haulRun: {...run, cycle: 2.1, duty: 0.3, lean: 14, lift: 0.13, arms: 16},
  // Played at a run under orders to attack as well as at the charge's dash,
  // at twice the pace: between the two.
  charge: {...run, cycle: 3, duty: 0.22, lift: 0.22, bob: -0.03, lean: 6},
} satisfies Record<string, Gait>;

export type GaitName = keyof typeof GAITS;

/** Tiles covered in one cycle of a clip, if it is one that goes anywhere. */
export function cycleTiles(clip: string): number | undefined {
  const gait = (GAITS as Record<string, Gait | undefined>)[clip];
  return gait && gait.cycle / METRES_PER_TILE;
}

/** Tiles a second over which somebody on foot runs, and under which it
 * walks again: apart, so that it does not change at every wobble in pace. */
export const RUN_FROM = 0.7;
export const WALK_UNDER = 0.6;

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
  let base = Infinity;
  for (let i = 0; i < 64; i++) {
    const t = i / 64;
    for (const s of sides) {
      const foot = footAt(gait, s.shape, t + s.offset);
      const dx = s.x - s.thigh.x;
      const dz = foot.z - s.thigh.z;
      const up = Math.sqrt(Math.max(0, s.reach ** 2 - dx * dx - dz * dz));
      base = Math.min(base, foot.y + up - s.thigh.y - bobAt(t));
    }
  }
  // Never up on straight legs, nor higher than standing.
  base = Math.min(base - 0.008, hips.y - Math.abs(gait.bob) - 0.01);
  const turned = new THREE.Quaternion();
  const across = vec(1, 0, 0);
  const swing = {l: mover.swing.l, r: mover.swing.r};
  return t => {
    const a = t * TAU;
    // The hips turn with the leg that leads, the shoulders against them.
    const yaw = -gait.twist * Math.cos(a);
    rig.turn('pelvis', 'y', yaw);
    rig.shift(0, base + bobAt(t) - hips.y, 0);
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
    rig.turn('spine_01', 'x', gait.lean);
    const shoulders = gait.twist * 1.4 * Math.cos(a);
    rig.turn('spine_02', 'y', shoulders);
    rig.turn('neck_01', 'x', -gait.lean * 0.7);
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
        -(gait.elbow + 8 * (1 - sign * Math.cos(a))) * much,
      );
    }
  };
}
