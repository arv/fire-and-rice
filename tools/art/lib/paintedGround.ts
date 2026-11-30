/**
 * The painted style's ground: the `japan` branch's grass and earth, worn
 * bare round the buildings, with a scatter of grass tufts standing on it.
 */
import * as THREE from 'three';
import {groundMaterial} from '../paint/ground.ts';

/** Ground worn by work: [x, z, radius] in tiles. */
export type Worn = readonly [number, number, number];

const GRASS = [0x354f1e, 0x233a15, 0x34421a].map(c => new THREE.Color(c));

function noise(x: number, z: number): number {
  const at = (i: number, j: number): number => {
    const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = (x - i) ** 2 * (3 - 2 * (x - i));
  const v = (z - j) ** 2 * (3 - 2 * (z - j));
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(at(i, j), at(i + 1, j), u),
    THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u),
    v,
  );
}

const patch = THREE.MathUtils.smoothstep;

function wear(x: number, z: number, worn: readonly Worn[]): number {
  let most = 0;
  for (const [wx, wz, radius] of worn) {
    const d = Math.hypot(x - wx, z - wz) / radius;
    most = Math.max(most, THREE.MathUtils.clamp(1.35 - d, 0, 1));
  }
  return most * (0.75 + noise(x * 3.1, z * 3.1) * 0.5);
}

function tufts(size: number, worn: readonly Worn[]): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const root = new THREE.Color(0x131f0b);
  const tips = [0x47601f, 0x38521a, 0x58601f].map(c => new THREE.Color(c));
  let state = 77;
  const random = (): number => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  for (let i = 0; i < size * size * 3; i++) {
    const x = (random() - 0.5) * size;
    const z = (random() - 0.5) * size;
    // Grass grows in drifts, and not where feet have been.
    if (noise(x * 1.3, z * 1.3) < 0.5 || wear(x, z, worn) > 0.25) continue;
    const tip = tips[Math.floor(random() * tips.length)]!;
    for (let blade = 0; blade < 5; blade++) {
      const bx = x + (random() - 0.5) * 0.12;
      const bz = z + (random() - 0.5) * 0.12;
      const high = 0.03 + random() * 0.055;
      positions.push(
        bx - 0.012,
        0,
        bz,
        bx + 0.012,
        0,
        bz,
        bx + (random() - 0.5) * 0.07,
        high,
        bz + (random() - 0.5) * 0.05,
      );
      for (const c of [root, root, tip]) colors.push(c.r, c.g, c.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  // Lit as the ground under them, whichever way a blade happens to face.
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}),
  );
  mesh.receiveShadow = true;
  return mesh;
}

export function paintedGround(
  size: number,
  worn: readonly Worn[],
): THREE.Group {
  const cells = size * 6;
  const geometry = new THREE.PlaneGeometry(size, size, cells, cells).rotateX(
    -Math.PI / 2,
  );
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const bare = new Float32Array(position.count * 2);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    // Pushed about by a finer noise, so no patch shows the grid under it.
    const wx = x + (noise(x * 0.9, z * 0.9) - 0.5) * 2.4;
    const wz = z + (noise(x * 0.9 + 17, z * 0.9) - 0.5) * 2.4;
    color
      .copy(GRASS[0]!)
      .lerp(GRASS[1]!, patch(noise(wx / 2.3, wz / 2.3), 0.28, 0.72))
      .lerp(GRASS[2]!, patch(noise(wx / 3.7 + 9, wz / 3.7), 0.45, 0.8));
    color.toArray(colors, i * 3);
    bare[i * 2 + 1] = wear(x, z, worn);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aGround', new THREE.BufferAttribute(bare, 2));
  const plane = new THREE.Mesh(geometry, groundMaterial());
  plane.receiveShadow = true;
  const group = new THREE.Group();
  group.add(plane, tufts(size, worn));
  return group;
}
