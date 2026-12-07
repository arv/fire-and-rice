/**
 * The brewer, the groom and the merchant at their work. Each motion is made
 * for a thing that stands a known way off: the vat's mash, the crock, the
 * straw on the ground, the stacked bales, the low coin table. `REACH` says
 * how far, and the buildings' designs put the worker there with `before`.
 */
import * as THREE from 'three';
import type {Mover} from './clips.ts';
import {
  fromChest,
  handTo,
  mix,
  pulse,
  ramp,
  stance,
  vec,
} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {headAt, headFrom, wield} from './toolSwing.ts';

const TAU = Math.PI * 2;

type Triple = readonly [number, number, number];

const TRADE_SECONDS = {
  stir: 3.2,
  mash: 1.5,
  rake: 2.2,
  hay: 3.4,
  weigh: 4.8,
  show: 5.2,
} as const;

export type TradeWork = keyof typeof TRADE_SECONDS;

export function isTradeWork(style: string): style is TradeWork {
  return style in TRADE_SECONDS;
}

export function tradeSeconds(style: TradeWork): number {
  return TRADE_SECONDS[style];
}

/**
 * How far before the worker the thing it works on is, in metres, and how
 * high: what each motion is made for.
 */
export const REACH = {
  /** The middle of the vat, and the top of its mash. */
  stir: {ahead: 1.04, mash: 1.2},
  /** The middle of the crock. */
  mash: {ahead: 0.64},
  /** The near and far ends of the straw raked. */
  rake: {near: 0.8, far: 1.35},
  /** The face of the stacked bales, and the top of the upper one. */
  hay: {ahead: 0.7, top: 1.9},
  /** The middle of the low table knelt at, and its top. */
  weigh: {ahead: 0.72, top: 0.28},
} as const;

/** The place to stand `reach` metres before a spot (x, z) so as to face it,
 * looking `face` degrees round: 0 south, 90 east, 180 north. */
export function before(
  spot: readonly [number, number],
  face: number,
  reach: number,
): {x: number; z: number; face: number} {
  const a = (face * Math.PI) / 180;
  return {
    x: Math.round((spot[0] - Math.sin(a) * reach) * 1000) / 1000,
    z: Math.round((spot[1] - Math.cos(a) * reach) * 1000) / 1000,
    face,
  };
}

function bendOver(rig: Rig, back: number, headUp = back * 0.45): void {
  rig.turn('spine_01', 'x', back * 0.65);
  rig.turn('spine_02', 'x', back * 0.35);
  rig.turn('neck_01', 'x', -headUp);
}

const triple = (v: THREE.Vector3): Triple => [v.x, v.y, v.z];

// The brewer.

/** Where the foot of the pole is as the mash is stirred: round and round
 * under its surface. */
export function stirFoot(t: number): THREE.Vector3 {
  const a = t * TAU;
  return vec(
    0.22 * Math.sin(a),
    REACH.stir.mash - 0.2,
    REACH.stir.ahead - 0.18 + 0.18 * Math.cos(a),
  );
}

/**
 * Stirring the vat: both hands on the pole before the chest, its foot going
 * round in the mash, and the whole body going round after it.
 */
function stirring(rig: Rig, t: number, {tool}: Mover): void {
  const a = t * TAU;
  const side = Math.sin(a);
  const far = Math.cos(a);
  stance(rig, {
    hips: [0.06 * side, -0.07 + 0.02 * far, 0.02 + 0.07 * far],
    yaw: 6 * side,
    l: [0.1, 0.14],
    r: [-0.1, -0.1],
    toes: [10, -20],
  });
  bendOver(rig, 9 + 8 * far, 2);
  rig.turn('spine_02', 'y', 9 * side);
  rig.turn('head', 'y', -6 * side);
  if (!tool?.shape.head) return;
  const foot = stirFoot(t);
  // The pole turns about the hands, which go round a little the other way.
  // Off to his right, so that the top of the pole goes by his head.
  const hands = vec(-0.26 - 0.05 * side, 1.5, 0.4 - 0.04 * far);
  wield(
    rig,
    tool,
    headAt(rig, tool, foot, triple(foot.clone().sub(hands)), [0, 0, 1]),
    true,
  );
}

/** The lowest the pole's foot goes in the crock, and how far it is lifted. */
const MASH_LOW = 0.12;
const MASH_LIFT = 0.4;

/** Where the foot of the pole is as the starter is mashed in the crock. */
export function mashFoot(t: number): THREE.Vector3 {
  // Two strokes to a round: lifted, and driven down.
  const u = (t * 2) % 1;
  const up = u < 0.55 ? ramp(u, 0.05, 0.55) : 1 - ramp(u, 0.55, 0.78);
  return vec(0.03, MASH_LOW + MASH_LIFT * up, REACH.mash.ahead);
}

/**
 * Mashing the starter in the low crock: bent over it, the pole all but
 * upright, lifted and driven down with the knees giving at each stroke.
 */
