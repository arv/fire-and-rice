import type * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {makePaintedWoods} from './paintedTrees.ts';
import {STEMS, stemsAt} from './trunks.ts';

/**
 * Where the edges of a tree's bark cross the level `y`. Bark is what is
 * painted from the bark's quarter of the sheet (paintedTrees.ts).
 */
function cut(tree: THREE.BufferGeometry, y: number): [number, number][] {
  const flat = tree.toNonIndexed();
  const positions = flat.getAttribute('position').array;
  const uv = flat.getAttribute('uv').array;
  const bark = (corner: number): boolean =>
    [uv[corner * 2]!, uv[corner * 2 + 1]!].every(v => v > 0.5 && v < 0.96);
  const out: [number, number][] = [];
  for (let i = 0; i < positions.length; i += 9) {
    if (![0, 1, 2].every(k => bark(i / 3 + k))) continue;
    for (const [a, b] of [
      [0, 3],
      [3, 6],
      [6, 0],
    ] as const) {
      const ya = positions[i + a + 1]!;
      const yb = positions[i + b + 1]!;
      if (ya < y === yb < y) continue;
      const t = (y - ya) / (yb - ya);
      out.push([
        positions[i + a]! + (positions[i + b]! - positions[i + a]!) * t,
        positions[i + a + 2]! +
          (positions[i + b + 2]! - positions[i + a + 2]!) * t,
      ]);
    }
  }
  return out;
}

describe('the stems of the painted trees, as numbers', () => {
  const {trees} = makePaintedWoods();

  it('lists one set of stems for each species painted', () => {
    expect(STEMS).toHaveLength(trees.length);
  });

  // Where an axe meets a tree of any size: below every crown and bough.
  it.each([0.06, 0.1, 0.14, 0.19])(
    'has the bark where it is drawn, %f of the way up',
    y => {
      for (const n of STEMS.keys()) {
        const drawn = cut(trees[n]!, y);
        expect(drawn.length).toBeGreaterThan(0);
        const stood = stemsAt(n, y);
        // Each place bark is drawn is on the outline of a stem; but that a
        // cane's joints are rings that stand a little proud of it.
        let on = 0;
        for (const [x, z] of drawn) {
          const off = Math.min(
            ...stood.map(s => {
              const far = Math.hypot(x - s.x, z - s.z);
              return Math.abs(s.edge(Math.atan2(x - s.x, z - s.z)) - far);
            }),
          );
          expect(off).toBeLessThan(n === 5 ? 0.008 : 1e-5);
          if (off < 1e-5) on++;
        }
        // Each side of each stem is cut twice or more.
        expect(on).toBeGreaterThanOrEqual(stood.length * 10);
        for (const s of stood) {
          // And the outline is nowhere far from round.
          for (let a = 0; a < 6.28; a += 0.1) {
            expect(s.edge(a) / s.radius).toBeGreaterThan(0.6);
            expect(s.edge(a) / s.radius).toBeLessThan(1.5);
          }
        }
      }
    },
  );
});
