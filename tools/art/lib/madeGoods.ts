/**
 * The goods the pack has no piece for, or none that is one of the thing,
 * built by code in the pack's flat facets: plain lambert shapes in metres,
 * resting on y = 0 with their long side along x.
 */
import * as THREE from 'three';
import {glazed} from './surfaces.ts';

export type MadeGood =
  | 'log'
  | 'sheaf'
  | 'charcoalLumps'
  | 'ashHeap'
  | 'ironSandHeap'
  | 'ironSandTub'
  | 'sulfurLumps'
  | 'saltpetreHeap'
  | 'pigIron'
  | 'steel'
  | 'net'
  | 'powderKeg'
  | 'koban'
  | 'teaCover';

const materials = new Map<number, THREE.Material>();

function matte(colour: number): THREE.Material {
  let material = materials.get(colour);
  if (!material) {
    material = new THREE.MeshLambertMaterial({
      color: colour,
      flatShading: true,
    });
    materials.set(colour, material);
  }
  return material;
}

function mesh(
  geometry: THREE.BufferGeometry,
  colour: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const made = new THREE.Mesh(geometry, matte(colour));
  made.position.set(x, y, z);
  return made;
}

function box(
  colour: number,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(w, h, d), colour, x, y + h / 2, z);
}

/** An upright cylinder or cone standing on y. */
function drum(
  colour: number,
  top: number,
  bottom: number,
  h: number,
  x = 0,
  y = 0,
  z = 0,
  sides = 10,
): THREE.Mesh {
  return mesh(
    new THREE.CylinderGeometry(top, bottom, h, sides),
    colour,
    x,
    y + h / 2,
    z,
  );
}

/** A cylinder lying along x, its middle at (x, y, z). */
function rod(
  colour: number,
  radius: number,
  length: number,
  x = 0,
  y = 0,
  z = 0,
  sides = 8,
  endRadius = radius,
): THREE.Mesh {
  const geometry = new THREE.CylinderGeometry(
    radius,
    endRadius,
    length,
    sides,
  ).rotateZ(Math.PI / 2);
  return mesh(geometry, colour, x, y, z);
}

/** A faceted lump with its middle at (x, y, z). `turn` makes each its own. */
function lump(
  colour: number,
  radius: number,
  x: number,
  y: number,
  z: number,
  turn = 0,
  squash = 0.8,
): THREE.Mesh {
  const made = mesh(new THREE.DodecahedronGeometry(radius, 0), colour, x, y, z);
  made.rotation.set(turn * 1.7, turn * 2.9, turn * 0.8);
  made.scale.y = squash;
  return made;
}

/** A pile of lumps in two shades, about `wide` across, based at height y. */
function lumps(
  colours: readonly [number, number],
  wide: number,
  y: number,
  size: number,
): THREE.Mesh[] {
  const places: readonly (readonly [number, number, number])[] = [
    [-0.32, 0, -0.16],
    [0.3, 0, -0.2],
    [0.02, 0, 0.27],
    [-0.27, 0, 0.2],
    [0.31, 0, 0.17],
    [0, 0, -0.26],
    [-0.1, 0.55, -0.04],
    [0.15, 0.52, 0.05],
    [0.0, 0.9, 0.04],
  ];
  return places.map(([px, py, pz], i) =>
    lump(
      colours[i % 2]!,
      size * (i % 3 === 0 ? 1.15 : 0.95),
      px * wide,
      y + size * 0.6 + py * size * 1.6,
      pz * wide,
      i + 1,
    ),
  );
}

/** A heap of something fine: a low cone with a few facets. */
function mound(
  colour: number,
  radius: number,
  high: number,
  y: number,
): THREE.Mesh {
  return drum(colour, radius * 0.16, radius, high, 0, y, 0, 9);
}

const IRON_SAND = 0x3d2a28;

/** Coarse rusty and black grains lying over a heap of iron sand, which
 * starts at height y. */
function grains(y: number): THREE.Mesh[] {
  return (
    [
      [0.1, 0.0, 0.02, 0x8c4526],
      [-0.09, 0.07, 0.02, 0x171415],
      [-0.07, -0.09, 0.025, 0x8c4526],
      [0.05, 0.1, 0.02, 0x59606a],
      [0.05, -0.07, 0.05, 0x171415],
      [-0.03, 0.01, 0.1, 0x8c4526],
      [0.04, 0.04, 0.08, 0x59606a],
    ] as const
  ).map(([x, z, up, colour], i) => lump(colour, 0.032, x, y + up, z, i + 1));
}

