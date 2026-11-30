/**
 * A stand-in horse. The pack has none, so this one is made of tapered boxes
 * until a real model is chosen. It faces +z, hooves on the ground.
 */
import * as THREE from 'three';

/** How high the rider's seat is, in metres. */
export const SADDLE_HEIGHT = 1.38;

function lambert(color: number): THREE.Material {
  return new THREE.MeshLambertMaterial({color, flatShading: true});
}

const coat = lambert(0x7a4a2b);
const dark = lambert(0x2a1d14);
const cloth = lambert(0x8d2a1d);

/** A box from one point to another, with its own thickness at each end. */
function limb(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  start: readonly [number, number],
  end: readonly [number, number],
  material: THREE.Material,
): THREE.Mesh {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const position = geometry.getAttribute('position');
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const turn = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  const length = a.distanceTo(b);
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const top = v.y > 0;
    const [wide, deep] = top ? end : start;
    v.set(v.x * wide, top ? length : 0, v.z * deep)
      .applyQuaternion(turn)
      .add(a);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildHorse(): THREE.Group {
  const group = new THREE.Group();
  group.add(
    // Barrel, chest and rump.
    limb([0, 1.07, -0.62], [0, 1.1, 0.62], [0.46, 0.52], [0.44, 0.5], coat),
    limb([0, 1.08, -0.82], [0, 1.07, -0.6], [0.34, 0.36], [0.5, 0.54], coat),
    // Neck, head and muzzle.
    limb([0, 1.15, 0.55], [0, 1.78, 0.98], [0.34, 0.46], [0.2, 0.28], coat),
    limb([0, 1.8, 0.9], [0, 1.55, 1.38], [0.26, 0.28], [0.15, 0.16], coat),
    // Mane and tail.
    limb([0, 1.34, 0.45], [0, 1.9, 0.84], [0.09, 0.2], [0.09, 0.12], dark),
    limb([0, 1.2, -0.8], [0, 0.5, -1.1], [0.14, 0.16], [0.22, 0.2], dark),
    // Saddle cloth and saddle.
    limb([0, 1.34, -0.26], [0, 1.34, 0.26], [0.54, 0.08], [0.54, 0.08], cloth),
    limb([0, 1.4, -0.18], [0, 1.4, 0.18], [0.3, 0.07], [0.3, 0.07], dark),
  );
  for (const x of [-0.07, 0.07]) {
    group.add(
      limb([x, 1.87, 0.93], [x, 2.04, 0.9], [0.07, 0.07], [0.01, 0.01], coat),
    );
  }
  for (const x of [-0.17, 0.17]) {
    for (const [hip, knee, foot] of [
      [0.5, 0.56, 0.52],
      [-0.58, -0.7, -0.62],
    ] as const) {
      group.add(
        limb([x, 1.0, hip], [x, 0.52, knee], [0.18, 0.24], [0.11, 0.13], coat),
        limb([x, 0.52, knee], [x, 0.1, foot], [0.1, 0.11], [0.08, 0.09], coat),
        limb([x, 0.11, foot], [x, 0, foot], [0.11, 0.13], [0.13, 0.15], dark),
      );
    }
  }
  return group;
}
