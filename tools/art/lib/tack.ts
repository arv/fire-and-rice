/** What goes on the horse: the saddle, the reins and the stirrups. */
import * as THREE from 'three';

/**
 * The top of the saddle, in metres. It sets the horse's size too: larger than
 * Japan's small horses really were, so that it carries the rider well.
 */
export const SADDLE_HEIGHT = 1.6;

function lambert(color: number): THREE.Material {
  return new THREE.MeshLambertMaterial({color, flatShading: true});
}

const cloth = lambert(0x9a2c1e);
const lacquer = lambert(0x1d1512);
const gilt = lambert(0xb08a3e);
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

/**
 * Cloth, girth and seat, with the high bow and cantle. `over(z, turn)` is
 * the point just proud of the horse's body that far along it and that far
 * round it, in turns, 0.25 being straight up.
 */
export function saddle(
  over: (z: number, turn: number) => THREE.Vector3,
): THREE.Group {
  const group = new THREE.Group();
  const sheet = (
    stations: readonly number[],
    from: number,
    to: number,
    material: THREE.Material,
    lift = 0,
  ): THREE.Mesh => {
    const steps = 12;
    const positions: number[] = [];
    const index: number[] = [];
    for (const z of stations) {
      for (let j = 0; j <= steps; j++) {
        const point = over(z, from + ((to - from) * j) / steps);
        positions.push(point.x, point.y + lift, point.z);
      }
    }
    for (let i = 0; i + 1 < stations.length; i++) {
      for (let j = 0; j < steps; j++) {
        const a = i * (steps + 1) + j;
        const b = a + steps + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = shaded(geometry, material);
    material.side = THREE.DoubleSide;
    return mesh;
  };
  const saddleCloth = sheet(
    [-0.28, -0.19, -0.09, 0.01, 0.11, 0.2],
    -0.04,
    0.54,
    cloth,
  );
  // The game colours it by its owner.
  saddleCloth.userData['team'] = true;
  group.add(
    saddleCloth,
    sheet([0.06, 0.13], -0.25, 0.75, leather, 0.002),
    sheet([-0.22, -0.12, -0.02, 0.08, 0.17], 0.15, 0.35, lacquer, 0.035),
  );
  for (const [z, wide] of [
    [0.18, 0.12],
    [-0.23, 0.11],
  ] as const) {
    const top = over(z, 0.25).y;
    const bow = shaded(
      new THREE.TorusGeometry(wide, 0.028, 5, 10, Math.PI),
      lacquer,
    );
    bow.position.set(0, top - wide * 0.35, z);
    const trim = shaded(
      new THREE.TorusGeometry(wide + 0.022, 0.01, 4, 10, Math.PI),
      gilt,
    );
    trim.position.copy(bow.position);
    group.add(bow, trim);
  }
  return group;
}
