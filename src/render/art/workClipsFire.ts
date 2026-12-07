/**
 * The trades of the fire at their work: the charcoal burner at the kiln's
 * mouth, the smelter at the furnace and on its bellows, the smith between
 * forge, anvil and pail, the swordsmith over a blade, and the powder miller
 * at mortar and sieve.
 *
 * Each has one thing a clip may move for itself, the tool in the right hand
 * (toolSwing.ts): it can be swung, laid down, thrown. What the design fixed
 * in the left hand stays in it, and the hand is taken to wherever that puts
 * the thing where it is wanted (`bring`). The spots they work at are in
 * tools/art/recipes/fireWork.ts, which the buildings' designs build round.
 */
import * as THREE from 'three';
import {FIRE_WORK} from '../../../tools/art/recipes/fireWork.ts';
import type {Mover} from './clips.ts';
import {
  fromChest,
  handTo,
  mix,
  pulse,
  ramp,
  stance,
  vec,
  type Side,
} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
  aboveGround,
  between,
  headFrom,
  placement,
  putTool,
  spotOn,
  takeHold,
  wield,
  type HeldTool,
  type Placement,
} from './toolSwing.ts';

export type FireStyle =
  | 'kilnRake'
  | 'kilnFeed'
  | 'furnaceCharge'
  | 'bellowsTread'
  | 'forgeHeat'
  | 'forgeStrike'
  | 'forgeQuench'
  | 'bladeDraw'
  | 'bladePolish'
  | 'bladeSight'
  | 'powderPound'
  | 'powderSieve';

/** Seconds a round of each takes. */
const SECONDS: Readonly<Record<FireStyle, number>> = {
  kilnRake: 4.6,
  kilnFeed: 3.6,
  furnaceCharge: 3.2,
  bellowsTread: 1.8,
  forgeHeat: 3.6,
  forgeStrike: 2.4,
  forgeQuench: 3.8,
  bladeDraw: 2.2,
  bladePolish: 2.6,
  bladeSight: 4.4,
  powderPound: 1.5,
  powderSieve: 2.6,
};

export function isFireStyle(style: string): style is FireStyle {
  return style in SECONDS;
}

export function fireSeconds(style: FireStyle): number {
  return SECONDS[style];
}

type Triple = readonly [number, number, number];

const TAU = Math.PI * 2;
const spot = ([x, y, z]: Triple): THREE.Vector3 => vec(x, y, z);

/** The turn that stands for two directions: `first` exactly, and `second`
 * as near as a right angle to it allows. */
function basis(first: THREE.Vector3, second: THREE.Vector3): THREE.Quaternion {
  const x = first.clone().normalize();
  const y = second.clone().addScaledVector(x, -second.dot(x)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)),
  );
}

/** 0 on the work, up to 1 between `start` and `top`, hung there a moment, and
 * down faster and faster to land at `land`. */
export function blow(
  t: number,
  start: number,
  top: number,
  land: number,
): number {
  if (t <= start || t >= land) return 0;
  if (t < top) return ramp(t, start, top);
  const hang = top + (land - top) * 0.25;
  if (t < hang) return 1;
  const fall = (t - hang) / (land - hang);
  return 1 - fall * fall;
}

/** A value that goes from key to key, eased, and round again: each key is
 * the moment (0 to 1) and what it is then. The first is also the last. */
function track(
  keys: readonly (readonly [number, number])[],
  t: number,
): number {
  const last = keys.length - 1;
  for (let i = 0; i <= last; i++) {
    const [from, a] = keys[i]!;
    const [to, b] = i < last ? keys[i + 1]! : [1 + keys[0]![0], keys[0]![1]];
    if (t >= from && t <= to) return mix(a, b, ramp(t, from, to));
  }
  return keys[0]![1];
}

function bendOver(rig: Rig, back: number, headUp = back * 0.45): void {
  rig.turn('spine_01', 'x', back * 0.65);
  rig.turn('spine_02', 'x', back * 0.35);
  rig.turn('neck_01', 'x', -headUp);
}

/** Down on the right knee, the left foot forward, `u` of the way. */
function kneel(rig: Rig, u: number): void {
  stance(rig, {
    hips: [0, -0.44 * u, -0.04 * u],
    l: [0.03 * u, 0.24 * u],
    r: [-0.02 * u, -0.34 * u, 0.04 * u],
    toes: [0, 0],
  });
}

// What a design fixed in a hand.

/** A thing as its design fixed it in a hand: from its own space to that of
 * the hand's bone. '' is the first thing made by code. */
