/**
 * The year on the land's materials. Nothing is rebuilt as the seasons turn:
 * each material is taught to read a few shared uniforms (the year's phase, the
 * snow, the grass tint, how many flowers are open) and a small table of the
 * trees' curves (seasonLook.ts), and to read what each instance is from its
 * colour, which the landscape plan fills with a kind, a moment of its own in
 * the year and a shade (landscapePlan.ts, `seasonSeed`). Painted leaves are
 * recoloured by their light, so that the painted shade and sun stay on a red
 * maple as on a green one, and cards fall away as the leaves do.
 *
 * It depends on three's shader chunk names (checked with 0.185.1).
 */
import * as THREE from 'three';
import {
  seasonTable,
  SPREAD,
  TABLE_ROWS,
  TABLE_WIDTH,
  type YearLook,
} from '../seasonLook.ts';
import {SNOW_BANKS, WEAR_SPAN, wearTexture} from '../wearNoise.ts';
import {BARE_STEP} from './bake.ts';

/** What every seasonal material reads. One set to a view. */
export interface SeasonUniforms {
  uYear: {value: number};
  uSnow: {value: number};
  /** Linear colour, and how far the grass takes it. */
  uGrass: {value: THREE.Vector4};
  uReed: {value: THREE.Vector4};
  uBloom: {value: number};
  uSpringBloom: {value: number};
  uSeasonTable: {value: THREE.DataTexture};
  /** The snow's colour, shared by every view (`snowTint`). */
  uSnowTint: {value: THREE.Vector3};
  /** How much snow lies on the ground, as the ground has it, and the noise
   * that says where (wearNoise.ts, `SNOW_BANKS`): the grass is buried in it. */
  uGroundSnow: {value: number};
  uWear: {value: THREE.Texture};
}

