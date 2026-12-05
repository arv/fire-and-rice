/** Taking a load up and setting one down: that the hand is where the view
 * draws the load, and that the two clips meet where the load changes hands. */
import {describe, expect, it} from 'vitest';
import CARRIERS from '../../../tools/art/designs/units/carrier.ts';
import WORKERS from '../../../tools/art/designs/units/worker.ts';
import {
  heldAt,
  hoistFor,
  hoisting,
  HOIST_DOWN,
  HOIST_HELD,
  HOIST_ROUND,
  HOIST_SECONDS,
  holdOf,
  lookOf,
  settled,
  shareAt,
  stoopFor,
  stooping,
  STOOP_BOTTOM,
  STOOP_REACH,
  STOOP_SECONDS,
  STOOP_TOP,
  turned,
} from './carryClips.ts';
import {workStyles, type Mover} from './clips.ts';
import {rigOf, type Rig} from './rig.ts';
import {BONES, standIn} from './standIn.ts';

interface Bearer {
  rig: Rig;
  mover: Mover;
  /** Back as it stands, before each pose. */
  rest: () => void;
}

/** One of the designs, with the arms it has free. */
function bearer(key: string, swing: Mover['swing']): Bearer {
  const recipe = [...CARRIERS, ...WORKERS].find(r => r.key === key)!;
  const root = standIn(recipe);
  const rig = rigOf(root);
  const stood = BONES.map(name => {
    const bone = root.getObjectByName(name)!;
    return {
      bone,
      position: bone.position.clone(),
      quaternion: bone.quaternion.clone(),
    };
  });
  const works = workStyles(key);
  return {
    rig,
    mover: {
      role: 'civilian',
      work: works[0]!,
      works,
      swing,
      tool: undefined,
      carries: lookOf(key),
    },
    rest: () => {
      for (const {bone, position, quaternion} of stood) {
        bone.position.copy(position);
        bone.quaternion.copy(quaternion);
      }
      root.updateMatrixWorld(true);
    },
  };
}

/** Every way of carrying: the frame with both hands free, the pole with
 * both on the bar, and a worker whose right hand has its tool. */
const BEARERS: readonly [string, Mover['swing']][] = [
  ['carrier', {l: 1, r: 1}],
  ['carrierPole', {l: 0, r: 0}],
  ['carrierSling', {l: 0, r: 0}],
  ['woodcutter', {l: 1, r: 0}],
];

/** Tops of loads, in metres: on the ground, on a low pile, on a high one. */
const HEIGHTS = [STOOP_BOTTOM, 0.3, 0.5, 0.7, STOOP_TOP];

const JOINTS = [
  'pelvis',
  'spine_03',
  'head',
  'hand_l',
  'hand_r',
  'lowerarm_l',
  'lowerarm_r',
  'foot_l',
  'foot_r',
];

describe('taking a load up and setting one down', () => {
  it('has the hand on the load where it lies, with empty hands and with it', () => {
    for (const [key, swing] of BEARERS) {
      const {rig, mover, rest} = bearer(key, swing);
      const {side, apart} = holdOf(swing);
      const x = side === 'l' ? apart : -apart;
      for (const height of HEIGHTS) {
        for (const pose of [
          () => stooping(rig, stoopFor(height), mover),
          () => hoisting(rig, hoistFor(height), mover),
        ]) {
          rest();
          pose();
          const wrist = rig.where(`hand_${side}`);
          const off = Math.hypot(
            wrist.x - x,
            wrist.y - height,
            wrist.z - STOOP_REACH,
          );
          // Within a finger's breadth: the arm reaches it.
          expect(off, `${key} at ${height}`).toBeLessThan(0.02);
        }
      }
    }
  });

  it('is the same pose in both where the load changes hands', () => {
    for (const [key, swing] of BEARERS) {
      const {rig, mover, rest} = bearer(key, swing);
      for (const height of HEIGHTS) {
        rest();
        stooping(rig, stoopFor(height), mover);
        const empty = JOINTS.map(joint => rig.where(joint));
        rest();
        hoisting(rig, hoistFor(height), mover);
        JOINTS.forEach((joint, i) => {
          const gap = rig.where(joint).distanceTo(empty[i]!);
          expect(gap, `${key} ${joint} at ${height}`).toBeLessThan(1e-4);
        });
      }
    }
  });

  it('stands as it stood at either end', () => {
    for (const [key, swing] of BEARERS) {
      const {rig, mover, rest} = bearer(key, swing);
      rest();
      const stood = JOINTS.map(joint => rig.where(joint));
      for (const pose of [
        () => stooping(rig, 0, mover),
        () => hoisting(rig, 0, mover),
      ]) {
        rest();
        pose();
        JOINTS.forEach((joint, i) => {
          const gap = rig.where(joint).distanceTo(stood[i]!);
          expect(gap, `${key} ${joint}`).toBeLessThan(1e-4);
        });
      }
    }
  });

  it('moves the hand a little for a little of the clip', () => {
    // Nothing leaps between two frames of the bake: the load is in that
    // hand.
    for (const [key, swing] of BEARERS) {
      const {rig, mover, rest} = bearer(key, swing);
      const {side} = holdOf(swing);
      const steps = 64;
      let last = null;
      for (let i = 0; i <= steps; i++) {
        rest();
        hoisting(rig, i / steps, mover);
        const wrist = rig.where(`hand_${side}`);
        if (last) {
          expect(wrist.distanceTo(last), `${key} at ${i}`).toBeLessThan(0.12);
        }
        last = wrist;
      }
    }
  });

  it('keeps the load in the hand from its place to the pile', () => {
    expect(settled(0)).toBe(1);
    expect(settled(HOIST_DOWN)).toBe(1);
    expect(settled(HOIST_HELD)).toBe(0);
    expect(settled(1)).toBe(0);
    // Turned the way it lies only once it is round to the front.
    expect(turned(HOIST_HELD)).toBe(1);
    expect(turned(HOIST_ROUND)).toBe(0);
    for (const height of HEIGHTS) {
      expect(settled(hoistFor(height))).toBe(0);
      expect(turned(hoistFor(height))).toBe(0);
    }
  });

  it('holds a clip at the share of it that was baked there', () => {
    for (const seconds of [STOOP_SECONDS, HOIST_SECONDS]) {
      for (const share of [0, 0.1, 0.42, 0.74, 1]) {
        expect(shareAt(heldAt(share, seconds), seconds)).toBeCloseTo(share, 9);
      }
      // Short of the clip's end, which is its first frame again.
      expect(heldAt(1, seconds)).toBeLessThan(1);
    }
  });
});
