import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {Rng} from '../../shared/rng.ts';
import {generateMap} from '../../sim/mapGen.ts';
import {Fog} from '../fog.ts';
import {Water} from './water.ts';

describe('the moving water', () => {
  it('lies under the fog, over its own shader', () => {
    const {map} = generateMap(new Rng(7), 80, 2);
    const fog = new Fog(map.size, 0);
    const {material} = new Water(map, fog);
    const lambert = THREE.ShaderLib.lambert;
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: lambert.vertexShader,
      fragmentShader: lambert.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    expect(shader.uniforms['uFogMap']).toBe(fog.uniforms.uFogMap);
    expect(shader.fragmentShader).toContain('texture2D(uFogMap');
    expect(shader.fragmentShader).toContain('texture2D(uBed');
  });
});
