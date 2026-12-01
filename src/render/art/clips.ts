/**
 * The clips every kind of person plays: walking, carrying, standing, each
 * trade's work, the soldiers' fighting, and falling. All made in code
 * (rig.ts), from each design's own pose.
 */
import * as THREE from 'three';
import type {PosedClip} from '../walker/bakeBones.ts';
import type {Rig} from './rig.ts';
import {STROKES, swingTool, type HeldTool} from './toolSwing.ts';

export type ClipName =
  | 'walk'
  | 'haul'
  | 'idle'
  | 'work'
  | 'fight'
  | 'brace'
  | 'death';

/** How a trade moves while it works. */
export type WorkStyle =
  | 'chop'
  | 'pick'
  | 'dig'
  | 'hammer'
  | 'reap'
  | 'pound'
  | 'dip'
  | 'tend'
  | 'gesture';

/** The roles that have clips of their own. */
export type Role = 'civilian' | 'ashigaru' | 'musketeer' | 'rider';

export interface Mover {
  role: Role;
  work: WorkStyle;
  /** How far each arm swings as it walks, 0..1: none for an arm that holds
   * something steady. */
  swing: {l: number; r: number};
  /** A long tool in the right hand, which both hands work with. */
  tool?: HeldTool | undefined;
}

/** The trade's way of working, by the design's key. */
export function workStyle(key: string): WorkStyle {
  switch (key) {
    case 'woodcutter':
      return 'chop';
    case 'quarryWorker':
      return 'pick';
    case 'digger':
      return 'dig';
    case 'builder':
    case 'smith':
    case 'swordsmith':
      return 'hammer';
    case 'farmer':
    case 'teaFarmer':
      return 'reap';
    case 'miller':
    case 'brewer':
      return 'pound';
    case 'fisher':
      return 'dip';
    case 'merchant':
    case 'priest':
    case 'monk':
    case 'scribe':
    case 'harbourMaster':
    case 'teaMaster':
      return 'gesture';
    default:
      return 'tend';
  }
}

const TAU = Math.PI * 2;

/** 0 to 1 and back, eased: up over the first `rise` of the cycle, and down
 * fast over the rest. */
function strike(t: number, rise: number): number {
  const up = t < rise ? t / rise : 1 - (t - rise) / (1 - rise);
  return up * up * (3 - 2 * up);
}

/** A leg's part of a walk: `a` is its place in the cycle, in radians. */
function leg(rig: Rig, side: 'l' | 'r', a: number, reach: number): void {
  const thigh = -reach * Math.sin(a);
  // The knee bends while the leg comes forward.
  const knee = 52 * Math.max(0, Math.cos(a)) + 4;
  rig.turn(`thigh_${side}`, 'x', thigh);
  rig.turn(`calf_${side}`, 'x', knee);
  rig.turn(`foot_${side}`, 'x', -(thigh + knee) * 0.55);
}

function walking(
  rig: Rig,
  t: number,
  {swing}: Mover,
  reach: number,
  lean: number,
): void {
  const a = t * TAU;
  rig.shift(0, 0.035 * Math.abs(Math.cos(a)) - 0.035, 0);
  rig.turn('spine_01', 'x', lean);
  rig.turn('spine_02', 'y', 4 * Math.sin(a));
  rig.turn('neck_01', 'x', -lean * 0.6);
  leg(rig, 'l', a, reach);
  leg(rig, 'r', a + Math.PI, reach);
  // Each arm goes against the leg on its side.
  for (const [side, sign] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    const much = swing[side];
    rig.turn(`upperarm_${side}`, 'x', sign * 26 * much * Math.sin(a));
    rig.turn(`lowerarm_${side}`, 'x', -(14 + sign * 10 * Math.sin(a)) * much);
  }
}

function breathing(rig: Rig, t: number): void {
  const a = t * TAU;
  rig.turn('spine_03', 'x', 1.4 * Math.sin(a * 2));
  rig.turn('head', 'y', 14 * Math.sin(a));
}

