/**
 * How the horse moves: its walk, trot and gallop, its standing about and its
 * fall, all posed in code over the skeleton of tools/art/lib/horseRig.ts.
 *
 * In a gait each hoof has a path of its own: flat on the ground and going
 * back at the horse's pace while it is down, so that it stays where it was
 * put, and lifted and swung forward while it is up. The leg is then folded to
 * meet it. A fore leg is a straight strut while it bears and folds at the
 * knee when it swings; a hind leg folds at stifle and hock together, as a
 * horse's does. Where a leg cannot reach, the shoulder blade or the hip gives
 * a little, as the real ones slide.
 *
 * What the body, neck, mane and tail do over the stride is written for each
 * gait:
 *
 * - walk: four beats, hind then fore on each side. Quarters and forehand
 *   rise and fall in turn, hips and shoulders swing, the head nods as each
 *   fore hoof takes the weight;
 * - trot: the diagonal pairs together, with a moment in the air between
 *   them, the body bouncing, the neck held arched;
 * - gallop: hind, hind, fore, fore and then a long moment with nothing on
 *   the ground, the whole horse rocking.
 */
import * as THREE from 'three';
import {
  isFront,
  JOINT,
  jointsOf,
  legBoneNames,
  LEGS,
  type Leg,
  type Vec,
} from '../../../tools/art/lib/horseRig.ts';
import type {PosedClip} from '../walker/bakeBones.ts';

export type HorseGaitName = 'Walk' | 'Trot' | 'Gallop';

export interface HorseGait {
  /** Tiles the horse goes in one cycle. */
  stride: number;
  /** When each hoof comes down, in cycles. */
  lands: Record<Leg, number>;
  /** The share of a cycle each hoof is down, fore and hind. */
  duty: {front: number; back: number};
  /** How high a hoof is lifted in the air, in metres. */
  lift: {front: number; back: number};
  /** How far the pastern and hoof fold back under in the air, in radians. */
  fold: {front: number; back: number};
  /** How far the fetlock sinks as the hoof bears, in radians of pastern. */
  sink: number;
  /** How much farther forward a hoof is put than it is taken up, from under
   * its place, in metres. */
  ahead: {front: number; back: number};
}

export const HORSE_GAITS: Record<HorseGaitName, HorseGait> = {
  Walk: {
    stride: 0.42,
    lands: {BackL: 0, FrontL: 0.25, BackR: 0.5, FrontR: 0.75},
    duty: {front: 0.6, back: 0.62},
    lift: {front: 0.13, back: 0.1},
    fold: {front: 1.15, back: 0.8},
    sink: 0.2,
    ahead: {front: 0.0, back: 0.05},
  },
  Trot: {
    stride: 0.76,
    lands: {BackL: 0, FrontR: 0, BackR: 0.5, FrontL: 0.5},
    duty: {front: 0.34, back: 0.34},
    lift: {front: 0.12, back: 0.11},
    fold: {front: 1.2, back: 0.8},
    sink: 0.36,
    ahead: {front: 0.0, back: 0.07},
  },
  Gallop: {
    stride: 1.05,
    lands: {BackL: 0, BackR: 0.11, FrontL: 0.3, FrontR: 0.43},
    duty: {front: 0.2, back: 0.22},
    lift: {front: 0.38, back: 0.32},
    fold: {front: 1.5, back: 1.15},
    sink: 0.34,
    ahead: {front: 0.03, back: 0.04},
  },
};

/** Tiles a cycle of each gait covers. */
export function horseStride(name: HorseGaitName): number {
  return HORSE_GAITS[name].stride;
}

/** Seconds a cycle of each clip lasts when it plays by the clock. */
export const HORSE_SECONDS = {
  Idle: 11,
  Fight: 2.6,
  Death: 1.5,
  Walk: 1.1,
  Trot: 0.65,
  Gallop: 0.55,
} as const;

export type HorseClipName = keyof typeof HORSE_SECONDS;

const METRES = 4;
const TAU = Math.PI * 2;

/* -------------------------------------------------------------- the pose */

/** Turns about the horse's own axes, in radians: `pitch` puts the nose down
 * (and lifts what hangs behind), `yaw` swings the front to the +x side, and
 * `roll` lifts the +x side. */
interface Turn {
  pitch: number;
  yaw: number;
  roll: number;
}

const none = (): Turn => ({pitch: 0, yaw: 0, roll: 0});

/** A leg put somewhere: its hoof in the world. */
interface Step {
  /** Metres forward of where it stands. */
  ahead: number;
  /** Metres from the ground to the lowest point of the sole. */
  clear: number;
  /** The pastern turned from standing: positive sinks the fetlock, negative
   * folds the hoof back under. */
  pastern: number;
  /** The hoof turned from flat: negative tips the toe down. */
  hoof: number;
  /** The upper leg thrown forward, beyond what reaching the hoof asks. */
  reach: number;
  /** 1 while it bears the horse, and a fore leg is straight. */
  bears: number;
}

