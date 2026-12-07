/**
 * The work of the fields and the water: the rice farmer's year, the tea
 * picker, the fisher's cast net and the harbour master. Each is over the
 * design's own pose, as the rest are (workClips.ts).
 */
import * as THREE from 'three';
import {NET_GATHERED} from '../../../tools/art/lib/castNet.ts';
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
import {
  between,
  placement,
  putTool,
  wield,
  type HeldTool,
} from './toolSwing.ts';

/** What the rice farmer does, by what the field shows (fieldSpot.ts). */
export const FARMER_WORKS = ['reap', 'transplant', 'weed', 'stack'] as const;
export const TEA_WORKS = ['pluck'] as const;
/**
 * The fisher's casts, and how high the water stands about its feet in each,
 * in metres: under the planks of a low jetty and of a high one, at the
 * water's edge, and over the bed for one who wades. The net lands on it and
 * sinks well under, so that it goes into water that stands within a quarter
 * of a metre of that: they are half a metre apart, and the one made for the
 * nearest is cast (`castFor`).
 */
export const CAST_WATER = {
  cast: -0.55,
  castHigh: -1.05,
  castShallows: -0.05,
  castWading: 0.45,
} as const;
type CastStyle = keyof typeof CAST_WATER;
export const FISHER_WORKS = Object.keys(CAST_WATER) as CastStyle[];

/** Which of the fisher's casts is made where the water stands `water` metres
 * about its feet, by its number among them: the one made for the nearest. */
export function castFor(water: number): number {
  const far = (work: CastStyle): number => Math.abs(CAST_WATER[work] - water);
  return FISHER_WORKS.reduce(
    (best, work, i) => (far(work) < far(FISHER_WORKS[best]!) ? i : best),
    0,
  );
}
/** At the cargo, and out on the pier (pierWalk.ts). */
export const HARBOUR_WORKS = ['tally', 'hail'] as const;

export type FieldsStyle =
  | (typeof FARMER_WORKS)[number]
  | (typeof TEA_WORKS)[number]
  | CastStyle
  | (typeof HARBOUR_WORKS)[number];

const TAU = Math.PI * 2;

/** Seconds one round of each takes. */
export function fieldsSeconds(style: FieldsStyle): number {
  switch (style) {
    case 'reap':
      return 2.2;
    case 'transplant':
      return 3.4;
    case 'weed':
      return 3.6;
    case 'stack':
      return 4.2;
    case 'pluck':
      return 3.6;
    case 'cast':
    case 'castHigh':
    case 'castShallows':
    case 'castWading':
      return CAST_SECONDS;
    case 'tally':
      return 5.2;
    case 'hail':
      return 4.4;
  }
}

type Triple = readonly [number, number, number];

/** The back bent forward from the hips, the head held up to see. */
function bendOver(rig: Rig, back: number, headUp = back * 0.45): void {
  rig.turn('spine_01', 'x', back * 0.65);
  rig.turn('spine_02', 'x', back * 0.35);
  rig.turn('neck_01', 'x', -headUp);
}

/** How a joint has turned since the design's pose, given how it stood
 * then. */
function turnedSince(
  rig: Rig,
  joint: string,
  rest: THREE.Quaternion,
): THREE.Quaternion {
  return rig.quaternion(joint).multiply(rest.clone().invert());
}

/**
 * Puts the sickle through the sash at the back, its blade up behind the
 * right hip, for work done with the bare hands. `rest` is how the hips stood
 * in the design's pose. Call it once the arms are posed.
 */
function tuckTool(rig: Rig, tool: HeldTool, rest: THREE.Quaternion): void {
  const turn = turnedSince(rig, 'pelvis', rest);
  const way = (v: Triple): Triple => {
    const w = vec(...v).applyQuaternion(turn);
    return [w.x, w.y, w.z];
  };
  const at = vec(-0.1, 0.07, -0.15).applyQuaternion(turn);
  putTool(
    rig,
    tool,
    placement(
      tool,
      at.add(rig.where('pelvis')),
      way([0.5, 0.86, -0.1]),
      way([0.86, -0.5, 0]),
    ),
  );
}

/**
 * Reaping bent right over: the left hand takes the stalks low down, the
 * sickle is swung out wide and drawn in through them, and the cut bunch is
 * lifted clear and laid aside as the back comes up.
 */
