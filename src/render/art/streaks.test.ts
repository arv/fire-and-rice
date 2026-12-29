/** The streaks behind arrows and blows: where they lie, and when there are
 * none. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {arrowAt} from '../arrows.ts';
import {Fog} from '../fog.ts';
import {bakePoses} from '../walker/bakeBones.ts';
import {LOOSE} from './archerClips.ts';
import {onPath, Streaks, streaking, swingOf, weaponEnd} from './streaks.ts';

const LENGTH = 3;
/** Seconds the blow takes, in a clip of one: from half way. */
const CUT = 0.1;

/** A weapon three metres up from the hand at the origin, still for half a second,
 * then swung down a quarter turn, then brought slowly back. Gripped at its lower
 * end, or `reversed`, at its upper. */
function weapon(reversed = false) {
  const bone = new THREE.Bone();
  const root = new THREE.Group();
  root.add(bone);
  root.updateMatrixWorld(true);
  const bake = bakePoses(
    root,
    new THREE.Skeleton([new THREE.Bone(), bone]),
    [
      {
        name: 'fight',
        duration: 1,
        pose: t => {
          const down = THREE.MathUtils.clamp((t - 0.5) / CUT, 0, 1);
          const back = THREE.MathUtils.clamp((t - 0.65) / 0.35, 0, 1);
          const u = down - back;
          bone.rotation.x = (u * Math.PI) / 2;
        },
      },
    ],
    40,
  );
  const [low, high] = reversed ? [-LENGTH, 0] : [0, LENGTH];
  const geometry = new THREE.BufferGeometry();
  const attribute = (values: number[], size: number) =>
    new THREE.BufferAttribute(new Float32Array(values), size);
  // The last is the body's, further off than either end.
  geometry.setAttribute(
    'position',
    attribute([0, low, 0, 0, (low + high) / 2, 0, 0, high, 0, 0, 9, 0], 3),
  );
  geometry.setAttribute(
    'skinIndex',
    attribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], 4),
  );
  geometry.setAttribute(
    'skinWeight',
    attribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  return {bake, geometry, clip: bake.clips[0]!};
}

/** The corners of the ribbons drawn, with how much of each is seen. */
function corners(streaks: Streaks): {at: THREE.Vector3; alpha: number}[] {
  const {position, color, index} = {
    position: streaks.mesh.geometry.getAttribute('position'),
    color: streaks.mesh.geometry.getAttribute('color'),
    index: streaks.mesh.geometry.index!,
  };
  const used = new Set(
    [...index.array].slice(0, streaks.mesh.geometry.drawRange.count),
  );
  return [...used].map(i => ({
    at: new THREE.Vector3().fromBufferAttribute(position, i),
    alpha: color.getW(i),
  }));
}

function drawn(draw: (streaks: Streaks) => void) {
  const streaks = new Streaks(new Fog(4, 0));
  streaks.begin();
  draw(streaks);
  streaks.end();
  return {streaks, corners: corners(streaks)};
}

const HERE = new THREE.Matrix4();

function blowAt(phase: number, {much = 1, body = HERE} = {}) {
  const {bake, geometry, clip} = weapon();
  return drawn(s => s.blow(geometry, bake, clip, phase, body, much));
}

describe('weaponEnd', () => {
  it('is the end the blow moves, whichever way the weapon is held', () => {
    for (const [reversed, y] of [
      [false, LENGTH],
      [true, -LENGTH],
    ] as const) {
      const {bake, geometry, clip} = weapon(reversed);
      const end = weaponEnd(geometry, bake, clip)!;
      expect(end.tip.y).toBe(y);
      expect(Math.abs(end.inner.y)).toBeLessThan(LENGTH);
    }
  });

  it('is nothing where nothing goes with the tool', () => {
    const {bake, clip} = weapon();
    expect(weaponEnd(new THREE.BufferGeometry(), bake, clip)).toBeNull();
  });
});

describe('a swing', () => {
  const {bake, geometry, clip} = weapon();
  const swing = swingOf(bake, clip, weaponEnd(geometry, bake, clip)!);

  it('goes through every baked row, curved or straight', () => {
    for (let row = 0; row <= swing.frames; row++) {
      for (let i = 0; i < 6; i++) {
        const want = swing.path[row * 6 + i]!;
        expect(onPath(swing, row, i, true)).toBeCloseTo(want, 5);
        expect(onPath(swing, row, i, false)).toBeCloseTo(want, 5);
      }
    }
  });

  it('keeps nearer the arc of the blow between rows when curved', () => {
    // Half way between two rows in the middle of the cut.
    const off = (curved: boolean): number =>
      Math.abs(
        LENGTH -
          Math.hypot(
            onPath(swing, 21.5, 1, curved),
            onPath(swing, 21.5, 2, curved),
          ),
      );
    expect(off(true)).toBeLessThan(off(false) / 2);
  });
});

