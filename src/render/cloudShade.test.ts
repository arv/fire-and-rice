import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {cloudShaded, cloudUniforms, setCloudTime} from './cloudShade.ts';
import {oneReadShadows} from './shadowEdges.ts';

describe('cloud shade', () => {
  it("dims the sun's light, and only the sun's", () => {
    const out = cloudShaded(
      oneReadShadows(THREE.ShaderLib.lambert.fragmentShader),
      'vFogAt',
    );
    expect(out).not.toContain('#include <lights_fragment_begin>');
    expect(out.split('cloudSun(vFogAt)').length - 1).toBe(1);
    expect(out).toMatch(
      /getDirectionalLightInfo\( directionalLight, directLight \);\s*directLight\.color \*= cloudSun\(vFogAt\);/,
    );
    expect(out).toContain('float cloudSun(vec2 at)');
  });

  it('leaves a shader with no sun alone', () => {
    const basic = THREE.ShaderLib.basic.fragmentShader;
    expect(cloudShaded(basic, 'vFogAt')).toBe(basic);
  });

  it('drifts with the clock, wrapped to one picture', () => {
    setCloudTime(0);
    const start = cloudUniforms.uCloudShift.value.clone();
    setCloudTime(1e7);
    const later = cloudUniforms.uCloudShift.value;
    expect(later.equals(start)).toBe(false);
    for (const v of later.toArray()) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
