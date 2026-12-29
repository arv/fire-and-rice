/**
 * The one material of the art: a Lambert that reads its texture from the
 * atlas by a layer kept in each vertex. Each vertex also says whether it
 * takes the owner's colour (the instance's) and whether it lights itself a
 * little, as the pack's leaves do. Its relief, the pack's normal maps, is the
 * same layer of a second array. Geometry comes from bake.ts.
 *
 * To Lambert's light it adds the sun's gleam on what is smooth, by the
 * roughness the atlas keeps in the alpha of its solid layers (roughness.ts).
 *
 * It depends on three's shader chunk names (checked with 0.185.1).
 */
import * as THREE from 'three';
import {SEAT_COLOURS} from '../../shared/seatColours.ts';
import {groundHeightUniforms} from '../groundHeights.ts';
import type {ArtAtlas} from './atlas.ts';
import {BARE_STEP, FIT as FIT_ATTRIBUTE} from './bake.ts';

/** The preview's leaves light themselves by this grey: flat cards under a
 * low sun are nearly black otherwise (tools/art/lib/artLibrary.ts). */
const LEAF_GLOW = new THREE.Color(0x555555);

/** What of a texel is too thin to draw. */
const CUT = 0.4;

/** The seats' colours as an instance's colour holds them, in linear light:
 * a banner's crest is the one of the seat whose colour its instance has. */
const SEAT_VECTORS = Array.from({length: 4}, (_, seat) => {
  const c = new THREE.Color(SEAT_COLOURS[seat] ?? 0);
  return new THREE.Vector3(c.r, c.g, c.b);
});

const VERTEX_PARS = /* glsl */ `
#define ART_SEATS
attribute vec2 aUv;
attribute vec3 aArt;
uniform vec3 uSeats[4];
varying vec2 vArtUv;
varying vec3 vArt;
varying float vSeat;`;

/** At the start of main, so that it is there whatever else has patched the
 * shader: the walkers' skinning replaces the chunks that follow. */
const VERTEX = /* glsl */ `
vArtUv = aUv;
vArt = aArt;`;

const FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2DArray uArt;
uniform mediump sampler2DArray uArtRelief;
varying vec2 vArtUv;
varying vec3 vArt;
varying float vSeat;
// How much of the relief shows: what lies on a surface fills it.
float artRelief = 1.0;
/** 1 is dull: what draws over the art (snow) sets it back to that. */
float artRough = 1.0;`;

/** The instance's colour is the owner's, and only where the vertex says. */
const COLOR_VERTEX = /* glsl */ `
vColor = vec4( 1.0 );
vColor.rgb *= color;
vSeat = 0.0;
#ifdef USE_INSTANCING_COLOR
vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, min( aArt.y, 1.0 ) );
float seatBest = 1e9;
for ( int s = 0; s < 4; s ++ ) {
  vec3 seatD = instanceColor.rgb - uSeats[ s ];
  float seatSq = dot( seatD, seatD );
  if ( seatSq < seatBest ) { seatBest = seatSq; vSeat = float( s ); }
}
#endif`;

/** A crest (`artKind` of 2) is the first of four in a two by two sheet
 * (tools/art/cutCrests.py), whose rows run down: the seat's is that many
 * cells right and down. */
const SAMPLE = /* glsl */ `
vec2 artUv = vArtUv;
// What it is, without the step a part that snow does not lie on adds.
float artKind = vArt.z - ${BARE_STEP}.0 * step( ${BARE_STEP - 0.5}, vArt.z );
if ( artKind > 1.5 && artKind < 2.5 ) artUv += vec2( mod( vSeat, 2.0 ) * 0.5, floor( vSeat * 0.5 ) * 0.5 );
vec4 artTexel = texture( uArt, vec3( artUv, floor( vArt.x + 0.5 ) ) );
// Only leaves (1) and crests (2) have holes: the rest keeps its roughness
// where they keep their cover.
if ( artKind < 0.5 || artKind > 2.5 ) {
  artRough = artTexel.a;
  artTexel.a = 1.0;
}`;

/** The share of the light that a smooth surface which is no metal throws
 * straight back. */
const GLOSS = 0.04;

