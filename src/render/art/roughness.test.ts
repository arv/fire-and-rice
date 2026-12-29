import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {Fog, fogged} from '../fog.ts';
import {artDepthMaterial, artMaterial} from './artMaterial.ts';
import {ArtAtlas} from './atlas.ts';
import {GLAZE, writeRoughness} from './roughness.ts';
import {snowyRoofs} from './seasonShader.ts';

/** The roughness of one texel, 0..1, at the sheet's top left or, of two by
 * two, at its bottom right. */
function rough(name: string, colour: number[], far = false): number {
  const data = new Uint8Array(2 * 2 * 4);
  for (let i = 0; i < 4; i++) data.set([...colour, 77], i * 4);
  writeRoughness(data, 2, name);
  for (let i = 0; i < 4; i++) {
    expect([...data.subarray(i * 4, i * 4 + 3)]).toEqual(colour);
  }
  return data[far ? 15 : 3]! / 255;
}

describe('how rough the art is', () => {
  it('is dull where nothing says otherwise', () => {
    expect(rough('', [255, 255, 255])).toBe(1);
    expect(rough('homespun', [120, 20, 20])).toBe(1);
  });

  it('makes a tile’s face smoother than the gap and the boards beside', () => {
    const face = rough('T_Roof_01_TGA.png', [62, 66, 70]);
    expect(face).toBeLessThan(0.6);
    expect(rough('T_Roof_01_TGA.png', [25, 26, 28])).toBeGreaterThan(0.9);
    expect(rough('T_Roof_01_TGA.png', [74, 57, 53])).toBeGreaterThan(face);
  });

  it('makes lacquer smooth and the wood it has worn off dull', () => {
    const planks = 'T_Planks_Painted_Red_01.png';
    expect(rough(planks, [130, 34, 34])).toBeLessThan(0.5);
    expect(rough(planks, [112, 84, 60])).toBeGreaterThan(0.9);
    expect(rough(GLAZE, [255, 255, 255])).toBeLessThan(0.5);
  });

  it('takes red for lacquer only in the shared sheet’s patch of it', () => {
    const sheet = 'T_PolygonSamuraiEmpire_01_A.png';
    expect(rough(sheet, [130, 34, 34])).toBeLessThan(0.5);
    expect(rough(sheet, [130, 34, 34], true)).toBe(1);
  });
});

describe('the gleam', () => {
  /** A material's fragment shader as it goes to three, whose chunk names the
   * patches hang on. */
  const fragment = (material: THREE.Material, base: THREE.ShaderLibShader) => {
    const shader = {
      uniforms: {},
      vertexShader: base.vertexShader,
      fragmentShader: base.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, null as unknown as THREE.WebGLRenderer);
    return shader.fragmentShader;
  };

  it('is in the light under the fog, and snow takes it away', () => {
    const material = artMaterial(new ArtAtlas(), {}, false, true);
    snowyRoofs(material);
    const out = fragment(
      fogged(material, new Fog(8, 0)),
      THREE.ShaderLib.lambert,
    );
    const at = (text: string): number => {
      expect(out.split(text).length - 1, text).toBe(1);
      return out.indexOf(text);
    };
    at('#define RE_Direct RE_Direct_Art');
    // Read off the atlas, then snowed over, then lit, then added in.
    expect(at('artRough = artTexel.a;')).toBeLessThan(
      at('artRough = mix( artRough, 1.0, snowed );'),
    );
    expect(at('artRough = mix( artRough, 1.0, snowed );')).toBeLessThan(
      at('outgoingLight += reflectedLight.directSpecular;'),
    );
  });

  it('leaves a shadow whole where the art is smooth', () => {
    const out = fragment(
      artDepthMaterial(new ArtAtlas()),
      THREE.ShaderLib.depth,
    );
    expect(out.indexOf('artTexel.a = 1.0;')).toBeGreaterThan(0);
    expect(out.indexOf('artTexel.a = 1.0;')).toBeLessThan(
      out.indexOf('discard;'),
    );
  });
});