/** A leg posed by its joints, going with the body: each part turned from
 * standing, in radians, positive swinging its foot forward. */
interface Bent {
  upper: number;
  mid: number;
  cannon: number;
  pastern: number;
}

export interface HorsePose {
  body: Turn & {x: number; y: number; z: number};
  hips: Turn;
  chest: Turn;
  neck: Turn;
  neck2: Turn;
  head: Turn;
  ears: [Turn, Turn];
  forelock: Turn;
  mane: [Turn, Turn];
  tail: [Turn, Turn, Turn];
  legs: Record<Leg, Step | Bent>;
}

const standingStep = (): Step => ({
  ahead: 0,
  clear: 0,
  pastern: 0,
  hoof: 0,
  reach: 0,
  bears: 1,
});

export function standingPose(): HorsePose {
  return {
    body: {...none(), x: 0, y: 0, z: 0},
    hips: none(),
    chest: none(),
    neck: none(),
    neck2: none(),
    head: none(),
    ears: [none(), none()],
    forelock: none(),
    mane: [none(), none()],
    tail: [none(), none(), none()],
    legs: {
      FrontL: standingStep(),
      FrontR: standingStep(),
      BackL: standingStep(),
      BackR: standingStep(),
    },
  };
}

/* ------------------------------------------------------------ solving legs */

/** A point or a line in the plane a leg swings in: forward and up. */
interface P {
  z: number;
  y: number;
}

const flat = ([, y, z]: Vec): P => ({z, y});
const plus = (a: P, b: P): P => ({z: a.z + b.z, y: a.y + b.y});
const minus = (a: P, b: P): P => ({z: a.z - b.z, y: a.y - b.y});
const spun = (a: P, by: number): P => ({
  z: a.z * Math.cos(by) - a.y * Math.sin(by),
  y: a.z * Math.sin(by) + a.y * Math.cos(by),
});
const long = (a: P): number => Math.hypot(a.z, a.y);
const angle = (a: P): number => Math.atan2(a.y, a.z);
const along = (from: P, at: number, far: number): P => ({
  z: from.z + Math.cos(at) * far,
  y: from.y + Math.sin(at) * far,
});
const clamp = THREE.MathUtils.clamp;

/** The heel and toe of the sole, from the top of the hoof. */
const SOLE: readonly P[] = [
  {z: -0.06, y: -0.085},
  {z: 0.115, y: -0.085},
];

/** A leg's joints once solved, and how far each part has turned. */
interface Solved {
  pivot: P;
  mid: P;
  low: P;
  fetlock: P;
  coronet: P;
  turned: Bent;
}

function fromJoints(leg: Leg, pivot: P, turned: Bent): Solved {
  const j = jointsOf(leg);
  const mid = plus(
    pivot,
    spun(minus(flat(j.mid), flat(j.pivot)), turned.upper),
  );
  const low = plus(mid, spun(minus(flat(j.low), flat(j.mid)), turned.mid));
  const fetlock = plus(
    low,
    spun(minus(flat(j.fetlock), flat(j.low)), turned.cannon),
  );
  const coronet = plus(
    fetlock,
    spun(minus(flat(j.coronet), flat(j.fetlock)), turned.pastern),
  );
  return {pivot, mid, low, fetlock, coronet, turned};
}

/** Where the fetlock must be for the hoof to be as `step` has it. */
function wanted(leg: Leg, step: Step): P {
  const j = jointsOf(leg);
  const lowest = Math.min(...SOLE.map(p => spun(p, step.hoof).y));
  const coronet = {z: j.coronet[2] + step.ahead, y: step.clear - lowest};
  return plus(
    coronet,
    spun(minus(flat(j.fetlock), flat(j.coronet)), step.pastern),
  );
}

/** A fore leg: the shoulder swings to point at the hoof, and the knee folds
 * for whatever length is not needed. */
function foreLeg(leg: Leg, from: P, step: Step): Solved {
  const j = jointsOf(leg);
  const pivot0 = flat(j.pivot);
  const mid0 = flat(j.mid);
  const low0 = flat(j.low);
  const foot0 = flat(j.fetlock);
  const foot = wanted(leg, step);
  const swing =
    angle(minus(foot, from)) - angle(minus(foot0, pivot0)) + step.reach;
  let pivot = from;
  let mid = plus(pivot, spun(minus(mid0, pivot0), swing));
  const a = long(minus(low0, mid0));
  const b = long(minus(foot0, low0));
  const straight = a + b - 0.0006;
  const far = long(minus(foot, mid));
  // The shoulder blade slides to let a bearing leg stay straight.
  const give = clamp(
    (far - straight) * (far > straight ? 1 : step.bears),
    -0.14,
    0.18,
  );
  const slide = {
    z: ((foot.z - mid.z) / far) * give,
    y: ((foot.y - mid.y) / far) * give,
  };
  pivot = plus(pivot, slide);
  mid = plus(mid, slide);
  const d = clamp(long(minus(foot, mid)), Math.abs(a - b) + 1e-4, straight);
  const bend = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  const low = along(mid, angle(minus(foot, mid)) + bend, a);
  const fetlock = along(low, angle(minus(foot, low)), b);
  return fromJoints(leg, pivot, {
    upper: angle(minus(mid, pivot)) - angle(minus(mid0, pivot0)),
    mid: angle(minus(low, mid)) - angle(minus(low0, mid0)),
    cannon: angle(minus(fetlock, low)) - angle(minus(foot0, low0)),
    pastern: step.pastern,
  });
}

