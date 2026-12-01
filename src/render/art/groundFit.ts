/**
 * Art that meets the ground where it is: a vertex with `aFit` (bake.ts) is
 * moved that share of the way onto the drawn ground under it, a little below
 * it. A paddy's field (tools/art/lib/field.ts) marks the edge of its sheet
 * so: its plots stay flat at the building's floor, and all round them the
 * sheet slopes down, or up, to the ground on every side, however it lies.
 *
 * The ground's height comes from a picture of its corner heights, read in the
 * vertex shader; it is sounded again when the map changes.
 */
import * as THREE from 'three';
import type {MapView} from '../../sim/map.ts';
import {cornerHeight} from '../heights.ts';
import {FIT} from './bake.ts';

/** How far under the drawn ground a fitted vertex goes, in tiles: the ground
 * is two triangles to a tile, and the picture is read smoothly between its
 * corners. */
const SINK = 0.015;

const VERTEX_PARS = /* glsl */ `
attribute float ${FIT};
uniform sampler2D uGround;
uniform float uGroundCorners;`;

/**
 * After `begin_vertex`, before skinning and projection. A positive `aFit`
 * moves the vertex that share of the way onto the ground; a negative one
 * lifts or lowers it, as something standing on the ground, by the ground's
 * height over the floor: so a tuft of grass keeps its height.
 */
const FIT_VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
if (${FIT} != 0.0) {
  mat4 fitPlace = modelMatrix * instanceMatrix;
  vec4 fitAt = fitPlace * vec4(transformed, 1.0);
  float ground = texture2D(uGround, (fitAt.xz + 0.5) / uGroundCorners).r
    - ${SINK.toFixed(4)};
  float scaleY = length(fitPlace[1].xyz);
  float from = ${FIT} > 0.0 ? fitAt.y : fitPlace[3].y;
  transformed.y += (ground - from) * abs(${FIT}) / scaleY;
}
#endif`;

export class GroundFit {
  #heights = new Uint16Array(1);
  #texture: THREE.DataTexture;
  readonly uniforms = {
    uGround: {value: null as THREE.DataTexture | null},
    uGroundCorners: {value: 1},
  };

  constructor() {
    this.#texture = this.#make(1);
  }

  /** Take the ground's shape, as it is now. */
  sound(map: Pick<MapView, 'size' | 'height'>): void {
    const corners = map.size + 1;
    if (this.#heights.length !== corners * corners) {
      this.#texture.dispose();
      this.#heights = new Uint16Array(corners * corners);
      this.#texture = this.#make(corners);
    }
    for (let y = 0; y < corners; y++) {
      for (let x = 0; x < corners; x++) {
        this.#heights[y * corners + x] = THREE.DataUtils.toHalfFloat(
          cornerHeight(map, x, y),
        );
      }
    }
    this.#texture.needsUpdate = true;
  }

  /** Teach a material to fit, after whatever it was taught before. */
  patch(material: THREE.Material): void {
    const before = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>${FIT_VERTEX}`,
        );
    };
    material.customProgramCacheKey = () => `${key()}|fit`;
  }

  dispose(): void {
    this.#texture.dispose();
  }

  #make(corners: number): THREE.DataTexture {
    const texture = new THREE.DataTexture(
      this.#heights,
      corners,
      corners,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.unpackAlignment = 2;
    texture.needsUpdate = true;
    this.uniforms.uGround.value = texture;
    this.uniforms.uGroundCorners.value = corners;
    return texture;
  }
}