function fixedIn(
  rig: Rig,
  side: Side,
  name: string,
): THREE.Matrix4 | undefined {
  const held = rig.root
    .getObjectByName(`hand_${side}`)
    ?.children.find(
      child => !(child instanceof THREE.Bone) && child.name === name,
    );
  if (!held) return undefined;
  held.updateMatrix();
  return held.matrix.clone();
}

/** How a fixed thing is taken hold of to be placed, in its own space: the
 * point of it that is put somewhere, the way along it that is aimed, and a
 * side of it that is turned to face a given way. */
interface Hold {
  point: Triple;
  axis: Triple;
  side: Triple;
}

/** Where a thing is wanted: its point here, its axis pointing `to`, and its
 * side facing `facing` as nearly as that allows. */
interface Aim {
  at: THREE.Vector3;
  to: THREE.Vector3;
  facing: THREE.Vector3;
}

/** A fixed thing's world matrix as the rig now stands. */
function thingNow(rig: Rig, side: Side, inHand: THREE.Matrix4): THREE.Matrix4 {
  return rig.matrix(`hand_${side}`).multiply(inHand);
}

/** Where a point of a fixed thing is now. */
export function fixedSpot(
  rig: Rig,
  side: Side,
  name: string,
  point: Triple,
): THREE.Vector3 | undefined {
  const inHand = fixedIn(rig, side, name);
  return inHand && spot(point).applyMatrix4(thingNow(rig, side, inHand));
}

/** How a fixed thing is held as the rig now stands. */
function aimNow(rig: Rig, side: Side, inHand: THREE.Matrix4, hold: Hold): Aim {
  const now = thingNow(rig, side, inHand);
  return {
    at: spot(hold.point).applyMatrix4(now),
    to: spot(hold.axis).transformDirection(now),
    facing: spot(hold.side).transformDirection(now),
  };
}

function aimBetween(a: Aim, b: Aim, u: number): Aim {
  return {
    at: a.at.clone().lerp(b.at, u),
    to: a.to.clone().lerp(b.to, u).normalize(),
    facing: a.facing.clone().lerp(b.facing, u).normalize(),
  };
}

/** Which way each elbow is held out. */
const ELBOW = {
  l: vec(1, -0.7, -0.4),
  r: vec(-1, -0.7, -0.4),
};

/**
 * Takes a hand to where the thing fixed in it is as wanted. Do it after the
 * legs and the back, which the arm goes with.
 */
function bring(
  rig: Rig,
  side: Side,
  inHand: THREE.Matrix4,
  hold: Hold,
  {at, to, facing}: Aim,
  elbow = ELBOW[side],
): void {
  const turned = basis(to, facing).multiply(
    basis(spot(hold.axis), spot(hold.side)).invert(),
  );
  const scale = new THREE.Vector3().setFromMatrixScale(
    thingNow(rig, side, inHand),
  ).x;
  const thing = new THREE.Matrix4().compose(
    spot(hold.point).multiplyScalar(-scale).applyQuaternion(turned).add(at),
    turned,
    new THREE.Vector3(scale, scale, scale),
  );
  const wrist = new THREE.Vector3();
  const wanted = new THREE.Quaternion();
  thing
    .multiply(inHand.clone().invert())
    .decompose(wrist, wanted, new THREE.Vector3());
  const hand = `hand_${side}` as const;
  // The hand's own turn moves nothing but itself, so once is enough.
  rig.reach(`upperarm_${side}`, `lowerarm_${side}`, hand, wrist, elbow);
  rig.orient(hand, wanted);
}

/** Lets the right arm hang with whatever is in its hand, beside the thigh. */
function hang(rig: Rig, u = 1): void {
  const hip = rig.where('thigh_r');
  handTo(rig, 'r', hip.add(vec(-0.2, -0.1, 0.06)), u, vec(-1, 0, -0.6));
}

/** Lays the tool flat on the ground beside its owner. */
function layDown(
  rig: Rig,
  tool: HeldTool,
  at: Triple,
  toHead: Triple,
  edge: Triple = [0, 1, 0],
): void {
  putTool(
    rig,
    tool,
    aboveGround(rig, tool, placement(tool, spot(at), toHead, edge)),
  );
}

// The smith.

/** The bar in the smith's tongs is made by code: its middle, the way it runs on from
 * the tongs, and its top. */
const BAR: Hold = {point: [0, 0.0225, 0], axis: [0, 0, 1], side: [0, 1, 0]};

/**
 * One blow of the hammer in the right hand: `up` of the way from its face
 * on `work` to raised beside the ear, clear of the face.
 */