/** A hind leg folded by `f`: stifle and hock close together. */
const folded = (f: number): Bent => ({
  upper: 0.45 * f,
  mid: -0.55 * f,
  cannon: 0.65 * f,
  pastern: 0,
});

function hindLeg(leg: Leg, from: P, step: Step): Solved {
  const foot = wanted(leg, step);
  const origin = {z: 0, y: 0};
  const span = (f: number): P => fromJoints(leg, origin, folded(f)).fetlock;
  const least = -0.28;
  const most = 1.7;
  const far = long(minus(foot, from));
  const stretched = long(span(least));
  let pivot = from;
  let f = least;
  if (far > stretched) {
    // The hip gives a little.
    const give = Math.min(0.18, far - stretched);
    pivot = along(from, angle(minus(foot, from)), give);
  } else {
    let lo = least;
    let hi = most;
    for (let i = 0; i < 30; i++) {
      const at = (lo + hi) / 2;
      if (long(span(at)) > far) lo = at;
      else hi = at;
    }
    f = (lo + hi) / 2;
  }
  const turn = angle(minus(foot, pivot)) - angle(span(f)) + step.reach;
  const bent = folded(f);
  return fromJoints(leg, pivot, {
    upper: bent.upper + turn,
    mid: bent.mid + turn,
    cannon: bent.cannon + turn,
    pastern: step.pastern,
  });
}

/* ----------------------------------------------------------- the skeleton */

const X = new THREE.Vector3(1, 0, 0);
const euler = new THREE.Euler();
const spin = new THREE.Quaternion();

/** The turn about a joint, carried on from `parent`. */
function about(parent: THREE.Matrix4, joint: Vec, turn: Turn): THREE.Matrix4 {
  euler.set(turn.pitch, turn.yaw, turn.roll, 'YXZ');
  return new THREE.Matrix4()
    .makeTranslation(...joint)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(euler))
    .multiply(
      new THREE.Matrix4().makeTranslation(-joint[0], -joint[1], -joint[2]),
    )
    .premultiply(parent);
}

type Bones = ReadonlyMap<string, THREE.Object3D>;

/** Puts a bone whose binding is `joint` where the horse-wide `matrix` takes
 * it. */
function place(
  bones: Bones,
  name: string,
  joint: Vec,
  matrix: THREE.Matrix4,
): void {
  const bone = bones.get(name)!;
  bone.position.set(...joint).applyMatrix4(matrix);
  bone.quaternion.setFromRotationMatrix(matrix);
}

const isStep = (leg: Step | Bent): leg is Step => 'ahead' in leg;

function poseLeg(
  bones: Bones,
  leg: Leg,
  parent: THREE.Matrix4,
  pose: Step | Bent,
): void {
  const j = jointsOf(leg);
  const names = legBoneNames(leg);
  const parts = [
    [names.upper, j.pivot, 'pivot', 'upper'],
    [names.mid, j.mid, 'mid', 'mid'],
    [names.cannon, j.low, 'low', 'cannon'],
    [names.pastern, j.fetlock, 'fetlock', 'pastern'],
    [names.hoof, j.coronet, 'coronet', null],
  ] as const;
  if (!isStep(pose)) {
    // With the body: posed as it stands, then carried by the parent.
    const solved = fromJoints(leg, flat(j.pivot), pose);
    const turn = new THREE.Quaternion().setFromRotationMatrix(parent);
    for (const [name, joint, at, part] of parts) {
      const bone = bones.get(name)!;
      const p = solved[at];
      bone.position.set(joint[0], p.y, p.z).applyMatrix4(parent);
      spin.setFromAxisAngle(X, -(part ? pose[part] : pose.pastern));
      bone.quaternion.copy(turn).multiply(spin);
    }
    return;
  }
  const pivot = new THREE.Vector3(...j.pivot).applyMatrix4(parent);
  const from = {z: pivot.z, y: pivot.y};
  const solved = (isFront(leg) ? foreLeg : hindLeg)(leg, from, pose);
  const aside = pivot.x - j.pivot[0];
  const foot = j.coronet[1];
  for (const [name, joint, at, part] of parts) {
    const bone = bones.get(name)!;
    const p = solved[at];
    // The leg leans in or out so that the hoof stays under its place.
    const share = clamp((joint[1] - foot) / (j.pivot[1] - foot), 0, 1);
    bone.position.set(joint[0] + aside * share, p.y, p.z);
    bone.quaternion.setFromAxisAngle(
      X,
      -(part ? solved.turned[part] : pose.hoof),
    );
  }
}

