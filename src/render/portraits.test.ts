import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  PORTRAIT_EDGE,
  PORTRAIT_LINE,
  framePortrait,
  portraitCamera,
} from './portraits.ts';

/** Model boxes in the world, as building models come: low and wide, tall
 * and thin, off the origin, and one barely above the ground. */
const BOXES: Record<string, [number, number, number, number, number, number]> =
  {
    hut: [-0.5, 0, -0.5, 0.5, 0.65, 0.5],
    castle: [-1.2, 0, -1.2, 1.2, 3.3, 1.2],
    tower: [-0.3, 0, -0.3, 0.3, 2.5, 0.3],
    paddy: [-1.5, 0, -1, 1.5, 0.08, 1],
    long: [-2, 0, -0.5, 2, 0.8, 0.5],
    offset: [3, 0, -4, 4.5, 1.1, -2.5],
  };

const corners = (b: THREE.Box3): THREE.Vector3[] =>
  Array.from(
    {length: 8},
    (_, i) =>
      new THREE.Vector3(
        i & 1 ? b.max.x : b.min.x,
        i & 2 ? b.max.y : b.min.y,
        i & 4 ? b.max.z : b.min.z,
      ),
  );

/** Where a box's corners land in the framed picture, in clip space. */
function drawn(box: THREE.Box3, skirt = 0) {
  const camera = portraitCamera();
  const model = box.clone();
  model.min.y -= skirt;
  framePortrait(camera, model);
  const all = corners(box).map(c => c.clone().project(camera));
  return {
    camera,
    all,
    ground: all.filter((_, i) => !(i & 2)),
  };
}

const EPS = 1e-6;

describe('framePortrait', () => {
  for (const [name, [x0, y0, z0, x1, y1, z1]] of Object.entries(BOXES)) {
    const box = new THREE.Box3(
      new THREE.Vector3(x0, y0, z0),
      new THREE.Vector3(x1, y1, z1),
    );
    describe(name, () => {
      const {all, ground} = drawn(box);
      const xs = all.map(p => p.x);
      const ys = all.map(p => p.y);

      it('stands its foremost ground on the common ground line', () => {
        expect(Math.min(...ground.map(p => p.y))).toBeCloseTo(PORTRAIT_LINE, 5);
        expect(Math.min(...ys)).toBeGreaterThan(PORTRAIT_LINE - EPS);
      });

      it('keeps all of it inside the picture, in the middle across', () => {
        expect(Math.max(...ys)).toBeLessThan(PORTRAIT_EDGE + EPS);
        expect(Math.max(...xs.map(Math.abs))).toBeLessThan(PORTRAIT_EDGE + EPS);
        expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0, 5);
      });

      it('fills the picture to its top or its sides', () => {
        const top = PORTRAIT_EDGE - Math.max(...ys);
        const side = 2 * PORTRAIT_EDGE - (Math.max(...xs) - Math.min(...xs));
        expect(Math.min(top, side)).toBeLessThan(1e-4);
      });

      it('frames a model the same with a skirt below the ground', () => {
        const plain = drawn(box);
        const skirted = drawn(box, 0.6);
        skirted.all.forEach((p, i) => {
          expect(p.x).toBeCloseTo(plain.all[i]!.x, 6);
          expect(p.y).toBeCloseTo(plain.all[i]!.y, 6);
        });
      });
    });
  }
});
