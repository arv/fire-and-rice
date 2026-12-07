/**
 * The four trades that work out on the land: the woodcutter at a trunk, the
 * quarry worker at the rock, the iron-sand digger at the bed and the forester
 * planting. Each brings its tool to a spot before it (`WORK_SPOT`), and the
 * view stands it so that the spot is on what it works at (gatherSpot.ts).
 */
import * as THREE from 'three';
import type {Mover} from './clips.ts';
import {handTo, pulse, ramp, stance, vec} from './poseHelpers.ts';
import type {Rig} from './rig.ts';
import {
  between,
  headAt,
  headFrom,
  placement,
  putTool,
  wield,
  type HeldTool,
  type Placement,
} from './toolSwing.ts';

type Triple = readonly [number, number, number];

/** The ways of working made here. */
export type LandStyle = 'chop' | 'pick' | 'dig' | 'plant';

/** Seconds one blow, or one round, takes. */
export const LAND_SECONDS: Readonly<Record<LandStyle, number>> = {
  chop: 1.5,
  pick: 1.7,
  dig: 2.8,
  plant: 6.4,
};

/**
 * Where the tool meets the work, in metres from the ground between the feet:
 * to the left, up and ahead. The axe's edge bites the trunk there, the pick's
 * point lands on the rock, the spade's blade goes into the sand, and the
 * sapling is set in the earth.
 */
export const WORK_SPOT: Readonly<Record<LandStyle, Triple>> = {
  chop: [-0.2, 0.8, 0.92],
  pick: [0, 0.6, 0.9],
  dig: [-0.04, -0.06, 0.95],
  plant: [0.02, 0, 0.56],
};

/** The moment of each cycle its blow lands, or its sapling goes in. */
export const LANDS: Readonly<Record<LandStyle, number>> = {
  chop: 0.86,
  pick: 0.86,
  dig: 0.96,
  plant: 0.54,
};

/**
 * The moment of each cycle its work is heard: the blow, the blade going into
 * the sand, and the forester's spade trodden into the ground.
 */
export const HEARD: Readonly<Record<LandStyle, number>> = {
  ...LANDS,
  plant: 0.14,
};

/**
 * How far a tool is from its work: 0 in it, 1 at the top of the backswing.
 * It rests in the cut, is raised slowly, hangs a moment, comes down faster
 * and faster, and is in again at `LANDS`.
 */
export function raised(t: number): number {
  if (t < 0.6) return ramp(t, 0.1, 0.56);
  const fall = Math.min(1, (t - 0.62) / 0.24);
  return t < 0.62 ? 1 : 1 - fall * fall;
}

/** Midway between the shoulders, as the rig now stands. */
function chest(rig: Rig): THREE.Vector3 {
  return rig.where('upperarm_l').lerp(rig.where('upperarm_r'), 0.5);
}

function bendOver(rig: Rig, back: number, headUp = back * 0.45): void {
  rig.turn('spine_01', 'x', back * 0.65);
  rig.turn('spine_02', 'x', back * 0.35);
  rig.turn('neck_01', 'x', -headUp);
}

/**
 * Felling: the axe wound up over the right shoulder with the weight on the
 * back foot, then brought round and down from the hips into the trunk's
 * right side, a little above the knee.
 */
function felling(rig: Rig, t: number, {tool}: Mover): void {
  const up = raised(t);
  // A jolt as it bites.
  const bite = pulse(t, LANDS.chop - 0.01, LANDS.chop + 0.02, 0.92, 1);
  stance(rig, {
    hips: [0.03 * up, -0.15 + 0.11 * up, 0.12 - 0.24 * up],
    yaw: 16 - 46 * up,
    l: [0.1, 0.28],
    r: [-0.1, -0.22],
    toes: [6, -40],
  });
  bendOver(rig, 26 * (1 - up) - 6 * up + 3 * bite, 10 * (1 - up));
  rig.turn('spine_02', 'y', 14 - 40 * up);
  // The eyes stay on the cut.
  rig.turn('neck_01', 'y', 36 * up - 12);
  if (!tool?.shape.head) return;
  const cut = headAt(
    rig,
    tool,
    vec(...WORK_SPOT.chop),
    [-0.62, -0.28, 0.73],
    [0.62, -0.45, 0.64],
  );
  const back = placement(
    tool,
    // Before the right shoulder, not behind it: the left arm comes across
    // the chest to it, and has to stay outside.
    chest(rig).add(vec(-0.3, 0.08, 0.16)),
    [-0.3, 0.72, -0.62],
    [0, 1, 1],
  );
  const now = between(cut, back, up);
  // Out and round, not straight through the chest.
  now.at.add(vec(-0.12, 0, 0.16).multiplyScalar(Math.sin(up * Math.PI)));
  wield(rig, tool, now, true);
}

/**
 * Hewing: the pick taken right up over the head, the back arched, and brought
 * down with the whole body folding at the hips, its point onto the rock.
 */