/** Puts the skeleton of `skeleton` in a pose. */
export function setPose(skeleton: THREE.Skeleton, pose: HorsePose): void {
  const bones: Bones = new Map(skeleton.bones.map(b => [b.name, b]));
  const still = new THREE.Matrix4();
  const body = about(still, JOINT.Body, pose.body);
  body.premultiply(
    new THREE.Matrix4().makeTranslation(pose.body.x, pose.body.y, pose.body.z),
  );
  const hips = about(body, JOINT.Hips, pose.hips);
  const chest = about(body, JOINT.Chest, pose.chest);
  const neck = about(chest, JOINT.Neck1, pose.neck);
  const neck2 = about(neck, JOINT.Neck2, pose.neck2);
  const head = about(neck2, JOINT.Head, pose.head);
  const tail1 = about(hips, JOINT.Tail1, pose.tail[0]);
  const tail2 = about(tail1, JOINT.Tail2, pose.tail[1]);
  const tail3 = about(tail2, JOINT.Tail3, pose.tail[2]);
  place(bones, 'Body', JOINT.Body, body);
  place(bones, 'Hips', JOINT.Hips, hips);
  place(bones, 'Chest', JOINT.Chest, chest);
  place(bones, 'Neck1', JOINT.Neck1, neck);
  place(bones, 'Neck2', JOINT.Neck2, neck2);
  place(bones, 'Head', JOINT.Head, head);
  place(bones, 'Mane1', JOINT.Mane1, about(neck, JOINT.Mane1, pose.mane[0]));
  place(bones, 'Mane2', JOINT.Mane2, about(neck2, JOINT.Mane2, pose.mane[1]));
  place(
    bones,
    'Forelock',
    JOINT.Forelock,
    about(head, JOINT.Forelock, pose.forelock),
  );
  place(bones, 'EarL', JOINT.EarL, about(head, JOINT.EarL, pose.ears[0]));
  place(bones, 'EarR', JOINT.EarR, about(head, JOINT.EarR, pose.ears[1]));
  place(bones, 'Tail1', JOINT.Tail1, tail1);
  place(bones, 'Tail2', JOINT.Tail2, tail2);
  place(bones, 'Tail3', JOINT.Tail3, tail3);
  for (const leg of LEGS) {
    poseLeg(bones, leg, isFront(leg) ? chest : hips, pose.legs[leg]);
  }
}

/* ------------------------------------------------------------- the gaits */

const wrap = (x: number): number => x - Math.floor(x);
const smooth = (from: number, to: number, x: number): number => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
/** A wave `times` a cycle, at its height at `at`. */
const wave = (t: number, at: number, times = 1): number =>
  Math.cos(TAU * times * (t - at));

/** The hoof of one leg at `t` cycles into a gait. */
function hoofIn(gait: HorseGait, leg: Leg, t: number): Step {
  const front = isFront(leg);
  const part = front ? 'front' : 'back';
  const duty = gait.duty[part];
  const stride = gait.stride * METRES;
  const sweep = stride * duty;
  const first = gait.ahead[part] + sweep / 2;
  const last = gait.ahead[part] - sweep / 2;
  const q = wrap(t - gait.lands[leg]);
  if (q < duty) {
    const u = q / duty;
    return {
      ahead: first - sweep * u,
      clear: 0,
      // The fetlock gives under the weight, most half way through.
      pastern: gait.sink * Math.sin(Math.PI * u),
      hoof: 0,
      reach: 0,
      bears: smooth(0, 0.1, u) * smooth(1, 0.9, u),
    };
  }
  const u = (q - duty) / (1 - duty);
  // Forward from where it left to where it comes down, leaving and landing
  // as fast as the ground goes, so that it neither drags nor stabs.
  const speed = -stride * (1 - duty);
  const u2 = u * u;
  const u3 = u2 * u;
  const ahead =
    (2 * u3 - 3 * u2 + 1) * last +
    (u3 - 2 * u2 + u) * speed +
    (-2 * u3 + 3 * u2) * first +
    (u3 - u2) * speed;
  // Highest early on, as the leg folds, and reaching out before it lands.
  const high = Math.sin(Math.PI * u ** 0.64) ** 1.25;
  const tuck =
    Math.sin(Math.PI * Math.min(1, u * 1.18) ** 0.62) * smooth(1, 0.86, u);
  const out = Math.sin(Math.PI * smooth(0.62, 1, u));
  return {
    ahead,
    // Up off the ground at once and down onto it at once: a hoof that
    // hovers looks to skate.
    clear: gait.lift[part] * high + 0.028 * Math.sin(Math.PI * u) ** 0.6,
    pastern: -gait.fold[part] * tuck + 0.12 * out,
    hoof: -gait.fold[part] * 0.85 * tuck + 0.2 * out,
    // The fore arm comes forward with the knee.
    reach: front ? 0.25 * gait.lift.front * Math.sin(Math.PI * u) : 0,
    bears: 0,
  };
}

