import * as THREE from 'three';
import {expect, it} from 'vitest';
import {joinGeometries} from './buildingKit.ts';

/** A triangle at x, its numbers kept as the pack may keep them. */
function triangle(x: number, small: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const points = [x, 0, 0, x + 1, 0, 0, x, 1, 0];
  g.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(points), 3),
  );
  g.setAttribute(
    'colour',
    small
      ? new THREE.BufferAttribute(new Uint8Array([255, 0, 255]), 1, true)
      : new THREE.BufferAttribute(new Float32Array([1, 0, 1]), 1),
  );
  g.setIndex([0, 1, 2]);
  return g;
}

it('joins baked geometries whose numbers are kept in different types', () => {
  const joined = joinGeometries([triangle(0, false), triangle(5, true)]);
  expect([...joined.index!.array]).toEqual([0, 1, 2, 3, 4, 5]);
  expect([...joined.getAttribute('colour').array]).toEqual([1, 0, 1, 1, 0, 1]);
  expect(joined.getAttribute('position').getX(3)).toBe(5);
  expect(joined.boundingBox!.max.x).toBe(6);
});
