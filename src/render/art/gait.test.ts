/** Feet that stay where they are put. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {clipsFor, type Mover, type Role} from './clips.ts';
import {
  cycleTiles,
  GAITS,
  LONG_GAITS,
  longName,
  longShare,
  RUN_FROM,
  stepsAt,
  WALK_UNDER,
  type GaitName,
} from './gait.ts';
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
  works: ['tend'],
  swing: {l: free, r: free},
});

/** The world place of a point fixed to the foot, `at` where it is as the
 * rig stands (`rest` undoes the foot's matrix then), with the foot where
 * `posed` puts it. */
function onFoot(
  posed: THREE.Matrix4,
  rest: THREE.Matrix4,
  at: THREE.Vector3,
): THREE.Vector3 {
  return at.clone().applyMatrix4(rest).applyMatrix4(posed);
}

/** `a` and `b` blended `u` of the way, element by element, as the crowd's
 * shader blends two rows. */
function blended(a: THREE.Matrix4, b: THREE.Matrix4, u: number): THREE.Matrix4 {
  const out = a.clone();
  for (let i = 0; i < 16; i++) {
    out.elements[i] = a.elements[i]! + (b.elements[i]! - a.elements[i]!) * u;
  }
  return out;
}

describe('a foot on the ground', () => {
  // Each gait at its short stride, its long one, and blended half way, as
  // it is drawn between the two.
  const cases: [Role, GaitName][] = [
    ['civilian', 'walk'],
    ['civilian', 'run'],
    ['civilian', 'haul'],
    ['civilian', 'haulRun'],
    ['ashigaru', 'run'],
    ['ashigaru', 'charge'],
    ['musketeer', 'walk'],
    ['musketeer', 'run'],
  ];
  const strides = cases.flatMap(([role, name]) =>
    [0, 0.5, 1].map(long => [role, name, long] as const),
  );
  it.each(strides)(
    'stays put in a %s’s %s, %s of the way to its long stride',
    (role, name, long) => {
      const rig = person();
      rig.reset();
      const clips = clipsFor(rig, mover(role, role === 'civilian' ? 1 : 0));
      const short = clips.find(c => c.name === name)!;
      const far = clips.find(c => c.name === longName(name))!;
      const cycle = cycleTiles(name, long)! * METRES_PER_TILE;
      // A blend keeps a foot down only if both strides put it down together.
      expect(LONG_GAITS[name].duty).toBe(GAITS[name].duty);
      const duty = GAITS[name].duty;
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
      const marks = sole.map(points =>
        points.map(() => [] as (number | null)[]),
      );
      for (let i = 0; i < frames; i++) {
        const t = i / frames;
        short.pose(t);
        const near = (['l', 'r'] as const).map(side =>
          rig.matrix(`foot_${side}`),
        );
        far.pose(t);
        const away = (['l', 'r'] as const).map(side =>
          rig.matrix(`foot_${side}`),
        );
        for (const f of [0, 1]) {
          let low = Infinity;
          const posed = blended(near[f]!, away[f]!, long);
          for (const [p, at] of sole[f]!.entries()) {
            const point = onFoot(posed, rests[f]!, at);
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
        expect(down.filter(Boolean).length / frames).toBeGreaterThan(
          duty - 0.06,
        );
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
    },
  );
});

describe('a leg that is down', () => {
  // The hips ride as high as the legs reach: a walker's leg is near straight
  // under him, and a runner lands on a bent knee and sinks. Held lower, every
  // gait is drawn in a crouch.
  // The spearman's charge is a soldier's clip; every other gait a civilian's.
  const gaits = Object.keys(GAITS) as GaitName[];
  const strides = gaits.flatMap(name =>
    [name, longName(name)].map(clip => [name, clip] as const),
  );
  /** Degrees a knee is bent from straight. */
  const knee = (rig: Rig, side: 'l' | 'r'): number => {
    const hip = rig.where(`thigh_${side}`);
    const at = rig.where(`calf_${side}`);
    const ankle = rig.where(`foot_${side}`);
    return 180 - THREE.MathUtils.radToDeg(hip.sub(at).angleTo(ankle.sub(at)));
  };
  it.each(strides)('is not crouched on in a %s (%s)', (name, clip) => {
    const rig = person();
    rig.reset();
    const standing = rig.where('pelvis').y;
    // The arm's carry is baked only for a trade that brings loads in it.
    const who =
      name === 'charge'
        ? mover('ashigaru', 0)
        : {...mover('civilian', 1), cradles: name === 'cradle'};
    const posed = clipsFor(rig, who).find(c => c.name === clip)!;
    const running = GAITS[name].duty < 0.5;
    const frames = 64;
    let bent = 0;
    let highest = -Infinity;
    for (let i = 0; i < frames; i++) {
      const t = i / frames;
      // The left foot is down from the start of the cycle for its duty.
      // From the heel coming down until it starts to rise: past that the knee
      // bends to let it go.
      if (t >= GAITS[name].duty * 0.75) continue;
      posed.pose(t);
      highest = Math.max(highest, rig.where('pelvis').y);
      bent = Math.max(bent, knee(rig, 'l'));
    }
    expect(bent).toBeLessThan(running ? 62 : 45);
    // Over the foot, a walker is about as tall as standing.
    if (!running) expect(standing - highest).toBeLessThan(0.03);
  });
});

describe('the slowest run', () => {
  // Somebody breaks into a run at RUN_FROM, and keeps running down to
  // WALK_UNDER. A run's shortest stride played slower than people step at
  // that pace hangs in the air between steps: it floats.
  it.each(['run', 'haulRun'] as const)(
    'takes at least four fifths of the steps a %s calls for there',
    name => {
      for (const pace of [RUN_FROM, WALK_UNDER]) {
        const v = pace * METRES_PER_TILE;
        const taken = (2 * pace) / cycleTiles(name, longShare(name, pace))!;
        expect(
          taken / stepsAt(name, v),
          `${pace} tiles a second`,
        ).toBeGreaterThan(0.8);
      }
    },
  );
});

describe('a person standing', () => {
  // Whoever has nothing to do stands still: the weight goes over from one
  // foot to the other, but the feet stay where they are, or the whole person
  // is drawn sliding to and fro on the spot.
  it.each(['civilian', 'ashigaru', 'musketeer'] as const)(
    'keeps the feet of a waiting %s where they are',
    role => {
      const rig = person();
      const idle = clipsFor(rig, mover(role)).find(c => c.name === 'idle')!;
      const frames = 60;
      for (const side of ['l', 'r'] as const) {
        const at: THREE.Vector3[] = [];
        for (let i = 0; i < frames; i++) {
          idle.pose(i / frames);
          at.push(rig.where(`foot_${side}`));
        }
        const drift = Math.max(...at.map(p => p.distanceTo(at[0]!)));
        // Within a few millimetres.
        expect(drift, `${side} foot`).toBeLessThan(0.003);
      }
    },
  );
});
