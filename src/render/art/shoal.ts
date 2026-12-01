/**
 * A fishing ground: five fish circling just under the surface, and a faint
 * ring spreading on the water over them. The pack's two fish are food; these
 * are the code's fish (tools/art/lib/fish.ts), laid flat, and the graphics
 * chip swims them. Each rides at its own depth, so they come up and go
 * dim in the water as it moves, and now and then one breaks the surface.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {buildFish} from '../../../tools/art/lib/fish.ts';
import {fogged, type Fog} from '../fog.ts';
import type {Design} from './chunked.ts';

export const FISH = 'fish';
export const RIPPLE = 'ripple';

/** The water over them, which every fish is dyed toward, more with depth. */
const WATER = new THREE.Color(0x1b4a45);
/** How far the fish's own colours are dyed toward it, and how far more at
 * the bottom of a dive. */
const WASH = 0.6;
const DIVE_WASH = 0.5;
/** How far under the surface a fish rides at its deepest, in metres. */
const DEEPEST = 0.3;
/** How far over it a leap lifts a fish, in metres. */
const LEAP = 0.32;

/** Each fish: nose to tail in metres, the circle it swims, where on it, and
 * how many radians a second. */
const SCHOOL: readonly (readonly [number, number, number, number])[] = [
  [1.25, 0.8, 0, 0.7],
  [1.05, 0.55, 1.3, 0.7],
  [0.95, 1.0, 2.6, 0.7],
  [1.1, 0.7, 3.8, 0.7],
  [0.9, 1.05, 5.1, 0.7],
];

function schoolGeometry(): THREE.BufferGeometry {
  // The code's fish hangs by its tail, head down. Laid flat with its nose to
  // +z and on its side: from the game's camera only the side view has the
  // forked tail and fins that say fish.
  const level = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0, 1, 0),
  );
  const source = buildFish(1).geometry as THREE.BufferGeometry;
  const parts = SCHOOL.map(([length, radius, phase, speed]) => {
    const fish = source.clone();
    fish.applyMatrix4(level);
    fish.translate(0, 0, -0.5);
    fish.scale(length, length * 0.35, length);
    fish.translate(radius, 0, 0);
    fish.computeVertexNormals();
    const count = fish.getAttribute('position').count;
    const swim = new Float32Array(count * 3);
    const colour = fish.getAttribute('color') as THREE.BufferAttribute;
    const mixed = new THREE.Color();
    for (let i = 0; i < count; i++) {
      swim.set([phase, speed, length], i * 3);
      mixed.fromBufferAttribute(colour, i).lerp(WATER, WASH);
      colour.setXYZ(i, mixed.r, mixed.g, mixed.b);
    }
    fish.setAttribute('aSwim', new THREE.BufferAttribute(swim, 3));
    return fish;
  });
  const school = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return school;
}

/** A thin flat ring a metre across. */
function ringGeometry(): THREE.BufferGeometry {
  const outer = new THREE.RingGeometry(0.88, 1, 36).rotateX(-Math.PI / 2);
  const inner = new THREE.RingGeometry(0.5, 0.62, 28).rotateX(-Math.PI / 2);
  return mergeGeometries([outer, inner])!;
}

/** Both turned by where they are, so that no two grounds move as one. */
const SEED = /* glsl */ `
float seed = 0.0;
#ifdef USE_INSTANCING
seed = fract(instanceMatrix[3].x * 3.17 + instanceMatrix[3].z * 5.71) * 6.2832;
#endif`;

export class Shoal {
  readonly designs = new Map<string, Design>();
  #time = {value: 0};

  constructor(fog: Fog) {
    const fish = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      // Seen through a skin of water, and often away from the sun.
      emissive: 0x0f1c1f,
    });
    fish.onBeforeCompile = shader => {
      shader.uniforms['uTime'] = this.#time;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec3 aSwim;\nuniform float uTime;\nvarying float vDive;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{${SEED}
  float turned = -(uTime * aSwim.y + aSwim.x + seed);
  // Each rides at its own depth, drifting, and now and then one breaks the
  // surface for a moment.
  float drift = 0.65 + 0.35 * sin(uTime * 0.31 + aSwim.x * 2.3 + seed);
  float leap = pow(max(0.0, sin(uTime * 0.47 + aSwim.x * 1.9 + seed)), 40.0);
  float dive = drift * (1.0 - leap);
  vDive = dive;
  transformed.y += leap * ${LEAP.toFixed(2)} - dive * ${DEEPEST.toFixed(2)};
  // The tail beats from side to side, the head hardly.
  float tail = clamp(0.5 - transformed.z / aSwim.z, 0.0, 1.0);
  transformed.x += sin(uTime * 7.0 + aSwim.x * 3.0) * tail * tail * 0.13;
  float c = cos(turned);
  float s = sin(turned);
  transformed.xz = vec2(c * transformed.x + s * transformed.z,
    c * transformed.z - s * transformed.x);
}`,
        );
      // The deeper, the more of the water's colour: a dark shape in it.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDive;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${WATER.r.toFixed(3)}, ${WATER.g.toFixed(3)}, ${WATER.b.toFixed(3)}), vDive * ${DIVE_WASH});`,
        );
    };
    fish.customProgramCacheKey = () => 'landscape-fish';
    const ripple = new THREE.MeshBasicMaterial({
      color: 0xcfe6ea,
      transparent: true,
      depthWrite: false,
    });
    ripple.onBeforeCompile = shader => {
      shader.uniforms['uTime'] = this.#time;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uTime;\nvarying float vAge;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{${SEED}
  // Two rings, the inner half a beat behind, each spreading and fading.
  vAge = fract(uTime * 0.42 + seed + (length(transformed.xz) < 0.8 ? 0.5 : 0.0));
  transformed.xz *= 0.4 + 2.1 * vAge;
}`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAge;')
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.a *= (1.0 - vAge) * (1.0 - vAge) * 0.45;',
        );
    };
    ripple.customProgramCacheKey = () => 'landscape-ripple';
    this.designs.set(FISH, {
      geometry: schoolGeometry(),
      material: fogged(fish, fog),
      depth: undefined,
      shadow: false,
    });
    this.designs.set(RIPPLE, {
      geometry: ringGeometry(),
      material: fogged(ripple, fog),
      depth: undefined,
      shadow: false,
    });
  }

  frame(nowMs: number): void {
    this.#time.value = (nowMs / 1000) % 3600;
  }

  dispose(): void {
    for (const {geometry, material} of this.designs.values()) {
      geometry.dispose();
      material.dispose();
    }
  }
}
