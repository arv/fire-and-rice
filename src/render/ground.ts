/**
 * The ground: two triangles a tile at the sim's heights, one colour a tile
 * with a little speckle so the grid reads without lines, a sheet of water,
 * and the roads laid over it.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {hash2} from '../shared/math.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {inPlayArea, WATER_LEVEL} from '../sim/map.ts';
import {fogged, type Fog} from './fog.ts';
import {cornerHeight, heightRange} from './heights.ts';
import {MARGIN_SHADE, TERRAIN_COLOURS, WATER} from './palette.ts';
import {Roads} from './roads.ts';

const VERTS_PER_TILE = 6;
/** The corners of a tile's two triangles, wound to face up and split from
 * (1, 0) to (0, 1), as heights.ts assumes. */
const CORNERS = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 0],
  [0, 1],
  [1, 1],
] as const;
const WATER_SURFACE = WATER_LEVEL * 0.55;

export class Ground {
  readonly group = new THREE.Group();
  /** The ground's lowest and highest points, for picking. */
  range: {low: number; high: number};
  #map: MapSnapshot;
  #positions: THREE.BufferAttribute;
  #colours: THREE.BufferAttribute;
  #heights: Float32Array;
  #paths: Uint8Array;
  #terrain: Uint8Array;
  #roads: Roads;
  #water: THREE.Mesh;
  #mesh: THREE.Mesh;

  constructor(map: MapSnapshot, fog: Fog) {
    this.#map = map;
    const {size} = map;
    const verts = size * size * VERTS_PER_TILE;
    const geometry = new THREE.BufferGeometry();
    this.#positions = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.#colours = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    geometry.setAttribute('position', this.#positions);
    geometry.setAttribute('color', this.#colours);
    for (let i = 0; i < size * size; i++) {
      this.#place(i);
      this.#paint(i);
    }
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geometry,
      fogged(new THREE.MeshLambertMaterial({vertexColors: true}), fog),
    );
    mesh.receiveShadow = true;
    this.#water = new THREE.Mesh(
      this.#waterGeometry(),
      fogged(
        new THREE.MeshLambertMaterial({
          color: WATER,
          transparent: true,
          opacity: 0.82,
        }),
        fog,
      ),
    );
    this.#water.receiveShadow = true;
    this.#roads = new Roads(map, fog);
    this.#heights = map.height.slice();
    this.#paths = map.pathLevel.slice();
    this.#terrain = map.terrain.slice();
    this.range = heightRange(map);
    this.group.add(mesh, this.#water, this.#roads.mesh);
    this.#mesh = mesh;
  }

  /** Redraw what changed on these tiles (all of them when null). */
  refresh(tiles: readonly number[] | null): void {
    const map = this.#map;
    const list = tiles ?? Array.from({length: map.terrain.length}, (_, i) => i);
    let moved = false;
    let wet = false;
    let paved = false;
    for (const i of list) {
      if (map.height[i] !== this.#heights[i]) {
        this.#heights[i] = map.height[i]!;
        moved = true;
        // A corner is shared with the eight tiles around.
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const x = (i % map.size) + dx;
            const y = ((i / map.size) | 0) + dy;
            if (x >= 0 && y >= 0 && x < map.size && y < map.size) {
              this.#place(y * map.size + x);
            }
          }
        }
      }
      if (map.terrain[i] !== this.#terrain[i]) {
        this.#terrain[i] = map.terrain[i]!;
        wet = true;
      }
      if (map.pathLevel[i] !== this.#paths[i]) {
        this.#paths[i] = map.pathLevel[i]!;
        paved = true;
      }
      this.#paint(i);
    }
    if (list.length === 0) return;
    this.#colours.needsUpdate = true;
    if (moved) {
      this.#positions.needsUpdate = true;
      this.#mesh.geometry.computeVertexNormals();
      this.#mesh.geometry.computeBoundingSphere();
      this.range = heightRange(map);
    }
    if (wet) {
      this.#water.geometry.dispose();
      this.#water.geometry = this.#waterGeometry();
    }
    if (paved || moved) this.#roads.rebuild();
  }

  #place(idx: number): void {
    const map = this.#map;
    const x = idx % map.size;
    const y = (idx / map.size) | 0;
    CORNERS.forEach(([dx, dy], v) => {
      this.#positions.setXYZ(
        idx * VERTS_PER_TILE + v,
        x + dx,
        cornerHeight(map, x + dx, y + dy),
        y + dy,
      );
    });
  }

  #paint(idx: number): void {
    const map = this.#map;
    const x = idx % map.size;
    const y = (idx / map.size) | 0;
    const colour = new THREE.Color(TERRAIN_COLOURS[map.terrain[idx]!]!);
    colour.multiplyScalar(0.94 + hash2(x, y) * 0.12);
    // A checker so faint that it only shows up close, for placing buildings.
    if ((x + y) % 2 === 0) colour.multiplyScalar(0.975);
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

  #waterGeometry(): THREE.BufferGeometry {
    const map = this.#map;
    const positions: number[] = [];
    for (let i = 0; i < map.terrain.length; i++) {
      if (map.terrain[i] !== Terrain.water) continue;
      const x = i % map.size;
      const y = (i / map.size) | 0;
      for (const [dx, dy] of CORNERS) {
        positions.push(x + dx, WATER_SURFACE, y + dy);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.computeVertexNormals();
    return geometry;
  }
}
