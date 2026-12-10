/**
 * The clips of whoever takes up a watchtower's bow: the design is drawn at
 * full draw (tools/art/designs/units/archer.ts), so every clip starts there
 * and lets the bow down from it.
 */
import * as THREE from 'three';
import {mix, ramp, vec, type Side} from './poseHelpers.ts';
import type {Rig} from './rig.ts';

/** One shot, from the loose to the next: the sim's beat between arrows
 * (`TOWER_ARROW_TICKS` in src/sim/defs/combat.ts). */
export const SHOOT_SECONDS = 2;
/** Of a shot, the moment the arrow leaves the string. The arrow is in the
 * air the rest of the beat and lands as the sim strikes, at 0. */
export const LOOSE = 0.8;

/** Where each hand is let down to, from the design's drawn pose, in metres
 * (left, up, ahead) of where it is drawn; and where the elbows go. */
const REST_L = vec(0.12, -0.42, -0.28);
const REST_R = vec(-0.12, -0.55, -0.02);
const DRAWN_POLE_R = vec(-1, 0.25, -0.9);
const REST_POLE = (side: Side): THREE.Vector3 =>
  vec(side === 'l' ? 1 : -1, -0.6, -0.4);
/** How far the drawing hand flies back past the cheek at the loose. */
const FOLLOW = vec(-0.1, 0.02, -0.12);
/** The nock: the drawing hand comes to the bow's grip. */
const NOCK = vec(0.02, -0.02, 0.04);

/** Each hand `drawn` of the way from let down to at full draw, the right
 * hand `flown` of the way on past the cheek, and `nocking` of the way to
 * the string at the grip. */
function arms(rig: Rig, drawn: number, flown = 0, nocking = 0): void {
  const bowHand = rig.where('hand_l');
  const drawHand = rig.where('hand_r');
  const grip = rig.quaternion('hand_l').clone();
  const restL = bowHand.clone().add(REST_L);
  const restR = drawHand.clone().add(REST_R);
  const left = restL.clone().lerp(bowHand, drawn);
  let right = restR
    .clone()
    .lerp(drawHand, drawn)
    .addScaledVector(FOLLOW, flown);
  right = right.lerp(left.clone().add(NOCK), nocking);
  if (drawn < 1) {
    rig.reach('upperarm_l', 'lowerarm_l', 'hand_l', left, REST_POLE('l'));
  }
  if (drawn < 1 || flown > 0 || nocking > 0) {
    const pole = REST_POLE('r').lerp(DRAWN_POLE_R, drawn).normalize();
    rig.reach('upperarm_r', 'lowerarm_r', 'hand_r', right, pole);
  }
  // The bow stands upright however the arm comes.
  rig.orient('hand_l', grip);
}

/** How far ahead of the string the grip is, braced, in metres
 * (tools/art/blender/bowAndArrow.py), and how far into the drawing hand
 * from its wrist the string is held. */
const BRACED = 0.21;
const THUMB = 0.07;

/**
 * The string's nocking point, and the arrow on it (tools/art/lib/bow.ts):
 * `pull` of the way from where the braced string has it to the drawing
 * hand, the arrow shown or not, and always pointing at the grip.
 */
function nock(rig: Rig, pull: number, arrow: boolean): void {
  const rest = rig.where('nock');
  const way = new THREE.Vector3(0, 0, 1).applyQuaternion(
    rig.quaternion('nock'),
  );
  const grip = rest.clone().addScaledVector(way, BRACED);
  const hand = rig.where('hand_r');
  hand.addScaledVector(grip.clone().sub(hand).normalize(), THUMB);
  const at = rest.lerp(hand, pull);
  const turn = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    grip.sub(at).normalize(),
  );
  // Not shown, it is made too small to see, at the string.
  const size = arrow ? 1 : 1e-4;
  rig.place(
    'nock',
    new THREE.Matrix4().compose(at, turn, new THREE.Vector3(size, size, size)),
  );
}

/** Standing at the rail, the bow let down, looking out, no arrow on the
 * string. */
export function bowIdle(rig: Rig, t: number): void {
  const over = Math.sin(t * Math.PI * 2);
  rig.turn('spine_03', 'x', 2 + 1.2 * over);
  rig.turn('head', 'y', 16 * over);
  arms(rig, 0);
  nock(rig, 0, false);
}

/** One shot: the arrow nocked, the bow raised and drawn, held, loosed, and
 * the follow-through, which the next shot lets down from. */
export function shoot(rig: Rig, t: number): void {
  // Let down after the last loose, and the next arrow taken to the string.
  const down = 1 - ramp(t, 0, 0.18);
  const nocking = ramp(t, 0.12, 0.24) * (1 - ramp(t, 0.3, 0.42));
  const raised = ramp(t, 0.3, 0.6);
  // At the loose the hand springs back; it is let down from there.
  const flown = t >= LOOSE ? ramp(t, LOOSE, LOOSE + 0.04) : down > 0 ? down : 0;
  const drawn = Math.max(raised, down);
  // Leaning into the draw.
  rig.turn('spine_02', 'y', mix(0, -8, drawn));
  rig.turn('spine_03', 'x', mix(2, -3, drawn));
  arms(rig, drawn, flown, nocking);
  // The arrow is on the string from the nock to the loose, and the string
  // comes back with the drawing hand as the bow is raised, until it is let
  // go.
  const loosed = t >= LOOSE;
  nock(rig, loosed ? 0 : raised, t >= 0.22 && !loosed);
}
