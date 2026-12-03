/**
 * A gabled roof built to any size, so every building shares one roof and a
 * tier is only a change of covering. Thatch is thick and soft with a bound
 * ridge; shingle and tile are thin and straight.
 */
import * as THREE from 'three';
import type {RoofKind, RoofPart} from '../recipes/types.ts';
import type {ArtLibrary} from './artLibrary.ts';
import {gableMaterial, roofMaterial, surfaceMaterial} from './surfaces.ts';

/** The attribute that marks a roof's eave edge: 1 at its upper corners, 2 at
 * its lower, 0 elsewhere (src/render/art/bake.ts keeps it in `aArt`). */
const EAVE = 'aEave';

/** Metres of roof that one texture tile covers. */
const TEXTURE_METRES = 2;

/**
 * MI_Roof_01 is an atlas: its tiles fill the upper left, with planks to their
 * right and a trim with eave ornaments below. A tile roof is therefore covered
 * cell by cell from a stretch of the tiles that repeats without a seam, two
 * columns by six courses. In UVs: left, top, width and height.
 */
const TILES = {u: 0.1128, v: 0.0595, width: 0.4531, height: 0.6637};

type Point = readonly [number, number, number];
type Uv = readonly [number, number];
type Quad<T> = readonly [T, T, T, T];

function pushQuad(
  positions: number[],
  uvs: number[],
  corners: Quad<Point>,
  uv: Quad<Uv>,
): void {
  for (const i of [0, 1, 2, 0, 2, 3]) {
    positions.push(...corners[i]!);
    uvs.push(...uv[i]!);
  }
}

/**
 * Where a run from one length of covering to another crosses a whole number of
 * cells, as the stretches in between, in fractions of the run.
 */
function cuts(from: number, to: number, cell: number): [number, number][] {
  const low = Math.min(from, to);
  const high = Math.max(from, to);
  const at = [0, 1];
  const first = (Math.floor(low / cell + 1e-6) + 1) * cell;
  for (let m = first; m < high - 1e-6; m += cell) {
    at.push((m - from) / (to - from));
  }
  at.sort((a, b) => a - b);
  return at.slice(1).map((end, i) => [at[i]!, end]);
}

/**
 * Covers a flat four-cornered face. `metres` says how much covering lies over
 * it: u runs from the first corner to the second, and v from the first to the
 * fourth. A drawn covering repeats by itself; tiles are laid in cells.
 */
function cover(
  positions: number[],
  uvs: number[],
  corners: Quad<Point>,
  metres: Quad<Uv>,
  tiled: boolean,
): void {
  if (!tiled) {
    const scaled = ([u, v]: Uv): Uv => [u / TEXTURE_METRES, v / TEXTURE_METRES];
    const [a, b, c, d] = metres;
    pushQuad(positions, uvs, corners, [
      scaled(a),
      scaled(b),
      scaled(c),
      scaled(d),
    ]);
    return;
  }
  const [a, b, c, d] = corners;
  const point = (s: number, t: number): Point => {
    const mix = (i: 0 | 1 | 2): number => {
      const near = a[i] + (b[i] - a[i]) * s;
      const far = d[i] + (c[i] - d[i]) * s;
      return near + (far - near) * t;
    };
    return [mix(0), mix(1), mix(2)];
  };
  const [u0, v0] = metres[0];
  const du = metres[1][0] - u0;
  const dv = metres[3][1] - v0;
  const wide = TILES.width * TEXTURE_METRES;
  const high = TILES.height * TEXTURE_METRES;
  for (const [s0, s1] of cuts(u0, u0 + du, wide)) {
    const column = Math.floor((u0 + (du * (s0 + s1)) / 2) / wide);
    for (const [t0, t1] of cuts(v0, v0 + dv, high)) {
      const course = Math.floor((v0 + (dv * (t0 + t1)) / 2) / high);
      const uv = (s: number, t: number): Uv => [
        TILES.u + (u0 + du * s - column * wide) / TEXTURE_METRES,
        TILES.v + (v0 + dv * t - course * high) / TEXTURE_METRES,
      ];
      pushQuad(
        positions,
        uvs,
        [point(s0, t0), point(s1, t0), point(s1, t1), point(s0, t1)],
        [uv(s0, t0), uv(s1, t0), uv(s1, t1), uv(s0, t1)],
      );
    }
  }
}