export function makeSeasonUniforms(): SeasonUniforms {
  const table = new THREE.DataTexture(
    seasonTable(),
    TABLE_WIDTH,
    TABLE_ROWS,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  table.magFilter = THREE.NearestFilter;
  table.minFilter = THREE.NearestFilter;
  table.generateMipmaps = false;
  table.needsUpdate = true;
  return {
    uYear: {value: 0},
    uSnow: {value: 0},
    uGrass: {value: new THREE.Vector4()},
    uReed: {value: new THREE.Vector4()},
    uBloom: {value: 0},
    uSpringBloom: {value: 0},
    uSeasonTable: {value: table},
    uSnowTint: snowTint,
    uGroundSnow: {value: 0},
    uWear: {value: wearTexture()},
  };
}

/** Set the uniforms to a moment of the year. Allocates nothing. */
export function applyYear(uniforms: SeasonUniforms, look: YearLook): void {
  uniforms.uYear.value = look.phase;
  uniforms.uSnow.value = look.crownSnow;
  uniforms.uGroundSnow.value = look.groundSnow;
  uniforms.uGrass.value.set(...look.grass.colour, look.grass.amount);
  uniforms.uReed.value.set(...look.reed.colour, look.reed.amount);
  uniforms.uBloom.value = look.bloom;
  uniforms.uSpringBloom.value = look.springBloom;
}

export function disposeYear(uniforms: SeasonUniforms): void {
  uniforms.uSeasonTable.value.dispose();
}

/** The colour of snow as it lies, in the shaders' linear light, before the
 * light falls on it, at midwinter: every snow in the game is this (the
 * ground's, the grass clumps', the roofs' and the crowns'), so that they
 * match. Tuned by the pixels it comes out as in the sun (white, with cool
 * shade), not by the number. */
export const SNOW_WHITE = new THREE.Vector3(1.0, 1.05, 1.15);

/** The snow's colour as the shaders read it (`SNOW_ALBEDO`): SNOW_WHITE,
 * tinted against the light of the moment, so that snow that comes before
 * the winter light has or lingers after it has gone still comes out white
 * and never the colour of a warm sun (matchView.ts sets it). */
export const snowTint = {value: SNOW_WHITE.clone()};

/** What a shader that draws snow declares, and names its colour by. */
export const SNOW_UNIFORM = 'uniform vec3 uSnowTint;';
export const SNOW_ALBEDO = 'uSnowTint';

/** How much snow lies on the roofs, props and rocks, 0..1: by the tick
 * (seasonLook.ts, `roofSnow`). */
export const roofSnow = {value: 0};

/** How warm the roofs over each tile are from a hearth burning under them,
 * 0..1 in red, a texel a tile (fireGlow.ts fills it), and its side. */
export const hearthWarmth = {
  value: new THREE.DataTexture(new Uint8Array(4), 1, 1) as THREE.Texture,
};
export const hearthSide = {value: 1};

/** How far, in the model's units, snow hangs down over a roof's eave edge at
 * its deepest. */
const EAVE_HANG = 0.45;

/**
 * Snow on whatever of a building, or a rock or prop of the land, faces the
 * sky, taught after whatever the material was taught before: it needs
 * `artMaterial`'s `aArt` (and its `aFit` if `fitted`, as a building's is).
 *
 * At its deepest it covers whatever faces the sky but what is steep, every
 * roof alike, with only the raised strokes of the roof's paint showing
 * through here and there, and none on the parts marked bare (bake.ts). As it
 * melts it breaks into patches by noise fixed to the building, so that it
 * neither swims nor repeats from one house to the next, and shrinks, the
 * steep parts first. Its edges are soft and frosted.
 * Over a hearth that burns it is thin. It hangs in a thick, soft lip over a
 * roof's eave edge (`aArt`'s third of 3 to 4, bake.ts). On a field
 * (`aFit`) it is thin enough to tell the banks. The owner's colour is left.
 *
 * `most` is the most of it that ever lies, 1 for all: less for a bed of sand
 * laid on the ground, which must still be seen under it.
 */
export function snowyRoofs(
  material: THREE.Material,
  fitted = true,
  most = 1,
): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms['uRoofSnow'] = roofSnow;
    shader.uniforms['uSnowTint'] = snowTint;
    shader.uniforms['uRoofNoise'] = {value: wearTexture()};
    shader.uniforms['uHearth'] = hearthWarmth;
    shader.uniforms['uHearthSide'] = hearthSide;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vRoofUp;\nvarying vec3 vRoofAt;\nuniform float uRoofSnow;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
// The lip of snow over an eave hangs below its edge.
if ( aArt.z > 2.5 && aArt.z < ${BARE_STEP - 0.5} ) transformed.y -= ( aArt.z - 3.0 ) * ${EAVE_HANG.toFixed(2)} * uRoofSnow;
{
  mat4 roofM = modelMatrix;
  #ifdef USE_INSTANCING
  roofM = roofM * instanceMatrix;
  #endif
  vRoofUp = normalize( mat3( roofM ) * normal ).y;
  ${fitted ? '// A field lies thinner: its banks and some of its earth show through.\n  if ( aFit != 0.0 ) vRoofUp *= 0.63;' : ''}
  // Where on the building, in tiles across and metres up: the building's
  // own place, so that the noise goes with it.
  vRoofAt = vec3( mat3( roofM ) * vec3( transformed.x, 0.0, transformed.z ) ).xzy;
  vRoofAt.xy += roofM[3].xz;
  vRoofAt.z = transformed.y;
  ${fitted ? 'if ( aFit != 0.0 ) vRoofAt.z = 1.0;' : ''}
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vRoofUp;
varying vec3 vRoofAt;
uniform float uRoofSnow;
uniform sampler2D uRoofNoise;
uniform sampler2D uHearth;
uniform float uHearthSide;
${SNOW_UNIFORM}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
// A part marked bare (the work of a trade) has none, whatever it faces.
if ( uRoofSnow > 0.001 && vArt.z < ${BARE_STEP - 0.5} && ( vRoofUp > 0.3 || vArt.z > 2.5 ) ) {
  float eave = step( 2.5, vArt.z );
  vec3 grain = texture2D( uRoofNoise, vRoofAt.xy / ${(WEAR_SPAN * 0.8).toFixed(1)} ).rgb;
  // Broad patches, ragged at their edges, crumbs at the edge of that.
  float rough = grain.g * 0.55 + grain.r * 0.32 + grain.b * 0.13 - 0.5;
  float roofLum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  float lie = max( smoothstep( 0.42, 0.62, vRoofUp ), eave )
    + smoothstep( 0.965, 0.995, vRoofUp ) * 0.2
    + clamp( ( vRoofAt.z - 3.5 ) * 0.06, -0.15, 0.15 )
    + rough * 0.7
    // Thin snow sits on the light, raised strokes of the roof's own paint
    // before it fills the dark grooves, so its tiles or thatch show through.
    + ( roofLum - 0.2 ) * 0.35 * ( 1.0 - eave )
    // A working hearth melts it from below.
    - texture2D( uHearth, vRoofAt.xy / uHearthSide ).r * 0.75;
  // Deep, it covers every roof alike; as it melts the steep and the broken
  // parts go first.
  float melt = max( mix( 1.5, 0.4, uRoofSnow ), ${(1.5 - 1.1 * most).toFixed(2)} );
  float lies = smoothstep( melt, melt + 0.24, lie ) * ( 1.0 - min( vArt.y, 1.0 ) );
  // A frosted rim, thinner, before the bare roof.
  float rim = smoothstep( melt - 0.14, melt, lie ) * ( 1.0 - min( vArt.y, 1.0 ) ) * 0.4;
  // Even deep, it follows the rows of tiles or the thatch's strokes
  // beneath, a little greyer in their grooves.
  vec3 snow = ${SNOW_ALBEDO} * ( 0.9 + grain.b * 0.12 )
    * mix( 0.84 + clamp( roofLum, 0.0, 0.3 ) * 0.55, 1.0, eave );
  // The lip is rounded: in its own shade toward its foot.
  snow *= mix( vec3( 1.0 ), vec3( 0.8, 0.86, 0.96 ), eave * clamp( vArt.z - 3.0, 0.0, 1.0 ) );
  float snowed = max( lies * 0.96, rim * uRoofSnow );
  diffuseColor.rgb = mix( diffuseColor.rgb, snow, snowed );
  // Snow is dull, whatever it lies on.
  artRough = mix( artRough, 1.0, snowed );
  // Snow fills what it lies on, all but the deepest grooves.
  artRelief *= 1.0 - lies * 0.75;
}`,
      );
  };
  material.customProgramCacheKey = () => `${key()}|roof-snow:${fitted}:${most}`;
  material.needsUpdate = true;
}

/** What an instance's colour says: kind in red (eighths), the moment it turns
 * in green and a shade in blue (landscapePlan.ts). */
const KIND_STEPS = 8;

const COMMON = /* glsl */ `
${SNOW_UNIFORM}
uniform float uGroundSnow;
uniform sampler2D uWear;
uniform highp sampler2D uSeasonTable;
uniform float uYear;
uniform float uSnow;
uniform vec4 uGrass;
uniform vec4 uReed;
uniform float uBloom;
uniform float uSpringBloom;
float seasonHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
// One of a kind's three rows of the table, at a phase of the year.
vec4 seasonRow( int kind, int r, float phase ) {
  float x = fract( phase ) * ${TABLE_WIDTH.toFixed(1)};
  float f = fract( x );
  int i0 = int( floor( x ) ) % ${TABLE_WIDTH};
  int i1 = ( i0 + 1 ) % ${TABLE_WIDTH};
  int row = kind * 3 + r;
  return mix(
    texelFetch( uSeasonTable, ivec2( i0, row ), 0 ),
    texelFetch( uSeasonTable, ivec2( i1, row ), 0 ),
    f );
}`;

/** An instance's own seeds, if it has any. */
const SEEDS = /* glsl */ `
#ifdef USE_INSTANCING_COLOR
vec3 seasonSeed = instanceColor.rgb;
#else
vec3 seasonSeed = vec3( 0.58, 0.5, 0.5 );
#endif
int seasonKind = int( floor( seasonSeed.r * ${KIND_STEPS}.0 ) );
float seasonPhase = uYear + ( seasonSeed.g - 0.5 ) * ${SPREAD.toFixed(4)};`;

const LEAF_VARYINGS = /* glsl */ `
varying vec3 vSeasonA;
varying vec3 vSeasonB;
varying vec4 vSeasonC;
varying vec3 vSeasonShade;
varying float vSeasonCard;
varying float vSeasonLeafy;
varying vec4 vSeasonFrost;`;

/** The leaves' share of a vertex: whether it is green, the card it is part of
 * (the lit direction is the card's, whichever vertex), and what the tree is
 * doing. */
const LEAF_VERTEX = /* glsl */ `
${SEEDS}
{
  vec4 r0 = seasonRow( seasonKind, 0, seasonPhase );
  vec4 r1 = seasonRow( seasonKind, 1, seasonPhase );
  vec4 r2 = seasonRow( seasonKind, 2, seasonPhase );
  vSeasonA = r0.rgb;
  vSeasonB = r1.rgb;
  // cover, share in the second colour, recolour, snow it holds
  vSeasonC = vec4( r0.a, r1.a, r2.x, r2.w * uSnow );
  vSeasonCard = seasonHash( normal.xz * 91.7 + normal.y * 17.3 + seasonSeed.gb * 53.1 );
  // The summer's own variety: some trees a cooler green, the odd one ochre.
  vec3 cool = mix( vec3( 1.0 ), vec3( 0.46, 0.58, 0.39 ), seasonSeed.b * 0.35 );
  vec3 ochre = mix( vec3( 1.0 ), vec3( 0.84, 0.63, 0.26 ), 0.4 );
  vSeasonShade = seasonSeed.b > 0.87 ? ochre : cool;
  #ifdef USE_COLOR
  vSeasonLeafy = smoothstep( 0.78, 0.9, color.g / max( max( color.r, color.b ), 0.001 ) );
  float frostLit = sqrt( clamp( dot( color, vec3( 0.3, 0.59, 0.11 ) ) / 0.19, 0.0, 1.0 ) );
  #else
  vSeasonLeafy = 1.0;
  float frostLit = 0.8;
  #endif
  // Frost, worked out here rather than for every pixel: how much and what
  // colour. A crown is frosted all over, white where it faces the sky, is
  // painted in the sun and stands high, mint where it does less, and a deep
  // teal green underneath and deep inside. A bare bough keeps a thin line of
  // snow on its upper side, and a trunk none.
  float frostUp = normal.y;
  float frostHigh = smoothstep( 0.3, 1.0, transformed.y );
  float frostCover = clamp( -0.2 + frostHigh * 0.5 + frostUp * 0.36 + frostLit * 0.3, 0.0, 1.0 );
  vec3 frostDeep = vec3( 0.02, 0.09, 0.08 );
  vec3 frostMint = vec3( 0.25, 0.45, 0.39 );
  vec3 frostColour = frostCover < 0.5
    ? mix( frostDeep, frostMint, frostCover * 2.0 )
    : mix( frostMint, ${SNOW_ALBEDO}, frostCover * 2.0 - 1.0 );
  float leafFrost = vSeasonC.w * mix( 0.4, 0.95, frostCover * frostCover );
  // Bark keeps a line of snow on its upper side and, over that, a dusting
  // that thickens up among the twigs and fades down the trunk.
  float barkDust = 0.3 * smoothstep( 0.5, 0.85, transformed.y ) * smoothstep( -0.2, 0.6, frostUp );
  float boughFrost = uSnow * min( 1.0, smoothstep( 0.45, 0.85, frostUp ) * 0.9 + barkDust );
  vSeasonFrost = vec4( frostColour, mix( boughFrost, leafFrost, vSeasonLeafy ) );
  vSeasonFrost.rgb = mix( ${SNOW_ALBEDO}, vSeasonFrost.rgb, vSeasonLeafy );
}`;

/** How much of the cover one card takes to come or go, and how much of the
 * second colour's share one card takes to turn. */
const CARD_FADE = 0.2;
const TINT_FADE = 0.3;

/** `solid` is a leaf mass's dark heart, `cards` come away with the cover. */
const LEAF_FRAGMENT = (cards: boolean): string => /* glsl */ `
#include <color_fragment>
{
  ${
    cards
      ? `bool heart = vMapUv.x > 0.97 && vMapUv.y > 0.97;
  // Bark (the sheet's lower right quarter) stays whatever the cover: a bare
  // tree keeps its trunk and boughs.
  bool bark = !heart && vMapUv.x > 0.5 && vMapUv.y > 0.5;
  if ( heart && vSeasonC.x < 0.62 ) discard;
  // A card comes and goes a leaf at a time over a share of the cover, not
  // all at once: small patches of the sheet, fixed to it, so it never swims.
  if ( !bark && !heart ) {
    float grow = clamp( ( vSeasonC.x - vSeasonCard * ${(1 - CARD_FADE).toFixed(2)} ) / ${CARD_FADE.toFixed(2)}, 0.0, 1.0 );
    if ( seasonHash( floor( vMapUv * 96.0 ) ) >= grow ) discard;
  }`
      : ''
  }
  vec3 base = diffuseColor.rgb * mix( vec3( 1.0 ), vSeasonShade, vSeasonLeafy );
  float lum = dot( base, vec3( 0.3, 0.59, 0.11 ) );
  float rel = clamp( pow( lum / 0.12, 0.62 ), 0.5, 1.9 );
  // Each card turns to the second colour over a share of the mix, so that a
  // crown shifts colour card by card, softly, and none flips.
  float second = clamp( ( vSeasonC.y - fract( vSeasonCard * 13.7 + 0.31 ) * ${(1 - TINT_FADE).toFixed(2)} ) / ${TINT_FADE.toFixed(2)}, 0.0, 1.0 );
  vec3 tint = mix( vSeasonA, vSeasonB, second );
  base = mix( base, min( tint * rel, vec3( 1.5 ) ), vSeasonC.z * vSeasonLeafy );
  // Frost, over the whole crown, keeping the sprig's own strokes.
  #ifdef USE_COLOR
  vec3 sprig = diffuseColor.rgb / max( vColor.rgb, vec3( 0.002 ) );
  #else
  vec3 sprig = diffuseColor.rgb / max( diffuse, vec3( 0.002 ) );
  #endif
  float strokes = clamp( 0.72 + dot( sprig, vec3( 0.3, 0.59, 0.11 ) ) * 0.32, 0.8, 1.06 );
  vec3 frost = vSeasonFrost.rgb * strokes * vSeasonFrost.a;
  base = base * ( 1.0 - vSeasonFrost.a ) + frost;
  #ifdef LEAF_LIGHT
  leafSnow = frost;
  #endif
  diffuseColor.rgb = base;
}`;

/** Teach painted leaves (paintedTrees.ts, `leafMaterial`) the year. The
 * painted material reads its instance's colour as a tint; this one reads it as
 * seeds instead, so it replaces the chunk that multiplies by it. */
export function seasonalLeaves(
  material: THREE.Material,
  uniforms: SeasonUniforms,
  cards = true,
): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>${COMMON}${LEAF_VARYINGS}`,
      )
      .replace(
        '#include <color_vertex>',
        `#ifdef USE_COLOR
vColor = vec4( 1.0 );
vColor.rgb *= color;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>${LEAF_VERTEX}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>${COMMON}${LEAF_VARYINGS}`,
      )
      .replace('#include <color_fragment>', LEAF_FRAGMENT(cards));
  };
  material.customProgramCacheKey = () => `${key()}|season-leaves:${cards}`;
  material.needsUpdate = true;
}