function hammerAt(
  rig: Rig,
  tool: HeldTool,
  work: THREE.Vector3,
  up: number,
): void {
  if (!tool.shape.head) return;
  const shoulder = rig.where('upperarm_r');
  const down = placement(tool, vec(0, 0, 0), [0.2, -0.45, 0.87], [0, -1, -0.5]);
  // The hand goes where that puts the face on the work.
  down.at = work.clone().sub(spotOn(rig, tool, down, tool.shape.head));
  const raised = placement(
    tool,
    shoulder.add(vec(-0.19, 0.05, 0.12)),
    [-0.3, 0.86, -0.4],
    [0, 0.4, 0.9],
  );
  wield(rig, tool, between(down, raised, up), false);
}

/** The moments of the smith's two blows: each raised from, at its top, and
 * landed. */
export const STRIKES = [
  [0.02, 0.2, 0.3],
  [0.36, 0.52, 0.62],
] as const;

/**
 * At the anvil: the bar held on it in the tongs, two heavy blows from the
 * shoulder with the knees giving under each, and the bar turned over.
 */
function forgeStrike(rig: Rig, t: number, {tool}: Mover): void {
  const up = Math.max(
    ...STRIKES.map(([from, top, land]) => blow(t, from, top, land)),
  );
  const turn = pulse(t, 0.68, 0.78, 0.88, 0.97);
  stance(rig, {
    hips: [0, -0.24 + 0.08 * up, 0.08 - 0.05 * up],
    yaw: -8 * up,
    l: [0.1, 0.12],
    r: [-0.1, -0.14],
    toes: [10, -18],
  });
  bendOver(rig, 38 - 16 * up, 12);
  rig.turn('spine_02', 'y', -14 * up + 6);
  const anvil = spot(FIRE_WORK.anvil);
  const bar = fixedIn(rig, 'l', '');
  if (bar) {
    // Lifted clear and rolled a quarter over between the pairs of blows.
    const roll = (turn * Math.PI) / 2;
    bring(rig, 'l', bar, BAR, {
      at: anvil.clone().add(vec(0, 0.025 + 0.07 * turn, 0)),
      // Reaching out over the anvil before him, as seen from the side.
      to: vec(-0.5, -0.06, 0.86),
      facing: vec(0, Math.cos(roll), Math.sin(roll)),
    });
  }
  if (!tool) return;
  // On the bar; while it is turned, the hammer waits on the anvil's face.
  const work = anvil
    .clone()
    .add(vec(-0.02 - 0.1 * turn, 0.05 - 0.04 * turn, 0));
  hammerAt(rig, tool, work, up);
}

/**
 * At the forge: a long step in, the bar pushed into the coals and turned
 * there, then drawn out and looked at for its colour.
 */
function forgeHeat(rig: Rig, t: number): void {
  const look = pulse(t, 0.66, 0.78, 0.9, 1);
  const roll = Math.sin(t * TAU * 2) * (1 - look);
  stance(rig, {
    hips: [0.02, -0.2 + 0.1 * look, 0.2 - 0.14 * look],
    yaw: -10,
    l: [0.05, 0.36],
    r: [-0.06, -0.16],
    toes: [4, -24],
  });
  bendOver(rig, 28 - 16 * look, 10 + 14 * look);
  rig.turn('spine_02', 'y', -16 + 8 * look);
  const bar = fixedIn(rig, 'l', '');
  if (bar) {
    const fire = spot(FIRE_WORK.forgeFire).add(vec(0, 0.04, -0.03));
    bring(rig, 'l', bar, BAR, {
      at: fire.lerp(vec(0.1, 1.02, 0.52), look),
      to: vec(-0.05 - 0.4 * look, -0.2 + 0.4 * look, 1),
      facing: vec(0.5 * roll, 1, 0),
    });
  }
  hang(rig);
}

/**
 * At the pail: the hot bar plunged into the water and stirred, then lifted
 * and looked over.
 */
function forgeQuench(rig: Rig, t: number): void {
  const down = pulse(t, 0.02, 0.14, 0.52, 0.64);
  const look = pulse(t, 0.6, 0.72, 0.88, 1);
  const stir = Math.sin(t * TAU * 5) * down;
  stance(rig, {
    hips: [0, -0.06 - 0.18 * down, 0.04 + 0.06 * down],
    l: [0.1, 0.1],
    r: [-0.1, -0.1],
    toes: [10, -14],
  });
  bendOver(rig, 12 + 26 * down, 8 + 12 * look);
  const bar = fixedIn(rig, 'l', '');
  if (bar) {
    const water = spot(FIRE_WORK.quench);
    const over = water.clone().add(vec(0.02, 0.36, -0.04));
    const under = water
      .clone()
      .add(vec(0.03 * stir, -0.07, 0.03 * Math.cos(t * TAU * 5) * down));
    bring(rig, 'l', bar, BAR, {
      at: over.lerp(under, down).lerp(vec(0.04, 1.04, 0.5), look),
      to: vec(-0.3 - 0.5 * look, -0.85 + 0.9 * look, 0.45),
      facing: vec(0, 0.5, 1 - 0.6 * look),
    });
  }
  hang(rig);
}