/**
 * Lambert's light and, on what is not dull, the gleam: GGX with the
 * visibility and Fresnel terms folded into one division (Zioma, "Optimizing
 * PBR for Mobile", SIGGRAPH 2015). three's standard material would do it too,
 * and pay on every pixel for reflections of surroundings the game has none of.
 */
const GLEAM = /* glsl */ `
#include <lights_lambert_pars_fragment>
void RE_Direct_Art( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Lambert( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  if ( artRough > 0.99 ) return;
  vec3 halfway = normalize( directLight.direction + geometryViewDir );
  float nl = saturate( dot( geometryNormal, directLight.direction ) );
  float nh = saturate( dot( geometryNormal, halfway ) );
  float lh = saturate( dot( directLight.direction, halfway ) );
  float a = artRough * artRough;
  float a2 = a * a;
  float d = nh * nh * ( a2 - 1.0 ) + 1.0;
  float gleam = a2 / ( d * d * max( 0.1, lh * lh ) * ( a * 4.0 + 2.0 ) );
  reflectedLight.directSpecular += directLight.color * ( nl * gleam * ${GLOSS.toFixed(2)} * RECIPROCAL_PI );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Art`;

/**
 * The relief leans the normal the light falls on. No vertex carries a
 * tangent: which way the picture runs over the surface is had from how it and
 * the place change from pixel to pixel, as three's own normal maps have it
 * (getTangentFrame), so a mirrored or turned piece is right as it is. The
 * picture's rows run down and its green leans up.
 */
const RELIEF = /* glsl */ `
#include <normal_fragment_maps>
{
  vec2 lean = texture( uArtRelief, vec3( artUv, floor( vArt.x + 0.5 ) ) ).rg * ( 255.0 / 127.0 ) - 128.0 / 127.0;
  float rise = sqrt( max( 1.0 - dot( lean, lean ), 0.0 ) );
  lean *= vec2( artRelief, -artRelief );
  vec3 across = cross( dFdy( -vViewPosition ), normal );
  vec3 along = cross( normal, dFdx( -vViewPosition ) );
  vec2 uvX = dFdx( vArtUv );
  vec2 uvY = dFdy( vArtUv );
  vec3 right = across * uvX.x + along * uvY.x;
  vec3 down = across * uvX.y + along * uvY.y;
  float most = max( dot( right, right ), dot( down, down ) );
  // What is coloured by vertex alone has no picture to lie along.
  if ( most > 0.0 ) normal = normalize( ( right * lean.x + down * lean.y ) * inversesqrt( most ) + normal * rise );
}`;

/** A footing's bottom, deeper than anything else of a building goes, in
 * metres: every vertex below this is brought down to the ground. */
export const FOOTING_BOTTOM = -2;

/** The most a footing ever stands out below the floor, in metres: no slab. */
const BANK_DROP = 0.6;

/** How far under the drawn ground a vertex fitted by `aFit` goes, in tiles. */
const FIT_SINK = 0.015;

/** The drawn ground's height under a point, in tiles, from groundHeights.ts's
 * picture of it (its uniforms are groundHeightUniforms). */
export const GROUND_AT = /* glsl */ `
uniform highp sampler2D uGroundH;
uniform float uGroundSide;
float groundAt( vec2 p ) {
  p = clamp( p, vec2( 0.0 ), vec2( uGroundSide - 1e-4 ) );
  ivec2 t = ivec2( floor( p ) );
  vec2 f = p - vec2( t );
  float h00 = texelFetch( uGroundH, t, 0 ).r;
  float h10 = texelFetch( uGroundH, t + ivec2( 1, 0 ), 0 ).r;
  float h01 = texelFetch( uGroundH, t + ivec2( 0, 1 ), 0 ).r;
  float h11 = texelFetch( uGroundH, t + ivec2( 1, 1 ), 0 ).r;
  return f.x + f.y <= 1.0
    ? h00 + ( h10 - h00 ) * f.x + ( h01 - h00 ) * f.y
    : h11 + ( h01 - h11 ) * ( 1.0 - f.x ) + ( h10 - h11 ) * ( 1.0 - f.y );
}`;

const FIT_PARS = /* glsl */ `
attribute float ${FIT_ATTRIBUTE};
${GROUND_AT}`;