function reaping(rig: Rig, t: number, {tool}: Mover): void {
  const out = pulse(t, 0.02, 0.2, 0.3, 0.46);
  const cut = ramp(t, 0.3, 0.46);
  const lift = pulse(t, 0.5, 0.68, 0.8, 0.98);
  stance(rig, {
    hips: [0.03 * out - 0.05 * lift, -0.3 + 0.16 * lift, -0.16 + 0.06 * lift],
    yaw: 8 * out - 10 * lift,
    l: [0.1, 0.2],
    r: [-0.1, -0.12],
    toes: [8, -18],
  });
  bendOver(rig, 70 - 44 * lift, 34 - 10 * lift);
  rig.turn('spine_02', 'y', -22 * out + 26 * cut * (1 - lift) + 30 * lift);
  // The stalks, before the left foot; cut, they are lifted and swung out to
  // the left, where the sheaves lie.
  handTo(
    rig,
    'l',
    vec(0.1 + 0.4 * lift, 0.24 + 0.62 * lift, 0.6 - 0.26 * lift),
    1,
    vec(1, 0.2, 0),
  );
  if (!tool) return;
  const wide = placement(
    tool,
    vec(-0.52, 0.36, 0.44),
    [-0.1, -0.1, 1],
    [1, 0, 0.1],
  );
  const drawn = placement(
    tool,
    vec(-0.1, 0.22, 0.3),
    [0.9, -0.08, 0.42],
    [0.42, 0, -0.9],
  );
  const held = placement(
    tool,
    vec(-0.34, 0.5 + 0.3 * lift, 0.3),
    [0.5, -0.2, 0.84],
    [0.84, 0, -0.5],
  );
  // Out wide, through the stalks, and held clear while the bunch is lifted.
  const stroke = between(between(held, wide, out), drawn, cut);
  wield(rig, tool, between(stroke, held, ramp(t, 0.5, 0.64)), false);
}

/**
 * Setting out seedlings bent double in the water: the bunch in the left hand
 * by the knee, and the right hand taking a few at a time and pressing them
 * into the mud, one hill after another across the row, then a breath with
 * the back half up.
 */
function transplanting(rig: Rig, t: number, {tool}: Mover): void {
  const rest = rig.quaternion('pelvis');
  const breath = pulse(t, 0.76, 0.86, 0.92, 1);
  const hills = 3;
  const each = 0.74 / hills;
  const n = Math.min(hills - 1, Math.floor(t / each));
  const u = t < 0.74 ? (t - n * each) / each : 1;
  // From the bunch, down into the mud, and back.
  const down = t < 0.74 ? pulse(u, 0.18, 0.5, 0.62, 0.92) : 0;
  stance(rig, {
    hips: [0.05 * (n - 1) * (1 - breath), -0.24 + 0.14 * breath, -0.24],
    l: [0.14, 0.12],
    r: [-0.14, 0.02],
    toes: [14, -14],
  });
  bendOver(rig, 86 - 46 * breath - 6 * (1 - down), 30);
  rig.turn('spine_02', 'y', (8 - 10 * n) * down);
  const bunch = vec(0.24, 0.5 + 0.22 * breath, 0.34);
  handTo(rig, 'l', bunch, 1, vec(1, 0.1, -0.2));
  const hill = vec(0.2 - 0.3 * n, 0.1, 0.62);
  const from = bunch.clone().add(vec(-0.16, 0.02, 0.04));
  handTo(rig, 'r', from.lerp(hill, down), 1, vec(-1, 0.3, -0.2));
  if (tool) tuckTool(rig, tool, rest);
}

/**
 * Weeding the green rice: bent over, the right hand goes down between the
 * hills and comes up with a fistful, twice, and the weeds are flung out on to
 * the bank as the back straightens.
 */