const BARK = 0x6a4527;
const BARK_DARK = 0x56381f;
const CUT_WOOD = 0xd7ab6c;
const HEART = 0xb4854a;

/** One felled log, trimmed, with pale ends: what a carrier shoulders. */
function log(): THREE.Object3D[] {
  const length = 0.95;
  const radius = 0.105;
  return [
    rod(BARK, radius, length, 0, radius, 0, 9),
    // The stub of a trimmed branch.
    lump(BARK_DARK, 0.04, 0.16, radius * 1.85, 0.03, 1),
    ...[-1, 1].flatMap(end => [
      rod(
        CUT_WOOD,
        radius * 0.86,
        0.012,
        end * (length / 2 + 0.003),
        radius,
        0,
        9,
      ),
      rod(
        HEART,
        radius * 0.32,
        0.012,
        end * (length / 2 + 0.008),
        radius,
        0,
        7,
      ),
    ]),
  ];
}

/** A bound sheaf of straw: stalks fanning out from a tie, lying down. */
function sheaf(): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const colours = [0xe3bf45, 0xd0a932, 0xf0d466];
  // Three rings of stalk bundles, pinched in the middle and spread at the
  // butt and the ears.
  const places: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 0.1],
    [-1, 0.1],
    [0.5, 0.9],
    [-0.5, 0.9],
    [0.5, -0.8],
    [-0.5, -0.8],
    [0, 1.3],
  ];
  const high = 0.13;
  for (const [i, [side, up]] of places.entries()) {
    for (const half of [-1, 1]) {
      const spread = 0.07;
      const from = new THREE.Vector3(0, high + up * 0.025, side * 0.025);
      const to = new THREE.Vector3(
        half * (0.33 + ((i * 7) % 3) * 0.025),
        high + up * spread,
        side * spread * 1.15,
      );
      const along = to.clone().sub(from);
      const stalk = mesh(
        new THREE.CylinderGeometry(0.034, 0.022, along.length(), 5),
        colours[(i + (half > 0 ? 1 : 0)) % 3]!,
      );
      stalk.position.copy(from).add(to).multiplyScalar(0.5);
      stalk.quaternion.setFromUnitVectors(
        THREE.Object3D.DEFAULT_UP,
        along.normalize(),
      );
      out.push(stalk);
    }
  }
  out.push(rod(0x7c5a22, 0.062, 0.06, 0, high, 0, 9));
  return out;
}

function pigIron(): THREE.Object3D[] {
  // A rough bar as it breaks from the furnace, dull and pitted.
  return [
    box(0x3c4148, 0.34, 0.1, 0.15),
    lump(0x4a4f57, 0.075, -0.1, 0.1, 0.01, 1, 0.55),
    lump(0x33363c, 0.07, 0.05, 0.1, -0.015, 2, 0.6),
    lump(0x56504c, 0.062, 0.15, 0.085, 0.02, 3, 0.6),
    lump(0x474c54, 0.065, -0.17, 0.05, -0.01, 4, 0.85),
  ];
}

function steel(): THREE.Object3D[] {
  // A forged billet: clean, square and bright.
  const billet = [
    box(0x9fb4cc, 0.34, 0.075, 0.095),
    box(0xe4eef9, 0.31, 0.012, 0.065, 0, 0.075),
  ];
  for (const part of billet) {
    const polished = (part.material as THREE.MeshLambertMaterial).clone();
    polished.map = glazed();
    part.material = polished;
  }
  return billet;
}

/** A folded fishing net: a bundle of mesh with cork floats along its rope. */
function net(): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const cord = 0x4f8f86;
  const dark = 0x356a64;
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.062;
    const rise = 0.05 + (i % 2 === 0 ? 0.025 : 0);
    out.push(box(cord, 0.017, 0.017, 0.32, x, rise, 0));
    out.push(box(dark, 0.017, rise, 0.017, x, 0, -0.15));
    out.push(box(dark, 0.017, rise, 0.017, x, 0, 0.15));
  }
  for (let i = -2; i <= 2; i++) {
    out.push(box(cord, 0.4, 0.017, 0.017, 0, 0.04, i * 0.066));
  }
  out.push(lump(dark, 0.1, 0, 0.045, 0, 1, 0.5));
  for (let i = -2; i <= 2; i++) {
    out.push(
      mesh(
        new THREE.CylinderGeometry(0.028, 0.028, 0.055, 7).rotateZ(Math.PI / 2),
        0xe6d3a3,
        i * 0.085,
        0.1,
        0.15,
      ),
    );
  }
  return out;
}

