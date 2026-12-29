import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {WATER_SURFACE} from './heights.ts';
import {mirrorCamera, reflectionShare} from './reflection.ts';

/** Eyes round a spot by the water, near and far, one with its view set off to
 * one side, as the menu's is. */
function eyes(): THREE.PerspectiveCamera[] {
  const out: THREE.PerspectiveCamera[] = [];
  for (const [x, y, z] of [
    [10, 9, 22],
    [2, 3, 14],
    [21, 12, 3],
  ] as const) {
    for (const aside of [0, 0.4]) {
      const camera = new THREE.PerspectiveCamera(35, 1.6, 0.5, 900);
      camera.position.set(x, y, z);
      camera.lookAt(10, 0, 10);
      if (aside > 0)
        camera.setViewOffset(1600, 1000, aside * 800, 0, 1600, 1000);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      out.push(camera);
    }
  }
  return out;
}

/** Things standing round there, their heights over the water. */
const THINGS = [0.1, 0.8, 2.5].flatMap(up =>
  [8, 10, 12].flatMap(x =>
    [7, 10, 12].map(z => new THREE.Vector3(x, WATER_SURFACE + up, z)),
  ),
);

function mirrored(camera: THREE.PerspectiveCamera): {
  mirror: THREE.PerspectiveCamera;
  at: THREE.Matrix4;
} {
  const mirror = new THREE.PerspectiveCamera();
  const at = new THREE.Matrix4();
  mirrorCamera(camera, mirror, at);
  return {mirror, at};
}

/** Where a camera draws a point, in clip space. */
function drawn(camera: THREE.Camera, p: THREE.Vector3): THREE.Vector4 {
  return new THREE.Vector4(p.x, p.y, p.z, 1)
    .applyMatrix4(camera.matrixWorldInverse)
    .applyMatrix4(camera.projectionMatrix);
}

describe('the reflection in the water', () => {
  it('shows a thing where light from it glances off the water to the eye', () => {
    for (const camera of eyes()) {
      const {mirror, at} = mirrored(camera);
      for (const p of THINGS) {
        // Light leaves the water as steeply as it came, so of the way from
        // the eye's foot to the thing's, the share the eye's height has.
        const eye = camera.position;
        const high = eye.y - WATER_SURFACE;
        const share = high / (high + p.y - WATER_SURFACE);
        const glance = new THREE.Vector3(
          eye.x + (p.x - eye.x) * share,
          WATER_SURFACE,
          eye.z + (p.z - eye.z) * share,
        );
        const looked = glance.applyMatrix4(at);
        const clip = drawn(mirror, p);
        expect(looked.x).toBeCloseTo((clip.x / clip.w + 1) / 2, 6);
        expect(looked.y).toBeCloseTo((clip.y / clip.w + 1) / 2, 6);
      }
    }
  });

  it('has a place in its picture for all the water in view', () => {
    for (const camera of eyes()) {
      const {at} = mirrored(camera);
      for (const x of [-1, 0, 1]) {
        for (const y of [-1, 0]) {
          const ray = new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2(x, y), camera);
          const water = new THREE.Plane(
            new THREE.Vector3(0, 1, 0),
            -WATER_SURFACE,
          );
          const spot = ray.ray.intersectPlane(water, new THREE.Vector3())!;
          const {x: u, y: v} = spot.applyMatrix4(at);
          expect(Math.abs(u - 0.5)).toBeLessThan(0.5 + 1e-6);
          expect(Math.abs(v - 0.5)).toBeLessThan(0.5 + 1e-6);
        }
      }
    }
  });

  it('draws nothing that is under the water, and all that is over it', () => {
    for (const camera of eyes()) {
      const {mirror} = mirrored(camera);
      for (const p of THINGS) {
        const over = drawn(mirror, p);
        expect(over.z).toBeGreaterThan(-over.w);
        const under = drawn(mirror, p.clone().setY(WATER_SURFACE - 0.1));
        expect(under.z).toBeLessThan(-under.w);
      }
    }
  });

  it('keeps every face the way round it was', () => {
    for (const camera of eyes()) {
      expect(mirrored(camera).mirror.matrixWorld.determinant()).toBeCloseTo(1);
    }
  });

  it('is gone from far off, and whole where a match begins', () => {
    expect(reflectionShare(13)).toBe(1);
    expect(reflectionShare(36)).toBe(0);
  });
});