function gaitPose(name: HorseGaitName, t: number): HorsePose {
  const gait = HORSE_GAITS[name];
  const pose = standingPose();
  for (const leg of LEGS) pose.legs[leg] = hoofIn(gait, leg, t);
  const {body, hips, chest, neck, neck2, head, mane, tail, ears} = pose;
  if (name === 'Walk') {
    // Each end of the horse vaults over the leg that bears it: twice a
    // cycle, the quarters a quarter cycle before the forehand.
    const fore = 0.022 * wave(t, 0.25 + gait.duty.front / 2, 2);
    const hind = 0.024 * wave(t, gait.duty.back / 2, 2);
    body.y = -0.025 + (fore + hind) / 2;
    body.pitch = (hind - fore) / 0.9;
    body.x = 0.022 * wave(t, 0.3);
    body.roll = -0.018 * wave(t, 0.3);
    // The hip drops on the side whose hind leg swings, and goes forward
    // with it; the shoulders answer.
    hips.roll = -0.075 * wave(t, 0.8);
    hips.yaw = -0.075 * wave(t, 0);
    chest.roll = -0.045 * wave(t, 0.05);
    chest.yaw = -0.05 * wave(t, 0.25);
    // The head goes down as each fore hoof takes the weight.
    neck.pitch = 0.13 + 0.085 * wave(t, 0.36, 2);
    neck2.pitch = 0.02 + 0.03 * wave(t, 0.42, 2);
    head.pitch = -0.04 - 0.045 * wave(t, 0.45, 2);
    neck.yaw = 0.035 * wave(t, 0.3);
    tail[0].pitch = 0.07 + 0.03 * wave(t, 0.4, 2);
    tail[0].roll = 0.09 * wave(t, 0.12);
    tail[1].roll = 0.1 * wave(t, 0.28);
    tail[2].roll = 0.13 * wave(t, 0.45);
    for (const [i, m] of mane.entries()) {
      m.roll = 0.07 * wave(t, 0.5 + i * 0.08, 2);
      m.pitch = 0.05 * wave(t, 0.55 + i * 0.05, 2);
    }
    pose.forelock.pitch = 0.09 * wave(t, 0.55, 2);
    ears[0].pitch = 0.07 * wave(t, 0.1);
    ears[1].pitch = 0.07 * wave(t, 0.6);
  } else if (name === 'Trot') {
    const mid = gait.duty.back / 2;
    // Down into each diagonal, up through the air between.
    body.y = -0.03 - 0.036 * wave(t, mid, 2);
    body.pitch = 0.016 * wave(t, mid + 0.07, 2);
    body.roll = 0.016 * wave(t, 0.5 + mid);
    hips.roll = -0.045 * wave(t, 0.5 + mid + 0.25);
    hips.yaw = -0.04 * wave(t, 0);
    chest.yaw = -0.03 * wave(t, 0.5);
    // Arched and steady: the neck takes up the body's bounce.
    neck.pitch = -0.1 + 0.04 * wave(t, mid + 0.06, 2);
    neck2.pitch = 0.14;
    head.pitch = 0.13 - 0.035 * wave(t, mid + 0.12, 2);
    // Carried a little out, its end falling and flying up after the body.
    tail[0].pitch = 0.34 + 0.08 * wave(t, mid + 0.2, 2);
    tail[1].pitch = 0.04 + 0.14 * wave(t, mid + 0.29, 2);
    tail[2].pitch = -0.12 + 0.22 * wave(t, mid + 0.38, 2);
    tail[1].roll = 0.06 * wave(t, 0.3);
    tail[2].roll = 0.09 * wave(t, 0.45);
    for (const [i, m] of mane.entries()) {
      m.pitch = -0.1 + 0.2 * wave(t, mid + 0.27 + i * 0.05, 2);
      m.roll = 0.09 * wave(t, mid + 0.3 + i * 0.06, 2);
    }
    pose.forelock.pitch = -0.18 + 0.26 * wave(t, mid + 0.28, 2);
    for (const [i, e] of ears.entries()) {
      e.pitch = 0.04 + 0.05 * wave(t, mid + 0.2 + i * 0.1, 2);
    }
  } else {
    // Nose down onto the fore legs, nose up as the hind ones drive.
    body.y = -0.05 + 0.065 * wave(t, 0.82) + 0.012 * wave(t, 0.3, 2);
    body.pitch = 0.1 * wave(t, 0.48);
    body.z = 0.025 * wave(t, 0.2);
    hips.pitch = -0.09 * wave(t, 0.98);
    chest.roll = 0.025 * wave(t, 0.45);
    neck.pitch = 0.22 + 0.12 * wave(t, 0.5) - body.pitch * 0.4;
    neck2.pitch = -0.03 + 0.07 * wave(t, 0.56);
    head.pitch = -0.2 - 0.07 * wave(t, 0.5);
    // Streaming, its end falling away and whipping after the quarters.
    tail[0].pitch = 0.6 + 0.12 * wave(t, 0.1);
    tail[1].pitch = 0.02 + 0.2 * wave(t, 0.24);
    tail[2].pitch = -0.3 + 0.3 * wave(t, 0.4);
    tail[2].roll = 0.07 * wave(t, 0.5, 2);
    for (const [i, m] of mane.entries()) {
      m.pitch = -0.38 + 0.2 * wave(t, 0.72 + i * 0.08);
      m.roll = 0.1 * wave(t, 0.2 + i * 0.1, 2);
    }
    pose.forelock.pitch = -0.55 + 0.2 * wave(t, 0.7);
    for (const e of ears) e.pitch = -0.3 - 0.08 * wave(t, 0.5);
  }
  return pose;
}