function weeding(rig: Rig, t: number, {tool}: Mover): void {
  const rest = rig.quaternion('pelvis');
  const grab =
    pulse(t, 0.04, 0.16, 0.22, 0.32) + pulse(t, 0.36, 0.48, 0.54, 0.62);
  const side = t < 0.34 ? -1 : 1;
  const up = ramp(t, 0.62, 0.76);
  const fling = pulse(t, 0.74, 0.84, 0.9, 1);
  const down = 1 - up * (1 - ramp(t, 0.92, 1));
  stance(rig, {
    hips: [0.04 * side * grab, -0.22 * down - 0.03 * grab, -0.2 * down],
    yaw: -14 * fling,
    l: [0.14, 0.14],
    r: [-0.14, -0.04],
    toes: [12, -16],
  });
  bendOver(rig, 26 + 50 * down + 8 * grab - 16 * fling, 26 * down);
  rig.turn('spine_02', 'y', -10 * side * grab - 34 * fling);
  // The left hand keeps what it has pulled clear of the water.
  handTo(rig, 'l', vec(0.26, 0.56 + 0.3 * (1 - down), 0.3), 1, vec(1, 0, -0.3));
  const low = vec(-0.16 + 0.22 * side, 0.3 - 0.2 * grab, 0.56);
  const thrown = vec(-0.62, 1.05, 0.2);
  handTo(
    rig,
    'r',
    low.lerp(vec(-0.3, 0.9, 0.3), up).lerp(thrown, fling),
    1,
    vec(-1, 0.2, -0.3),
  );
  if (tool) tuckTool(rig, tool, rest);
}

/**
 * Putting up straw: a bundle is taken from the ground at the feet, lifted
 * with both hands and set high on the stack or over the rack's bar, and
 * pressed home.
 */
function stacking(rig: Rig, t: number, {tool}: Mover): void {
  const rest = rig.quaternion('pelvis');
  const down = pulse(t, 0, 0.14, 0.22, 0.4);
  const up = ramp(t, 0.3, 0.56) * (1 - ramp(t, 0.86, 1));
  const press =
    pulse(t, 0.56, 0.62, 0.66, 0.72) + pulse(t, 0.72, 0.78, 0.8, 0.86);
  stance(rig, {
    hips: [0, -0.24 * down + 0.02 * up, -0.14 * down + 0.08 * up],
    l: [0.1, 0.16],
    r: [-0.1, -0.1],
    toes: [8, -14],
  });
  bendOver(rig, 6 + 64 * down - 12 * up + 8 * press, 24 * down - 14 * up);
  const low = vec(0, 0.24, 0.42);
  const high = vec(0, 1.34 - 0.07 * press, 0.44);
  const mid = vec(0, 0.86, 0.3);
  const at = mid.lerp(low, down).lerp(high, up);
  handTo(rig, 'l', at.clone().add(vec(0.13, 0, 0)), 1, vec(1, -0.4, -0.2));
  handTo(rig, 'r', at.clone().add(vec(-0.13, 0, 0)), 1, vec(-1, -0.4, -0.2));
  if (tool) tuckTool(rig, tool, rest);
}

/** How high over the picker's feet the hands nip the leaves, and how far
 * before them, in metres: the top of the hedge (`TEA_HEDGE`). */
export const PLUCK = {height: 0.74, reach: 0.5} as const;

/**
 * Picking tea: both hands work along the top of the hedge, nipping off the
 * new leaves, and then the right goes up over the shoulder to drop them in
 * the basket on the back.
 */
function plucking(rig: Rig, t: number): void {
  const toss = pulse(t, 0.6, 0.74, 0.82, 0.96);
  const picking = 1 - ramp(t, 0.58, 0.68) + ramp(t, 0.92, 1);
  const nip = Math.sin(t * TAU * 5);
  const along = Math.sin(t * TAU);
  stance(rig, {
    hips: [0.05 * along * picking, -0.1 * picking, 0.03 * picking],
    yaw: 8 * toss,
    l: [0.11, 0.06],
    r: [-0.11, -0.04],
    toes: [10, -12],
  });
  bendOver(rig, 30 * picking + 4 * nip * picking - 6 * toss, 12 * picking);
  rig.turn('spine_02', 'y', 12 * along * picking + 16 * toss);
  rig.turn('head', 'y', 14 * along * picking - 20 * toss);
  // The top of the hedge, before the knees.
  const top = (x: number, lift: number): THREE.Vector3 =>
    vec(x + 0.1 * along, PLUCK.height + 0.06 * lift, PLUCK.reach + 0.05 * lift);
  handTo(rig, 'l', top(0.2, Math.max(0, nip) * picking), 1, vec(1, -0.3, -0.3));
  // Up beside the ear and back over the shoulder, to the basket's mouth:
  // out round the shoulder on the way, not through it.
  const basket = rig.where('spine_03').add(vec(-0.18, 0.3, -0.16));
  const round = 4 * toss * (1 - toss);
  handTo(
    rig,
    'r',
    top(-0.16, Math.max(0, -nip))
      .lerp(basket, toss)
      .add(vec(-0.16 * round, 0, 0.14 * round)),
    1,
    vec(-1, 0.1 + 0.6 * toss, -0.3),
  );
}

