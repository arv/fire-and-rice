import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {occluded} from './ambientOcclusion.ts';

describe('ambient occlusion in a lit shader', () => {
  it.each(['lambert', 'phong'] as const)(
    "stops three's %s before its lights and after its cuts, for the depths",
    name => {
      const out = occluded(THREE.ShaderLib[name].fragmentShader);
      const stop = out.indexOf('return;');
      expect(stop).toBeGreaterThan(out.indexOf('<alphatest_fragment>'));
      expect(stop).toBeGreaterThan(out.indexOf('<clipping_planes_fragment>'));
      expect(stop).toBeLessThan(out.indexOf('<lights_fragment_begin>'));
    },
  );

  it.each(['lambert', 'phong'] as const)(
    "takes its share off three's %s once the light is in and before it is summed",
    name => {
      const out = occluded(THREE.ShaderLib[name].fragmentShader);
      const share = out.indexOf('reflectedLight.indirectDiffuse *= share');
      expect(share).toBeGreaterThan(out.indexOf('<lights_fragment_end>'));
      expect(share).toBeLessThan(out.indexOf('vec3 outgoingLight'));
    },
  );

  it('leaves a shader with no lights alone', () => {
    const {fragmentShader} = THREE.ShaderLib.basic;
    expect(occluded(fragmentShader)).toBe(fragmentShader);
  });

  it('refuses a lit shader it does not know', () => {
    expect(() =>
      occluded('void main() {\n#include <lights_fragment_begin>\n}'),
    ).toThrow('to take the occlusion');
  });
});
