import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {Rng} from '../../shared/rng.ts';
import {generateMap} from '../../sim/mapGen.ts';
import {PaddyWater} from '../art/paddyWater.ts';
import {Water} from '../art/water.ts';
import {Fog} from '../fog.ts';
import {loadDome, skyUniforms} from './sky.ts';

/** A material's shader as it is taught, before it is compiled. */
function taught(
  material: THREE.Material,
  {vertexShader, fragmentShader}: THREE.ShaderLibShader,
): THREE.WebGLProgramParametersWithUniforms {
  const shader = {
    uniforms: {},
    vertexShader,
    fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
  return shader;
}

describe('the sky in the water', () => {
  const {map} = generateMap(new Rng(7), 80, 2);
  const fog = new Fog(map.size, 0);
  const paddies = new PaddyWater(fog);
  const paddy = (
    paddies.group.getObjectByProperty('isMesh', true) as THREE.Mesh
  ).material as THREE.Material;

  for (const [name, shader] of [
    ['a river', taught(new Water(map, fog).material, THREE.ShaderLib.lambert)],
    ['a paddy', taught(paddy, THREE.ShaderLib.phong)],
  ] as const) {
    it(`is mirrored by ${name}, under the fog of war`, () => {
      // The one uniform, so that the picture reaches it when it comes.
      expect(shader.uniforms['uSkyDome']).toBe(skyUniforms.uSkyDome);
      expect(shader.uniforms['uOvercast']).toBe(skyUniforms.uOvercast);
      const mirrored = shader.fragmentShader.lastIndexOf('mirroredSky(');
      const drawn = shader.fragmentShader.indexOf('#include <opaque_fragment>');
      const hidden = shader.fragmentShader.indexOf('texture2D(uFogMap');
      expect(mirrored).toBeGreaterThan(0);
      expect(drawn).toBeGreaterThan(mirrored);
      expect(hidden).toBeGreaterThan(drawn);
    });
  }

  it('stays even where the picture does not come', async () => {
    // Node has no images to load it with.
    const even = skyUniforms.uSkyDome.value;
    await expect(loadDome()).resolves.toBeUndefined();
    expect(skyUniforms.uSkyDome.value).toBe(even);
  });
});