function hewing(rig: Rig, t: number, {tool}: Mover): void {
  const up = raised(t);
  const bite = pulse(t, LANDS.pick - 0.01, LANDS.pick + 0.02, 0.92, 1);
  stance(rig, {
    // Back from the rock at the blow: the pick is short, and its butt has to
    // come down before the belly, not in it.
    hips: [0, -0.2 + 0.19 * up, -0.1 + 0.04 * up],
    yaw: 8 - 16 * up,
    l: [0.12, 0.24],
    r: [-0.12, -0.2],
    toes: [10, -26],
  });
  bendOver(rig, 44 * (1 - up) - 12 * up + 4 * bite, 16 * (1 - up));
  rig.turn('spine_02', 'y', 8 - 14 * up);
  if (!tool?.shape.head) return;
  const blow = headAt(
    rig,
    tool,
    vec(...WORK_SPOT.pick),
    [0.06, 0.2, 0.97],
    [0, -0.97, 0.2],
  );
  const high = placement(
    tool,
    chest(rig).add(vec(-0.08, 0.44, 0.02)),
    [-0.12, 0.6, -0.79],
    [0, 0.79, 0.6],
  );
  const now = between(blow, high, up);
  now.at.add(vec(0, 0.06, 0.26).multiplyScalar(Math.sin(up * Math.PI)));
  wield(rig, tool, now, true);
}

/** The spade with its blade's tip at `tip`. */
function spade(
  rig: Rig,
  tool: HeldTool,
  tip: Triple,
  toHead: Triple,
  face: Triple,
): Placement {
  return headAt(rig, tool, vec(...tip), toHead, face);
}

/**
 * Shovelling: the blade driven into the sand with the weight behind it,
 * levered and lifted with its load, swung round to the left and tipped out,
 * and brought back for the next. The grip stays before him all the way: a
 * spade is as long as his leg, and has nowhere to go behind his hands.
 */
function shovelling(rig: Rig, t: number, {tool}: Mover): void {
  // 1 while the blade is in the sand, pushed deeper.
  const inSand = 1 - ramp(t, 0.1, 0.3) + ramp(t, 0.9, LANDS.dig);
  const push = pulse(t, 0, 0.08, 0.12, 0.2);
  // The load carried, then round to the left with it, and tipped.
  const lifted = pulse(t, 0.14, 0.36, 0.72, 0.9);
  const round = pulse(t, 0.36, 0.56, 0.7, 0.86);
  const tipped = pulse(t, 0.56, 0.64, 0.76, 0.84);
  stance(rig, {
    hips: [
      0.05 * round,
      -0.2 * inSand - 0.1 * lifted + 0.02 * round,
      0.02 * inSand + 0.04 * push - 0.04 * round,
    ],
    yaw: 22 * round - 6 * inSand,
    l: [0.1, 0.3],
    r: [-0.1, -0.22],
    toes: [12, -28],
  });
  bendOver(rig, 34 * inSand + 6 * push + 24 * lifted, 14 * inSand);
  rig.turn('spine_02', 'y', 34 * round);
  rig.turn('neck_01', 'y', 16 * round);
  if (!tool?.shape.head) return;
  const [x, y, z] = WORK_SPOT.dig;
  // Where the right hand has the grip: under the chest to drive the blade
  // in, and before the right hip to carry what it lifts.
  const high = chest(rig).add(vec(-0.04, -0.22, 0.25));
  const low = rig.where('pelvis').add(vec(-0.26, 0.12, 0.2));
  const dug = headFrom(
    rig,
    tool,
    high,
    vec(x, y - 0.06 * push, z),
    [0, 0.4, 0.9],
  );
  const loaded = headFrom(rig, tool, low, vec(x, 0.46, z + 0.14), [0, 1, 0.3]);
  const aside = headFrom(rig, tool, low, vec(0.7, 0.62, 0.5), [-0.1, 1, 0.1]);
  const over = headFrom(
    rig,
    tool,
    low,
    vec(0.72, 0.5, 0.52),
    [-0.5, -0.4, 0.8],
  );
  // Raised to come back in point first.
  const poised = headFrom(
    rig,
    tool,
    high,
    vec(x, 0.3, z - 0.08),
    [0, 0.4, 0.9],
  );
  // In the sand again from the moment it lands.
  let now = between(dug, loaded, pulse(t, 0.12, 0.36, 0.72, 0.88));
  now = between(now, aside, round);
  now = between(now, over, tipped);
  now = between(now, poised, pulse(t, 0.72, 0.88, 0.9, LANDS.dig));
  wield(rig, tool, now, true);
}

/** Down on the right knee, the left foot forward. */
function kneel(rig: Rig, u: number, yaw = 0): void {
  stance(rig, {
    hips: [0, -0.44 * u, -0.04 * u],
    yaw,
    l: [0.03 * u, 0.24 * u],
    r: [-0.02 * u, -0.34 * u, 0.04 * u],
    toes: [0, 0],
  });
}

