/**
 * The one material of the art: a Lambert that reads its texture from the
 * atlas by a layer kept in each vertex. Each vertex also says whether it
 * takes the owner's colour (the instance's) and whether it lights itself a
 * little, as the pack's leaves do. Geometry comes from bake.ts.
 *
 * It depends on three's shader chunk names (checked with 0.185.1).
 */
import * as THREE from 'three';
import type {ArtAtlas} from './atlas.ts';

/** The preview's leaves light themselves by this grey: flat cards under a
 * low sun are nearly black otherwise (tools/art/lib/artLibrary.ts). */
const LEAF_GLOW = new THREE.Color(0x555555);

/** What of a texel is too thin to draw. */
const CUT = 0.4;

const VERTEX_PARS = /* glsl */ `
attribute vec2 aUv;
attribute vec3 aArt;
varying vec2 vArtUv;
varying vec3 vArt;`;

/** At the start of main, so that it is there whatever else has patched the
 * shader: the walkers' skinning replaces the chunks that follow. */
const VERTEX = /* glsl */ `
vArtUv = aUv;
vArt = aArt;`;

const FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2DArray uArt;
varying vec2 vArtUv;
varying vec3 vArt;`;

/** The instance's colour is the owner's, and only where the vertex says. */
const COLOR_VERTEX = /* glsl */ `
vColor = vec4( 1.0 );
vColor.rgb *= color;
#ifdef USE_INSTANCING_COLOR
vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, aArt.y );
#endif`;

const SAMPLE = /* glsl */ `
vec4 artTexel = texture( uArt, vec3( vArtUv, floor( vArt.x + 0.5 ) ) );`;

/** Teach a material to read the atlas, after whatever it was taught
 * before. */
export function patchArt(
  material: THREE.Material,
  atlas: ArtAtlas,
  lit = true,
): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms['uArt'] = atlas.uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
      .replace('void main() {', `void main() {${VERTEX}`)
      .replace('#include <color_vertex>', COLOR_VERTEX);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>${FRAGMENT_PARS}`,
    );
    if (!lit) {
      // A shadow's pass: only the holes in the leaves matter.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        `${SAMPLE}
if ( artTexel.a < ${CUT.toFixed(2)} ) discard;`,
      );
      return;
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `${SAMPLE}
diffuseColor *= artTexel;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += artTexel.rgb * vec3( ${LEAF_GLOW.r.toFixed(4)} ) * vArt.z;`,
      );
  };
  material.customProgramCacheKey = () => `${key()}|art:${lit}`;
}

/**
 * `cut` is false for geometry that has no holes to cut (ArtAtlas.needsCut).
 * The look is the same, but a shader that can discard keeps the graphics chip
 * from skipping what is hidden, and on Apple's chips that is the dearest
 * thing a shader can do.
 */
export function artMaterial(
  atlas: ArtAtlas,
  parameters: THREE.MeshLambertMaterialParameters = {},
  cut = true,
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    alphaTest: cut ? CUT : 0,
    ...parameters,
  });
  patchArt(material, atlas);
  return material;
}

/** For `customDepthMaterial`: shadows with the leaves' holes in them.
 * Geometry that needs no cut takes three's own, which reads no texture. */
export function artDepthMaterial(atlas: ArtAtlas): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  patchArt(material, atlas, false);
  return material;
}
