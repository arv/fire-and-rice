import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {oneReadShadows, SHADOW_TAPS} from './shadowEdges.ts';

describe('shadow edges', () => {
  it("reads the sun's shadow the tap count where three reads it five times", () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const reads = (s: string): number =>
      s.split('texture( shadowMap, ').length - 1;
    const out = oneReadShadows(THREE.ShaderLib.lambert.fragmentShader);
    expect(out).not.toContain('#include <shadowmap_pars_fragment>');
    expect(out).toContain(`vogelDiskSample( 0, ${SHADOW_TAPS}, phi )`);
    expect(reads(out)).toBe(reads(chunk) - 5 + SHADOW_TAPS);
  });

  it('leaves a shader with no shadows alone', () => {
    expect(oneReadShadows('void main() {}')).toBe('void main() {}');
  });
});
