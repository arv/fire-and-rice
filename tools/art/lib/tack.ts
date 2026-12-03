/** The reins and the stirrups, and how high the saddle they hang from is
 * (the rest of the horse's tack is horseTack.ts's). */
import * as THREE from 'three';

/**
 * The top of the saddle, in metres. It sets the horse's size too: larger than
 * Japan's small horses really were, so that it carries the rider well.
 */
export const SADDLE_HEIGHT = 1.6;

function lambert(color: number): THREE.Material {
  return new THREE.MeshLambertMaterial({color, flatShading: true});
}

const lacquer = lambert(0x1d1512);
const leather = lambert(0x4a2c1a);

function shaded(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A thin round line from one point to another: a rein or a strap. */
export function strap(
  from: THREE.Vector3,
  to: THREE.Vector3,
  thick = 0.018,
): THREE.Mesh {
  const along = to.clone().sub(from);
  const geometry = new THREE.CylinderGeometry(
    thick / 2,
    thick / 2,
    along.length(),
    5,
  ).translate(0, along.length() / 2, 0);
  const mesh = shaded(geometry, leather);
  mesh.position.copy(from);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    along.normalize(),
  );
  return mesh;
}

/** The Japanese stirrup: a deep tongue under the foot, turned up in front. */
export function stirrup(under: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const sole = shaded(new THREE.BoxGeometry(0.1, 0.025, 0.26), lacquer);
  const toe = shaded(new THREE.BoxGeometry(0.1, 0.12, 0.03), lacquer);
  toe.position.set(0, 0.05, 0.13);
  group.add(sole, toe);
  group.position.copy(under);
  return group;
}