describe('the streak of a blow', () => {
  it('is not there for a weapon held still, or brought back to guard', () => {
    for (const phase of [0, 0.3, 0.5, 0.8, 0.99]) {
      expect(blowAt(phase).streaks.count).toBe(0);
    }
    expect(streaking(0)).toBe(0);
    // The spear's end as it is swung up, the quickest of the wind-ups.
    expect(streaking(19.5)).toBe(0);
  });

  it('starts at the weapon as drawn and lies where it has been', () => {
    // Between two baked rows, where the weapon is drawn off its arc.
    const {bake, geometry, clip} = weapon();
    const end = weaponEnd(geometry, bake, clip)!;
    const swing = swingOf(bake, clip, end);
    const {corners: ribbon} = blowAt(0.5875);
    const row = 0.5875 * swing.frames;
    const seen = ribbon.filter(c => c.alpha > 0);
    expect(seen.length).toBeGreaterThan(3);
    const front = seen.reduce((a, b) => (b.alpha > a.alpha ? b : a));
    expect(front.at.y).toBeCloseTo(onPath(swing, row, 1, false), 5);
    expect(front.at.z).toBeCloseTo(onPath(swing, row, 2, false), 5);
    // It falls forwards from upright, so all of the streak is above.
    for (const c of seen) {
      expect(c.at.y).toBeGreaterThanOrEqual(front.at.y - 1e-5);
      expect(c.at.z).toBeGreaterThanOrEqual(-1e-5);
      expect(Math.hypot(c.at.y, c.at.z)).toBeCloseTo(LENGTH, 0);
    }
  });

  it('goes with whoever strikes', () => {
    const body = new THREE.Matrix4().makeTranslation(5, 1, -3);
    const still = blowAt(0.58).corners;
    blowAt(0.58, {body}).corners.forEach((c, i) => {
      const want = still[i]!.at.clone().applyMatrix4(body);
      expect(c.at.distanceTo(want)).toBeLessThan(1e-4);
    });
  });

  it('is as faint as the clip that makes it', () => {
    const most = (much: number): number =>
      Math.max(0, ...blowAt(0.58, {much}).corners.map(c => c.alpha));
    expect(most(0.5)).toBeCloseTo(most(1) / 2, 5);
    expect(blowAt(0.58, {much: 0}).streaks.count).toBe(0);
  });
});

describe('the streak of an arrow', () => {
  const from = {x: 0, y: 3, z: 0};
  const to = {x: 6, y: 0, z: 4};
  const ARROW = 0.3;
  const shot = (moment: number) => drawn(s => s.arrow(from, to, moment, ARROW));

  it('is not there while the arrow is on the string, or has long struck', () => {
    // Nor before its feathers are clear of the bow.
    for (const moment of [0, LOOSE - 0.01, LOOSE, LOOSE + 0.005, 1.1]) {
      expect(shot(moment).streaks.count).toBe(0);
    }
  });

  it('lies behind the feathers and never before the bow', () => {
    for (const moment of [LOOSE + 0.02, 0.9, 0.99]) {
      const {corners: ribbon} = shot(moment);
      const {at} = arrowAt(from, to, moment)!;
      expect(ribbon.length).toBeGreaterThan(0);
      for (const c of ribbon) {
        expect(c.at.toArray().every(Number.isFinite)).toBe(true);
        const along = (c.at.x * to.x + c.at.z * to.z) / Math.hypot(to.x, to.z);
        expect(along).toBeGreaterThanOrEqual(-1e-5);
        expect(along).toBeLessThan(Math.hypot(at.x, at.z) - ARROW * 0.7);
      }
    }
  });

  it('is finite for one shot straight down', () => {
    const {corners: ribbon} = drawn(s =>
      s.arrow(from, {x: 0, y: 0, z: 0}, 0.95, ARROW),
    );
    expect(ribbon.every(c => c.at.toArray().every(Number.isFinite))).toBe(true);
  });
});

it('draws no more than it has room for', () => {
  const {streaks} = drawn(s => {
    for (let i = 0; i < 1000; i++) {
      s.arrow({x: 0, y: 3, z: 0}, {x: 6, y: 0, z: 4}, 0.9, 0.3);
    }
  });
  const room = streaks.mesh.geometry.index!.count;
  expect(streaks.mesh.geometry.drawRange.count).toBe(room);
});
