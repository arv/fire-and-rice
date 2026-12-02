import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {softShadows, SHADOW_TAPS} from './shadowEdges.ts';

describe('shadow edges', () => {
  it("reads the sun's shadow four times where three reads it five", () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const reads = (s: string): number =>
      s.split('texture( shadowMap, ').length - 1;
    const out = softShadows(THREE.ShaderLib.lambert.fragmentShader);
    expect(out).not.toContain('#include <shadowmap_pars_fragment>');
    expect(out).toContain('shadowCoord.xy + vec2( -0.5, -0.5 ) * radius');
    expect(SHADOW_TAPS).toBe(4);
    expect(reads(out)).toBe(reads(chunk) - 5 + SHADOW_TAPS);
  });

  it('leaves a shader with no shadows alone', () => {
    expect(softShadows('void main() {}')).toBe('void main() {}');
  });
});
