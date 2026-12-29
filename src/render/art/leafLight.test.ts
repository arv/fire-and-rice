import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {cloudShaded} from '../cloudShade.ts';
import {softShadows} from '../shadowEdges.ts';
import {lightThroughLeaves} from './leafLight.ts';

const lit = (): {vertexShader: string; fragmentShader: string} => {
  const {vertexShader, fragmentShader} = THREE.ShaderLib.lambert;
  const shader = {vertexShader, fragmentShader};
  lightThroughLeaves(shader, 'uv.x < 0.5');
  return shader;
};

describe('light through leaves', () => {
  it("finds its places in three's lambert shader", () => {
    const {vertexShader, fragmentShader} = lit();
    expect(vertexShader).toContain('varying float vCrownDepth;');
    expect(vertexShader).toMatch(
      /#include <shadowmap_vertex>[^]*if \( uv\.x < 0\.5 \)[^]*vCrownDepth = /,
    );
    expect(fragmentShader).toContain('varying float vCrownDepth;');
    expect(fragmentShader).toContain('leafSun = directLight.color;');
    // The lights are lit by the leaves' own function: made after what it
    // calls and reads, and before them.
    const order = [
      '#include <lights_lambert_pars_fragment>',
      '#include <shadowmap_pars_fragment>',
      '#define RE_Direct RE_Direct_Leaf',
      'RE_Direct( directLight',
    ].map(text => fragmentShader.indexOf(text));
    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });

  it('takes the sun after the clouds have dimmed it and before any shadow', () => {
    const out = cloudShaded(softShadows(lit().fragmentShader), 'vFogAt');
    expect(out).toMatch(
      /directLight\.color \*= cloudSun\(vFogAt\);\s*leafSun = directLight\.color;[^]*directLight\.color \*= [^;]*getShadow\( directionalShadowMap/,
    );
  });
});
