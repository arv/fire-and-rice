/**
 * Taking a load up and setting one down, in two clips the view holds at a
 * share of themselves (render/handover.ts), never plays through.
 *
 * The stoop is with empty hands: down on a knee, then the hands straight
 * down a line ahead to where the load lies. The hoist is with the load in
 * hand: from standing with it on its place, down on the knee, the hand back
 * to it and round with it to the top of that line, and down the line. Where
 * the hands are on the line the two clips are the same pose, so a load is
 * taken or let go with no jump between them: up with a load is the stoop
 * down and the hoist back, and down with one the hoist out and the stoop
 * back.
 *
 * The load is drawn in the hand that holds it (peopleLayer.ts), so what
 * moves it is the arm.
 */
import * as THREE from 'three';
import type {Mover} from './clips.ts';
import {handTo, mix, ramp, stance, vec, type Side} from './poseHelpers.ts';
import type {Rig} from './rig.ts';

/** Where a load rides on whoever carries it: on the ledge of the back frame,
 * in the tubs of the pole or slung from its cords, on the bare back, or in
 * the arm before the belly, for a few steps. */
export type CarryLook = 'frame' | 'tubs' | 'slings' | 'back' | 'arms';

const LOOKS: ReadonlyMap<string, CarryLook> = new Map([
  ['carrier', 'frame'],
  ['carrierPole', 'tubs'],
  ['carrierSling', 'slings'],
]);

/** Where the design with this key carries: anyone but a carrier, on the
 * back. */
export function lookOf(key: string): CarryLook {
  return LOOKS.get(key) ?? 'back';
}

/** Where the hand holds a load in the arm, from the chest's joint in
 * metres (up, ahead): low before the belly, the elbow bent, and as far to
 * its side as that hand holds a load from its middle (`holdOf`); and where
 * the load sits there, its foot a little under the hand. The other hand
 * keeps what it has, the burner's rake. */
export const CRADLE_HANDS = {up: -0.34, ahead: 0.27} as const;
export const CRADLE_SEAT = {up: -0.44, ahead: 0.27} as const;

/** Metres ahead of where somebody stands that its hands meet a load. */
export const STOOP_REACH = 0.46;
/** How high the hands are at the top of the line they come down and at its
 * foot, in metres: they are on top of what they take. */
export const STOOP_TOP = 0.95;
export const STOOP_BOTTOM = 0.14;
/** Of the stoop, the share that is getting down, the hands coming to the top
 * of the line; over the rest they go down it. */
export const STOOP_DOWN = 0.4;
/**
 * Of the hoist: until the first it is getting down with the load in its
 * place, the hand going back to it; until the second the hand has it there,
 * and the load leaves its place for the hand; until the third the hand
 * brings it round to the top of the line; over the rest it goes down the
 * line.
 */
export const HOIST_DOWN = 0.3;
export const HOIST_HELD = 0.42;
export const HOIST_ROUND = 0.74;

/** The clips are only ever held at a share of themselves: these are the
 * frames each is baked in, the last of them its end (a clip's own last row is
 * its first again, to loop). */
export const STOOP_SECONDS = 0.5;
export const HOIST_SECONDS = 1;
export const HELD_FPS = 32;

/** How far through a clip of `seconds` to hold it for a share of it. */
export function heldAt(share: number, seconds: number): number {
  const frames = seconds * HELD_FPS;
  return (Math.min(1, Math.max(0, share)) * (frames - 1)) / frames;
}

/** The share of a clip of `seconds` that is `t` of the way through it. */
export function shareAt(t: number, seconds: number): number {
  const frames = seconds * HELD_FPS;
  return Math.min(1, (t * frames) / (frames - 1));
}

/** How far down the line the hands are `height` metres up. */
function onLine(height: number): number {
  const share = (STOOP_TOP - height) / (STOOP_TOP - STOOP_BOTTOM);
  return Math.min(1, Math.max(0, share));
}

/** The share of the stoop, and of the hoist, at which the hands are
 * `height` metres up: on what lies with its top there. */
export function stoopFor(height: number): number {
  return mix(STOOP_DOWN, 1, onLine(height));
}

export function hoistFor(height: number): number {
  return mix(HOIST_ROUND, 1, onLine(height));
}

/** At a share of the hoist, how far the load is out of the hand and on its
 * place on the carrier, and how far it is turned from the way it lay to the
 * way it is carried. */
export function settled(hoist: number): number {
  return 1 - ramp(hoist, HOIST_DOWN, HOIST_HELD);
}

export function turned(hoist: number): number {
  return 1 - ramp(hoist, HOIST_HELD, HOIST_ROUND);
}

/** The hand that takes a load, and how far to that side of the load's middle
 * its wrist is, in metres: with both hands free they take it between them. */
export interface Hold {
  side: Side;
  apart: number;
  both: boolean;
}