/* ------------------------------------------------------- standing, falling */

/** Up and down again between `from` and `to`, holding at the top. */
const during = (t: number, from: number, to: number, ease = 0.05): number =>
  smooth(from, from + ease, t) * smooth(to, to - ease, t);

/** A quick flick at `at`, `wide` cycles long: out and back. */
const flick = (t: number, at: number, wide: number): number => {
  const u = (t - at) / wide;
  return u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 : 0;
};

/** A swish: to and fro, dying away. */
const swish = (t: number, at: number, wide: number, beats: number): number => {
  const u = (t - at) / wide;
  return u > 0 && u < 1 ? Math.sin(TAU * beats * u) * Math.sin(Math.PI * u) : 0;
};

/** Standing while its rider fights: the head high, the ears back, the weight
 * thrown onto the haunches and forward again, and one fore hoof and then the
 * other stamped. */
function fightPose(t: number): HorsePose {
  const pose = standingPose();
  const {body, chest, neck, neck2, head, ears, tail, mane} = pose;
  const surge = wave(t, 0.1, 2);
  body.y = -0.02 - 0.012 * surge;
  body.z = 0.05 * surge;
  body.x = 0.025 * wave(t, 0.2);
  body.pitch = -0.035 + 0.03 * surge;
  body.roll = 0.02 * wave(t, 0.25);
  for (const [leg, at] of [
    ['FrontL', 0.12],
    ['FrontR', 0.62],
  ] as const) {
    const step = pose.legs[leg] as Step;
    const stamp = flick(t, at, 0.2);
    step.clear = 0.17 * stamp;
    step.ahead = 0.12 * stamp;
    step.pastern = -0.8 * stamp;
    step.hoof = -0.6 * stamp;
    step.bears = 1 - stamp;
  }
  chest.yaw = 0.04 * wave(t, 0.3);
  const toss = flick(t, 0.36, 0.22);
  neck.pitch = -0.2 + 0.07 * wave(t, 0.2, 2) - 0.14 * toss;
  neck2.pitch = 0.04 + 0.05 * wave(t, 0.26, 2);
  head.pitch = 0.16 + 0.07 * wave(t, 0.34, 2) - 0.2 * toss;
  neck.yaw = 0.12 * wave(t, 0.45);
  head.yaw = 0.1 * wave(t, 0.52);
  head.roll = 0.14 * swish(t, 0.7, 0.22, 2);
  for (const [i, m] of mane.entries()) {
    m.pitch = -0.1 + 0.12 * wave(t, 0.3 + i * 0.05, 2);
    m.roll = -0.25 * swish(t, 0.72 + i * 0.015, 0.22, 2);
  }
  for (const e of ears) e.pitch = -0.5 + 0.08 * wave(t, 0.4, 2);
  for (const [i, part] of tail.entries()) {
    part.roll = (0.16 + 0.12 * i) * wave(t, 0.1 + i * 0.07, 2);
    part.pitch += i === 0 ? 0.25 : 0.08;
  }
  return pose;
}

