import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {lightThroughLeaves} from './leafLight.ts';

describe('light through leaves', () => {
  it("lights three's lambert shader by the leaves' own function", () => {
    const out = lightThroughLeaves(
      THREE.ShaderLib.lambert.fragmentShader,
      'vMapUv.x < 0.5',
    );
    expect(out).toContain('if ( vMapUv.x < 0.5 )');
    // Made after what it reads and calls, and before the lights use it.
    const order = [
      '#include <common>',
      'vec3 leafSnow',
      '#include <uv_pars_fragment>',
      '#include <lights_lambert_pars_fragment>',
      '#define RE_Direct RE_Direct_Leaf',
      '#include <lights_fragment_begin>',
    ].map(text => out.indexOf(text));
    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    // What it stands in for, and wraps, is still three's.
    expect(THREE.ShaderChunk.lights_lambert_pars_fragment).toMatch(
      /void RE_Direct_Lambert\([^]*#define RE_Direct\s+RE_Direct_Lambert/,
    );
  });
});
