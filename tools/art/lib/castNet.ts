/**
 * The fisher's cast net, built by code: the pack has no net. A round net
 * with a weighted rim, gathered into a long bunch that hangs from the hand
 * that holds its middle.
 *
 * It is a cone, its point at the pivot and its mouth below, so that
 * stretching it along its own axes makes every shape a cast net takes: wide
 * and shallow it is the net spread in the air and on the water, narrow and
 * long it is the net hauled in (src/render/art/workClipsFields.ts). Its mesh
 * is alternate squares of netting between cords, so that it reads as a net
 * and not as a cloth.
 */
import * as THREE from 'three';

/** The piece's name, by which the clips find it in the hand
 * (src/render/art/toolSwing.ts). */
export const CAST_NET = 'CastNet';

/** How wide its mouth is and how long it hangs as it is built, gathered, in
 * metres: half the width, and the length. */
export const NET_GATHERED = {radius: 0.14, length: 0.72} as const;

const CORD = new THREE.Color(0xc9bd96);
const MESH = new THREE.Color(0x8c8263);
const LEAD = new THREE.Color(0x4a443c);

/** Cords from the middle to the rim, and rings of mesh between the throat,
 * where it is gathered close, and the rim. */
const CORDS = 16;
const RINGS = 4;
const THROAT = 0.3;
/** Half the width of a cord, and the depth of the leaded rim, for a net one
 * unit wide and long. */
const CORD_HALF = 0.028;
const RIM = 0.05;

type Point = readonly [number, number, number];

let shared: THREE.BufferGeometry | null = null;

function netGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const {radius, length} = NET_GATHERED;
  /** A point `down` of the way from the point to the rim, at an angle. */
  const on = (down: number, angle: number, aside = 0): Point => [
    (Math.cos(angle) * down - Math.sin(angle) * aside) * radius,
    -down * length,
    (Math.sin(angle) * down + Math.cos(angle) * aside) * radius,
  ];
  const quad = (a: Point, b: Point, c: Point, d: Point, color: THREE.Color) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) colors.push(color.r, color.g, color.b);
  };
  const angleOf = (i: number): number => (i / CORDS) * Math.PI * 2;
  for (let i = 0; i < CORDS; i++) {
    const a = angleOf(i);
    const b = angleOf(i + 1);
    // The throat, gathered close.
    quad(on(0, a), on(THROAT, a), on(THROAT, b), on(0, b), MESH);
    // Every other square of the mesh.
    for (let ring = 0; ring < RINGS; ring++) {
      if ((i + ring) % 2) continue;
      const from = THROAT + ((1 - THROAT) * ring) / RINGS;
      const to = THROAT + ((1 - THROAT) * (ring + 1)) / RINGS;
      quad(on(from, a), on(to, a), on(to, b), on(from, b), MESH);
    }
    // The cord down to the rim, and the leaded rim itself.
    quad(
      on(THROAT, a, -CORD_HALF),
      on(1, a, -CORD_HALF),
      on(1, a, CORD_HALF),
      on(THROAT, a, CORD_HALF),
      CORD,
    );
    quad(on(1 - RIM, a), on(1, a), on(1, b), on(1 - RIM, b), LEAD);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // Indexed, as the pack's pieces are: the game's bake expects it.
  geometry.setIndex(positions.map((_, i) => i).slice(0, positions.length / 3));
  return geometry;
}

const material = new THREE.MeshLambertMaterial({
  vertexColors: true,
  flatShading: true,
  side: THREE.DoubleSide,
});

export function buildCastNet(): THREE.Mesh {
  shared ??= netGeometry();
  const mesh = new THREE.Mesh(shared, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
