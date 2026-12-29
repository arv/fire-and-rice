/**
 * Light through the leaves: subsurface scattering, as a crown shows it. The
 * sun that goes into a mass of leaves comes out of the far side weaker and
 * yellower, whichever way the leaves there face. Without it the shaded side
 * of a crown has the sky's light alone, as a stone has.
 *
 * Which leaves get it is asked of the shadow map: those that only their own
 * crown shades. The shadow at a leaf is known already; one more read, a
 * crown's depth nearer the sun, says whether anything beyond the crown stands
 * in the way too: a house, a hill, a wood. One read is enough where the
 * shadow's edge takes four (shadowEdges.ts), for no edge is drawn by it, and
 * leaves alone pay for it.
 *
 * It depends on the text of three's shader chunks (checked with 0.185.1),
 * which its test holds it to.
 */
import * as THREE from 'three';

/** The share of the sun that comes out of a crown's far side, by channel:
 * leaves keep the blue. */
const LEAF_THROUGH = [0.24, 0.26, 0.08] as const;
/** How much of its own crown a leaf looks past for the sun, in the model's
 * units: a tree is 1 tall, and a mass of its leaves about 0.45 through. */
const CROWN_DEPTH = 0.5;

const SHADOW_VERTEX = '#include <shadowmap_vertex>';
const SHADOW_HEAD = '#include <shadowmap_pars_fragment>';
const LIGHTS = '#include <lights_fragment_begin>';
const SUN_LINE = 'getDirectionalLightInfo( directionalLight, directLight );';

/** `leaf` is GLSL for whether a vertex is a leaf's, not wood. */
const vertex = (leaf: string): string => /* glsl */ `
vCrownDepth = 0.0;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
if ( ${leaf} ) {
  // Down the sun's rays, as long as the shadow map's depth grows in a tile.
  vec3 ray = vec3( directionalShadowMatrix[ 0 ][ 0 ].z, directionalShadowMatrix[ 0 ][ 1 ].z, directionalShadowMatrix[ 0 ][ 2 ].z );
  vec4 up = vec4( 0.0, 1.0, 0.0, 0.0 );
  #ifdef USE_INSTANCING
  up = instanceMatrix * up;
  #endif
  vCrownDepth = ${CROWN_DEPTH.toFixed(2)} * length( ray ) * length( ( modelMatrix * up ).xyz );
}
#endif`;

const FRAGMENT_HEAD = /* glsl */ `
#define LEAF_LIGHT
/** A crown's depth in the shadow map's; 0 for wood. */
varying float vCrownDepth;
/** The sun's light before any shadow. */
vec3 leafSun = vec3( 0.0 );
/** What of the colour is snow lying on the leaf: no sun comes through it. */
vec3 leafSnow = vec3( 0.0 );`;

const FRAGMENT = /* glsl */ `
void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Lambert( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 0
  // What the sun reaches from in front has its light already.
  float sunlit = directLight.color.g / max( leafSun.g, 0.0001 );
  float within = 1.0 - sunlit * smoothstep( 0.0, 0.3, dot( geometryNormal, directLight.direction ) );
  if ( vCrownDepth > 0.0 && within > 0.0 ) {
    vec3 at = vDirectionalShadowCoord[ 0 ].xyz;
    at.z -= vCrownDepth;
    float open = texture( directionalShadowMap[ 0 ], at );
    reflectedLight.directDiffuse += within * open * leafSun * vec3( ${LEAF_THROUGH.join(', ')} ) * BRDF_Lambert( material.diffuseColor - leafSnow );
  }
  #endif
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf`;

/** Give a Lambert shader, its includes not yet put in, light through its
 * leaves. Clouds and fog may be added after (fog.ts, `fogged`): a cloud then
 * dims this light with the rest of the sun's. */
export function lightThroughLeaves(
  shader: {vertexShader: string; fragmentShader: string},
  leaf: string,
): void {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nvarying float vCrownDepth;',
    )
    .replace(SHADOW_VERTEX, `${SHADOW_VERTEX}${vertex(leaf)}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>${FRAGMENT_HEAD}`)
    .replace(SHADOW_HEAD, `${SHADOW_HEAD}${FRAGMENT}`)
    .replace(
      LIGHTS,
      THREE.ShaderChunk.lights_fragment_begin.replace(
        SUN_LINE,
        `${SUN_LINE}\n\t\tleafSun = directLight.color;`,
      ),
    );
}