function idlePose(t: number): HorsePose {
  const pose = standingPose();
  const {body, hips, chest, neck, neck2, head, ears, tail, mane} = pose;
  // Breathing, and the weight drifting from side to side.
  const breath = wave(t, 0, 4);
  body.y = -0.006 + 0.004 * breath;
  // A rest on the near forehand and off quarter, the other hind hoof tipped
  // on its toe.
  const rest = during(t, 0.08, 0.46, 0.08);
  body.x = 0.03 * rest - 0.016 * during(t, 0.7, 0.98, 0.1);
  body.roll = -0.012 * rest;
  hips.roll = 0.1 * rest;
  hips.yaw = 0.03 * rest;
  const cocked = pose.legs.BackR as Step;
  cocked.bears = 1 - rest;
  cocked.hoof = -0.75 * rest;
  cocked.pastern = -0.5 * rest;
  cocked.ahead = 0.12 * rest;
  cocked.clear = 0.05 * flick(t, 0.08, 0.05) + 0.05 * flick(t, 0.41, 0.05);
  const other = pose.legs.FrontL as Step;
  // And a fore hoof lifted and put down again.
  const paw = flick(t, 0.9, 0.07);
  other.clear = 0.09 * paw;
  other.ahead = 0.1 * paw;
  other.pastern = -0.7 * paw;
  other.hoof = -0.6 * paw;
  other.bears = 1 - paw;
  // Head down to the grass, nosing about, then up with a lift too far.
  const down = during(t, 0.5, 0.76, 0.09);
  const up = flick(t, 0.75, 0.09);
  const nose = during(t, 0.57, 0.72, 0.03) * wave(t, 0, 28);
  neck.pitch = 1.14 * down - 0.1 * up + 0.015 * breath * (1 - down);
  neck2.pitch = 0.46 * down + 0.035 * nose;
  head.pitch = -0.5 * down + 0.08 * up + 0.05 * nose;
  chest.pitch = 0.06 * down;
  // A look round, and a shake of the head.
  const look = during(t, 0.17, 0.36, 0.07);
  neck.yaw = 0.3 * look;
  neck2.yaw = 0.17 * look;
  head.yaw = 0.16 * look;
  const shake = swish(t, 0.86, 0.08, 3);
  head.roll = 0.16 * shake;
  neck.roll = 0.05 * shake;
  for (const [i, m] of mane.entries()) {
    m.roll = -0.35 * swish(t, 0.872 + i * 0.006, 0.085, 3) + 0.06 * down;
    m.pitch = 0.12 * down;
  }
  pose.forelock.pitch = -0.4 * down + 0.2 * shake;
  // The ears: one flicks, then the other; both turn out while it dozes.
  ears[0].pitch =
    -0.5 * flick(t, 0.045, 0.035) -
    0.45 * flick(t, 0.38, 0.03) -
    0.45 * flick(t, 0.405, 0.03) +
    0.22 * down -
    0.25 * rest;
  ears[1].pitch =
    -0.55 * flick(t, 0.145, 0.035) -
    0.4 * flick(t, 0.635, 0.03) -
    0.5 * flick(t, 0.8, 0.04) -
    0.2 * rest;
  ears[0].roll = -0.25 * rest - 0.2 * flick(t, 0.66, 0.04);
  ears[1].roll = 0.25 * rest + 0.25 * flick(t, 0.2, 0.05);
  // The tail hangs, stirs and swishes at flies.
  const stir = 0.03 * wave(t, 0.1, 3);
  const big = [
    [0.23, 0.14],
    [0.62, 0.12],
    [0.93, 0.07],
  ] as const;
  for (const [i, part] of tail.entries()) {
    part.roll = stir * (i + 1) * 0.6;
    for (const [at, wide] of big) {
      part.roll += swish(t, at + i * 0.014, wide, 2) * (0.22 + i * 0.12);
      part.pitch += flick(t, at + i * 0.014, wide) * (i === 0 ? 0.3 : 0.14);
    }
  }
  return pose;
}

/** Between the values of `keys`, each at its own moment, eased. */
function keyed(
  t: number,
  keys: readonly (readonly [number, number])[],
): number {
  let before = keys[0]!;
  for (const key of keys) {
    if (t < key[0]) {
      return before[1] + (key[1] - before[1]) * smooth(before[0], key[0], t);
    }
    before = key;
  }
  return before[1];
}

/** Points of the horse that may come to lie on the ground, and the bone each
 * goes with, from its binding. */
const FLANKS: readonly (readonly [string, Vec])[] = [
  ['Body', [-0.34, 1.12, -0.05]],
  ['Chest', [-0.3, 1.15, 0.42]],
  ['Hips', [-0.31, 1.28, -0.55]],
  ['Body', [0, 0.77, -0.05]],
  ['Chest', [0, 0.8, 0.45]],
  ['Head', [-0.14, 1.85, 1.08]],
  ['Head', [0, 1.46, 1.37]],
  ['Neck2', [-0.12, 1.65, 0.8]],
];

/**
 * Its legs go from under it, forehand first, and it rolls onto its off side.
 * Posed by the joints, then set down on whatever is lowest.
 */