// The swordsmith.

const BLADE = 'SM_Wep_Sword_02';
/** The new blade: a point on it this far from the grip, towards the tip, and
 * a flat of it. */
const blade = (along: number): Hold => ({
  point: [0, along, 0],
  axis: [0, 1, 0],
  side: [1, 0, 0],
});
/** By its edge instead, for looking along it. */
const BLADE_EDGE: Hold = {point: [0, 0, 0], axis: [0, 1, 0], side: [0, 0, 1]};

/** The moments of the swordsmith's three taps. */
export const TAPS = [
  [0.02, 0.1, 0.17],
  [0.2, 0.28, 0.35],
  [0.38, 0.46, 0.53],
] as const;

/**
 * Kneeling at the low anvil: the blade laid flat out over it and drawn along
 * under three quick, light taps, then lifted a little and looked at.
 */
function bladeDraw(rig: Rig, t: number, {tool}: Mover): void {
  const up = Math.max(
    ...TAPS.map(([from, top, land]) => blow(t, from, top, land)),
  );
  const look = pulse(t, 0.6, 0.7, 0.86, 0.97);
  // Nearer the grip with each tap.
  const slid = ramp(t, 0.17, 0.26) + ramp(t, 0.35, 0.44) - 2 * ramp(t, 0.86, 1);
  kneel(rig, 1);
  bendOver(rig, 26 - 6 * up - 12 * look, 10 + 10 * look);
  rig.turn('spine_02', 'y', -8 * up);
  const anvil = spot(FIRE_WORK.bladeAnvil);
  const held = fixedIn(rig, 'l', BLADE);
  if (held) {
    bring(rig, 'l', held, blade(0.52 - 0.09 * slid), {
      at: anvil.clone().add(vec(0, 0.012 + 0.1 * look, 0)),
      to: vec(-0.6, 0.12 * look, 0.8),
      facing: vec(0, 1, 0.5 * look),
    });
  }
  if (!tool) return;
  // Light: from the elbow, not the shoulder.
  hammerAt(rig, tool, anvil.clone().add(vec(0, 0.03, 0)), up * 0.42);
}

/**
 * Kneeling low at the stone: the blade across it under both hands, pushed
 * away and drawn back, the whole back going with it. The hammer lies by the
 * knee.
 */
function bladePolish(rig: Rig, t: number, {tool}: Mover): void {
  const push = 0.5 - 0.5 * Math.cos(t * TAU * 3);
  kneel(rig, 1);
  rig.shift(0, 0, 0.02 + 0.05 * push);
  bendOver(rig, 54 + 6 * push, 20);
  const stone = spot(FIRE_WORK.bladeStone);
  const on = stone.clone().add(vec(0, 0.012, 0));
  const to = vec(-0.82, 0, 0.57);
  const held = fixedIn(rig, 'l', BLADE);
  if (held) {
    // Drawn along its own length over the stone.
    bring(rig, 'l', held, blade(0.36 - 0.14 * push), {
      at: on,
      to,
      facing: vec(0, 1, 0),
    });
  }
  // The right hand flat on the blade beyond the stone, pressing it down.
  const press = on.clone().addScaledVector(to.normalize(), 0.08 + 0.12 * push);
  handTo(rig, 'r', press.add(vec(0, 0.05, -0.03)), 1, vec(-1, 0.2, -0.4));
  if (tool) layDown(rig, tool, [-0.46, 0.02, 0.16], [0.3, 0, 1]);
}

/**
 * Standing: the blade raised level with the eye and looked along, edge up,
 * turned a little each way to catch the light, and let down.
 */