/**
 * A tree's shadow as it is drawn into the shadow map: the caster is a solid
 * crown, and a bare tree must not throw one. Above the trunk, the shadow's
 * fragments are dropped by the same cover the leaves have, in chunks about
 * the size of a leaf mass, so that a thin crown throws a thin, broken shadow
 * and a bare one only its trunk and boughs'. `trunk` is the height, in metres
 * of the model, below which nothing is dropped.
 */
export function seasonalShadow(
  material: THREE.Material,
  uniforms: SeasonUniforms,
  trunk: number,
): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>${COMMON}
varying float vShadowCover;
varying vec3 vShadowAt;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${SEEDS}
vShadowCover = seasonRow( seasonKind, 0, seasonPhase ).a;
vShadowAt = transformed;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>${COMMON}
varying float vShadowCover;
varying vec3 vShadowAt;
// Soft blobs of 0..1, so that a thinning crown's shadow breaks up in rounded
// patches, not in squares.
float shadowBlobs( vec3 p ) {
  vec3 i = floor( p );
  vec3 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float a = mix( mix( seasonHash( i.xz + i.y * 17.0 ), seasonHash( i.xz + vec2( 1.0, 0.0 ) + i.y * 17.0 ), f.x ),
                 mix( seasonHash( i.xz + vec2( 0.0, 1.0 ) + i.y * 17.0 ), seasonHash( i.xz + vec2( 1.0, 1.0 ) + i.y * 17.0 ), f.x ), f.z );
  float b = mix( mix( seasonHash( i.xz + ( i.y + 1.0 ) * 17.0 ), seasonHash( i.xz + vec2( 1.0, 0.0 ) + ( i.y + 1.0 ) * 17.0 ), f.x ),
                 mix( seasonHash( i.xz + vec2( 0.0, 1.0 ) + ( i.y + 1.0 ) * 17.0 ), seasonHash( i.xz + vec2( 1.0, 1.0 ) + ( i.y + 1.0 ) * 17.0 ), f.x ), f.z );
  return mix( a, b, f.y );
}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
if ( vShadowAt.y > ${trunk.toFixed(3)} && shadowBlobs( vShadowAt * 1.6 ) > vShadowCover ) discard;`,
      );
  };
  material.customProgramCacheKey = () => `${key()}|season-shadow`;
  material.needsUpdate = true;
}

/** The pack's small growth, taught the year: grass and reeds take the tint,
 * flowers open and close, piles of leaves and petals come and go. */
export type PlantMode = 'grass' | 'reed' | 'flower' | 'litter';

const PLANT_VARYINGS = /* glsl */ `
varying float vPlantSeed;
varying float vPlantLying;
varying float vPlantUp;
varying float vPlantPatch;`;

/** What grass and reeds share: how far up the plant a vertex is (0 at the
 * root, 1 at `top` tiles and over), and where the plant stands in the broad
 * patches of damp and sun-dried growth, 0..1. */
function standing(top: number): string {
  return /* glsl */ `
