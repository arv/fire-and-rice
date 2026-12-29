import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  CLOSE_READS,
  edgeSpread,
  SEARCH_READS,
  SHARP_READS,
  SOFT_READS,
  softShadows,
  sunShadowMap,
} from './shadowEdges.ts';

const count = (s: string, part: string): number => s.split(part).length - 1;

describe('shadow edges', () => {
  it("puts its own reads of the sun's shadow in place of three's five", () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const out = softShadows(THREE.ShaderLib.lambert.fragmentShader);
    expect(out).not.toContain('#include <shadowmap_pars_fragment>');
    expect(count(out, 'texture( shadowMap, ')).toBe(
      count(chunk, 'texture( shadowMap, ') - 5,
    );
    expect(count(out, 'shadow = softSun( shadowMap, ')).toBe(1);
    expect(count(out, 'inTheWay( at, ')).toBe(SEARCH_READS + CLOSE_READS);
    expect(count(out, 'texture( map, ')).toBe(SHARP_READS * 2 + SOFT_READS);
  });

  it('leaves a shader with no shadows alone', () => {
    expect(softShadows('void main() {}')).toBe('void main() {}');
  });

  it('keeps the depths as three paints them, and compares as three does', () => {
    const map = sunShadowMap(64, {has: () => true});
    expect(map.texture.type).toBe(THREE.HalfFloatType);
    expect(map.depthTexture?.compareFunction).toBe(THREE.LessEqualCompare);
    // Any other packing of the depth would not fit in one channel.
    expect(new THREE.MeshDepthMaterial().depthPacking).toBe(
      THREE.BasicDepthPacking,
    );
  });

  it('draws the depths into bytes where half floats cannot be drawn to', () => {
    const map = sunShadowMap(64, {has: () => false});
    expect(map.texture.type).toBe(THREE.UnsignedByteType);
  });

  it('is as wide on the ground however far off the camera is', () => {
    // As the match view fits it to the ground in view.
    const sun = (reach: number): THREE.OrthographicCamera =>
      new THREE.OrthographicCamera(-reach, reach, reach, -reach, 1, reach * 4);
    /** The edge's radius in tiles, of a shadow that falls this far. */
    const radius = (reach: number, fall: number, gloom = 0): number => {
      const camera = sun(reach);
      const gap = fall / (camera.far - camera.near);
      return gap * edgeSpread(camera, gloom) * reach * 2;
    };
    expect(radius(10, 3)).toBeCloseTo(radius(30, 3));
    expect(radius(10, 6)).toBeCloseTo(radius(10, 3) * 2);
    expect(radius(10, 3, 1)).toBeGreaterThan(radius(10, 3) * 2);
  });
});