function bladeSight(rig: Rig, t: number): void {
  const raised = pulse(t, 0.04, 0.2, 0.78, 0.96);
  const roll = Math.sin(t * TAU * 2) * raised;
  stance(rig, {
    hips: [0.02 * raised, -0.02, 0],
    yaw: -12 * raised,
    l: [0.04, 0.1 * raised],
    r: [-0.03, -0.06 * raised],
    toes: [6, -16],
  });
  rig.turn('spine_02', 'y', -10 * raised);
  rig.turn('head', 'z', -8 * raised);
  rig.turn('neck_01', 'x', -4 * raised);
  const held = fixedIn(rig, 'l', BLADE);
  if (held && raised > 0) {
    const eye = rig.where('head').add(vec(0.07, 0.04, 0.36));
    bring(
      rig,
      'l',
      held,
      BLADE_EDGE,
      aimBetween(
        aimNow(rig, 'l', held, BLADE_EDGE),
        {
          at: eye,
          to: vec(-0.1, 0.08, 1),
          facing: vec(0.45 * roll, 1, 0),
        },
        raised,
      ),
      vec(1, -0.5, 0.2),
    );
  }
  hang(rig, raised);
}

// The charcoal burner.

const RAKE = 'SM_Prop_Rake_01';
/** The rake: the middle of its head, the way to it along the handle, and the
 * way its teeth point. */
const RAKE_HEAD: Hold = {
  point: [0, -1.0, -0.02],
  axis: [0, -1, 0],
  side: [0, 0, -1],
};
/** Where the right hand takes the rake to work it: above the left, a
 * forearm short of the butt. */
const RAKE_TOP: Triple = [0, 0.1, 0];

/** The rake stood on its head beside the left foot, the hand resting on it. */
function rakeStood(rig: Rig, lean = 0): Aim {
  const foot = rig.where('foot_l');
  return {
    at: vec(foot.x + 0.22, 0.04, foot.z + 0.25),
    to: vec(-0.06, -1, 0.1 + lean),
    facing: vec(0.3, 0, 1),
  };
}

/**
 * Raking the charcoal out: a long step in and the rake's head put down at the
 * foot of the mouth, then drawn back along the ground with the weight going
 * on to the back leg, twice; then the rake stood up and the brow wiped, with
 * a look up at the smoke.
 *
 * He rakes on his right side, the left shoulder to the kiln: the handle runs
 * back past his right hip, the left hand low on it and the right hand above,
 * so that the butt goes by him and never into him.
 */
function kilnRake(rig: Rig, t: number, {tool}: Mover): void {
  // 1 with the rake's head at the mouth, 0 with it drawn back to the feet.
  const out =
    ramp(t, 0, 0.1) -
    ramp(t, 0.16, 0.34) +
    ramp(t, 0.36, 0.46) -
    ramp(t, 0.52, 0.68);
  // Clear of the ground on its way out.
  const lifted =
    Math.sin(Math.PI * ramp(t, 0, 0.1)) +
    Math.sin(Math.PI * ramp(t, 0.36, 0.46));
  const rest = pulse(t, 0.7, 0.78, 0.92, 1);
  const work = 1 - rest;
  stance(rig, {
    hips: [0, (-0.24 - 0.06 * out) * work, (-0.1 + 0.4 * out) * work],
    yaw: -24 * work,
    l: [0.06, 0.44],
    r: [-0.08, -0.2],
    toes: [0, -30],
  });
  bendOver(rig, (44 + 4 * out) * work, 12 * work - 16 * rest);
  rig.turn('spine_02', 'y', -12 * work);
  const rake = fixedIn(rig, 'l', RAKE);
  if (rake) {
    const foot = spot(FIRE_WORK.kilnFoot);
    // Drawn back a little to his left, so that the handle clears the wood
    // stacked at his right.
    const head = vec(
      mix(0.06, foot.x, out),
      0.07 + 0.13 * lifted,
      mix(0.7, foot.z, out),
    );
    // The handle runs back by this spot, a hand's breadth out from his hip.
    const past = rig.where('thigh_r').add(vec(-0.2, 0.22, 0));
    const aim = aimBetween(
      {
        at: head,
        to: head.clone().sub(past).normalize(),
        // The teeth down, and back at him.
        facing: vec(0, -1, 0),
      },
      rakeStood(rig),
      rest,
    );
    // Across to his left it goes round before him, its butt leading.
    aim.to.z -= 0.9 * Math.sin(Math.PI * rest);
    bring(rig, 'l', rake, RAKE_HEAD, aim);
    // The right hand on it too, the elbow drawn back; then up to the brow.
    const now = thingNow(rig, 'l', rake);
    takeHold(
      rig,
      'r',
      spot(RAKE_TOP).applyMatrix4(now),
      spot(RAKE_HEAD.axis).transformDirection(now),
      vec(-0.6, -0.1, -1),
    );
  }
  if (rest > 0.5) {
    const brow = rig.where('head').add(vec(-0.03, 0.1, 0.17));
    handTo(rig, 'r', brow, ramp(rest, 0.5, 1), vec(-1, 0.3, 0.2));
  }
  // The log waits on the ground.
  if (tool) layDown(rig, tool, [-0.5, 0.05, -0.08], [0.5, 0, 1]);
}