/** Knees bent and the hips lowered by `drop` metres. */
function crouch(rig: Rig, drop: number, bend: number): void {
  rig.shift(0, -drop, 0);
  for (const side of ['l', 'r'] as const) {
    rig.turn(`thigh_${side}`, 'x', -bend);
    rig.turn(`calf_${side}`, 'x', bend * 1.9);
    rig.turn(`foot_${side}`, 'x', -bend * 0.9);
  }
}

/** One foot forward, as one stands to swing or thrust. */
function stride(rig: Rig): void {
  rig.turn('thigh_l', 'x', -22);
  rig.turn('calf_l', 'x', 20);
  rig.turn('thigh_r', 'x', 14);
  rig.turn('calf_r', 'x', 10);
  rig.shift(0, -0.06, 0);
}

function both(rig: Rig, joint: 'upperarm' | 'lowerarm', degrees: number): void {
  rig.turn(`${joint}_l`, 'x', degrees);
  rig.turn(`${joint}_r`, 'x', degrees);
}

/** Seconds one stroke of each way of working takes. */
function workSeconds(style: WorkStyle): number {
  switch (style) {
    case 'hammer':
      return 0.8;
    case 'chop':
    case 'pick':
      return 1.4;
    case 'dig':
      return 1.8;
    case 'pound':
      return 1.2;
    case 'reap':
      return 1.5;
    case 'dip':
      return 2.4;
    default:
      return 2.8;
  }
}

function working(rig: Rig, t: number, {work: style, tool}: Mover): void {
  const wave = Math.sin(t * TAU);
  switch (style) {
    case 'chop':
    case 'pick': {
      // Up slowly, down fast.
      const up = strike(t, 0.68);
      stride(rig);
      rig.turn('spine_01', 'x', (style === 'pick' ? 34 : 18) * (1 - up) - 6);
      rig.turn('spine_02', 'y', -18 * up + 8);
      if (tool) swingTool(rig, tool, STROKES[style], up);
      return;
    }
    case 'dig': {
      const up = strike(t, 0.68);
      stride(rig);
      crouch(rig, 0.08, 16);
      rig.turn('spine_01', 'x', 34 - 14 * up);
      rig.turn('spine_02', 'y', 14 * up - 6);
      rig.turn('neck_01', 'x', -12);
      if (tool) swingTool(rig, tool, STROKES.dig, up);
      return;
    }
    case 'hammer': {
      const up = strike(t, 0.6);
      crouch(rig, 0.09, 16);
      rig.turn('spine_01', 'x', 22);
      rig.turn('neck_01', 'x', 12);
      rig.turn('upperarm_r', 'x', -34 * up - 8);
      rig.turn('lowerarm_r', 'x', -52 * up + 8);
      rig.turn('upperarm_l', 'x', -26);
      return;
    }
    case 'reap': {
      crouch(rig, 0.2, 32);
      rig.turn('spine_01', 'x', 34);
      rig.turn('spine_02', 'x', 12);
      rig.turn('spine_02', 'y', 24 * wave);
      rig.turn('neck_01', 'x', -22);
      rig.turn('upperarm_r', 'x', -42);
      rig.turn('upperarm_r', 'y', 26 * wave);
      rig.turn('upperarm_l', 'x', -48);
      rig.turn('lowerarm_l', 'x', -12 * wave);
      return;
    }
    case 'pound': {
      stride(rig);
      rig.turn('spine_01', 'x', 10 - 9 * wave);
      both(rig, 'upperarm', -30 - 28 * wave);
      both(rig, 'lowerarm', -18 * wave);
      return;
    }
    case 'dip': {
      // 0 with the net held out over the water, 1 with it in.
      const down = 0.5 + 0.5 * wave;
      const spine = 16 + 18 * down;
      const upper = -38 + 12 * down;
      const lower = 6;
      stride(rig);
      crouch(rig, 0.08 + 0.12 * down, 14 + 14 * down);
      rig.turn('spine_01', 'x', spine);
      rig.turn('neck_01', 'x', -spine * 0.5);
      rig.turn('upperarm_r', 'x', upper);
      rig.turn('lowerarm_r', 'x', lower);
      // About the wrist, the net from upright to out and down ahead: this
      // many degrees forward of upright, whatever the arm and back do.
      rig.turn('hand_r', 'x', 100 + 40 * down - spine - upper - lower);
      rig.turn('spine_02', 'y', 8 * Math.sin(t * TAU * 2));
      return;
    }
    case 'tend': {
      crouch(rig, 0.14, 24);
      rig.turn('spine_01', 'x', 30 + 5 * wave);
      rig.turn('neck_01', 'x', -14);
      rig.turn('upperarm_r', 'x', -30 - 14 * wave);
      rig.turn('upperarm_l', 'x', -30 + 14 * wave);
      both(rig, 'lowerarm', -14);
      return;
    }
    case 'gesture': {
      const bow = Math.max(0, Math.sin(t * TAU)) ** 2;
      rig.turn('spine_01', 'x', 16 * bow);
      rig.turn('neck_01', 'x', 10 * bow);
      rig.turn('spine_02', 'y', 8 * Math.sin(t * TAU * 2));
      rig.turn('upperarm_r', 'x', -18 - 8 * wave);
      rig.turn('lowerarm_r', 'x', -18 * Math.sin(t * TAU * 3));
      return;
    }
  }
}

