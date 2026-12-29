/**
 * Light through the leaves: subsurface scattering, as a crown shows it. The
 * sun that goes into a mass of leaves comes out of the far side weaker and
 * yellower. Without it the side of a crown turned from the sun has the sky's
 * light alone, as a stone has.
 *
 * A card stands for leaves at every slant, so this light does not follow the
 * card's own: it comes in as the sun in front goes out, and is whole from
 * edge-on round to the back. A crown takes no shadows (chunked.ts), its own
 * included, so none is asked about here either.
 *
 * It depends on the text of three's lambert shader (checked with 0.185.1),
 * which its test holds it to.
 */

/** The share of the sun that comes out of a crown's far side, by channel:
 * leaves keep the blue. */
const LEAF_THROUGH = [0.24, 0.26, 0.08] as const;

const COMMON = '#include <common>';
const LAMBERT = '#include <lights_lambert_pars_fragment>';

/** `leaf` is GLSL for whether a fragment is a leaf's, not wood. */
const leafLit = (leaf: string): string => /* glsl */ `
void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Lambert( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( ${leaf} ) {
    float turned = 1.0 - smoothstep( 0.0, 0.3, dot( geometryNormal, directLight.direction ) );
    reflectedLight.directDiffuse += turned * directLight.color * vec3( ${LEAF_THROUGH.join(', ')} ) * BRDF_Lambert( material.diffuseColor - leafSnow );
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf`;

/** A Lambert fragment shader, its includes not yet put in, given light
 * through its leaves. */
export function lightThroughLeaves(source: string, leaf: string): string {
  return source
    .replace(
      COMMON,
      `${COMMON}
#define LEAF_LIGHT
// What of the colour is snow lying on the leaf: no sun comes through it.
vec3 leafSnow = vec3( 0.0 );`,
    )
    .replace(LAMBERT, `${LAMBERT}${leafLit(leaf)}`);
}
