/**
 * Teaches a stock three.js material to pose an InstancedMesh in the vertex
 * shader. The caller supplies GLSL defining
 *
 *     mat4 crowdPose()
 *
 * which returns the model-space transform for the current vertex of the
 * current instance; `instanceMatrix` then places it in the world as usual,
 * so lights, shadows, fog and tone mapping are three.js's own.
 */
import type * as THREE from 'three';

export interface PoseShader {
  /** Declarations plus `mat4 crowdPose()`. */
  glsl: string;
  /** Normal in the posed frame, given `m = crowdPose()`. Defaults to
   * `mat3(m) * normal`. */
  normal?: string;
  /** Position in the posed frame. Defaults to `(m * vec4(position, 1)).xyz`. */
  position?: string;
  uniforms: Record<string, THREE.IUniform>;
  /** Distinguishes programs that differ only in the injected code. */
  key: string;
}

/**
 * Per-instance team colour: `aTint` (instanced) recolours the vertices whose
 * `tintMask` is 1 and leaves skin, hair and tools alone.
 */
const TINT_DECLARE = /* glsl */ `
attribute vec3 aTint;
attribute float tintMask;
`;

const SEAT_OF_TINT = /* glsl */ `
#ifdef ART_SEATS
{
  float seatBest = 1e9;
  vSeat = 0.0;
  for ( int s = 0; s < 4; s ++ ) {
    vec3 seatD = aTint - uSeats[ s ];
    float seatSq = dot( seatD, seatD );
    if ( seatSq < seatBest ) { seatBest = seatSq; vSeat = float( s ); }
  }
}
#endif`;

export function patchMaterial(
  material: THREE.Material,
  pose: PoseShader,
  {tint = true, lit = true}: {tint?: boolean; lit?: boolean} = {},
): void {
  const normal = pose.normal ?? 'mat3(m) * normal';
  const position = pose.position ?? '(m * vec4(position, 1.0)).xyz';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, pose.uniforms);
    let vs = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>\n${tint && lit ? TINT_DECLARE : ''}\n${pose.glsl}`,
    );
    if (lit) {
      // The lit chunks ask for the normal before the position.
      vs = vs
        .replace(
          '#include <beginnormal_vertex>',
          `mat4 m = crowdPose();\nvec3 objectNormal = ${normal};`,
        )
        .replace('#include <begin_vertex>', `vec3 transformed = ${position};`);
      if (tint) {
        // A banner's crest is the owner's seat's (art/artMaterial.ts, which
        // declares the seats where there is an atlas): the nearest seat
        // colour to the instance's tint.
        vs = vs.replace(
          'vec3 transformed = ' + position + ';',
          `vec3 transformed = ${position};\n${SEAT_OF_TINT}`,
        );
        // A varying of its own, so that it works whether the material is
        // coloured by vertex, by texture or by neither.
        vs = vs
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vTint;',
          )
          .replace(
            'void main() {',
            'void main() {\nvTint = mix(vec3(1.0), aTint, tintMask);',
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vTint;',
          )
          .replace(
            '#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb *= vTint;',
          );
      }
    } else {
      vs = vs.replace(
        '#include <begin_vertex>',
        `mat4 m = crowdPose();\nvec3 transformed = ${position};`,
      );
    }
    shader.vertexShader = vs;
  };
  material.customProgramCacheKey = () => `crowd:${pose.key}:${lit}:${tint}`;
}
