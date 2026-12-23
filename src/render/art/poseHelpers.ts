/**
 * What the clips are made with: easing a cycle into moves, standing on feet
 * that stay on the ground, and taking a hand to a spot.
 */
import * as THREE from 'three';
import {smoothstep} from '../../shared/math.ts';
import type {Rig} from './rig.ts';

export type Side = 'l' | 'r';

export const vec = (x: number, y: number, z: number): THREE.Vector3 =>
  new THREE.Vector3(x, y, z);

/** 0 before `from`, 1 after `to`, and eased between. */
export function ramp(t: number, from: number, to: number): number {
  return smoothstep(from, to, t);
}

/** Up from 0 between the first two moments, held, and down again between the
 * last two. */
export function pulse(
  t: number,
  rise: number,
  up: number,
  down: number,
  fall: number,
): number {
  return ramp(t, rise, up) * (1 - ramp(t, down, fall));
}

export function mix(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

export interface Stance {
  /** How far the hips go from where they stand, in metres. */
  hips: readonly [number, number, number];
  /** Degrees the hips turn; less than 0 brings the left side forward. */
  yaw?: number;
  /** Degrees the hips tip about the way it faces, the side of the slack leg
   * dropping. Tipped here, before the feet are put down: the legs hang from
   * the hips, and a tip after would swing the feet off the ground. */
  roll?: number;
  /** Where each foot is: sideways, ahead, and lifted, from where it
   * stands. */
  l: readonly [number, number, number?];
  r: readonly [number, number, number?];
  /** Degrees each foot is turned. */
  toes?: readonly [number, number];
}

const UP = vec(0, 1, 0);

/**
 * Moves the hips and bends each leg so that its foot stays where it is put,
 * flat. Do it before the back and arms, which go with the hips.
 */
export function stance(
  rig: Rig,
  {hips, yaw = 0, roll = 0, l, r, toes}: Stance,
): void {
  const feet = (['l', 'r'] as const).map(side => ({
    side,
    at: rig.where(`foot_${side}`),
    flat: rig.quaternion(`foot_${side}`),
  }));
  rig.turn('pelvis', 'y', yaw);
  rig.turn('pelvis', 'z', roll);
  rig.shift(...hips);
  for (const [i, {side, at, flat}] of feet.entries()) {
    const [x, z, lift = 0] = side === 'l' ? l : r;
    rig.reach(
      `thigh_${side}`,
      `calf_${side}`,
      `foot_${side}`,
      at.add(vec(x, lift, z)),
      // The knee looks ahead, and a little out.
      vec(side === 'l' ? 0.15 : -0.15, 0, 1),
    );
    const turned = new THREE.Quaternion().setFromAxisAngle(
      UP,
      THREE.MathUtils.degToRad(toes?.[i] ?? yaw / 2),
    );
    rig.face(`foot_${side}`, turned.multiply(flat));
  }
}

/** Takes a hand's wrist to a spot, or `u` of the way there from where it is,
 * the elbow held out and down. */
export function handTo(
  rig: Rig,
  side: Side,
  spot: THREE.Vector3,
  u = 1,
  elbow = vec(side === 'l' ? 1 : -1, -0.6, -0.4),
): void {
  if (u <= 0) return;
  const target = rig.where(`hand_${side}`).lerp(spot, u);
  rig.reach(
    `upperarm_${side}`,
    `lowerarm_${side}`,
    `hand_${side}`,
    target,
    u >= 1 ? elbow : undefined,
  );
}

/** Swings one bone of a limb `u` of the way to point `to`. */
export function aimLimb(
  rig: Rig,
  joint: string,
  next: string,
  to: THREE.Vector3,
  u: number,
): void {
  const now = rig.where(next).sub(rig.where(joint)).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(
    now,
    to.clone().normalize(),
  );
  const part = new THREE.Quaternion().slerp(turn, u);
  rig.face(joint, part.multiply(rig.quaternion(joint)));
}

/**
 * A spot from midway between the shoulders, as the body now stands and is
 * turned: so far to its left, up, and before it. Where a hand is said to be
 * by it, the hand is before the body however that has turned.
 */
export function fromChest(
  rig: Rig,
  left: number,
  up: number,
  ahead: number,
): THREE.Vector3 {
  const l = rig.where('upperarm_l');
  const r = rig.where('upperarm_r');
  const across = l.clone().sub(r).setY(0).normalize();
  return l
    .lerp(r, 0.5)
    .addScaledVector(across, left)
    .add(vec(-across.z * ahead, up, across.x * ahead));
}

/** The back bent forward from the hips, the head held up to see. */
export function bendOver(rig: Rig, back: number, headUp = back * 0.45): void {
  rig.turn('spine_01', 'x', back * 0.65);
  rig.turn('spine_02', 'x', back * 0.35);
  rig.turn('neck_01', 'x', -headUp);
}

/** Down on the right knee, the left foot forward, `u` of the way; `yaw` as a
 * stance's. */
export function kneel(rig: Rig, u: number, yaw = 0): void {
  stance(rig, {
    hips: [0, -0.44 * u, -0.04 * u],
    yaw,
    l: [0.03 * u, 0.24 * u],
    r: [-0.02 * u, -0.34 * u, 0.04 * u],
    toes: [0, 0],
  });
}
