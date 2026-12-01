/**
 * Smoke: soft round puffs that face the camera, swell as they rise, drift
 * east and thin away. One instanced mesh holds every plume in view, filled
 * again each frame.
 */
import * as THREE from 'three';
import {fogged, type Fog} from '../fog.ts';

const PUFFS = 7;
const MOST = 1536;

export interface PlumeLook {
  colour: THREE.Color;
  /** How high a puff rises, in tiles, and how wide it ends. */
  rise: number;
  width: number;
  /** Milliseconds a puff lasts. */
  lasts: number;
  /** How thick it is at its thickest, 0..1. */
  thick: number;
}

/** From a chimney of a building at work. */
export const CHIMNEY: PlumeLook = {
  colour: new THREE.Color(0xd8d2c9),
  rise: 1.7,
  width: 0.78,
  lasts: 4200,
  thick: 0.85,
};

/** The fumes of a sulfur vent. */
export const FUMES: PlumeLook = {
  colour: new THREE.Color(0xe6da7a),
  rise: 1,
  width: 0.55,
  lasts: 3600,
  thick: 0.6,
};

/** A round, ragged blot, white, fading to nothing at its edge. */
function puffTexture(): THREE.DataTexture {
  const side = 64;
  const data = new Uint8Array(side * side * 4);
  const blots: readonly (readonly [number, number, number])[] = [
    [0, 0, 0.78],
    [-0.35, 0.2, 0.52],
    [0.36, 0.14, 0.5],
    [0.05, 0.42, 0.46],
    [-0.1, -0.34, 0.5],
    [0.3, -0.26, 0.4],
  ];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const u = (x / (side - 1)) * 2 - 1;
      const v = (y / (side - 1)) * 2 - 1;
      let clear = 1;
      for (const [cx, cy, r] of blots) {
        const near = Math.max(0, 1 - Math.hypot(u - cx, v - cy) / r);
        clear *= 1 - Math.min(1, near * 1.7) * 0.75;
      }
      // Lit from above.
      const shade = 205 + 50 * Math.max(0, Math.min(1, (v + 1) / 2));
      data.set([shade, shade, shade, (1 - clear) * 255], (y * side + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, side, side);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class Smoke {
  readonly mesh: THREE.InstancedMesh;
  #fade: THREE.InstancedBufferAttribute;
  #count = 0;
  #matrix = new THREE.Matrix4();
  #texture = puffTexture();

  constructor(fog: Fog) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.#fade = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    this.#fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aFade', this.#fade);
    const material = new THREE.MeshBasicMaterial({
      map: this.#texture,
      transparent: true,
      depthWrite: false,
    });
    material.onBeforeCompile = shader => {
      // Turned to face the camera: the instance only places and sizes it.
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aFade;\nvarying float vFade;',
        )
        .replace(
          '#include <begin_vertex>',
          `vFade = aFade;
vec3 transformed =
  vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x +
  vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * position.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\ndiffuseColor.a *= vFade;',
        );
    };
    material.customProgramCacheKey = () => 'landscape-smoke';
    this.mesh = new THREE.InstancedMesh(geometry, fogged(material, fog), MOST);
    this.mesh.setColorAt(0, CHIMNEY.colour);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  begin(): void {
    this.#count = 0;
  }

  /** One plume rising from a point; `seed` sets it apart from its
   * neighbours. */
  plume(
    x: number,
    y: number,
    z: number,
    nowMs: number,
    seed: number,
    look: PlumeLook = CHIMNEY,
  ): void {
    for (let i = 0; i < PUFFS; i++) {
      if (this.#count >= MOST) return;
      const turn = i / PUFFS + (seed % 17) / 17;
      const age = (nowMs / look.lasts + turn) % 1;
      const wide = look.width * (0.25 + 0.75 * age);
      const sway = Math.sin(age * 5 + i * 2.4 + seed) * 0.08 * age;
      this.#matrix.makeScale(wide, wide, wide);
      this.#matrix.setPosition(
        x + age * age * 0.75 + sway,
        y + (1 - (1 - age) * (1 - age)) * look.rise,
        z + sway * 0.7,
      );
      this.mesh.setMatrixAt(this.#count, this.#matrix);
      this.mesh.setColorAt(this.#count, look.colour);
      // In quickly, out slowly.
      this.#fade.array[this.#count] =
        look.thick * Math.min(1, age * 8) * (1 - age) ** 1.2;
      this.#count++;
    }
  }

  end(): void {
    const n = this.#count;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    for (const a of [
      this.mesh.instanceMatrix,
      this.mesh.instanceColor!,
      this.#fade,
    ]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    this.#texture.dispose();
  }
}