function geometryFrom(
  positions: number[],
  uvs: number[],
  eaves?: number[],
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (eaves) {
    geometry.setAttribute(EAVE, new THREE.Float32BufferAttribute(eaves, 1));
  }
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
  tiled: boolean,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const eaves: number[] = [];
  const x0 = -length / 2;
  const x1 = length / 2;
  for (const side of [1, -1]) {
    let along = 0;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [za, ya] = profile[i]!;
      const [zb, yb] = profile[i + 1]!;
      const next = along + Math.hypot(zb - za, yb - ya);
      for (const lift of [thick, 0]) {
        const a: Point = [x0, ya + lift, za * side];
        const b: Point = [x1, ya + lift, za * side];
        const c: Point = [x1, yb + lift, zb * side];
        const d: Point = [x0, yb + lift, zb * side];
        // Wound to face out of the roof on either side.
        const flip = side < 0 !== (lift === 0);
        cover(
          positions,
          uvs,
          flip ? [b, a, d, c] : [a, b, c, d],
          flip
            ? [
                [length, along],
                [0, along],
                [0, next],
                [length, next],
              ]
            : [
                [0, along],
                [length, along],
                [length, next],
                [0, next],
              ],
          tiled,
        );
      }
      // The cut ends of the covering, at both gables.
      for (const x of [x0, x1]) {
        cover(
          positions,
          uvs,
          [
            [x, ya, za * side],
            [x, ya + thick, za * side],
            [x, yb + thick, zb * side],
            [x, yb, zb * side],
          ],
          [
            [0, along],
            [thick, along],
            [thick, next],
            [0, next],
          ],
          tiled,
        );
      }
      along = next;
    }
    // The cut edge along the eaves, where snow hangs in winter: its upper
    // corners 1 and its lower 2 (`EAVE`).
    const [z, y] = profile[0]!;
    const from = positions.length / 3;
    cover(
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
        [length, 0],
        [length, thick],
        [0, thick],
      ],
      tiled,
    );
    while (eaves.length < from) eaves.push(0);
    for (let v = from; v < positions.length / 3; v++) {
      eaves.push(positions[v * 3 + 1]! < y + thick / 2 ? 2 : 1);
    }
  }
  while (eaves.length < positions.length / 3) eaves.push(0);
  return geometryFrom(positions, uvs, eaves);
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

/**
 * Re-covers the tiled roof of a ready-made structure in one of our drawn
 * coverings. Its own UVs wander over the tile atlas, and its tiles are
 * modelled one by one, so each of the roof's four slopes is covered as one
 * sheet seen from above, courses level, to the same scale as our roofs. The
 * piece must already stand where it will, at its final size.
 */
export function recover(
  library: ArtLibrary,
  object: THREE.Object3D,
  kind: Exclude<RoofKind, 'tile'>,
): void {
  const tiles = library.material('MI_Roof_01');
  const covering = roofMaterial(library, kind);
  object.updateWorldMatrix(true, true);
  object.traverse(child => {
    if (!(child instanceof THREE.Mesh) || child.material !== tiles) return;
    // A copy: other buildings share the piece's geometry.
    const shared = child.geometry as THREE.BufferGeometry;
    const geometry = shared.index ? shared.toNonIndexed() : shared.clone();
    const position = geometry.getAttribute('position');
    const uvs = new Float32Array(position.count * 2);
    const roof = new THREE.Box3().setFromObject(child, true);
    const middle = roof.getCenter(new THREE.Vector3());
    const half = roof.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const corners = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 0; i + 2 < position.count; i += 3) {
      for (const [k, corner] of corners.entries()) {
        corner
          .fromBufferAttribute(position, i + k)
          .applyMatrix4(child.matrixWorld);
      }
      const x = corners.reduce((sum, c) => sum + c.x, 0) / 3 - middle.x;
      const z = corners.reduce((sum, c) => sum + c.z, 0) / 3 - middle.z;
      // Whether the face lies on the east or west slope.
      const side = Math.abs(x) / half.x > Math.abs(z) / half.z;
      for (const [k, corner] of corners.entries()) {
        const [u, v] = side ? [corner.z, corner.x] : [corner.x, corner.z];
        uvs[(i + k) * 2] = u / TEXTURE_METRES;
        uvs[(i + k) * 2 + 1] = v / TEXTURE_METRES;
      }
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    child.geometry = geometry;
    child.material = covering;
  });
}

export function buildRoof(library: ArtLibrary, part: RoofPart): THREE.Group {
  const [length, depth, rise] = part.size;
  const soft = part.roof === 'thatch';
  const thick = soft ? 0.34 : 0.12;
  const profile = slopeProfile(depth / 2, rise, soft);
  const group = new THREE.Group();
  const covering = slopes(length, profile, thick, part.roof === 'tile');
  group.add(mesh(covering, roofMaterial(library, part.roof)));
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
