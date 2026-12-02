/**
 * Shadow edges: each read from the shadow map is filtered by the graphics chip
 * over the four texels round it. Three reads five of them round a disc turned
 * at each pixel; this file reads `SHADOW_TAPS`, fixed, at the corners of a
 * square whose half side is half the sun's `shadow.radius` in texels. With a
 * shadow map half as fine as it was (matchView.ts, `SHADOW_MAP`) the four
 * overlap into one soft edge with no grain, and cost about what one read of
 * the finer map did: the reads were among the dearest things in a frame at
 * 5K, and the map's own pass is a quarter of the size.
 *
 * It depends on the text of three's shader chunk (checked with 0.185.1), which
 * its test holds it to.
 */
import * as THREE from 'three';

const INCLUDE = '#include <shadowmap_pars_fragment>';

/** three's five reads round a disc, for a sun's PCF shadow. */
const FIVE_READS = /shadow = \(\s*texture\( shadowMap, [^;]*?\) \* 0\.2;/;

/** Where the four reads stand, in shares of the radius (`radius` is three's,
 * set by the chunk before them). */
const CORNERS = ['-0.5, -0.5', '0.5, -0.5', '-0.5, 0.5', '0.5, 0.5'];
export const SHADOW_TAPS = CORNERS.length;

const TAPS = CORNERS.map(
  at =>
    `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${at} ) * radius, shadowCoord.z ) )`,
).join(' +\n    ');

const MANY_READS = `shadow = (\n    ${TAPS}\n  ) * ${(1 / SHADOW_TAPS).toFixed(4)};`;

/** A fragment shader, its includes not yet put in, made to read each shadow
 * the way above. */
export function softShadows(source: string): string {
  if (!source.includes(INCLUDE)) return source;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!FIVE_READS.test(chunk)) {
    throw new Error("three's shadow shader is not the one this knows");
  }
  return source.replace(INCLUDE, chunk.replace(FIVE_READS, MANY_READS));
}