/** Where the forester's spade goes in, beside where the sapling will stand,
 * and where it is stuck in the ground out of the way while he plants. */
const SLIT: Triple = [-0.06, 0, 0.56];
const PARKED: Triple = [-0.46, 0, 0.34];

/**
 * Planting, a round in one: the spade is driven in and trodden down, levered
 * to open the ground and stuck in beside it; down on one knee the sapling is
 * set in the opening and the earth firmed round it with the free hand; then
 * up, the spade taken again, and the earth heeled in.
 */
function planting(rig: Rig, t: number, {tool}: Mover): void {
  const upright = rig.quaternion('hand_l');
  // Clear of the ground: before it is driven in, and on its way to where it
  // is parked and back.
  const lift =
    pulse(t, 0, 0.03, 0.04, 0.08) +
    pulse(t, 0.38, 0.41, 0.41, 0.44) +
    pulse(t, 0.89, 0.93, 0.93, 0.97);
  const tread = pulse(t, 0.08, 0.13, 0.25, 0.3);
  const press = ramp(t, 0.13, 0.24);
  const lever =
    pulse(t, 0.29, 0.31, 0.36, 0.38) * Math.sin(ramp(t, 0.29, 0.38) * 9.4);
  // The hand is off it while he kneels.
  const free = pulse(t, 0.46, 0.5, 0.8, 0.86);
  const down = pulse(t, 0.44, 0.54, 0.78, 0.88);
  const pat =
    pulse(t, 0.56, 0.6, 0.74, 0.78) *
    Math.max(0, Math.sin(ramp(t, 0.56, 0.78) * Math.PI * 9));
  const heel = pulse(t, 0.88, 0.91, 0.97, 1);
  const stamp = heel * Math.abs(Math.sin(ramp(t, 0.89, 0.99) * Math.PI * 2.5));

  if (down > 0) kneel(rig, down, -8 * down);
  else {
    stance(rig, {
      hips: [
        -0.04 * tread - 0.03 * heel,
        -0.04 - 0.14 * press * tread - 0.04 * heel,
        0.12 * tread + 0.05 * heel + 0.03 * lever,
      ],
      l: [0.04, 0.02],
      // The foot comes up onto the blade's shoulder and bears down on it; at
      // the end it treads the earth beside the sapling.
      r: [
        0.06 * tread + 0.1 * heel,
        0.44 * tread + 0.42 * heel,
        tread * (0.2 - 0.12 * press) + 0.14 * stamp,
      ],
      toes: [8, -10],
    });
  }
  bendOver(
    rig,
    26 * tread * (0.5 + 0.5 * press) +
      12 * Math.abs(lever) +
      44 * down +
      6 * pat +
      10 * heel,
    20 * down + 8 * heel,
  );
  rig.turn('spine_02', 'y', -10 * tread + 12 * down);

  // The sapling: held upright at the side, and set down in the opening.
  const [sx, sy, sz] = WORK_SPOT.plant;
  handTo(rig, 'l', vec(sx + 0.04, sy + 0.2, sz), down, vec(1, 0.2, 0));
  rig.face('hand_l', upright);

  if (!tool?.shape.head) return;
  const standing = (tip: Triple, lean: number, sink: number): Placement =>
    spade(
      rig,
      tool,
      [tip[0], tip[1] - sink, tip[2]],
      [0, -1, lean],
      [0, lean, 1],
    );
  const [x, , z] = SLIT;
  // Trodden deeper until it is taken out; it comes back as deep as it began.
  const out = ramp(t, 0.38, 0.44);
  const inSlit = standing(
    [x, 0.42 * lift, z],
    0.06 - 0.3 * lever,
    0.12 * (1 - lift) + 0.1 * press * (1 - out),
  );
  const aside = standing([PARKED[0], 0.3 * lift, PARKED[2]], -0.08, 0.16);
  const now = between(inSlit, aside, out - ramp(t, 0.9, 0.96));
  if (free < 1) wield(rig, tool, now, false);
  if (free > 0) {
    // Round the sapling's foot, drawing the earth in and patting it down.
    const hole = vec(sx - 0.14, 0.1 + 0.07 * pat, sz - 0.04);
    handTo(rig, 'r', hole, free, vec(-1, 0.2, 0));
    putTool(rig, tool, now);
  }
}

/** One of the land trades at its work, `t` of the way through a cycle. */
export function landWork(rig: Rig, t: number, mover: Mover): void {
  switch (mover.work as LandStyle) {
    case 'chop':
      return felling(rig, t, mover);
    case 'pick':
      return hewing(rig, t, mover);
    case 'dig':
      return shovelling(rig, t, mover);
    case 'plant':
      return planting(rig, t, mover);
  }
}