/** The right hand, unless that has a tool and the left is free. With a pole
 * across the shoulders it is the right that leaves the bar, and the left
 * that keeps it steady. */
export function holdOf(swing: Mover['swing']): Hold {
  const both = swing.l > 0 && swing.r > 0;
  const side = swing.r > 0 || swing.l === 0 ? 'r' : 'l';
  return {side, apart: both ? 0.15 : 0.06, both};
}

const poled = (mover: Mover): boolean =>
  mover.carries === 'tubs' || mover.carries === 'slings';

const cradled = (mover: Mover): boolean => mover.carries === 'arms';

/** A spot given from the chest's joint, turned as the chest is turned from
 * how it was standing (`stood`). */
function fromChest(
  rig: Rig,
  stood: THREE.Quaternion,
  x: number,
  y: number,
  z: number,
): THREE.Vector3 {
  const turned = rig.quaternion('spine_03').multiply(stood.clone().invert());
  return vec(x, y, z).applyQuaternion(turned).add(rig.where('spine_03'));
}

/** The hand of `side` where it holds a load in the arms. */
function cradleSpot(
  rig: Rig,
  {side, apart}: Hold,
  stood: THREE.Quaternion,
): THREE.Vector3 {
  const {up, ahead} = CRADLE_HANDS;
  return fromChest(rig, stood, sign(side) * apart, up, ahead);
}

/** The elbow back and down, out a little, under a load held before one. */
const elbowUnder = (side: Side): THREE.Vector3 =>
  vec(sign(side) * 0.5, -0.8, -0.35);

/** The hand that takes a load on it held in the arm, as the body is now:
 * `stood` is how the chest was turned standing. */
export function cradling(
  rig: Rig,
  stood: THREE.Quaternion,
  swing: Mover['swing'],
): void {
  const hold = holdOf(swing);
  handTo(
    rig,
    hold.side,
    cradleSpot(rig, hold, stood),
    1,
    elbowUnder(hold.side),
  );
}

/**
 * Down `k` of the way, and bent over as for hands `t` of the way down the
 * line, turned `round` of the way to the side the load goes on, and the
 * head `ducked` out of its way. With a frame or a bare back it is on the
 * right knee, the left foot forward; under a pole it squats until the tubs
 * stand on the ground, and leans from the waist.
 */
function getDown(
  rig: Rig,
  mover: Mover,
  k: number,
  t: number,
  round = 0,
  ducked = 0,
): void {
  const pole = poled(mover);
  const {side} = holdOf(mover.swing);
  const turn = (side === 'r' ? -1 : 1) * round;
  if (pole) {
    stance(rig, {
      hips: [0, -0.56 * k, (-0.1 + 0.08 * t) * k],
      l: [0.03 * k, 0.07 * k],
      r: [-0.03 * k, -0.05 * k],
      toes: [8 * k, -10 * k],
    });
  } else {
    // For what lies low it sinks on to its heel and leans out over the
    // forward knee: an arm is 0.61 m, and the shoulder has to come that
    // near.
    const out = ramp(t, 0.5, 1);
    stance(rig, {
      hips: [0, (-0.44 - 0.02 * t) * k, (-0.04 + 0.08 * out) * k],
      yaw: 12 * turn,
      l: [0.03 * k, 0.24 * k],
      r: [-0.02 * k, -0.34 * k, 0.04 * k],
      toes: [0, 0],
    });
  }
  const over = k * (pole ? 6 + 60 * t : 8 + 84 * t + 10 * ducked);
  // Most of it low in the back, which is what brings the shoulders down.
  // Under a pole the chest stays up, so that the bar does not roll and
  // swing the tubs off the ground behind it.
  const [low, mid, high] = pole ? [0.6, 0.4, -0.75] : [0.5, 0.3, 0.2];
  rig.turn('spine_01', 'x', over * low);
  rig.turn('spine_02', 'x', over * mid);
  rig.turn('spine_03', 'x', over * high);
  rig.turn('spine_02', 'y', (pole ? 10 : 22) * turn);
  // Looking at the load, not at the ground under the chin; and the head
  // down and aside as the load goes by it.
  rig.turn('neck_01', 'x', pole ? over * 0.2 : -over * 0.3 + 22 * ducked);
  rig.turn('neck_01', 'y', (pole ? 20 : 30) * turn);
  if (!pole) rig.turn('neck_01', 'z', (side === 'r' ? 14 : -14) * ducked);
}

const sign = (side: Side): number => (side === 'l' ? 1 : -1);

/** Where a hand is on the line, `t` of the way down it. */
function onTheLine(side: Side, apart: number, t: number): THREE.Vector3 {
  return vec(sign(side) * apart, mix(STOOP_TOP, STOOP_BOTTOM, t), STOOP_REACH);
}

/** The elbow out and down, as for what is ahead and low. */
const elbowDown = (side: Side): THREE.Vector3 => vec(sign(side), -0.6, -0.4);