#ifdef USE_INSTANCING
vPlantUp = clamp( ( mat3( instanceMatrix ) * position ).y / ${top.toFixed(2)}, 0.0, 1.0 );
{
  vec2 p = instanceMatrix[3].xz / 7.0;
  vec2 i = floor( p );
  vec2 f = p - i;
  f = f * f * ( 3.0 - 2.0 * f );
  vPlantPatch = mix(
    mix( seasonHash( i ), seasonHash( i + vec2( 1.0, 0.0 ) ), f.x ),
    mix( seasonHash( i + vec2( 0.0, 1.0 ) ), seasonHash( i + vec2( 1.0, 1.0 ) ), f.x ),
    f.y );
}
#else
vPlantUp = 1.0;
vPlantPatch = 0.5;
#endif`;
}

/** Grass and reeds take the light as the ground under them does, not blade
 * by blade: a clump is one soft thing, not a bundle of lit facets. */
const UP_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
objectNormal = vec3( 0.0, 1.0, 0.0 );`;

const PLANT_VERTEX: Record<PlantMode, string> = {
  // Snow buries the grass where it lies on the ground, all but one tuft in
  // eight, which stands short and dry through it.
  grass: /* glsl */ `
#ifdef USE_INSTANCING
vPlantSeed = seasonHash( instanceMatrix[3].xz );
vPlantLying = uGroundSnow > 0.001
  ? smoothstep( -0.05, 0.5, snowCover( uGroundSnow ) - snowBanks( uWear, instanceMatrix[3].xz ) )
  : 0.0;
