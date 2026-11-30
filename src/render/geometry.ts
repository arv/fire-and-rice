/**
 * Stand-in shapes are a few primitives, each in one colour, merged into one
 * geometry with the colours in its vertices: one draw call a shape, and one
 * material for all of them.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** Give a geometry one colour, ready for `merge`. */
export function paint(
  geometry: THREE.BufferGeometry,
  colour: number,
): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  const n = flat.getAttribute('position').count;
  const colours = new Float32Array(n * 3);
  const c = new THREE.Color(colour);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return flat;
}

/** A box standing on `y`, centred on (x, z). */
export function box(
  colour: number,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(w, h, d), colour).translate(
    x,
    y + h / 2,
    z,
  );
}

/** An upright cylinder or cone standing on `y`. */
export function drum(
  colour: number,
  radiusTop: number,
  radiusBottom: number,
  h: number,
  x = 0,
  y = 0,
  z = 0,
  sides = 8,
): THREE.BufferGeometry {
  return paint(
    new THREE.CylinderGeometry(radiusTop, radiusBottom, h, sides),
    colour,
  ).translate(x, y + h / 2, z);
}

/** A cylinder lying along x, resting on `y`. */
export function bar(
  colour: number,
  radius: number,
  length: number,
  x = 0,
  y = 0,
  z = 0,
  sides = 7,
): THREE.BufferGeometry {
  return paint(
    new THREE.CylinderGeometry(radius, radius, length, sides),
    colour,
  )
    .rotateZ(Math.PI / 2)
    .translate(x, y + radius, z);
}

/** A rounded lump resting on `y`. */
export function lump(
  colour: number,
  radius: number,
  x = 0,
  y = 0,
  z = 0,
  squash = 1,
): THREE.BufferGeometry {
  return paint(new THREE.IcosahedronGeometry(radius, 0), colour)
    .scale(1, squash, 1)
    .translate(x, y + radius * squash * 0.85, z);
}

/** A roof: a triangular prism `w` along x and `d` along z, from `y` up
 * `h`, ridge along x. */
export function gable(
  colour: number,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.BufferGeometry {
  const a = w / 2;
  const b = d / 2;
  // Front and back slopes, then the two ends; wound to face outwards.
  const p = [
    [-a, 0, b],
    [a, 0, b],
    [a, h, 0],
    [-a, h, 0],
    [-a, 0, -b],
    [a, 0, -b],
  ];
  const faces = [
    [0, 1, 2],
    [0, 2, 3],
    [5, 4, 3],
    [5, 3, 2],
    [4, 0, 3],
    [1, 5, 2],
  ];
  const positions = new Float32Array(faces.length * 9);
  let at = 0;
  for (const face of faces) {
    for (const v of face) {
      positions.set(p[v]!, at);
      at += 3;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return paint(geometry, colour).translate(x, y, z);
}

/** One geometry from painted parts, which it disposes of. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return out;
}
