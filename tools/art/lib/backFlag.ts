/**
 * The flag on a samurai's back: a tall narrow cloth of the owner's colour,
 * laced to a lacquered pole down one side and to a cross-bar along the top, so
 * that it stands open with no wind. Two pale bands cross it under the crest,
 * and its foot swings free.
 */
import * as THREE from 'three';
import type {ArtLibrary} from './artLibrary.ts';
import {crestMon} from './assemble.ts';

const POLE = 1.86;
/** The cloth's edges, from the pole's foot. */
const TOP = POLE - 0.07;
const FOOT = TOP - 1.16;
const IN = 0.025;
const OUT = 0.575;
/** Half the cloth's thickness: each face is drawn, and lit, by itself. */
const HALF = 0.006;
const CREST = 0.46;
const ACROSS = 5;

/** How far the cloth stands out of its plane: flat behind the crest, then
 * more the lower and the farther from the pole. */
function swell(across: number, down: number): number {
  const low = Math.max(0, (down - 0.45) / 0.55);
  return (
    -0.13 * low * low * across + 0.035 * low * Math.sin(across * Math.PI * 1.6)
  );
}

/** Both faces of the cloth between two heights, as shares from the top. */
function cloth(from: number, to: number, rows: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  for (const face of [1, -1]) {
    const first = positions.length / 3;
    for (let j = 0; j <= rows; j++) {
      const down = from + ((to - from) * j) / rows;
      for (let i = 0; i <= ACROSS; i++) {
        const across = i / ACROSS;
        positions.push(
          IN + (OUT - IN) * across,
          TOP + (FOOT - TOP) * down,
          swell(across, down) + HALF * face,
        );
        // Deeper where it is gathered to the pole, and in its folds.
        const fold =
          Math.sin(across * Math.PI * 1.6) * Math.max(0, down - 0.45);
        const light =
          0.86 + 0.14 * Math.min(1, across * 3) + 0.14 * fold * face;
        colours.push(light, light, light);
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < ACROSS; i++) {
        const a = first + j * (ACROSS + 1) + i;
        const b = a + ACROSS + 1;
        if (face === 1) indices.push(a, b, a + 1, a + 1, b, b + 1);
        else indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** The flag, with the foot of its pole at the origin and the cloth along +x. */
export async function buildBackFlag(
  library: ArtLibrary,
  team: number,
): Promise<THREE.Group> {
  const group = new THREE.Group();
  const add = (
    geometry: THREE.BufferGeometry,
    colour: number,
    vertexColors = false,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshLambertMaterial({color: colour, vertexColors}),
    );
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  const lacquer = 0x1d1512;
  add(new THREE.CylinderGeometry(0.016, 0.022, POLE, 6), lacquer).position.y =
    POLE / 2;
  const bar = add(
    new THREE.CylinderGeometry(0.013, 0.013, OUT + 0.06, 5),
    lacquer,
  );
  bar.rotation.z = Math.PI / 2;
  bar.position.set(OUT / 2, TOP + 0.015, 0);
  // A gilt ball on the pole's end.
  add(new THREE.SphereGeometry(0.034, 6, 5), 0xc79a3c).position.y = POLE;
  const pale = 0xe9e4d6;
  const bands = [
    [0.6, 0.68],
    [0.74, 0.82],
  ] as const;
  let from = 0;
  for (const [top, foot] of bands) {
    add(cloth(from, top, from === 0 ? 3 : 1), team, true).userData['team'] =
      true;
    add(cloth(top, foot, 1), pale, true);
    from = foot;
  }
  add(cloth(from, 1, 2), team, true).userData['team'] = true;
  const mon = await crestMon(library, team, CREST);
  mon.position.set((IN + OUT) / 2, TOP + (FOOT - TOP) * 0.29, 0);
  group.add(mon);
  return group;
}
