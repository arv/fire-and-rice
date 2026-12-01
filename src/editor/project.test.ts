import {PerspectiveCamera, Vector3} from 'three';
import {describe, expect, it} from 'vitest';
import {groundToScreen} from './project.ts';

describe('groundToScreen', () => {
  it('agrees with a camera looking down at the ground at an angle', () => {
    const camera = new PerspectiveCamera(35, 1.5, 0.5, 900);
    camera.position.set(100, 80, 160);
    camera.lookAt(100, 0, 104);
    camera.updateMatrixWorld();
    const cornerAt = (u: number, v: number) => {
      const through = new Vector3(u * 2 - 1, 1 - v * 2, 0.5).unproject(camera);
      const way = through.sub(camera.position);
      const t = -camera.position.y / way.y;
      return {
        x: camera.position.x + way.x * t,
        y: camera.position.z + way.z * t,
      };
    };
    const toScreen = groundToScreen([
      cornerAt(0, 0),
      cornerAt(1, 0),
      cornerAt(1, 1),
      cornerAt(0, 1),
    ]);
    for (const at of [
      {x: 100, y: 104},
      {x: 70, y: 60},
      {x: 131, y: 140},
    ]) {
      const seen = new Vector3(at.x, 0, at.y).project(camera);
      expect(toScreen(at).x).toBeCloseTo((seen.x + 1) / 2, 6);
      expect(toScreen(at).y).toBeCloseTo((1 - seen.y) / 2, 6);
    }
  });
});
