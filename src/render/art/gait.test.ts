/** Feet that stay where they are put. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {clipsFor, type Mover, type Role} from './clips.ts';
import {cycleTiles, GAITS} from './gait.ts';
import {rigOf, type Rig} from './rig.ts';

/** A skeleton of the pack's people, as they stand (in metres, facing +z):
 * the joints a walk moves, where the designs have them. */
const JOINTS: readonly [string, string | null, number, number, number][] = [
  ['pelvis', null, 0, 0.876, 0],
  ['spine_01', 'pelvis', 0, 0.98, -0.01],
  ['spine_02', 'spine_01', 0, 1.15, -0.02],
  ['spine_03', 'spine_02', 0, 1.337, -0.033],
  ['neck_01', 'spine_03', 0, 1.47, -0.02],
  ['head', 'neck_01', 0, 1.569, -0.005],
  ['thigh_l', 'pelvis', 0.099, 0.832, -0.02],
  ['calf_l', 'thigh_l', 0.112, 0.432, -0.02],
  ['foot_l', 'calf_l', 0.114, 0.056, -0.037],
  ['ball_l', 'foot_l', 0.114, -0.003, 0.06],
  ['upperarm_l', 'spine_03', 0.191, 1.39, -0.048],
  ['lowerarm_l', 'upperarm_l', 0.25, 1.11, -0.06],
  ['hand_l', 'lowerarm_l', 0.314, 0.797, -0.008],
];

function person(): Rig {
  const root = new THREE.Group();
  const placed = new Map<string, {bone: THREE.Bone; at: THREE.Vector3}>();
  const mirrored = JOINTS.filter(([name]) => name.endsWith('_l')).map(
    ([name, parent, x, y, z]) =>
      [
        name.replace(/_l$/, '_r'),
        parent!.replace(/_l$/, '_r'),
        -x,
        y,
        z,
      ] as const,
  );
  for (const [name, parent, x, y, z] of [...JOINTS, ...mirrored]) {
    const bone = new THREE.Bone();
    bone.name = name;
    const at = new THREE.Vector3(x, y, z);
    const above = parent ? placed.get(parent) : undefined;
    bone.position.copy(at).sub(above?.at ?? new THREE.Vector3());
    (above?.bone ?? root).add(bone);
    placed.set(name, {bone, at});
  }
  return rigOf(root);
}

const mover = (role: Role, free = 1): Mover => ({
  role,
  work: 'tend',
  swing: {l: free, r: free},
});

/** The world place of a point fixed to the foot, `at` where it is as the
 * rig stands (`rest` undoes the foot's matrix then), while the rig is
 * posed. */
function onFoot(
  rig: Rig,
  side: 'l' | 'r',
  rest: THREE.Matrix4,
  at: THREE.Vector3,
): THREE.Vector3 {
  return at
    .clone()
    .applyMatrix4(rest)
    .applyMatrix4(rig.matrix(`foot_${side}`));
}

describe('a foot on the ground', () => {
  const cases: [Role, string][] = [
    ['civilian', 'walk'],
    ['civilian', 'run'],
    ['civilian', 'haul'],
    ['civilian', 'haulRun'],
    ['ashigaru', 'run'],
    ['ashigaru', 'charge'],
    ['musketeer', 'walk'],
  ];
  it.each(cases)('stays put in a %s’s %s', (role, name) => {
    const rig = person();
    rig.reset();
    const clip = clipsFor(rig, mover(role, role === 'civilian' ? 1 : 0)).find(
      c => c.name === name,
    )!;
    const cycle = cycleTiles(name)! * METRES_PER_TILE;
    const duty = GAITS[name as keyof typeof GAITS].duty;
    rig.reset();
    const rests = (['l', 'r'] as const).map(side =>
      rig.matrix(`foot_${side}`).invert(),
    );
    // The heel, and the ball of the foot, on the ground.
    const sole = (['l', 'r'] as const).map(side => {
      const ankle = rig.where(`foot_${side}`);
      return [
        ankle
          .clone()
          .setY(0)
          .setZ(ankle.z - 0.045),
        rig.where(`ball_${side}`).setY(0),
      ];
    });
    const frames = 96;
    // Where in the world each point of each foot's sole is, at each frame,
    // while it is on the ground.
    const marks = sole.map(points => points.map(() => [] as (number | null)[]));
    for (let i = 0; i < frames; i++) {
      const t = i / frames;
      clip.pose(t);
      for (const [f, side] of (['l', 'r'] as const).entries()) {
        let low = Infinity;
        for (const [p, at] of sole[f]!.entries()) {
          const point = onFoot(rig, side, rests[f]!, at);
          low = Math.min(low, point.y);
          // The walker has come t cycles on.
          marks[f]![p]![i] = point.y < 0.004 ? point.z + cycle * t : null;
        }
        // Nothing goes into the ground.
        expect(low).toBeGreaterThan(-0.004);
      }
    }
    for (const points of marks) {
      const down = points[0]!.map((_, i) => points.some(p => p[i] !== null));
      // Down for as long as the gait has it down.
      expect(down.filter(Boolean).length / frames).toBeGreaterThan(duty - 0.06);
      for (const at of points) {
        // Each time it is down, from a frame it is not, round the end of the
        // clip, which is a cycle on.
        const from = at.findIndex(w => w === null);
        let run: number[] = [];
        const spreads: number[] = [];
        for (let k = 1; k <= frames; k++) {
          const i = (from + k) % frames;
          const w = at[i];
          if (w === null || w === undefined) {
            if (run.length) spreads.push(Math.max(...run) - Math.min(...run));
            run = [];
          } else run.push(w + (from + k >= frames ? cycle : 0));
        }
        // Within a centimetre.
        for (const spread of spreads) expect(spread).toBeLessThan(0.01);
      }
    }
  });
});
