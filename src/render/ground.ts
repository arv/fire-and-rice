/**
 * The ground: two triangles a tile at the sim's heights, painted grass and
 * earth over colours that blend from one ground to the next, trails and
 * roads painted into it, and a sheet of water.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {hash2} from '../shared/math.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {inPlayArea} from '../sim/map.ts';
import {fogged, type Fog} from './fog.ts';
import {groundHeightUniforms, paintHeights} from './groundHeights.ts';
import {groundMaterial} from './groundTexture.ts';
import {cornerHeight, heightRange, WATER_SURFACE} from './heights.ts';
import {
  MARGIN_SHADE,
  SEA,
  SEA_BED,
  TERRAIN_BARE,
  TERRAIN_COLOURS,
  WATER,
} from './palette.ts';
import {PathPaint} from './pathPaint.ts';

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

export class Ground {
  readonly group = new THREE.Group();
  /** How much snow lies, 0..1. */
  readonly snow = {value: 0};
  /** The year's tint of the grass: linear colour, and how far it takes. */
  readonly grass = {value: new THREE.Vector4()};
  /** The ground's lowest and highest points, for picking. */
  range: {low: number; high: number};
  #map: MapSnapshot;
  #positions: THREE.BufferAttribute;
  #colours: THREE.BufferAttribute;
  #bare: THREE.BufferAttribute;
  #mix: Mix = {colour: new THREE.Color(), bare: 0};
  #heights: Float32Array;
  #paths: Uint8Array;
  /** Each tile's waterKind, as the water was last built. */
  #kinds: Uint8Array;
  #pathPaint: PathPaint;
  #water: THREE.Mesh;
  #mesh: THREE.Mesh;
  #heightPicture: THREE.DataTexture;

  constructor(map: MapSnapshot, fog: Fog) {
    this.#map = map;
    const {size} = map;
    const verts = size * size * VERTS_PER_TILE;
    const geometry = new THREE.BufferGeometry();
    this.#positions = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.#colours = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    geometry.setAttribute('position', this.#positions);
    geometry.setAttribute('color', this.#colours);
    this.#bare = new THREE.BufferAttribute(new Float32Array(verts * 2), 2);
    geometry.setAttribute('aGround', this.#bare);
    for (let i = 0; i < size * size; i++) {
      this.#place(i);
      this.#paint(i);
    }
    geometry.computeVertexNormals();
    const paint = new PathPaint(map);
    this.#pathPaint = paint;
    const material = groundMaterial(this.snow, paint.texture, size, this.grass);
    // The view disposes of materials, and the paths' picture goes with it.
    material.addEventListener('dispose', () => paint.texture.dispose());
    const mesh = new THREE.Mesh(geometry, fogged(material, fog));
    mesh.receiveShadow = true;
    this.#water = new THREE.Mesh(
      this.#waterGeometry(),
      fogged(
        new THREE.MeshLambertMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.82,
        }),
        fog,
      ),
    );
    this.#water.receiveShadow = true;
    this.#heights = map.height.slice();
    this.#paths = map.pathLevel.slice();
    this.#kinds = Uint8Array.from(map.terrain, (_, i) => waterKind(map, i));
    this.range = heightRange(map);
    this.#heightPicture = paintHeights(map);
    groundHeightUniforms.uGroundH.value = this.#heightPicture;
    groundHeightUniforms.uGroundSide.value = map.size;
    this.group.add(mesh, this.#water);
    this.#mesh = mesh;
  }

  /** Pack the earth round the buildings standing, and shade their feet. */
  setYards(yards: readonly {x: number; y: number; side: number}[]): void {
    this.#pathPaint.setYards(yards);
  }

  /** The graphics chip lost its pictures: send the painted ones again. */
  reupload(): void {
    this.#pathPaint.reupload();
  }

  /** Draw the water with the art's material, which moves (art/water.ts). */
  useWater(material: THREE.Material): void {
    (this.#water.material as THREE.Material).dispose();
    this.#water.material = material;
  }

  /** Redraw what changed on these tiles (all of them when null). */
  refresh(tiles: readonly number[] | null): void {
    const map = this.#map;
    const list = tiles ?? Array.from({length: map.terrain.length}, (_, i) => i);
    let moved = false;
    let wet = false;
    const paved: number[] = [];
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
      if (waterKind(map, i) !== this.#kinds[i]) {
        this.#kinds[i] = waterKind(map, i);
        wet = true;
      }
      if (map.pathLevel[i] !== this.#paths[i]) {
        this.#paths[i] = map.pathLevel[i]!;
        paved.push(i);
      }
      // A corner takes its colour from the tiles round it, so the
      // neighbours change too.
      for (const n of around(map, i)) this.#paint(n);
    }
    if (list.length === 0) return;
    this.#colours.needsUpdate = true;
    this.#bare.needsUpdate = true;
    if (moved) {
      this.#positions.needsUpdate = true;
      this.#mesh.geometry.computeVertexNormals();
      this.#mesh.geometry.computeBoundingSphere();
      this.range = heightRange(map);
      paintHeights(map, this.#heightPicture);
    }
    if (wet) {
      this.#water.geometry.dispose();
      this.#water.geometry = this.#waterGeometry();
    }
    this.#pathPaint.repaint(paved);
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

  /** Each corner is the mean of the four tiles that meet there, so one
   * ground runs into the next with no tile edges. A faint checker, strong
   * enough to place buildings by up close, is all that shows the grid. */
  #paint(idx: number): void {
    const map = this.#map;
    const x = idx % map.size;
    const y = (idx / map.size) | 0;
    const checker = (x + y) % 2 === 0 ? 0.965 : 1;
    CORNERS.forEach(([dx, dy], v) => {
      cornerColour(map, x + dx, y + dy, this.#mix);
      const at = idx * VERTS_PER_TILE + v;
      this.#colours.setXYZ(
        at,
        this.#mix.colour.r * checker,
        this.#mix.colour.g * checker,
        this.#mix.colour.b * checker,
      );
      this.#bare.setXY(at, this.#mix.bare, 0);
    });
  }

  #waterGeometry(): THREE.BufferGeometry {
    const map = this.#map;
    const positions: number[] = [];
    const colours: number[] = [];
    const fresh = new THREE.Color(WATER);
    const salt = new THREE.Color(SEA);
    for (let i = 0; i < map.terrain.length; i++) {
      if (map.terrain[i] !== Terrain.water) continue;
      const x = i % map.size;
      const y = (i / map.size) | 0;
      const colour = isSea(map, i) ? salt : fresh;
      for (const [dx, dy] of CORNERS) {
        positions.push(x + dx, WATER_SURFACE, y + dy);
        colours.push(colour.r, colour.g, colour.b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(colours, 3),
    );
    geometry.computeVertexNormals();
    return geometry;
  }
}

interface Mix {
  colour: THREE.Color;
  bare: number;
}

const tint = new THREE.Color();

/** The ground at a tile corner, written into `out`. */
function cornerColour(
  map: MapSnapshot,
  cx: number,
  cy: number,
  out: Mix,
): void {
  out.colour.setRGB(0, 0, 0);
  out.bare = 0;
  let n = 0;
  for (let y = cy - 1; y <= cy; y++) {
    for (let x = cx - 1; x <= cx; x++) {
      if (x < 0 || y < 0 || x >= map.size || y >= map.size) continue;
      const idx = y * map.size + x;
      const sea = isSea(map, idx);
      tint.set(sea ? SEA_BED : TERRAIN_COLOURS[map.terrain[idx]!]!);
      tint.multiplyScalar(0.93 + hash2(x, y) * 0.14);
      if (!sea) paintPatches(tint, x, y);
      // The sea runs on past the play square; only land out there is marked.
      if (!sea && !inPlayArea(map, x, y)) tint.multiplyScalar(MARGIN_SHADE);
      out.colour.add(tint);
      out.bare += TERRAIN_BARE[map.terrain[idx]!]!;
      n++;
    }
  }
  out.colour.multiplyScalar(1 / n);
  out.bare /= n;
}

/** Smooth value noise over the tiles, 0..1, one feature every `scale`. */
function drift(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const u = fx - ix;
  const v = fy - iy;
  const sx = u * u * (3 - 2 * u);
  const sy = v * v * (3 - 2 * v);
  const at = (dx: number, dy: number): number =>
    hash2(ix + dx + seed * 97, iy + dy + seed * 31);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx;
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
  return top + (bottom - top) * sy;
}

/** Broad patches of the meadow: dark and damp in one place, sun-dried and
 * golden in another, as a painter would lay it in before the grass. */
function paintPatches(tint: THREE.Color, x: number, y: number): void {
  const warm = drift(x, y, 9, 1) - 0.5;
  const deep = drift(x, y, 5, 2) + drift(x, y, 21, 3) - 1;
  tint.r *= 1 + warm * 0.55;
  tint.g *= 1 + warm * 0.12;
  tint.b *= 1 - warm * 0.5;
  tint.multiplyScalar(1 + deep * 0.34);
}

/** A tile and the eight round it. */
function around(map: MapSnapshot, idx: number): number[] {
  const out: number[] = [];
  const cx = idx % map.size;
  const cy = (idx / map.size) | 0;
  for (let y = cy - 1; y <= cy + 1; y++) {
    for (let x = cx - 1; x <= cx + 1; x++) {
      if (x >= 0 && y >= 0 && x < map.size && y < map.size) {
        out.push(y * map.size + x);
      }
    }
  }
  return out;
}

function isSea(map: MapSnapshot, idx: number): boolean {
  return map.terrain[idx] === Terrain.water && map.sea[idx] === 1;
}

/** 0 for land, 1 for fresh water, 2 for the sea. */
function waterKind(map: MapSnapshot, idx: number): number {
  if (map.terrain[idx] !== Terrain.water) return 0;
  return map.sea[idx] === 1 ? 2 : 1;
}