/** Seconds a cast takes, from the gathering of the net to its hauling in. */
const CAST_SECONDS = 7.2;

/** When in a cast the net leaves the hand, lands, starts to be hauled, comes
 * up to the hand again, and is gathered for the next. */
export const CAST = {
  thrown: 0.17,
  lands: 0.3,
  hauled: 0.44,
  up: 0.8,
  gathered: 0.93,
} as const;

/** How far out the middle of the net lands, and how wide it spreads: its
 * half width, in metres. */
export const CAST_OUT = 2.05;
export const CAST_SPREAD = 1.1;
/** How far under the water it landed on the net sinks. */
const SINKS = 0.55;

/** Where the cast net is, a time `t` into a cast over water at `water`: its
 * middle, the way its mouth looks from there, half its width and its
 * length. `fist` is the hand that holds it when it is held. */
export function netAt(
  t: number,
  water: number,
  fist: THREE.Vector3,
): {
  middle: THREE.Vector3;
  mouth: THREE.Vector3;
  radius: number;
  length: number;
} {
  const {radius, length} = NET_GATHERED;
  const landed = vec(0, water + 0.22, CAST_OUT);
  if (t < CAST.thrown || t >= CAST.gathered) {
    return {middle: fist, mouth: vec(0, -1, 0), radius, length};
  }
  if (t < CAST.lands) {
    // Out in an arc, the weighted rim first, opening as it goes and falling
    // flat on the water.
    const u = (t - CAST.thrown) / (CAST.lands - CAST.thrown);
    const open = ramp(u, 0.05, 0.75);
    const middle = fist.clone().lerp(landed, u);
    middle.y += 0.7 * Math.sin(u * Math.PI);
    return {
      middle,
      mouth: vec(0, -0.25, 1).lerp(vec(0, -1, 0), ramp(u, 0.1, 0.8)),
      radius: mix(radius, CAST_SPREAD, open),
      length: mix(length, 0.22, open),
    };
  }
  if (t < CAST.hauled) {
    // It sinks.
    const u = ramp(t, CAST.lands, CAST.hauled);
    return {
      middle: landed.clone().add(vec(0, -SINKS * u, 0)),
      mouth: vec(0, -1, 0),
      radius: CAST_SPREAD,
      length: mix(0.22, 0.34, u),
    };
  }
  // Drawn shut and in along the bottom, and up to the hand as a bag.
  const drawn = ramp(t, CAST.hauled, CAST.up - 0.1);
  const lifted = ramp(t, CAST.up - 0.14, CAST.up);
  const sunk = landed.clone().add(vec(0, -SINKS, 0));
  const below = vec(0, water - 0.15, 0.92);
  return {
    middle: sunk.lerp(below, drawn).lerp(fist, lifted),
    mouth: vec(0, -1, 0),
    radius: mix(mix(CAST_SPREAD, 0.3, drawn), 0.19, lifted),
    length: mix(mix(0.34, 0.6, drawn), 0.7, lifted),
  };
}

/** Stands the net somewhere, stretched to a shape. Call it once the arms are
 * posed: its bone hangs from the right hand. */
function putNet(
  rig: Rig,
  tool: HeldTool,
  {middle, mouth, radius, length}: ReturnType<typeof netAt>,
  spin: number,
): void {
  const turned = new THREE.Quaternion()
    .setFromUnitVectors(vec(0, -1, 0), mouth.clone().normalize())
    .multiply(new THREE.Quaternion().setFromAxisAngle(vec(0, 1, 0), spin));
  const stretched = vec(
    radius / NET_GATHERED.radius,
    length / NET_GATHERED.length,
    radius / NET_GATHERED.radius,
  );
  rig.place(
    'tool',
    new THREE.Matrix4()
      .compose(middle, turned, stretched)
      .multiply(tool.inBone.clone().invert()),
  );
}

/**
 * A cast of the net: gathered and swung back beside the right hip, thrown
 * out over the water with the whole body, where it opens, falls flat and
 * sinks; then hauled in hand over hand, lifted out as a bag, and emptied
 * into the creel.
 */