/** A small black-lacquered keg of gunpowder with red cords and a bung. */
function powderKeg(): THREE.Object3D[] {
  return [
    drum(0x26211f, 0.14, 0.12, 0.17),
    drum(0x26211f, 0.12, 0.14, 0.17, 0, 0.17),
    ...[0.05, 0.27].map(y => drum(0xb8382a, 0.139, 0.139, 0.035, 0, y)),
    drum(0xb98e5a, 0.105, 0.105, 0.014, 0, 0.34),
    drum(0x26211f, 0.03, 0.035, 0.035, 0, 0.354, 0, 7),
  ];
}

/** A koban: one oval gold piece with its stamped ridges, drawn big enough
 * to see. */
function koban(): THREE.Object3D[] {
  const plate = drum(0xf2c637, 0.5, 0.5, 0.022, 0, 0, 0, 14);
  plate.scale.set(0.24, 1, 0.15);
  return [
    plate,
    ...[-0.05, 0, 0.05].map(x =>
      box(0xfbdf6e, 0.012, 0.008, x === 0 ? 0.11 : 0.085, x, 0.02),
    ),
  ];
}

/** The tea jar's wrapper: a square of green cloth lying flat over its mouth,
 * tied down with a pale cord. It stands on y = 0 and is placed on top of the
 * jar. */
function teaCover(): THREE.Object3D[] {
  const cloth = box(0x4e8a3a, 0.19, 0.022, 0.19, 0, 0.012);
  cloth.rotation.y = Math.PI / 4;
  return [
    drum(0x3f7030, 0.088, 0.096, 0.04),
    cloth,
    drum(0xefe4bd, 0.098, 0.098, 0.016, 0, 0.002),
    box(0xefe4bd, 0.2, 0.008, 0.016, 0, 0.034),
    box(0xefe4bd, 0.016, 0.008, 0.2, 0, 0.034),
  ];
}

/** A shallow wooden tub, open at the top. */
function tub(): THREE.Object3D[] {
  const wall = 0x8a6138;
  return [
    drum(wall, 0.2, 0.17, 0.15, 0, 0, 0, 12),
    drum(0x4a3420, 0.207, 0.205, 0.022, 0, 0.1, 0, 12),
  ];
}

const BUILDERS: Record<MadeGood, () => THREE.Object3D[]> = {
  log,
  sheaf,
  charcoalLumps: () => lumps([0x1c1a1b, 0x333033], 0.28, 0, 0.065),
  ashHeap: () => [
    mound(0xb4b1aa, 0.19, 0.14, 0),
    lump(0xcfccc4, 0.05, 0.05, 0.08, 0.04, 2),
  ],
  ironSandHeap: () => [mound(IRON_SAND, 0.18, 0.15, 0), ...grains(0.04)],
  ironSandTub: () => [
    ...tub(),
    mound(IRON_SAND, 0.185, 0.11, 0.15),
    ...grains(0.17),
  ],
  sulfurLumps: () => lumps([0xf1d624, 0xfff078], 0.3, 0, 0.065),
  saltpetreHeap: () => [
    mound(0xf1f3fb, 0.15, 0.1, 0),
    ...[
      [-0.06, 0.02, 0.14],
      [0.05, -0.03, 0.17],
      [0.02, 0.06, 0.11],
    ].map(([x, z, h]) => drum(0xdde6fb, 0, 0.045, h!, x, 0.02, z, 5)),
  ],
  pigIron,
  steel,
  net,
  powderKeg,
  teaCover,
  koban,
};

export function buildMadeGood(kind: MadeGood): THREE.Group {
  const group = new THREE.Group();
  group.add(...BUILDERS[kind]());
  for (const child of group.children) {
    child.castShadow = true;
    child.receiveShadow = true;
  }
  return group;
}
