/**
 * The shape of the pack's villager in the pose it was bound in, for what is
 * laid on it in code: where its arms and trunk run, places round its hips, and
 * which bones go with what hangs there.
 */
import * as THREE from 'three';
import {settled, type Point, type Sheet, type Weights} from './cloth.ts';

const {smoothstep} = THREE.MathUtils;

/** Where the arms and the trunk run. */
export const ARM = {y: 1.372, z: -0.048};
export const TRUNK_Z = -0.02;

/** 0 above `high` and 1 below `low`. */
export const under = (v: number, high: number, low: number): number =>
  1 - smoothstep(v, low, high);

export type BoneOf = (name: string) => number;

/** Light and dark over a colour. */
export const tone = (hex: number, k: number): THREE.Color =>
  new THREE.Color(hex).multiplyScalar(k);

/** How the trunk's outside lies over the hips and waist, for what hangs from
 * there: across and front to back. */
const HIPS = {x: 0.186, z: 0.152};

/** A place round the hips, `a` round from the front to the left and `out`
 * metres off them. A trunk is squarer than an ellipse. */
export function round(a: number, y: number, out: number): THREE.Vector3 {
  const square = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.72;
  return new THREE.Vector3(
    square(Math.sin(a)) * (HIPS.x + out),
    y,
    TRUNK_Z + square(Math.cos(a)) * (HIPS.z + out),
  );
}

/** Joins rings into a tube that is seen from outside, or from inside. */
export function tube(
  sheet: Sheet,
  rows: readonly Point[][],
  inside = false,
): void {
  const [low, high] = [rows[0]!, rows[rows.length - 1]!];
  const middle = new THREE.Vector3();
  for (const p of low) middle.addScaledVector(p.at, 1 / low.length);
  const face = new THREE.Vector3().crossVectors(
    low[1]!.at.clone().sub(low[0]!.at),
    high[0]!.at.clone().sub(low[0]!.at),
  );
  const outward = face.dot(low[0]!.at.clone().sub(middle)) > 0;
  sheet.rows(outward === inside ? rows.toReversed() : rows, true);
}

/** What hangs from the waist goes with the hips at the top and with the legs
 * lower down, each side with its own. */
export function hanging(
  bone: BoneOf,
  at: THREE.Vector3,
  follow: number,
): Weights {
  const left = smoothstep(at.x, -0.07, 0.07);
  // What reaches below the knee goes with the shin there.
  const shin = 0.75 * under(at.y, 0.56, 0.36);
  return settled([
    [bone('pelvis'), 1 - follow],
    [bone('thigh_l'), follow * left * (1 - shin)],
    [bone('thigh_r'), follow * (1 - left) * (1 - shin)],
    [bone('calf_l'), follow * left * shin],
    [bone('calf_r'), follow * (1 - left) * shin],
  ]);
}