function deathPose(t: number): HorsePose {
  const pose = standingPose();
  const {body, neck, neck2, head, ears, tail, mane} = pose;
  const k = (...keys: readonly (readonly [number, number])[]): number =>
    keyed(t, keys);
  body.roll = k(
    [0, 0],
    [0.2, -0.06],
    [0.45, 0.22],
    [0.68, 1.15],
    [0.82, 1.55],
    [0.9, 1.45],
    [1, 1.5],
  );
  body.pitch = k([0, 0], [0.18, -0.1], [0.42, 0.3], [0.62, 0.12], [0.82, 0]);
  neck.pitch = k(
    [0, 0],
    [0.17, -0.35],
    [0.45, 0.35],
    [0.7, -0.1],
    [0.82, 0.3],
    [0.9, 0.16],
    [1, 0.24],
  );
  neck.yaw = k([0, 0], [0.45, 0], [0.7, -0.1], [0.86, -0.32], [1, -0.3]);
  neck2.pitch = k([0, 0], [0.45, 0.2], [0.85, 0.2]);
  head.pitch = k(
    [0, 0],
    [0.17, -0.25],
    [0.5, 0.15],
    [0.7, -0.35],
    [0.86, -0.15],
  );
  for (const e of ears) e.pitch = k([0, 0], [0.2, -0.6], [1, -0.35]);
  tail[0].pitch = k([0, 0], [0.2, 0.5], [0.8, 0.1]);
  tail[1].roll = k([0, 0], [0.7, 0], [0.9, -0.14]);
  tail[2].roll = k([0, 0], [0.7, 0], [0.95, -0.16]);
  for (const m of mane) m.roll = k([0, 0], [0.7, 0], [0.9, -0.5]);
  for (const leg of LEGS) {
    const near = leg.endsWith('L');
    const late = near ? 0.04 : 0;
    if (isFront(leg)) {
      pose.legs[leg] = {
        upper: k(
          [0, 0],
          [0.18, 0.05],
          [0.44 + late, 0.45],
          [0.72, 0.5],
          [0.9, near ? 0.42 : 0.6],
        ),
        mid: k(
          [0, 0],
          [0.18, 0.1],
          [0.44 + late, 0.45],
          [0.72, 0.35],
          [0.92, near ? 0.3 : 0.55],
        ),
        cannon: k(
          [0, 0],
          [0.18, -0.3],
          [0.44 + late, -1.65],
          [0.72, -0.9],
          [0.92, near ? -0.55 : 0.2],
        ),
        pastern: k(
          [0, 0],
          [0.44, -1.9],
          [0.75, -1.0],
          [0.95, near ? -0.7 : -0.1],
        ),
      };
    } else {
      pose.legs[leg] = {
        upper: k(
          [0, 0],
          [0.18, 0.2],
          [0.44, 0.05],
          [0.68 + late, 0.6],
          [0.92, near ? 0.45 : 0.15],
        ),
        mid: k(
          [0, 0],
          [0.18, -0.25],
          [0.44, -0.05],
          [0.68 + late, -0.55],
          [0.92, near ? -0.2 : 0],
        ),
        cannon: k(
          [0, 0],
          [0.18, 0.3],
          [0.44, 0.08],
          [0.68 + late, 0.95],
          [0.92, near ? 0.45 : 0.1],
        ),
        pastern: k([0, 0], [0.7, -0.7], [0.95, -0.4]),
      };
    }
  }
  return pose;
}

/** Sets a posed horse down on the ground, by its lowest point. */
function ground(skeleton: THREE.Skeleton, pose: HorsePose): void {
  setPose(skeleton, pose);
  const bones = new Map(skeleton.bones.map(b => [b.name, b]));
  const point = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  let lowest = Infinity;
  const test = (name: string, at: Vec, radius: number): void => {
    const bone = bones.get(name)!;
    const bound =
      skeleton.boneInverses[skeleton.bones.indexOf(bone as THREE.Bone)]!;
    bone.updateMatrix();
    matrix.multiplyMatrices(bone.matrix, bound);
    point.set(...at).applyMatrix4(matrix);
    lowest = Math.min(lowest, point.y - radius);
  };
  for (const [name, at] of FLANKS) test(name, at, 0);
  for (const leg of LEGS) {
    const j = jointsOf(leg);
    const names = legBoneNames(leg);
    test(names.cannon, j.low, 0.065);
    test(names.pastern, j.fetlock, 0.06);
    test(names.hoof, [j.coronet[0], 0, j.coronet[2] + 0.1], 0);
    test(names.hoof, [j.coronet[0], 0, j.coronet[2] - 0.06], 0);
  }
  pose.body.y -= lowest;
  setPose(skeleton, pose);
}

/** The horse at `t` cycles into a clip. */
export function poseHorse(
  skeleton: THREE.Skeleton,
  name: HorseClipName,
  t: number,
): void {
  if (name === 'Death') {
    ground(skeleton, deathPose(Math.min(1, t)));
  } else if (name === 'Idle') {
    setPose(skeleton, idlePose(wrap(t)));
  } else if (name === 'Fight') {
    setPose(skeleton, fightPose(wrap(t)));
  } else {
    setPose(skeleton, gaitPose(name, wrap(t)));
  }
}

/** Frames a second each is baked at: more for the gaits, whose quick hooves
 * are blended between frames. */
const BAKED: Record<HorseClipName, number> = {
  Idle: 20,
  Fight: 30,
  Death: 30,
  Walk: 48,
  Trot: 60,
  Gallop: 64,
};

/** Every clip of the horse, posed over `skeleton`. */
export function horseClips(skeleton: THREE.Skeleton): PosedClip[] {
  return (Object.keys(HORSE_SECONDS) as HorseClipName[]).map(name => ({
    name,
    duration: HORSE_SECONDS[name],
    fps: BAKED[name],
    pose: (t: number) => {
      // A fall's last row repeats its end, not its start.
      poseHorse(skeleton, name, t);
    },
  }));
}