function mashing(rig: Rig, t: number, {tool}: Mover): void {
  const foot = mashFoot(t);
  const up = (foot.y - MASH_LOW) / MASH_LIFT;
  stance(rig, {
    hips: [0, -0.22 + 0.16 * up, 0.04],
    l: [0.09, 0.1],
    r: [-0.09, -0.06],
    toes: [12, -16],
  });
  bendOver(rig, 34 - 18 * up, 14);
  rig.turn('spine_02', 'y', 5 * Math.sin(t * TAU));
  if (!tool?.shape.head) return;
  wield(
    rig,
    tool,
    // Leant to his right, to stand beside his head and not in it.
    headAt(rig, tool, foot, [0.3, -0.91, 0.28], [0, 0, 1]),
    true,
  );
}

// The groom.

/** Where the rake's teeth are as straw is raked in: out, down, drawn in
 * along the ground, and lifted to go out again. */
export function rakeTeeth(t: number): THREE.Vector3 {
  const {near, far} = REACH.rake;
  const out = t < 0.2 ? ramp(t, 0, 0.2) : 1 - ramp(t, 0.3, 0.8);
  const lifted = 1 - pulse(t, 0.24, 0.32, 0.8, 0.9);
  return vec(0.03, 0.03 + 0.22 * lifted, mix(near, far, out));
}

/**
 * Raking straw together: the rake is reached out, set down and drawn in
 * along the ground, the weight going from the front foot to the back one.
 */
function raking(rig: Rig, t: number, {tool}: Mover): void {
  const teeth = rakeTeeth(t);
  const {near, far} = REACH.rake;
  const out = (teeth.z - near) / (far - near);
  stance(rig, {
    hips: [0, -0.1 - 0.06 * out, 0.16 * out - 0.06],
    yaw: -16 - 2 * out,
    l: [0.08, 0.26],
    r: [-0.08, -0.2],
    toes: [0, -30],
  });
  // Round to the right as he reaches, the left shoulder going after its
  // hand: the rake is at his right side.
  bendOver(rig, 16 + 30 * out, 8 + 10 * out);
  rig.turn('spine_02', 'y', -24 - 4 * out);
  if (!tool?.shape.head) return;
  // The right hand has it out beyond his right shoulder, so that the end of
  // the handle goes back past the shoulder and not into his chest.
  const grip = fromChest(rig, -0.36, mix(-0.1, -0.24, out), 0.2);
  wield(rig, tool, headFrom(rig, tool, grip, teeth, [0, -1, 0]), true);
}

/** How high the rake's teeth are when they are down by the bales. */
const LOW = 0.12;

/** Where the rake's teeth are as hay is pulled down from the bales: up to
 * the top of the stack, hooked in, and dragged down its face to the ground. */
export function hayTeeth(t: number): THREE.Vector3 {
  const {ahead, top} = REACH.hay;
  // Up over the top bale, down on to it, back off its edge, and down.
  const over = ramp(t, 0.02, 0.28);
  const hooked = ramp(t, 0.28, 0.38);
  const off = ramp(t, 0.4, 0.5);
  const fallen = ramp(t, 0.46, 0.74);
  // On the ground it is shaken out, twice; then it is brought back.
  const shake =
    pulse(t, 0.74, 0.78, 0.9, 0.96) * Math.max(0, Math.sin(t * TAU * 8));
  const back = ramp(t, 0.9, 1);
  const y =
    mix(LOW, top + 0.14, over) -
    0.16 * hooked -
    (top - 0.02 - LOW) * fallen +
    0.1 * shake;
  const z =
    ahead - 0.2 + 0.32 * over ** 3 - 0.18 * off + 0.06 * fallen - 0.2 * back;
  return vec(0.02, y, z);
}

/**
 * Pulling hay down from the stacked bales: the rake is thrust up to the top
 * one, its teeth are hooked in, and it is dragged down and shaken out.
 */
function forking(rig: Rig, t: number, {tool}: Mover): void {
  const teeth = hayTeeth(t);
  const up = teeth.y / REACH.hay.top;
  stance(rig, {
    hips: [0, -0.16 + 0.14 * up, 0.1 * up - 0.06],
    yaw: -8,
    l: [0.08, 0.2],
    r: [-0.08, -0.18],
    toes: [0, -28],
  });
  // Bent well over to drag along the ground, his left shoulder brought
  // round to the handle.
  const low = Math.max(0, 1 - up);
  bendOver(rig, 42 * low - 4, 14 * low - 20 * (1 - low));
  rig.turn('spine_02', 'y', -18 * low);
  if (!tool?.shape.head) return;
  // Always from beside his right hip: thrust up like a pike, and pointed
  // down from there to drag along the ground. The teeth look down, into the
  // hay.
  const grip = rig.where('thigh_r').add(vec(-0.34, 0.06, 0.02));
  const where = headFrom(rig, tool, grip, teeth, [0, -1, 0]);
  // The stack is nearer than the rake is long: his hands go down the handle
  // as the teeth come by him, and its end out behind.
  const choked = where.at.distanceTo(teeth) - grip.distanceTo(teeth);
  wield(rig, tool, where, true, Math.min(Math.max(0, choked), 0.55));
}

