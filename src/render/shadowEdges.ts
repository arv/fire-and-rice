/**
 * Shadow edges read from the shadow map once a pixel, not five times. The one
 * read is still filtered by the graphics chip over the four texels round it,
 * so an edge stays soft, if a little crisper. At 5K those reads were among the
 * dearest things in a frame.
 *
 * It depends on the text of three's shader chunk (checked with 0.185.1), which
 * its test holds it to.
 */
import * as THREE from 'three';

const INCLUDE = '#include <shadowmap_pars_fragment>';

/** three's five reads round a disc, for a sun's PCF shadow. */
const FIVE_READS = /shadow = \(\s*texture\( shadowMap, [^;]*?\) \* 0\.2;/;

const ONE_READ =
  'shadow = texture( shadowMap, vec3( shadowCoord.xy, shadowCoord.z ) );';

/** A fragment shader, its includes not yet put in, made to read each shadow
 * once. */
export function oneReadShadows(source: string): string {
  if (!source.includes(INCLUDE)) return source;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (!FIVE_READS.test(chunk)) {
    throw new Error("three's shadow shader is not the one this knows");
  }
  return source.replace(INCLUDE, chunk.replace(FIVE_READS, ONE_READ));
}
