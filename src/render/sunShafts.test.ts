import * as THREE from 'three';
import {beforeEach, describe, expect, it} from 'vitest';
import {CLOUD_TILES} from './cloudShade.ts';
import {Fog, fogged} from './fog.ts';
import {setShafts, SHAFT_GLSL, shaftUniforms} from './sunShafts.ts';

const sun = new THREE.DirectionalLight(0xffc27a, 4);
const toSun = new THREE.Vector3(-8, 10, 5);

/** A material's fragment shader as the fog leaves it. */
function shaded(
  material: THREE.Material,
  lib: {vertexShader: string; fragmentShader: string},
): string {
  const shader = {
    uniforms: {},
    vertexShader: lib.vertexShader,
    fragmentShader: lib.fragmentShader,
  };
  fogged(material, new Fog(8, 0)).onBeforeCompile(
    shader as THREE.WebGLProgramParametersWithUniforms,
    null as unknown as THREE.WebGLRenderer,
  );
  expect(shader.uniforms).toMatchObject(shaftUniforms);
  return shader.fragmentShader;
}

describe('sun shafts', () => {
  beforeEach(() => setShafts(sun, toSun, 0));

  it('land where the sun is, on the map', () => {
    // A point a tile up is lit by what falls downsun of it, not under it.
    expect(shaftUniforms.uSunSlope.value.toArray()).toEqual([-0.8, 0.5]);
  });

  it('go out in the rain, before the gloom is at its deepest', () => {
    const light = shaftUniforms.uShaftLight.value;
    const clear = light.r;
    expect(clear).toBeGreaterThan(0);
    setShafts(sun, toSun, 0.3);
    expect(light.r).toBeGreaterThan(0);
    expect(light.r).toBeLessThan(clear);
    // A rain day's gloom (weatherLayer.ts, RAIN_GLOOM).
    setShafts(sun, toSun, 0.7);
    expect(light.toArray()).toEqual([0, 0, 0]);
  });

  it('do not jump when the drift of the clouds wraps', () => {
    const [, scale, shift] =
      /lands \* ([\d.]+) - uCloudShift\.xy \* ([\d.]+)/.exec(SHAFT_GLSL)!;
    expect(Number.isInteger(Number(shift))).toBe(true);
    // The breaks drift over the land as fast as the clouds do.
    expect(Number(shift) / Number(scale)).toBeCloseTo(CLOUD_TILES, 1);
  });

  it('lie over lit and unlit materials alike, with what they read first', () => {
    for (const out of [
      shaded(new THREE.MeshLambertMaterial(), THREE.ShaderLib.lambert),
      shaded(new THREE.MeshBasicMaterial(), THREE.ShaderLib.basic),
    ]) {
      expect(out.split('+= sunShafts(vFogAt)').length - 1).toBe(1);
      // The water's reflection is seen from under it, and lies under them.
      expect(out).toContain(
        'if (uFogMirror < 0.5) gl_FragColor.rgb += sunShafts(vFogAt);',
      );
      const order = [
        'float cloudThick(vec2 at) {',
        'vec3 sunShafts(vec3 at) {',
        '+= sunShafts(vFogAt)',
        '#include <tonemapping_fragment>',
      ].map(text => out.indexOf(text));
      expect(order).toEqual(order.toSorted((a, b) => a - b));
      expect(order[0]).toBeGreaterThan(-1);
    }
  });
});