transformed *= 1.0 - vPlantLying * ( vPlantSeed < 0.125 ? 0.45 : 1.0 );
#else
vPlantSeed = 0.5;
vPlantLying = 0.0;
#endif${standing(0.3)}`,
  reed: /* glsl */ `
#ifdef USE_INSTANCING
vPlantSeed = seasonHash( instanceMatrix[3].xz );
#else
vPlantSeed = 0.5;
#endif${standing(0.7)}`,
  // Red above a half says a spring flower, green is the moment it opens.
  flower: /* glsl */ `
${SEEDS}
vPlantSeed = seasonSeed.g;
{
  float amount = seasonSeed.r > 0.5 ? uSpringBloom : uBloom;
  float open = clamp( ( amount - seasonSeed.g ) / 0.18, 0.0, 1.0 );
  open = open * open * ( 3.0 - 2.0 * open );
  transformed *= open;
}`,
  litter: /* glsl */ `
${SEEDS}
vPlantSeed = seasonSeed.g;
{
  float amount = seasonRow( seasonKind, 2, seasonPhase ).y;
  float open = smoothstep( 0.03, 0.4, amount );
  transformed *= open;
}`,
};

const PLANT_FRAGMENT: Record<PlantMode, string> = {
  // What stands through the snow is dead, brown and frosted.
  grass: /* glsl */ `${tintFragment('uGrass')}
{
  float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  vec3 straw = vec3( 0.3, 0.21, 0.11 ) * clamp( pow( lum / 0.08, 0.7 ), 0.6, 1.5 );
  diffuseColor.rgb = mix( diffuseColor.rgb, straw, vPlantLying * 0.9 );
  diffuseColor.rgb = mix( diffuseColor.rgb, ${SNOW_ALBEDO}, vPlantLying * 0.18 );
}`,
  reed: tintFragment('uReed'),
  flower: '#include <color_fragment>',
  litter: '#include <color_fragment>',
};