function casting(
  rig: Rig,
  t: number,
  work: CastStyle,
  tool: HeldTool | undefined,
): void {
  const water = CAST_WATER[work];
  // How far the hauling hands reach down for the line.
  const low = 0.86 + 0.3 * water;
  const back = pulse(t, 0, 0.09, 0.12, CAST.thrown + 0.02);
  const thrown = pulse(t, 0.12, CAST.thrown + 0.03, CAST.lands, CAST.hauled);
  const hauling = pulse(
    t,
    CAST.hauled - 0.06,
    CAST.hauled,
    CAST.up - 0.1,
    CAST.up,
  );
  const pulls = 4;
  const pull = ((t - CAST.hauled) / (CAST.up - 0.08 - CAST.hauled)) * pulls;
  const beat = hauling * Math.sin(pull * TAU);
  const lifted = pulse(
    t,
    CAST.up - 0.1,
    CAST.up,
    CAST.up + 0.03,
    CAST.gathered,
  );
  const emptied = pulse(
    t,
    CAST.up + 0.02,
    CAST.up + 0.08,
    CAST.gathered - 0.04,
    1,
  );
  stance(rig, {
    hips: [
      0.04 * emptied,
      -0.06 - 0.06 * back - 0.12 * hauling + 0.03 * beat + 0.04 * lifted,
      -0.1 * back + 0.12 * thrown + 0.04 * hauling - 0.03 * beat,
    ],
    yaw: -32 * back + 22 * thrown + 14 * emptied,
    l: [0.08, 0.2],
    r: [-0.1, -0.16, 0.05 * thrown],
    toes: [4, -30],
  });
  bendOver(
    rig,
    6 + 10 * back + 22 * thrown + 34 * hauling - 8 * beat - 10 * lifted,
    10 * hauling,
  );
  rig.turn('spine_02', 'y', -30 * back + 26 * thrown + 24 * emptied);
  rig.turn('head', 'y', 14 * back - 24 * emptied);
  // The right hand: at the hip with the net, back, out and up with the
  // throw, then down the line and up to the chest by turns.
  const chest = rig.where('upperarm_l').lerp(rig.where('upperarm_r'), 0.5);
  const hip = vec(-0.34, 0.98, 0.16);
  const reach = (way: number): THREE.Vector3 =>
    vec(-0.07 * way, low + 0.16 * (1 - way), 0.5 + 0.1 * way).lerp(
      // Up before the belly, as he is bent: not into it.
      fromChest(rig, -0.1 * way, -0.3, 0.24),
      0.5 - 0.5 * way * beat,
    );
  const right = hip
    .clone()
    .lerp(vec(-0.5, 0.86, -0.3), back)
    .lerp(chest.clone().add(vec(0.1, 0.12, 0.62)), thrown)
    .lerp(reach(1), hauling)
    .lerp(vec(-0.1, 1.2, 0.56), lifted)
    .lerp(vec(0.26, 1.5, 0.24), emptied);
  handTo(rig, 'r', right, 1, vec(-1, -0.2 + 0.6 * thrown, -0.5));
  // The left hand spreads the rim for the throw, takes its turn on the
  // line, and holds the bag's foot over the creel.
  const left = vec(0.36, 0.9, 0.1)
    .lerp(vec(-0.12, 0.72, 0.1), back)
    .lerp(chest.clone().add(vec(0.42, -0.1, 0.4)), thrown)
    .lerp(reach(-1), hauling)
    .lerp(vec(0.2, 0.86, 0.5), lifted)
    .lerp(vec(0.3, 0.8, 0.26), emptied);
  handTo(rig, 'l', left, 1, vec(1, -0.4, -0.4));
  if (!tool) return;
  const fist = rig.where('hand_r').add(vec(0, -0.07, 0.02));
  const net = netAt(t, water, fist);
  // Shaken out over the creel.
  net.mouth.x += 0.16 * emptied * Math.sin(t * 40 * TAU);
  const flight = ramp(t, CAST.thrown, CAST.lands);
  putNet(rig, tool, net, 2.4 * flight);
}

/** The pole of the harbour master's flag, which the design stands upright
 * in the right hand, pointed `to`. `upright` is the hand as designed. */
function pointFlag(
  rig: Rig,
  upright: THREE.Quaternion,
  to: THREE.Vector3,
): void {
  rig.face(
    'hand_r',
    new THREE.Quaternion()
      .setFromUnitVectors(vec(0, 1, 0), to.normalize())
      .multiply(upright),
  );
}

/**
 * Checking the cargo against the tally: the pole of the flag goes from one
 * bale to the next, counting, the board is brought up and read, and a nod
 * says the count is right.
 */
