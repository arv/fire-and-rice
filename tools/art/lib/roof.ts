/**
 * A gabled roof built to any size, so every building shares one roof and a
 * tier is only a change of covering. Thatch is thick and soft with a bound
 * ridge; shingle and tile are thin and straight.
 */
import * as THREE from 'three';
import type {RoofPart} from '../recipes/types.ts';
import type {ArtLibrary} from './artLibrary.ts';
import {gableMaterial, roofMaterial, surfaceMaterial} from './surfaces.ts';

/** Metres of roof that one texture tile covers. */
const TEXTURE_METRES = 2;

type Point = readonly [number, number, number];

function pushQuad(
  positions: number[],
  uvs: number[],
  corners: readonly [Point, Point, Point, Point],
  uv: readonly [number, number][],
): void {
  for (const i of [0, 1, 2, 0, 2, 3]) {
    positions.push(...corners[i]!);
    uvs.push(...uv[i]!);
  }
}

function geometryFrom(
  positions: number[],
  uvs: number[],
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** The outline of one slope, eaves to ridge, as [z, y] pairs. */
function slopeProfile(
  half: number,
  rise: number,
  soft: boolean,
): [number, number][] {
  return soft
    ? [
        [half, 0],
        [half * 0.62, rise * 0.46],
        [half * 0.28, rise * 0.82],
        [0, rise],
      ]
    : [
        [half, 0],
        [0, rise],
      ];
}

function slopes(
  length: number,
  profile: [number, number][],
  thick: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const x0 = -length / 2;
  const x1 = length / 2;
  for (const side of [1, -1]) {
    let along = 0;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [za, ya] = profile[i]!;
      const [zb, yb] = profile[i + 1]!;
      const next = along + Math.hypot(zb - za, yb - ya);
      const u = length / TEXTURE_METRES;
      const va = along / TEXTURE_METRES;
      const vb = next / TEXTURE_METRES;
      for (const lift of [thick, 0]) {
        const a: Point = [x0, ya + lift, za * side];
        const b: Point = [x1, ya + lift, za * side];
        const c: Point = [x1, yb + lift, zb * side];
        const d: Point = [x0, yb + lift, zb * side];
        // Wound to face out of the roof on either side.
        const flip = side < 0 !== (lift === 0);
        pushQuad(
          positions,
          uvs,
          flip ? [b, a, d, c] : [a, b, c, d],
          flip
            ? [
                [u, va],
                [0, va],
                [0, vb],
                [u, vb],
              ]
            : [
                [0, va],
                [u, va],
                [u, vb],
                [0, vb],
              ],
        );
      }
      // The cut ends of the covering, at both gables.
      for (const x of [x0, x1]) {
        pushQuad(
          positions,
          uvs,
          [
            [x, ya, za * side],
            [x, ya + thick, za * side],
            [x, yb + thick, zb * side],
            [x, yb, zb * side],
          ],
          [
            [0, va],
            [thick / TEXTURE_METRES, va],
            [thick / TEXTURE_METRES, vb],
            [0, vb],
          ],
        );
      }
      along = next;
    }
    // The cut edge along the eaves.
    const [z, y] = profile[0]!;
    pushQuad(
      positions,
      uvs,
      [
        [x0, y, z * side],
        [x1, y, z * side],
        [x1, y + thick, z * side],
        [x0, y + thick, z * side],
      ],
      [
        [0, 0],
        [length / TEXTURE_METRES, 0],
        [length / TEXTURE_METRES, thick / TEXTURE_METRES],
        [0, thick / TEXTURE_METRES],
      ],
    );
  }
  return geometryFrom(positions, uvs);
}

/** The wall triangles under both ends, set in from the roof's edge. */
function gables(
  length: number,
  profile: [number, number][],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const inset = 0.3;
  for (const x of [-length / 2 + inset, length / 2 - inset]) {
    const outline = [
      ...profile.map(([z, y]): [number, number] => [z * 0.9, y]),
      ...profile
        .slice(0, -1)
        .reverse()
        .map(([z, y]): [number, number] => [-z * 0.9, y]),
    ];
    for (let i = 1; i + 1 < outline.length; i++) {
      for (const [z, y] of [outline[0]!, outline[i]!, outline[i + 1]!]) {
        positions.push(x, y, z);
        uvs.push(z / 2.5, 1 - y / 3);
      }
    }
  }
  return geometryFrom(positions, uvs);
}

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material);
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

export function buildRoof(library: ArtLibrary, part: RoofPart): THREE.Group {
  const [length, depth, rise] = part.size;
  const soft = part.roof === 'thatch';
  const thick = soft ? 0.34 : 0.12;
  const profile = slopeProfile(depth / 2, rise, soft);
  const group = new THREE.Group();
  group.add(
    mesh(slopes(length, profile, thick), roofMaterial(library, part.roof)),
  );
  if (part.gable) {
    const wall = gableMaterial(library, part.gable);
    group.add(mesh(gables(length, profile), wall));
  }
  const ridge = surfaceMaterial(part.roof === 'tile' ? 'charred' : 'wood');
  const beam = mesh(new THREE.BoxGeometry(length + 0.1, 0.2, 0.34), ridge);
  beam.position.y = rise + thick;
  group.add(beam);
  if (soft) {
    // Crossed sticks that hold the thatch down along the ridge.
    const stick = new THREE.BoxGeometry(0.11, 0.1, 1.05);
    const count = Math.max(2, Math.round(length / 0.9));
    for (let i = 0; i < count; i++) {
      const x = -length / 2 + ((i + 0.5) * length) / count;
      for (const lean of [-0.75, 0.75]) {
        const tie = mesh(stick, ridge);
        tie.position.set(x + lean * 0.06, rise + thick - 0.02, 0);
        tie.rotation.x = lean * 0.8;
        group.add(tie);
      }
    }
  }
  return group;
}