/** The moments of feeding the kiln: the hand on the wood, the log lifted,
 * swung back, let go, and gone into the mouth. */
export const FEED = {
  grab: 0.16,
  lift: 0.2,
  carried: 0.38,
  back: 0.5,
  thrown: 0.6,
  gone: 0.74,
} as const;

/** Where the log is, and how it lies, at each moment of feeding. */
function logPath(tool: HeldTool, t: number): Placement {
  const wood = spot(FIRE_WORK.kilnWood);
  const mouth = spot(FIRE_WORK.kilnMouth);
  const key = (at: THREE.Vector3, toHead: Triple, edge: Triple = [0, 1, 0]) =>
    placement(tool, at, toHead, edge);
  const stacked = key(wood, [0.25, 0, 1]);
  const carried = key(vec(-0.34, 0.9, 0.26), [0.1, 0.12, 1]);
  const back = key(vec(-0.38, 0.84, -0.06), [0, -0.3, 1]);
  const thrown = key(vec(-0.24, 0.8, 0.5), [0.08, 0.1, 1]);
  const inside = key(mouth.clone().add(vec(0, -0.04, 0.6)), [0, -0.15, 1]);
  // Out of sight in the kiln, and back under the ground to the stack.
  const deep = key(inside.at.clone().setY(-0.6), [0, 0, 1]);
  const under = key(wood.clone().setY(-0.6), [0.25, 0, 1]);
  const legs: readonly (readonly [number, Placement])[] = [
    [0, stacked],
    [FEED.lift, stacked],
    [FEED.carried, carried],
    [FEED.back, back],
    [FEED.thrown, thrown],
    [FEED.gone, inside],
    [0.8, deep],
    [0.9, under],
    [0.96, stacked],
    [1, stacked],
  ];
  for (let i = 1; i < legs.length; i++) {
    const [to, b] = legs[i]!;
    const [from, a] = legs[i - 1]!;
    if (t > to) continue;
    const u = (t - from) / (to - from || 1);
    // In the air it flies in an arc, turning over; in the hand it is eased.
    const flying = from === FEED.thrown;
    const where = between(a, b, flying ? u : u * u * (3 - 2 * u));
    if (flying) where.at.y += 0.12 * Math.sin(Math.PI * u);
    return where;
  }
  return stacked;
}

/**
 * Feeding the kiln: bent to the stack for a log, up with it, a swing back
 * and an underhand throw into the mouth from where he stands, well back from
 * the fire. The rake stands in the left hand all the while.
 */
function kilnFeed(rig: Rig, t: number, {tool}: Mover): void {
  const pick = pulse(t, 0.02, FEED.grab, FEED.lift, 0.34);
  const back = pulse(t, 0.38, FEED.back, FEED.back, FEED.thrown);
  const throwing = pulse(t, FEED.back, FEED.thrown, 0.66, 0.84);
  stance(rig, {
    hips: [
      -0.14 * pick,
      -0.42 * pick - 0.06 * throwing,
      0.04 * pick - 0.06 * back + 0.16 * throwing,
    ],
    yaw: 22 * pick + 10 * back - 12 * throwing,
    l: [0.08, 0.14],
    r: [-0.1, -0.12],
    toes: [4, -20],
  });
  bendOver(rig, 52 * pick + 16 * throwing, 16 * pick);
  rig.turn('spine_02', 'y', 20 * pick + 12 * back - 16 * throwing);
  const rake = fixedIn(rig, 'l', RAKE);
  if (rake) bring(rig, 'l', rake, RAKE_HEAD, rakeStood(rig, 0.08 * pick));
  if (!tool) return;
  const log = logPath(tool, t);
  if (t >= FEED.grab && t <= FEED.thrown) {
    const along = vec(...tool.shape.toHead).applyQuaternion(log.turned);
    takeHold(rig, 'r', log.at, along);
  } else if (t < FEED.grab) {
    // Down to the stack.
    handTo(
      rig,
      'r',
      log.at.clone().add(vec(-0.02, 0.06, -0.02)),
      ramp(t, 0, FEED.grab),
    );
  } else {
    // Through after the throw, and back to the side.
    const through = vec(-0.14, 0.98, 0.72);
    handTo(rig, 'r', through, 1 - ramp(t, 0.68, 0.9), vec(-1, -0.3, -0.2));
  }
  putTool(rig, tool, log);
}

