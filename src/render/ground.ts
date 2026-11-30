/** Placeholder ground: one flat coloured square a tile, and a plain shape
 * for each node. Flat on purpose, so picking is exact. */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {tileIdx} from '../shared/grid.ts';
import {hash2} from '../shared/math.ts';
import {NODE_DEFS} from '../sim/defs/terrain.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import {inPlayArea} from '../sim/map.ts';
import {
  MARGIN_SHADE,
  NODE_COLOURS,
  PATH_COLOURS,
  TERRAIN_COLOURS,
} from './palette.ts';

const VERTS_PER_TILE = 6;

export class Ground {
  readonly group = new THREE.Group();
  #map: MapSnapshot;
  #colours: THREE.BufferAttribute;
  #nodes = new THREE.Group();

  constructor(map: MapSnapshot) {
    this.#map = map;
    const {size} = map;
    const positions = new Float32Array(size * size * VERTS_PER_TILE * 3);
    let p = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Two triangles, wound to face up.
        for (const [dx, dz] of [
          [0, 0],
          [0, 1],
          [1, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          positions[p++] = x + dx!;
          positions[p++] = 0;
          positions[p++] = y + dz!;
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.#colours = new THREE.BufferAttribute(
      new Float32Array(positions.length),
      3,
    );
    geometry.setAttribute('color', this.#colours);
    geometry.computeVertexNormals();
    for (let i = 0; i < size * size; i++) this.#paint(i);
    this.group.add(
      new THREE.Mesh(
        geometry,
        new THREE.MeshLambertMaterial({vertexColors: true}),
      ),
      this.#nodes,
    );
    this.#buildNodes();
  }

  /** Repaint changed tiles (all of them when `tiles` is null). */
  refresh(tiles: readonly number[] | null): void {
    if (tiles === null) {
      for (let i = 0; i < this.#map.terrain.length; i++) this.#paint(i);
    } else if (tiles.length === 0) {
      return;
    } else {
      for (const i of tiles) this.#paint(i);
    }
    this.#colours.needsUpdate = true;
    this.#buildNodes();
  }

  #paint(idx: number): void {
    const map = this.#map;
    const x = idx % map.size;
    const y = (idx / map.size) | 0;
    const paving = map.pathLevel[idx]!;
    const colour = new THREE.Color(
      paving !== PathLevel.none
        ? PATH_COLOURS[paving]!
        : TERRAIN_COLOURS[map.terrain[idx]!]!,
    );
    // A little speckle, so the grid reads without drawing lines.
    colour.multiplyScalar(0.93 + hash2(x, y) * 0.14);
    if (!inPlayArea(map, x, y)) colour.multiplyScalar(MARGIN_SHADE);
    for (let v = 0; v < VERTS_PER_TILE; v++) {
      this.#colours.setXYZ(
        idx * VERTS_PER_TILE + v,
        colour.r,
        colour.g,
        colour.b,
      );
    }
  }

  #buildNodes(): void {
    for (const child of this.#nodes.children.slice()) {
      const mesh = child as THREE.InstancedMesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
      this.#nodes.remove(mesh);
    }
    const map = this.#map;
    const matrix = new THREE.Matrix4();
    for (const def of NODE_DEFS) {
      if (def.id === Node.none) continue;
      const at: number[] = [];
      for (let y = 0; y < map.size; y++) {
        for (let x = 0; x < map.size; x++) {
          if (map.node[tileIdx(x, y, map.size)] === def.id) {
            at.push(x + 0.5, y + 0.5);
          }
        }
      }
      if (at.length === 0) continue;
      const mesh = new THREE.InstancedMesh(
        nodeShape(def.id),
        new THREE.MeshLambertMaterial({color: NODE_COLOURS[def.id]}),
        at.length / 2,
      );
      for (let i = 0; i < at.length; i += 2) {
        matrix.makeTranslation(at[i]!, 0, at[i + 1]!);
        mesh.setMatrixAt(i / 2, matrix);
      }
      this.#nodes.add(mesh);
    }
  }
}

function nodeShape(node: number): THREE.BufferGeometry {
  switch (node) {
    case Node.tree:
      return new THREE.ConeGeometry(0.42, 1.3, 6).translate(0, 0.65, 0);
    case Node.sapling:
      return new THREE.ConeGeometry(0.2, 0.5, 5).translate(0, 0.25, 0);
    case Node.rock:
      return new THREE.DodecahedronGeometry(0.4).translate(0, 0.25, 0);
    case Node.fish:
      return new THREE.CircleGeometry(0.18, 8)
        .rotateX(-Math.PI / 2)
        .translate(0, 0.02, 0);
    default:
      return new THREE.CylinderGeometry(0.28, 0.4, 0.16, 8).translate(
        0,
        0.08,
        0,
      );
  }
}