function tintFragment(uniform: string): string {
  return /* glsl */ `
#include <color_fragment>
{
  vec3 c = diffuseColor.rgb;
  float leafy = smoothstep( 1.03, 1.12, c.g / max( max( c.r, c.b ), 0.001 ) );
  float lum = dot( c, vec3( 0.3, 0.59, 0.11 ) );
  vec3 target = ${uniform}.rgb * clamp( pow( lum / 0.1, 0.75 ), 0.35, 2.0 );
  // Each tuft goes its own way, a little.
  float own = clamp( ${uniform}.a * ( 0.75 + vPlantSeed * 0.5 ), 0.0, 1.0 );
  diffuseColor.rgb = mix( c, target, own * leafy );
  // Damp and deep in one broad patch, sun-dried in the next.
  diffuseColor.rgb *= mix( vec3( 0.84, 0.94, 0.86 ), vec3( 1.16, 1.08, 0.84 ), vPlantPatch );
  // Dark at the root, where the clump shades itself, and light at the tips.
  diffuseColor.rgb *= mix( 0.58, 1.1, vPlantUp );
}`;
}

export function seasonalPlants(
  material: THREE.Material,
  uniforms: SeasonUniforms,
  mode: PlantMode,
): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>${COMMON}${PLANT_VARYINGS}${SNOW_BANKS}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>${PLANT_VERTEX[mode]}`,
      );
    if (mode === 'grass' || mode === 'reed') {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        UP_NORMAL,
      );
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>${COMMON}${PLANT_VARYINGS}`,
      )
      .replace('#include <color_fragment>', PLANT_FRAGMENT[mode]);
  };
  material.customProgramCacheKey = () => `${key()}|season-${mode}`;
  material.needsUpdate = true;
}

/** The three numbers an instance's colour carries, as it is written
 * (landscapePlan.ts): `kind` is 0..KIND_STEPS-1. */
export function packSeed(
  kind: number,
  turn: number,
  shade: number,
  into: THREE.Color,
): THREE.Color {
  return into.setRGB((kind + 0.5) / KIND_STEPS, turn, shade);
}