/** How far ahead of the right hand the left takes the spear, in metres. */
const LEFT_HAND_AHEAD = 0.18;

/** In degrees: how far the right arm comes in across the body, and the chest
 * turns, to bring the shaft within the left hand's reach. */
const GRIP_INWARD = 50;
const GRIP_TWIST = -18;

/** The ashigaru's spear, which stands upright in the right hand, laid level
 * and pointing ahead. */
function levelSpear(rig: Rig, out: number, tipUp: number): void {
  rig.turn('upperarm_r', 'x', -16 - 34 * out);
  rig.turn('lowerarm_r', 'x', 14 - 14 * out);
  // About the wrist, the point from up to forward.
  const arm = -16 - 34 * out + (14 - 14 * out);
  rig.turn('hand_r', 'x', 90 - tipUp - arm);
  rig.turn('spine_03', 'y', GRIP_TWIST);
  rig.turn('upperarm_r', 'y', GRIP_INWARD);
  // The wrist turns back by both, so the point still looks ahead.
  rig.turn('hand_r', 'y', -GRIP_INWARD - GRIP_TWIST);
  // Which way the elbow bends, before the hand is taken to the shaft.
  rig.turn('upperarm_l', 'x', -52 - 14 * out);
  rig.turn('upperarm_l', 'y', -28);
  rig.turn('lowerarm_l', 'x', -26 + 14 * out);
  const up = THREE.MathUtils.degToRad(tipUp);
  const palm = rig.where('hand_r').lerp(rig.where('middle_01_r'), 0.5);
  rig.reach(
    'upperarm_l',
    'lowerarm_l',
    'hand_l',
    palm.addScaledVector(
      new THREE.Vector3(0, Math.sin(up), Math.cos(up)),
      LEFT_HAND_AHEAD,
    ),
  );
}

/**
 * The musketeer's design pose is the aim. Lowered, both arms turn together
 * about the line through the shoulders, which keeps both hands on the gun.
 */
function lowerGun(rig: Rig, degrees: number): void {
  both(rig, 'upperarm', degrees);
}

function fighting(rig: Rig, t: number, mover: Mover): void {
  switch (mover.role) {
    case 'ashigaru': {
      // Drawn back, then driven out.
      const out = t < 0.45 ? 0 : t < 0.65 ? (t - 0.45) / 0.2 : (1 - t) / 0.35;
      stride(rig);
      rig.turn('spine_01', 'x', 6 + 14 * out);
      rig.turn('spine_02', 'y', -22 + 26 * out);
      levelSpear(rig, out, 4);
      return;
    }
    case 'musketeer': {
      // Aim, fire with its kick, lower to load, and up again.
      const low =
        t < 0.5 ? 0 : Math.min(1, Math.sin(((t - 0.5) / 0.5) * Math.PI) * 1.4);
      const kick = t > 0.3 && t < 0.48 ? 1 - (t - 0.3) / 0.18 : 0;
      stride(rig);
      lowerGun(rig, 24 * low - 9 * kick);
      rig.turn('spine_02', 'x', -7 * kick);
      return;
    }
    case 'rider': {
      // The long sword raised, then cut down past the horse's neck.
      const up = strike(t, 0.6);
      rig.turn('spine_02', 'y', 26 * up - 16);
      rig.turn('spine_01', 'x', 16 * (1 - up));
      rig.turn('upperarm_r', 'x', -70 * up + 34 * (1 - up));
      rig.turn('lowerarm_r', 'x', -30 * up + 20 * (1 - up));
      return;
    }
    case 'civilian':
      working(rig, t, mover);
  }
}

