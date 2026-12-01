import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {oneReadShadows} from './shadowEdges.ts';

describe('shadow edges', () => {
  it("reads the sun's shadow once where three reads it five times", () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const reads = (s: string): number =>
      s.split('texture( shadowMap, ').length - 1;
    const out = oneReadShadows(THREE.ShaderLib.lambert.fragmentShader);
    expect(out).not.toContain('#include <shadowmap_pars_fragment>');
    expect(out).toContain(
      'shadow = texture( shadowMap, vec3( shadowCoord.xy, shadowCoord.z ) );',
    );
    expect(reads(out)).toBe(reads(chunk) - 4);
  });

  it('leaves a shader with no shadows alone', () => {
    expect(oneReadShadows('void main() {}')).toBe('void main() {}');
  });
});