// The merchant.

/** Down on both knees, sitting back on the heels: `u` of the way down. */
function sitOnHeels(rig: Rig, u: number): void {
  const feet = (['l', 'r'] as const).map(side => ({
    side,
    at: rig.where(`foot_${side}`),
  }));
  const thigh = rig.where('thigh_l').y;
  rig.shift(0, (0.27 - thigh) * u, -0.02 * u);
  for (const {side, at} of feet) {
    rig.reach(
      `thigh_${side}`,
      `calf_${side}`,
      `foot_${side}`,
      vec(at.x * mix(1, 0.75, u), mix(at.y, 0.07, u), at.z - 0.06 * u),
      // The knees go forward and down, on to the ground.
      vec(side === 'l' ? 0.2 : -0.2, -0.55 * u, 1),
    );
    // The feet lie on their tops, toes behind.
    rig.turn(`foot_${side}`, 'x', 75 * u);
  }
}

/**
 * Weighing silver at the low table, on both knees: the scale is held up by
 * its cord, the right hand takes a piece from the table and lays it in the
 * pan, the merchant watches the beam settle and nods.
 */
function weighing(rig: Rig, t: number): void {
  const take = pulse(t, 0.04, 0.14, 0.2, 0.3);
  const lay = pulse(t, 0.26, 0.38, 0.46, 0.56);
  const watch = pulse(t, 0.5, 0.6, 0.86, 0.96);
  const nod = pulse(t, 0.8, 0.85, 0.87, 0.93);
  const level = rig.quaternion('hand_l');
  sitOnHeels(rig, 1);
  bendOver(rig, 6 + 20 * take + 6 * lay - 4 * watch + 10 * nod, 2);
  rig.turn('spine_02', 'y', 12 * take - 10 * lay);
  rig.turn('head', 'y', -10 * take + 16 * (lay + watch));
  rig.turn('neck_01', 'x', 10 * watch + 8 * nod);
  const {ahead, top} = REACH.weigh;
  // The scale over the table's left end, lifted to the eye to be read.
  const held = vec(0.16, top + 0.62 + 0.1 * watch, ahead - 0.22);
  handTo(rig, 'l', held, 1, vec(1, -0.5, -0.2));
  // It hangs level, whatever the arm does, and dips as the piece goes in.
  rig.face('hand_l', level);
  rig.turn(
    'hand_l',
    'z',
    -9 * lay * (1 - watch) + 3 * Math.sin(t * TAU * 6) * watch * (1 - nod),
  );
  const pan = rig.where('hand_l').add(vec(0.2, -0.3, 0.05));
  const rest = vec(-0.2, 0.36, 0.2);
  handTo(rig, 'r', rest, 1, vec(-1, -0.3, -0.3));
  handTo(rig, 'r', vec(-0.16, top + 0.06, ahead - 0.08), take);
  handTo(rig, 'r', pan, lay);
}

/**
 * Showing the goods: an open hand swept out over the counter on the right,
 * a look up at the customer, and a deep bow.
 */
function showing(rig: Rig, t: number): void {
  const sweep = pulse(t, 0.03, 0.2, 0.42, 0.54);
  const along = ramp(t, 0.16, 0.42);
  const bow = pulse(t, 0.58, 0.72, 0.84, 0.97);
  const level = rig.quaternion('hand_l');
  stance(rig, {
    hips: [-0.05 * sweep, -0.03 * sweep - 0.05 * bow, -0.08 * bow],
    yaw: 14 * sweep,
    l: [0.04, 0.02],
    r: [-0.06, 0.0],
    toes: [8, -22],
  });
  bendOver(rig, 8 * sweep + 46 * bow, 4 * sweep + 6 * bow);
  rig.turn('spine_02', 'y', 20 * sweep);
  rig.turn('head', 'y', 26 * sweep * (1 - along) - 12 * sweep * along);
  // The scale is let down to the side, and hangs level.
  handTo(rig, 'l', vec(0.3, 0.86, 0.12), Math.max(sweep, bow) * 0.9);
  rig.face('hand_l', level);
  // The open hand, out to the right and along the counter.
  handTo(
    rig,
    'r',
    vec(-0.62 + 0.06 * along, 1.02, mix(0.5, 0.05, along)),
    sweep,
    vec(-0.4, -1, -0.2),
  );
  // And on the thigh for the bow.
  handTo(rig, 'r', rig.where('thigh_r').add(vec(-0.06, -0.2, 0.14)), bow);
}

export function tradeWork(
  rig: Rig,
  t: number,
  style: TradeWork,
  mover: Mover,
): void {
  switch (style) {
    case 'stir':
      return stirring(rig, t, mover);
    case 'mash':
      return mashing(rig, t, mover);
    case 'rake':
      return raking(rig, t, mover);
    case 'hay':
      return forking(rig, t, mover);
    case 'weigh':
      return weighing(rig, t);
    case 'show':
      return showing(rig, t);
  }
}