/** Falls over backwards and lies there: `t` is how far down. */
function falling(rig: Rig, t: number, {role}: Mover): void {
  const s = Math.min(1, t * 1.15) ** 2;
  if (role === 'rider') {
    // Off the side of the horse.
    rig.turn('pelvis', 'z', 92 * s);
    rig.shift(-0.85 * s, -1.52 * s, 0);
  } else {
    rig.turn('pelvis', 'x', -88 * s);
    rig.shift(0, -0.74 * s, -0.35 * s);
  }
  rig.turn('upperarm_l', 'z', 38 * s);
  rig.turn('upperarm_r', 'z', -38 * s);
  rig.turn('head', 'y', 30 * s);
  rig.turn('thigh_l', 'x', -14 * s);
  rig.turn('calf_l', 'x', 24 * s);
}

/** A rider in the saddle; the horse's own motion carries it. */
function riding(rig: Rig, t: number, moving: boolean): void {
  const a = t * TAU;
  if (moving) {
    rig.turn('spine_01', 'x', 9 + 3 * Math.sin(a * 2));
    rig.turn('neck_01', 'x', -7);
    rig.turn('upperarm_r', 'x', 4 * Math.sin(a * 2));
  } else {
    rig.turn('spine_03', 'x', 1.4 * Math.sin(a));
    rig.turn('head', 'y', 16 * Math.sin(a));
  }
}

/** The clips one design plays, over its rig. */
export function clipsFor(rig: Rig, mover: Mover): PosedClip[] {
  const clip = (
    name: ClipName,
    duration: number,
    pose: (t: number) => void,
  ): PosedClip => ({
    name,
    duration,
    pose: t => {
      rig.reset();
      pose(t);
    },
  });
  const {role} = mover;
  if (role === 'rider') {
    return [
      clip('walk', 1, t => riding(rig, t, true)),
      clip('idle', 3, t => riding(rig, t, false)),
      clip('fight', 1.3, t => fighting(rig, t, mover)),
      clip('death', 1, t => falling(rig, t, mover)),
    ];
  }
  // A gun is carried lowered, and a spear stands as the design has it.
  const carried = (): void => {
    if (role === 'musketeer') lowerGun(rig, 30);
  };
  const clips = [
    clip('walk', 1, t => {
      carried();
      walking(rig, t, mover, 31, 4);
    }),
    clip('idle', 3, t => {
      carried();
      breathing(rig, t);
    }),
    clip('death', 1, t => {
      carried();
      falling(rig, t, mover);
    }),
  ];
  if (role === 'civilian') {
    clips.push(
      clip('haul', 1, t => walking(rig, t, mover, 28, 11)),
      clip('work', workSeconds(mover.work), t => working(rig, t, mover)),
    );
  } else {
    clips.push(
      clip('fight', role === 'ashigaru' ? 1.2 : 2.4, t =>
        fighting(rig, t, mover),
      ),
    );
  }
  if (role === 'ashigaru') {
    clips.push(
      clip('brace', 2, t => {
        stride(rig);
        crouch(rig, 0.12, 14);
        rig.turn('spine_01', 'x', 10 + Math.sin(t * TAU));
        levelSpear(rig, 0.25, 10);
      }),
    );
  }
  return clips;
}

/** The row to show for a clip that plays once and stays, `done` of the way
 * through: never on into the row that would loop it. */
export function heldPhase(done: number, frames: number): number {
  return Math.min(done, (frames - 1) / frames);
}