/**
 * The bottom of a footing reaches the ground where it lies lower.
 *
 * And a vertex with `aFit` (bake.ts; a field's edge, tools/art/lib/field.ts)
 * meets the ground whether it lies lower or higher: a positive fit moves it
 * that share of the way onto the ground (a little under it), a negative one
 * moves it as a thing standing on the ground, by the ground's height under it
 * over the floor, so that it keeps its height over the ground: a field is
 * laid on the land so.
 */
const FIT = /* glsl */ `
#ifdef USE_INSTANCING
if ( transformed.y < ${FOOTING_BOTTOM.toFixed(1)} ) {
  mat4 fitM = modelMatrix * instanceMatrix;
  float fitScale = length( fitM[1].xyz );
  vec4 fitW = fitM * vec4( transformed, 1.0 );
  // A low bank only: past ${BANK_DROP.toFixed(2)} m the ground is left to fall away under the
  // building's lip, and the model's own parts stand on it.
  float fitWant = max(
    min( fitW.y, groundAt( fitW.xz ) - 0.12 ),
    fitM[3].y - ${BANK_DROP.toFixed(2)} * fitScale
  );
  transformed.y += ( fitWant - fitW.y ) / fitScale;
} else if ( ${FIT_ATTRIBUTE} != 0.0 ) {
  mat4 fitM = modelMatrix * instanceMatrix;
  vec4 fitW = fitM * vec4( transformed, 1.0 );
  bool fitOnto = ${FIT_ATTRIBUTE} > 0.0;
  float fitGround = groundAt( fitW.xz ) - ( fitOnto ? ${FIT_SINK.toFixed(3)} : 0.0 );
  float fitFrom = fitOnto ? fitW.y : fitM[3].y;
  transformed.y += ( fitGround - fitFrom ) * abs( ${FIT_ATTRIBUTE} )
    / length( fitM[1].xyz );
}
#endif`;

/** Teach a material to read the atlas, after whatever it was taught
 * before. */
export function patchArt(
  material: THREE.Material,
  atlas: ArtAtlas,
  lit = true,
  fit = false,
): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms['uArt'] = atlas.uniform;
    shader.uniforms['uSeats'] = {value: SEAT_VECTORS};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
      .replace('void main() {', `void main() {${VERTEX}`)
      .replace('#include <color_vertex>', COLOR_VERTEX);
    if (fit) {
      Object.assign(shader.uniforms, groundHeightUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${FIT_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>${FIT}`);
    }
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
    shader.uniforms['uArtRelief'] = atlas.relief;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_maps>', RELIEF)
      .replace(
        '#include <map_fragment>',
        `${SAMPLE}
diffuseColor *= artTexel;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += artTexel.rgb * vec3( ${LEAF_GLOW.r.toFixed(4)} ) * ( artKind < 1.5 ? artKind : 0.0 );`,
      )
      .replace('#include <lights_lambert_pars_fragment>', GLEAM)
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight += reflectedLight.directSpecular;\n#include <opaque_fragment>',
      );
  };
  material.customProgramCacheKey = () => `${key()}|art:${lit}:${fit}`;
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
  fit = false,
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    alphaTest: cut ? CUT : 0,
    ...parameters,
  });
  patchArt(material, atlas, true, fit);
  return material;
}

/** For `customDepthMaterial`: shadows with the leaves' holes in them.
 * Geometry that needs no cut takes three's own, which reads no texture. */
export function artDepthMaterial(
  atlas: ArtAtlas,
  fit = false,
): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  patchArt(material, atlas, false, fit);
  return material;
}

/**
 * A material that fades by the vertices' `aSoft` (0 clear, 1 whole), taught
 * after whatever it was taught before: a bed of sand has no edge, it thins
 * out into the ground under it.
 */
export function softened<M extends THREE.Material>(material: M): M {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.transparent = true;
  material.depthWrite = false;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aSoft;\nvarying float vSoft;',
      )
      .replace('void main() {', 'void main() {\nvSoft = aSoft;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSoft;')
      .replace(
        '#include <opaque_fragment>',
        'diffuseColor.a *= vSoft;\n#include <opaque_fragment>',
      );
  };
  material.customProgramCacheKey = () => `${key()}|soft`;
  return material;
}