// The smelter.

/** The spade's blade end, from its top grip, in its own space. */
const SPADE_TIP: Triple = [0, -0.34, 0];

/** The spade with its tip at `tip`, pointing `toHead`. */
function spadeTo(
  rig: Rig,
  tool: HeldTool,
  tip: THREE.Vector3,
  toHead: Triple,
  edge: Triple,
): Placement {
  const where = placement(tool, vec(0, 0, 0), toHead, edge);
  where.at = tip.clone().sub(spotOn(rig, tool, where, SPADE_TIP));
  return where;
}

/** The moments of a spadeful: dug in, lifted, cast, and tipped out. */
export const CHARGE = {
  dug: 0.22,
  lifted: 0.46,
  cast: 0.6,
  tipped: 0.7,
} as const;

/**
 * Charging the furnace: turned to the heap at his side and the spade driven
 * in, then lifted and swung round and up, and its load cast over the top of
 * the furnace with a turn of the blade.
 */
function furnaceCharge(rig: Rig, t: number, {tool}: Mover): void {
  const {dug, lifted, cast, tipped} = CHARGE;
  // 1 at the heap, 0 at the furnace.
  const low = track(
    [
      [0, 0.5],
      [dug, 1],
      [lifted, 0.35],
      [cast, 0],
      [tipped, 0],
      [0.86, 0.2],
    ],
    t,
  );
  const high = track(
    [
      [0, 0],
      [lifted, 0.1],
      [cast, 1],
      [tipped, 1],
      [0.9, 0],
    ],
    t,
  );
  // Stood back while the spade is carried between the two, to have its
  // length before him.
  const back = track(
    [
      [0, 0],
      [dug, 0],
      [lifted, 1],
      [cast, 0],
      [tipped, 0],
      [0.86, 1],
    ],
    t,
  );
  stance(rig, {
    hips: [
      -0.08 * low,
      -0.06 - 0.24 * low + 0.05 * high,
      -0.02 + 0.12 * high - 0.14 * back,
    ],
    yaw: 26 * low - 8 * high,
    l: [0.08, 0.2],
    r: [-0.12, -0.14],
    toes: [0, -34],
  });
  bendOver(rig, 6 + 36 * low - 10 * high, 6 * low - 10 * high);
  rig.turn('spine_02', 'y', 26 * low - 10 * high);
  if (!tool) return;
  const heap = spot(FIRE_WORK.furnaceHeap);
  const top = spot(FIRE_WORK.furnaceTop);
  // The right hand has the grip under his chest at the heap and before it at
  // the furnace: the spade's whole length is before his hands.
  const under = fromChest(rig, -0.04, -0.24, 0.24);
  const carried = fromChest(rig, -0.12, -0.3, 0.3);
  const raised = fromChest(rig, -0.08, -0.12, 0.26);
  const to = (
    grip: THREE.Vector3,
    tip: THREE.Vector3,
    edge: Triple,
  ): Placement => headFrom(rig, tool, grip, tip, edge);
  const keys: readonly (readonly [number, Placement])[] = [
    [0, to(under, heap.clone().add(vec(0.1, 0.25, -0.05)), [-0.5, 1, 0.3])],
    [dug, to(under, heap.clone().add(vec(-0.04, -0.14, 0.02)), [-0.5, 1, 0.3])],
    [lifted, to(carried, vec(-0.45, 0.8, 1.1), [0, 1, 0.1])],
    [cast, to(raised, top.clone().add(vec(0, 0.2, -0.04)), [0, 1, -0.3])],
    [tipped, to(raised, top.clone().add(vec(0.02, 0.16, 0.02)), [1, 0.25, 0])],
    [0.86, to(carried, vec(-0.5, 0.85, 1.06), [0.3, 1, 0.3])],
  ];
  let where = keys[0]![1];
  for (let i = 0; i < keys.length; i++) {
    const [from, a] = keys[i]!;
    const [to, b] =
      i + 1 < keys.length ? keys[i + 1]! : ([1, keys[0]![1]] as const);
    if (t >= from && t <= to) where = between(a, b, ramp(t, from, to));
  }
  wield(rig, tool, where, true);
}

/**
 * Treading the bellows: stood on the board with a foot each side of the log
 * it rocks on, the weight thrown from one leg to the other and the light foot
 * lifted, both hands on the spade stood before him to steady it.
 */
