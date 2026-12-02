/**
 * Shadow edges: each read from the shadow map is filtered by the graphics chip
 * over the four texels round it. Three reads five of them; this file reads
 * `SHADOW_TAPS` round a wider disc (the sun's `shadow.radius`), for the soft,
 * blurred edge the snow asks for. At 5K those reads were among the dearest
 * things in a frame, so the count is one number here.
 *
 * It depends on the text of three's shader chunk (checked with 0.185.1), which
 * its test holds it to.
 */
import * as THREE from 'three';

const INCLUDE = '#include <shadowmap_pars_fragment>';

/** three's five reads round a disc, for a sun's PCF shadow. */
const FIVE_READS = /shadow = \(\s*texture\( shadowMap, [^;]*?\) \* 0\.2;/;

/** How many reads a shadow takes, round a disc turned a little at each pixel
 * (three's own `phi` and `radius`, which the chunk has set by then): more
 * than one, so that the edges can be blurred wide without banding. Eight
 * reads at a wide radius cost about as much as three's five at a narrow one,
 * and they are read once each, not five times each, as before this file. */
export const SHADOW_TAPS = 8;

const TAPS = Array.from(
  {length: SHADOW_TAPS},
  (_, i) =>
    `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${i}, ${SHADOW_TAPS}, phi ) * radius, shadowCoord.z ) )`,
).join(' +\n    ');

const MANY_READS = `shadow = (\n    ${TAPS}\n  ) * ${(1 / SHADOW_TAPS).toFixed(4)};`;

/** A fragment shader, its includes not yet put in, made to read each shadow
 * once. */
export function oneReadShadows(source: string): string {
  if (!source.includes(INCLUDE)) return source;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!FIVE_READS.test(chunk)) {
    throw new Error("three's shadow shader is not the one this knows");
  }
  return source.replace(INCLUDE, chunk.replace(FIVE_READS, MANY_READS));
}