/**
 * Bent to a load ahead with empty hands, `p` of the way: first down, the
 * hands coming to the top of the line, then the hands down the line and the
 * back over after them.
 */
export function stooping(rig: Rig, p: number, mover: Mover): void {
  const t = Math.min(1, Math.max(0, (p - STOOP_DOWN) / (1 - STOOP_DOWN)));
  getDown(rig, mover, ramp(p, 0, STOOP_DOWN), t);
  const hold = holdOf(mover.swing);
  const to = ramp(p, 0, STOOP_DOWN);
  for (const side of hold.both ? (['l', 'r'] as const) : [hold.side]) {
    handTo(rig, side, onTheLine(side, hold.apart, t), to, elbowDown(side));
  }
}

/**
 * Where the hand lets the load go on to its place, from the joints as they
 * are: over the shoulder of its own side to behind it, for a frame or a bare
 * back; over the tub at its own side, or under the ends of the cords there.
 * And a spot the hand passes on the way there from the top of the line.
 */
function places(
  rig: Rig,
  mover: Mover,
  side: Side,
  stood: THREE.Quaternion,
): {place: THREE.Vector3; by: THREE.Vector3} {
  const s = sign(side);
  if (cradled(mover)) {
    const place = cradleSpot(rig, holdOf(mover.swing), stood);
    return {place, by: place.clone().add(vec(0, 0.02, 0.08))};
  }
  if (poled(mover)) {
    const chest = rig.where('spine_03');
    // The pole turns with the chest it lies on: `stood` is how the chest
    // was turned standing.
    const turned = rig.quaternion('spine_03').multiply(stood.clone().invert());
    const from = (x: number, y: number, z: number): THREE.Vector3 =>
      vec(x, y, z).applyQuaternion(turned).add(chest);
    // The tubs' middles are 0.58 to each side and 0.055 behind the joint
    // (unitKit.ts). Into a tub the load comes over the rim, 0.51 under the
    // joint, and under the bar: the hand is on top of it, so it is high
    // until it is over the tub.
    const tubs = mover.carries === 'tubs';
    return {
      place: from(s * 0.58, tubs ? -0.3 : -0.4, -0.055),
      by: from(s * 0.5, tubs ? 0.15 : -0.1, 0.32),
    };
  }
  const shoulder = rig.where(`upperarm_${side}`);
  return {
    place: shoulder.clone().add(vec(s * 0.06, 0.12, -0.24)),
    by: shoulder.clone().add(vec(s * 0.2, 0.62, 0.1)),
  };
}

/**
 * With a load in hand, `v` of the way from standing with it in its place to
 * down with it at the foot of the line ahead.
 */
export function hoisting(rig: Rig, v: number, mover: Mover): void {
  const t = Math.min(1, Math.max(0, (v - HOIST_ROUND) / (1 - HOIST_ROUND)));
  // Of the way round from its place to the top of the line.
  const u = ramp(v, HOIST_HELD, HOIST_ROUND);
  const back = ramp(v, 0, HOIST_DOWN);
  const stood = rig.quaternion('spine_03').clone();
  // Held in the arms it comes straight down before one, turned nowhere and
  // by no head.
  const arms = cradled(mover);
  getDown(
    rig,
    mover,
    back,
    t,
    arms ? 0 : back * (1 - u),
    arms ? 0 : Math.sin(Math.PI * u),
  );
  const hold = holdOf(mover.swing);
  const {side} = hold;
  const {place, by} = places(rig, mover, side, stood);
  const top = onTheLine(side, hold.apart, 0);
  // Round by the spot between them, not through the head.
  const spot =
    v >= HOIST_ROUND
      ? onTheLine(side, hold.apart, t)
      : place
          .clone()
          .multiplyScalar((1 - u) * (1 - u))
          .addScaledVector(by, 2 * u * (1 - u))
          .addScaledVector(top, u * u);
  const s = sign(side);
  // The elbow up and forward for what is behind the shoulder.
  const elbow = poled(mover)
    ? elbowDown(side)
    : arms
      ? elbowUnder(side)
      : vec(s, mix(0.5, -0.6, u), mix(0.7, -0.4, u));
  handTo(rig, side, spot, arms ? 1 : back, elbow);
  // Into the arm it is the one hand's: the other keeps what it has.
  if (!hold.both || arms) return;
  // The other hand helps it up, and leaves it as it goes over the shoulder.
  const other: Side = side === 'l' ? 'r' : 'l';
  const helps = v >= HOIST_ROUND ? 1 : ramp(u, 0.35, 0.8);
  const beside = spot.clone().add(vec(sign(other) * 2 * hold.apart, 0, 0));
  handTo(
    rig,
    other,
    beside,
    helps >= 1 ? 1 : Math.min(helps, 0.999),
    elbowDown(other),
  );
}
