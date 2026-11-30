/**
 * The resource spots: a stand-in shape on each tile that has a node, one
 * instanced mesh a kind.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {hash2} from '../shared/math.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import {fogged, type Fog} from './fog.ts';
import {box, drum, lump, merge, paint} from './geometry.ts';
import {heightAt} from './heights.ts';
import {Instances} from './instances.ts';

function shapes(): [number, THREE.BufferGeometry][] {
  const fishAt = (x: number, z: number): THREE.BufferGeometry[] => [
    lump(0xcfe8f2, 0.12, x, -0.03, z, 0.45).scale(1, 1, 1),
    box(0xcfe8f2, 0.03, 0.03, 0.1, x - 0.13, -0.03, z),
  ];
  return [
    [
      Node.tree,
      merge([
        drum(0x5a3d26, 0.07, 0.09, 0.4),
        drum(0x1f4420, 0, 0.46, 0.7, 0, 0.3, 0, 7),
        drum(0x3f6a2a, 0, 0.34, 0.62, 0, 0.72, 0, 7),
      ]),
    ],
    [
      Node.sapling,
      merge([
        drum(0x5a3d26, 0.03, 0.04, 0.16),
        drum(0x78b04c, 0, 0.19, 0.36, 0, 0.12, 0, 6),
      ]),
    ],
    [
      Node.rock,
      merge([
        lump(0xa7a7a4, 0.3, -0.1, 0, 0.02, 0.85),
        lump(0xc2c1bc, 0.2, 0.22, 0, -0.14, 0.9),
        lump(0x8e8e8c, 0.15, 0.16, 0, 0.24, 0.8),
      ]),
    ],
    [
      Node.sulfurVent,
      merge([
        paint(new THREE.TorusGeometry(0.26, 0.09, 5, 10), 0xd9c63f)
          .rotateX(Math.PI / 2)
          .translate(0, 0.05, 0),
        drum(0x37301c, 0.2, 0.2, 0.04),
        lump(0xf4e04a, 0.1, 0.28, 0, 0.2),
        lump(0xf4e04a, 0.08, -0.3, 0, -0.1),
      ]),
    ],
    [
      Node.ironSand,
      merge([
        drum(0x3b2b27, 0.2, 0.46, 0.1, 0, 0, 0, 9),
        drum(0x5e3a30, 0, 0.2, 0.18, -0.12, 0.04, 0.08),
        drum(0x5e3a30, 0, 0.14, 0.13, 0.2, 0.04, -0.14),
        lump(0xb5714e, 0.05, 0.12, 0.07, 0.2),
        lump(0xb5714e, 0.04, -0.2, 0.07, -0.18),
      ]),
    ],
    [Node.fish, merge([...fishAt(-0.14, -0.12), ...fishAt(0.18, 0.14)])],
  ];
}

export class Nodes {
  readonly group = new THREE.Group();
  #map: MapSnapshot;
  #kinds = new Map<number, Instances>();
  #drawn: Uint8Array;

  constructor(map: MapSnapshot, fog: Fog) {
    this.#map = map;
    for (const [node, geometry] of shapes()) {
      const instances = new Instances(
        geometry,
        fogged(new THREE.MeshLambertMaterial({vertexColors: true}), fog),
      );
      this.#kinds.set(node, instances);
      this.group.add(instances.object);
    }
    this.#drawn = map.node.slice();
    this.rebuild();
  }

  /** Rebuild if any of these tiles (all when null) has another node now. */
  refresh(tiles: readonly number[] | null): void {
    const {node} = this.#map;
    const changed =
      tiles === null || tiles.some(i => node[i] !== this.#drawn[i]);
    if (!changed) return;
    this.#drawn.set(node);
    this.rebuild();
  }

  rebuild(): void {
    const map = this.#map;
    for (const k of this.#kinds.values()) k.begin();
    const matrix = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    for (let i = 0; i < map.node.length; i++) {
      const kind = this.#kinds.get(map.node[i]!);
      if (!kind) continue;
      const x = i % map.size;
      const y = (i / map.size) | 0;
      const fish = map.node[i] === Node.fish;
      const ax = x + 0.5 + (hash2(x, y) - 0.5) * 0.2;
      const az = y + 0.5 + (hash2(y, x) - 0.5) * 0.2;
      at.set(ax, fish ? -0.14 : heightAt(map, ax, az), az);
      turn.setFromAxisAngle(
        THREE.Object3D.DEFAULT_UP,
        hash2(x + 7, y) * Math.PI * 2,
      );
      scale.setScalar(0.85 + hash2(x, y + 11) * 0.3);
      kind.add(matrix.compose(at, turn, scale));
    }
    for (const k of this.#kinds.values()) k.end();
  }
}