function bellowsTread(rig: Rig, t: number, {tool}: Mover): void {
  const wave = Math.sin(t * TAU);
  // Over one foot, held, and across.
  const over = Math.sign(wave) * Math.abs(wave) ** 0.55;
  const lift = (side: number): number => 0.1 * Math.max(0, side * over) ** 2;
  stance(rig, {
    hips: [0.12 * over, -0.07 + 0.04 * Math.abs(over), 0],
    l: [0.14, 0, lift(-1)],
    r: [-0.14, 0, lift(1)],
    toes: [14, -14],
  });
  rig.turn('spine_01', 'z', -9 * over);
  rig.turn('spine_01', 'x', 8);
  rig.turn('head', 'y', -6 * over);
  if (!tool) return;
  const stood = spadeTo(
    rig,
    tool,
    vec(-0.04, 0.02, 0.36),
    [0, -1, 0.1],
    [0, 0.1, 1],
  );
  wield(rig, tool, stood, false);
  handTo(
    rig,
    'l',
    rig.where('hand_r').add(vec(0.1, 0.07, 0)),
    1,
    vec(1, -0.4, -0.2),
  );
}

// The powder miller.

/** The pestle is made by code: its foot, the way up it, and its front. */
const PESTLE: Hold = {point: [0, 0, 0], axis: [0, 1, 0], side: [0, 0, 1]};
/** How far up it the right hand takes it. */
const PESTLE_GRIP = 0.36;

/** The moments of a blow of the pestle: lifted from, at its top, and down. */
export const POUND = [0.06, 0.56, 0.82] as const;

/**
 * Pounding: the pestle lifted high over the mortar with both hands, up on
 * straight legs, and driven down into it with the knees giving. The sieve
 * lies on the ground beside.
 */
function powderPound(rig: Rig, t: number, {tool}: Mover): void {
  const up = blow(t, ...POUND);
  stance(rig, {
    hips: [0, -0.14 + 0.15 * up, 0.04],
    l: [0.12, 0.06],
    r: [-0.12, 0.02],
    toes: [12, -12],
  });
  bendOver(rig, 18 - 16 * up, 10 - 14 * up);
  const pestle = fixedIn(rig, 'l', '');
  if (pestle) {
    const foot = spot(FIRE_WORK.mortar).add(vec(0, -0.03 + 0.46 * up, 0));
    bring(rig, 'l', pestle, PESTLE, {
      at: foot,
      to: vec(0, 1, 0),
      facing: vec(0, 0, 1),
    });
    takeHold(rig, 'r', foot.add(vec(0, PESTLE_GRIP, 0)), vec(0, 1, 0));
  }
  if (tool) layDown(rig, tool, [-0.58, 0.02, 0.2], [0.2, 0, 1]);
}

/**
 * Sieving: the sieve held out over the tray and shaken quickly from side to
 * side, the hips going with it, then tipped to knock out what is left.
 */
function powderSieve(rig: Rig, t: number, {tool}: Mover): void {
  const tip = pulse(t, 0.74, 0.82, 0.9, 1);
  const shake = Math.sin(t * TAU * 6) * (1 - tip);
  stance(rig, {
    hips: [0.03 * shake, -0.08, 0.05],
    l: [0.1, 0.08],
    r: [-0.1, 0],
    toes: [10, -12],
  });
  bendOver(rig, 16 + 8 * tip, 12);
  rig.turn('spine_02', 'y', 5 * shake);
  if (!tool) return;
  // Its near rim in the hand, its middle over the tray.
  const over = spot(FIRE_WORK.tray).add(
    vec(0.07 * shake, 0.32 - 0.03 * tip, -0.2),
  );
  wield(
    rig,
    tool,
    placement(tool, over, [0.2 * shake, -0.5 * tip, 1], [0.25 * shake, 1, 0]),
    false,
  );
}

export function fireWorking(rig: Rig, t: number, mover: Mover): void {
  switch (mover.work as FireStyle) {
    case 'kilnRake':
      return kilnRake(rig, t, mover);
    case 'kilnFeed':
      return kilnFeed(rig, t, mover);
    case 'furnaceCharge':
      return furnaceCharge(rig, t, mover);
    case 'bellowsTread':
      return bellowsTread(rig, t, mover);
    case 'forgeHeat':
      return forgeHeat(rig, t);
    case 'forgeStrike':
      return forgeStrike(rig, t, mover);
    case 'forgeQuench':
      return forgeQuench(rig, t);
    case 'bladeDraw':
      return bladeDraw(rig, t, mover);
    case 'bladePolish':
      return bladePolish(rig, t, mover);
    case 'bladeSight':
      return bladeSight(rig, t);
    case 'powderPound':
      return powderPound(rig, t, mover);
    case 'powderSieve':
      return powderSieve(rig, t, mover);
  }
}