function tallying(rig: Rig, t: number): void {
  const upright = rig.quaternion('hand_r');
  const board = rig.quaternion('hand_l');
  const count = pulse(t, 0.02, 0.1, 0.5, 0.6);
  // Three bales, from the left one to the right.
  const n = Math.min(2, Math.floor(ramp(t, 0.1, 0.5) * 3));
  const tap = count * Math.max(0, Math.sin(ramp(t, 0.08, 0.52) * 3 * TAU));
  const read = pulse(t, 0.56, 0.66, 0.88, 0.98);
  const nod = pulse(t, 0.78, 0.82, 0.84, 0.88);
  const at = 0.3 - 0.3 * n;
  stance(rig, {
    hips: [0.03 * (1 - n) * count, -0.03 * count, 0.03 * count],
    l: [0.09, 0.08],
    r: [-0.09, -0.06],
    toes: [8, -12],
  });
  rig.turn('spine_01', 'x', 10 * count + 5 * read);
  rig.turn('spine_02', 'y', 26 * at * count);
  rig.turn('neck_01', 'x', 6 * count + 20 * read + 12 * nod);
  rig.turn('head', 'y', 40 * at * count + 16 * read);
  const shoulder = rig.where('upperarm_r');
  handTo(
    rig,
    'r',
    shoulder.clone().add(vec(-0.04 + 0.26 * at, -0.3 - 0.05 * tap, 0.4)),
    count,
    vec(-1, -0.5, -0.3),
  );
  // Level and out at the bales while counting; upright again to read.
  pointFlag(
    rig,
    upright,
    vec(0, 1, 0).lerp(vec(0.5 * at, -0.12 - 0.14 * tap, 1), count),
  );
  // The board up before the chest, level, to be read.
  const chest = rig.where('upperarm_l').lerp(rig.where('upperarm_r'), 0.5);
  handTo(rig, 'l', chest.add(vec(0.12, -0.2, 0.34)), read, vec(1, -0.8, -0.2));
  rig.face('hand_l', board);
}

/**
 * Waving a boat in from the pier: the flag up at arm's length and swung wide
 * from side to side over the head, then held out toward the berth.
 */
function hailing(rig: Rig, t: number): void {
  const upright = rig.quaternion('hand_r');
  const board = rig.quaternion('hand_l');
  const up = pulse(t, 0.02, 0.14, 0.62, 0.72);
  const wave = up * Math.sin(ramp(t, 0.1, 0.66) * 3 * TAU);
  const show = pulse(t, 0.68, 0.78, 0.9, 0.98);
  stance(rig, {
    hips: [0.05 * wave - 0.03 * show, -0.02 * show, 0.02 * up],
    yaw: 5 * wave,
    l: [0.12, 0.08],
    r: [-0.12, -0.04],
    toes: [10, -14],
  });
  rig.turn('spine_01', 'x', -5 * up + 6 * show);
  rig.turn('spine_02', 'z', -9 * wave);
  rig.turn('spine_02', 'y', -16 * show);
  rig.turn('neck_01', 'x', -10 * up);
  rig.turn('head', 'y', -20 * show);
  const shoulder = rig.where('upperarm_r');
  const high = shoulder.clone().add(vec(-0.08 + 0.3 * wave, 0.5, 0.14));
  const out = shoulder.clone().add(vec(-0.42, -0.06, 0.34));
  handTo(rig, 'r', rig.where('hand_r').lerp(high, up).lerp(out, show));
  pointFlag(
    rig,
    upright,
    vec(0.75 * wave, 1, 0.1 * up).lerp(vec(-0.8, 0.12, 0.6), show),
  );
  rig.face('hand_l', board);
}

export function fieldsWork(rig: Rig, t: number, mover: Mover): void {
  const style = mover.work as FieldsStyle;
  switch (style) {
    case 'reap':
      return reaping(rig, t, mover);
    case 'transplant':
      return transplanting(rig, t, mover);
    case 'weed':
      return weeding(rig, t, mover);
    case 'stack':
      return stacking(rig, t, mover);
    case 'pluck':
      return plucking(rig, t);
    case 'cast':
    case 'castHigh':
    case 'castShallows':
    case 'castWading':
      return casting(rig, t, style, mover.tool);
    case 'tally':
      return tallying(rig, t);
    case 'hail':
      return hailing(rig, t);
  }
}
