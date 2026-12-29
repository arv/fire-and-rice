/**
 * Shadow edges as a sun with some width throws them: sharp where a thing
 * meets the ground, softer the further the shadow falls from what throws it.
 * So a wall's foot stands firmly on the ground while the shadow of a cedar's
 * tip melts into the grass.
 *
 * At each pixel a few reads of the sun's depths (`sunShadowMap`) find how far
 * toward the sun whatever is in the way stands. That distance and the sun's
 * width give the edge's radius. The shadow map is then read over a disc that
 * wide, each read filtered by the graphics chip over the four texels round it.
 * The reads stand still, so there is no grain, and their number is set by the
 * widest disc: spread wider they would show as copies of the shadow. Where
 * nothing is in the way, or it is near, four reads are enough, which is more
 * than nine tenths of a picture: the reads are among the dearest things in a
 * frame at 5K.
 *
 * It depends on the text of three's shader chunk (checked with 0.185.1), which
 * its test holds it to.
 */
import * as THREE from 'three';

const INCLUDE = '#include <shadowmap_pars_fragment>';
const GET_SHADOW = 'float getShadow( sampler2DShadow shadowMap';

/** three's five reads round a disc, for a sun's PCF shadow. */
const FIVE_READS = /shadow = \(\s*texture\( shadowMap, [^;]*?\) \* 0\.2;/;

/** The sharpest and the widest an edge's radius goes, in shadow-map texels.
 * Any sharper and the texels show as steps. */
const SHARPEST = 1.75;
const WIDEST = 6;

/** How many reads look for what is in the way, and how many of the map follow
 * for a sharp edge and for a soft one. */
export const SEARCH_READS = 5;
/** Looks close by, where that found nothing and yet there is shade. */
export const CLOSE_READS = 8;
export const SHARP_READS = 4;
export const SOFT_READS = 16;

/** The sun's width, as the tangent of half the angle it fills: many times the
 * real one's 0.005, whose edges would be too sharp to see from up here. */
const SUN_WIDTH = 0.07;
/** How many times wider the light is under a rain cloud. */
const RAIN_WIDTH = 4;

/** `count` points spread evenly over a disc of radius 1. */
function disc(count: number): [number, number][] {
  return Array.from({length: count}, (_, i) => {
    const r = Math.sqrt((i + 0.5) / count);
    const turn = i * Math.PI * (3 - Math.sqrt(5));
    return [Math.cos(turn) * r, Math.sin(turn) * r];
  });
}

const vec2 = (at: readonly number[]): string =>
  `vec2( ${at.map(v => v.toFixed(4)).join(', ')} )`;

/** The sum of `count` looks for what is in the way, over a disc. */
const search = (count: number, radius: string): string =>
  disc(count)
    .map(at => `inTheWay( at, ${vec2(at)} * ${radius} )`)
    .join(' +\n    ');

/** The mean of `count` reads of the shadow map over a disc. A read is held
 * nearer the sun the further out it stands, by half of what a thing at the
 * found distance would allow: a sloping roof in another's soft edge would
 * otherwise shade itself. */
const mean = (count: number): string =>
  `( ${disc(count)
    .map(
      at =>
        `texture( map, at + vec3( ${vec2(at)} * radius, ${(-0.5 * Math.hypot(...at)).toFixed(4)} * gap ) )`,
    )
    .join(' +\n    ')} ) * ${(1 / count).toFixed(4)}`;

const SOFT_SUN = /* glsl */ `
uniform highp sampler2D uSunDepth;
// How much nearer the sun than \`at\` the thing beside it is, and 1 to count
// it; nothing where nothing is.
vec2 inTheWay( vec3 at, vec2 beside ) {
  float depth = 1.0 - textureLod( uSunDepth, at.xy + beside, 0.0 ).r;
  float gap = at.z - depth;
  return depth > 0.0 && gap > 0.0 ? vec2( gap, 1.0 ) : vec2( 0.0 );
}
float softSun( sampler2DShadow map, vec3 at, float texel, float width ) {
  float sharpest = ${SHARPEST.toFixed(2)} * texel;
  float widest = ${WIDEST.toFixed(2)} * texel;
  vec2 found = ${search(SEARCH_READS, 'widest')};
  float gap = 0.0;
  float radius = sharpest;
  if ( found.y == 0.0 ) {
    float sharp = ${mean(SHARP_READS)};
    if ( sharp == 1.0 ) return sharp;
    // In the shadow of something thin, a pole, that the search went by on
    // either side: look again, close by.
    found = ${search(CLOSE_READS, '( sharpest + texel )')};
    if ( found.y == 0.0 ) return sharp;
  }
  gap = found.x / found.y;
  radius = clamp( gap * width, sharpest, widest );
  if ( radius <= sharpest ) return ${mean(SHARP_READS)};
  return ${mean(SOFT_READS)};
}
`;

/** A fragment shader, its includes not yet put in, made to read each shadow
 * the way above. It is given `uSunDepth`, a `sunShadowMap`'s texture; with
 * none, its edges are all sharp. */
export function softShadows(source: string): string {
  if (!source.includes(INCLUDE)) return source;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!FIVE_READS.test(chunk) || !chunk.includes(GET_SHADOW)) {
    throw new Error("three's shadow shader is not the one this knows");
  }
  return source.replace(
    INCLUDE,
    chunk
      .replace(GET_SHADOW, `${SOFT_SUN}\n${GET_SHADOW}`)
      .replace(
        FIVE_READS,
        'shadow = softSun( shadowMap, shadowCoord.xyz, texelSize.x, shadowRadius );',
      ),
  );
}

/**
 * A shadow map `side` texels wide whose depths can be read as well as compared
 * with. three's own keeps them only in a texture that answers "nearer or not".
 * It paints them into the colours too, though, as one less the depth and 1
 * where there is nothing (`MeshDepthMaterial`, its packing left as it comes):
 * here that is a half float, fine enough to measure by. A chip that cannot
 * draw into one gets a byte, whose edges widen in steps.
 */
export function sunShadowMap(
  side: number,
  extensions: Pick<THREE.WebGLExtensions, 'has'>,
): THREE.WebGLRenderTarget {
  const halfFloats =
    extensions.has('EXT_color_buffer_float') ||
    extensions.has('EXT_color_buffer_half_float');
  const depthTexture = new THREE.DepthTexture(
    side,
    side,
    THREE.UnsignedIntType,
  );
  depthTexture.compareFunction = THREE.LessEqualCompare;
  depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
  return new THREE.WebGLRenderTarget(side, side, {
    format: THREE.RedFormat,
    type: halfFloats ? THREE.HalfFloatType : THREE.UnsignedByteType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthTexture,
  });
}

/** What `shadow.radius` is to be for the sun's camera: the radius of an edge,
 * in shares of the map, for each share of the camera's depth between a thing
 * and its shadow. `gloom` is how far rain has closed the sky, 0..1. */
export function edgeSpread(
  camera: THREE.OrthographicCamera,
  gloom: number,
): number {
  const width = SUN_WIDTH * (1 + (RAIN_WIDTH - 1) * gloom);
  return (width * (camera.far - camera.near)) / (camera.right - camera.left);
}
