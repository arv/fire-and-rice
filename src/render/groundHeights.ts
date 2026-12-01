/**
 * The ground's height at every tile corner, as a texture the art's shaders
 * can read: a footing under a building reaches down to the ground wherever it
 * falls away (artMaterial.ts), whatever the slope. One picture for the view,
 * shared through these uniforms; the ground keeps it current.
 */
import * as THREE from 'three';
import type {MapView} from '../sim/map.ts';
import {cornerHeight} from './heights.ts';

export const groundHeightUniforms = {
  uGroundH: {value: null as THREE.DataTexture | null},
  uGroundSide: {value: 1},
};

/** The picture of the corners: (size + 1) squared, one float each. */
export function paintHeights(
  map: Pick<MapView, 'size' | 'height'>,
  into?: THREE.DataTexture,
): THREE.DataTexture {
  const side = map.size + 1;
  const texture =
    into ??
    new THREE.DataTexture(
      new Float32Array(side * side),
      side,
      side,
      THREE.RedFormat,
      THREE.FloatType,
    );
  const data = texture.image.data as Float32Array;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      data[y * side + x] = cornerHeight(map, x, y);
    }
  }
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
