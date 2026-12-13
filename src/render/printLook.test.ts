import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {ForgeFire} from './art/forgeFire.ts';
import type {Fog} from './fog.ts';
import {printLook} from './printLook.ts';

/** A scene with one plain material, as the art kit's are. */
function stage() {
  const scene = new THREE.Scene();
  const material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  scene.add(mesh);
  const look = (mode: 'menu' | 'game') =>
    printLook({
      scene,
      renderer: {
        compileAsync: () => Promise.resolve(),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode,
      inked: [mesh],
      height: () => 0,
    });
  return {material, look};
}

/** The fragment shader the material is compiled with now. */
function compiled(material: THREE.Material): string {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

const taughtTimes = (source: string): number =>
  source.split('uniform float uPrintRef;').length - 1;

describe('printLook', () => {
  it('gives the art its materials back as they were', () => {
    const {material, look} = stage();
    const key = material.customProgramCacheKey();
    const printed = look('menu');
    expect(taughtTimes(compiled(material))).toBe(1);
    printed.dispose();
    expect(material.customProgramCacheKey()).toBe(key);
    expect(taughtTimes(compiled(material))).toBe(0);
  });

  it('teaches a material handed on once, and the last look keeps it', () => {
    const {material, look} = stage();
    const menu = look('menu');
    const match = look('game');
    expect(taughtTimes(compiled(material))).toBe(1);
    expect(material.customProgramCacheKey()).not.toContain('|print|print');
    // The menu is taken apart after the match is made: the match's lesson
    // stays.
    menu.dispose();
    expect(taughtTimes(compiled(material))).toBe(1);
    match.dispose();
    expect(taughtTimes(compiled(material))).toBe(0);
  });

  it("quiets every pass of a hearth's fire", () => {
    const scene = new THREE.Scene();
    const fire = new ForgeFire({uniforms: {}} as unknown as Fog);
    scene.add(fire.mesh);
    const passes = [fire.mesh, ...fire.mesh.children].map(
      mesh => (mesh as THREE.Mesh).material as THREE.ShaderMaterial,
    );
    expect(passes).toHaveLength(3);
    const own = (material: THREE.ShaderMaterial): string => {
      const shader = {
        uniforms: {},
        vertexShader: material.vertexShader,
        fragmentShader: material.fragmentShader,
      } as unknown as THREE.WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      return shader.fragmentShader;
    };
    const look = printLook({
      scene,
      renderer: {
        compileAsync: () => Promise.resolve(),
      } as unknown as THREE.WebGLRenderer,
      camera: new THREE.PerspectiveCamera(),
      mode: 'menu',
      inked: [],
      height: () => 0,
    });
    for (const material of passes) {
      const source = own(material);
      expect(source).toContain('float strength = 0.6;');
      // Not in what the depth pass hides by: a quieter flame is no thinner.
      const depthEnds = source.indexOf(
        '#endif',
        source.indexOf('#ifdef DEPTH'),
      );
      expect(source.indexOf('float strength = 0.6;')).toBeGreaterThan(
        depthEnds,
      );
    }
    look.dispose();
    for (const material of passes) {
      expect(own(material)).not.toContain('strength = 0.6');
    }
    fire.dispose();
  });
});
