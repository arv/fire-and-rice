/**
 * The painted style on the pack's own pieces. Their palette is flat and
 * cool, so this warms and deepens it, lays painted grain over it by world
 * position, and darkens the foot of each wall, which settles it on the
 * ground.
 */
import * as THREE from 'three';
import {paintedDetail} from '../paint/surfacePaint.ts';

const TINT = 0xffd7a4;

const repainted = new Map<THREE.Material, THREE.Material>();
let grain: THREE.DataTexture | null = null;

function repaint(source: THREE.Material): THREE.Material {
  if (!(source instanceof THREE.MeshLambertMaterial)) return source;
  // Leaf cards keep their own greens: darkened, they sink into the ground.
  if (source.alphaTest > 0) return source;
  let material = repainted.get(source);
  if (!material) {
    const copy = source.clone();
    copy.color.multiply(new THREE.Color(TINT));
    grain ??= paintedDetail('timber', 0x7a5230);
    const uniforms = {uGrain: {value: grain}};
    copy.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D uGrain;\nvarying vec3 vAt;',
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `#include <map_fragment>
          {
            // Positions are in tiles: one painting every two thirds of one.
            vec2 over = vec2(vAt.y, vAt.x + vAt.z) * 1.5;
            vec3 strokes = texture2D(uGrain, over).rgb * 2.0;
            diffuseColor.rgb *= mix(vec3(1.0), strokes, 0.75);
            diffuseColor.rgb *= mix(0.45, 1.0, smoothstep(0.0, 0.2, vAt.y));
          }`,
        );
    };
    copy.customProgramCacheKey = () => 'painted-over';
    material = copy;
    repainted.set(source, material);
  }
  return material;
}

export function paintOver(root: THREE.Object3D): void {
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const old = object.material as THREE.Material | THREE.Material[];
    object.material = Array.isArray(old) ? old.map(repaint) : repaint(old);
  });
}
