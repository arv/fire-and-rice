/**
 * The ground: two triangles a tile at the sim's heights, painted grass and
 * earth over colours that blend from one ground to the next, trails and
 * trails painted into it, and a sheet of water.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {hash2} from '../shared/math.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {BuildingTypeId} from '../sim/ids/types.ts';
import {inPlayArea} from '../sim/map.ts';
import {fogged, type Fog} from './fog.ts';
import {groundHeightUniforms, paintHeights} from './groundHeights.ts';
import {groundMaterial} from './groundTexture.ts';
import {
  cornerHeight,
  fordWater,
  heightRange,
  tileHeight,
  WATER_SURFACE,
} from './heights.ts';
import {
  BANK_MOSS,
  MARGIN_SHADE,
  MEADOW_SHARE,
  SEA,
  SEA_BED,
  TERRAIN_BARE,
  TERRAIN_COLOURS,
  TERRAIN_ROCK,
  WATER,
} from './palette.ts';
import {PathPaint, type Yard} from './pathPaint.ts';
import {SiteTint} from './siteTint.ts';

const VERTS_PER_TILE = 6;
/** Tiles to a side of the squares the water is looked for in view by. */
const WATER_SQUARE = 8;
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
  /** How wet the ground is from rain, 0..1. */
  readonly wet = {value: 0};
  /** The year's tint of the grass: linear colour, and how far it takes. None
   * until a season is set, which the map editor never does. */
  readonly grass = {value: new THREE.Vector4(0, 0, 0, 0)};
  /** The ground's lowest and highest points, for picking. */
  range: {low: number; high: number};
  #map: MapSnapshot;
  #positions: THREE.BufferAttribute;
  #normals: THREE.BufferAttribute;
  #colours: THREE.BufferAttribute;
  #bare: THREE.BufferAttribute;
  #mix: Mix = {colour: new THREE.Color(), bare: 0, meadow: 0, rock: 0};
  #heights: Float32Array;
  #paths: Uint8Array;
  /** Each tile's waterKind, as the water was last built. */
  #kinds: Uint8Array;
  #pathPaint: PathPaint;
  #site: SiteTint;
  /** The sheet of water, for what draws the world without it. */
  readonly water: THREE.Mesh;
  /** Boxes round the water, one a square that has some. */
  #waterBoxes: THREE.Box3[] = [];
  #mesh: THREE.Mesh;
  #heightPicture: THREE.DataTexture;

  /** `water` is the art's material, which moves (art/water.ts). */
  constructor(map: MapSnapshot, fog: Fog, water: THREE.Material) {
    this.#map = map;
    const {size} = map;
    const verts = size * size * VERTS_PER_TILE;
    const geometry = new THREE.BufferGeometry();
    this.#positions = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.#colours = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.#normals = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    geometry.setAttribute('position', this.#positions);
    geometry.setAttribute('normal', this.#normals);
    geometry.setAttribute('color', this.#colours);
    this.#bare = new THREE.BufferAttribute(new Float32Array(verts * 4), 4);
    geometry.setAttribute('aGround', this.#bare);
    for (let i = 0; i < size * size; i++) {
      this.#place(i);
      this.#paint(i);
    }
    const paint = new PathPaint(map);
    this.#pathPaint = paint;
    const site = new SiteTint(map);
    this.#site = site;
    const material = groundMaterial(
      this.snow,
      paint.texture,
      map,
      this.grass,
      this.wet,
      site.uniforms,
    );
    // The view disposes of materials, and the pictures go with them.
    material.addEventListener('dispose', () => {
      paint.texture.dispose();
      site.dispose();
    });
    const mesh = new THREE.Mesh(geometry, fogged(material, fog));
    mesh.receiveShadow = true;
    this.water = new THREE.Mesh(this.#waterGeometry(), water);
    this.water.receiveShadow = true;
    this.#heights = Float32Array.from(map.height, (_, i) => tileHeight(map, i));
    this.#paths = map.pathLevel.slice();
    this.#kinds = Uint8Array.from(map.terrain, (_, i) => waterKind(map, i));
    this.range = heightRange(map);
    this.#heightPicture = paintHeights(map);
    groundHeightUniforms.uGroundH.value = this.#heightPicture;
    groundHeightUniforms.uGroundSide.value = map.size;
    this.group.add(mesh, this.water);
    this.#mesh = mesh;
  }

  /** Whether any water may be in view. */
  waterInView(frustum: THREE.Frustum): boolean {
    return this.#waterBoxes.some(box => frustum.intersectsBox(box));
  }

  /** Pack the earth round the buildings standing, and shade their feet. */
  setYards(yards: readonly Yard[]): void {
    this.#pathPaint.setYards(yards);
  }

  /** Show the ground the building in hand needs; null for none in hand. */
  hold(type: BuildingTypeId | null): void {
    this.#site.hold(type);
  }

  /** Wear in the trails that are new, and let those given up grow over,
   * `dt` seconds of game time on. */
  step(dt: number): void {
    this.#pathPaint.step(dt);
  }

  /** The graphics chip lost its pictures: send the painted ones again. */
  reupload(): void {
    this.#pathPaint.reupload();
  }

  /** Redraw what changed on these tiles (all of them when null). */
  refresh(tiles: readonly number[] | null): void {
    const map = this.#map;
    const list = tiles ?? Array.from({length: map.terrain.length}, (_, i) => i);
    let moved = false;
    let wet = false;
    const trails: number[] = [];
    for (const i of list) {
      if (tileHeight(map, i) !== this.#heights[i]) {
        this.#heights[i] = tileHeight(map, i);
        moved = true;
        // A corner is shared with the eight tiles around, and its normal
        // reads the corners beside it, so two tiles out.
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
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
        trails.push(i);
      }
      // A corner takes its colour from the tiles round it, so the
      // neighbours change too.
      for (const n of around(map, i)) this.#paint(n);
    }
    this.#site.refresh(tiles);
    if (list.length === 0) return;
    this.#colours.needsUpdate = true;
    this.#bare.needsUpdate = true;
    if (moved) {
      this.#positions.needsUpdate = true;
      this.#normals.needsUpdate = true;
      this.#mesh.geometry.computeBoundingSphere();
      this.range = heightRange(map);
      paintHeights(map, this.#heightPicture);
    }
    if (wet) {
      this.water.geometry.dispose();
      this.water.geometry = this.#waterGeometry();
    }
    this.#pathPaint.repaint(trails);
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
      // One normal to a corner, from the heights round it: the ground is
      // smooth, not a field of flat triangles that show their edges on a
      // slope.
      const cx = x + dx;
      const cy = y + dy;
      const nx = cornerHeight(map, cx - 1, cy) - cornerHeight(map, cx + 1, cy);
      const ny = 2;
      const nz = cornerHeight(map, cx, cy - 1) - cornerHeight(map, cx, cy + 1);
      const long = Math.hypot(nx, ny, nz);
      this.#normals.setXYZ(
        idx * VERTS_PER_TILE + v,
        nx / long,
        ny / long,
        nz / long,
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
      // Bare rock needs no grid to place a building by: it holds none.
      const lit = 1 + (checker - 1) * (1 - this.#mix.rock);
      const at = idx * VERTS_PER_TILE + v;
      this.#colours.setXYZ(
        at,
        this.#mix.colour.r * lit,
        this.#mix.colour.g * lit,
        this.#mix.colour.b * lit,
      );
      this.#bare.setXYZW(
        at,
        this.#mix.bare,
        0,
        this.#mix.meadow,
        this.#mix.rock,
      );
    });
  }

  #waterGeometry(): THREE.BufferGeometry {
    const map = this.#map;
    const positions: number[] = [];
    const colours: number[] = [];
    const fresh = new THREE.Color(WATER);
    const salt = new THREE.Color(SEA);
    const boxes = new Map<number, THREE.Box3>();
    const corner = new THREE.Vector3();
    for (let i = 0; i < map.terrain.length; i++) {
      if (terrainOf(map, i) !== Terrain.water) continue;
      const x = i % map.size;
      const y = (i / map.size) | 0;
      const colour = isSea(map, i) ? salt : fresh;
      const square =
        Math.floor(y / WATER_SQUARE) * map.size + Math.floor(x / WATER_SQUARE);
      let box = boxes.get(square);
      if (!box) boxes.set(square, (box = new THREE.Box3()));
      box.expandByPoint(corner.set(x, WATER_SURFACE, y));
      box.expandByPoint(corner.set(x + 1, WATER_SURFACE, y + 1));
      for (const [dx, dy] of CORNERS) {
        positions.push(x + dx, WATER_SURFACE, y + dy);
        colours.push(colour.r, colour.g, colour.b);
      }
    }
    this.#waterBoxes = [...boxes.values()];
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
  /** How much of the meadow's colour patches it takes, 0..1. */
  meadow: number;
  /** How much of its bareness is stone rather than earth. */
  rock: number;
}

const tint = new THREE.Color();
const moss = new THREE.Color(BANK_MOSS);

/** Whether a tile has this ground on a tile beside it, corners too. */
function beside(
  map: MapSnapshot,
  x: number,
  y: number,
  ground: number,
): boolean {
  for (let ny = y - 1; ny <= y + 1; ny++) {
    for (let nx = x - 1; nx <= x + 1; nx++) {
      if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) continue;
      if (terrainOf(map, ny * map.size + nx) === ground) return true;
    }
  }
  return false;
}

/** The ground at a tile corner, written into `out`. */
function cornerColour(
  map: MapSnapshot,
  cx: number,
  cy: number,
  out: Mix,
): void {
  out.colour.setRGB(0, 0, 0);
  out.bare = 0;
  out.meadow = 0;
  let n = 0;
  for (let y = cy - 1; y <= cy; y++) {
    for (let x = cx - 1; x <= cx; x++) {
      if (x < 0 || y < 0 || x >= map.size || y >= map.size) continue;
      const idx = y * map.size + x;
      const sea = isSea(map, idx);
      const terrain = terrainOf(map, idx);
      tint.set(sea ? SEA_BED : TERRAIN_COLOURS[terrain]!);
      tint.multiplyScalar(0.93 + hash2(x, y) * 0.14);
      // The sea runs on past the play square; only land out there is marked.
      if (!sea && beside(map, x, y, Terrain.water)) tint.lerp(moss, 0.5);
      if (!sea && !inPlayArea(map, x, y)) tint.multiplyScalar(MARGIN_SHADE);
      out.colour.add(tint);
      out.bare += TERRAIN_BARE[terrain]!;
      const share = MEADOW_SHARE[terrain];
      if (share && !sea) out.meadow += share[0];
      n++;
    }
  }
  out.colour.multiplyScalar(1 / n);
  out.bare /= n;
  out.meadow /= n;
  // Rock and hill reach further than the corner's four tiles: the turf thins
  // and the stone comes up over a wide band, as on a real slope.
  let rock = 0;
  let stony = 0;
  let wide = 0;
  for (let y = cy - ROCK_REACH; y < cy + ROCK_REACH; y++) {
    for (let x = cx - ROCK_REACH; x < cx + ROCK_REACH; x++) {
      if (x < 0 || y < 0 || x >= map.size || y >= map.size) continue;
      const terrain = map.terrain[y * map.size + x]!;
      rock += TERRAIN_ROCK[terrain]!;
      if (terrain === Terrain.mountain || terrain === Terrain.hillside) {
        stony += TERRAIN_BARE[terrain]!;
      }
      wide++;
    }
  }
  out.rock = wide === 0 ? 0 : rock / wide;
  out.bare = Math.max(out.bare, wide === 0 ? 0 : (stony / wide) * 1.6);
}

/** How far, in tiles, hill and mountain colour the ground round them. */
const ROCK_REACH = 3;

/** A tile and those round it, as far as a corner's colour can reach. */
function around(map: MapSnapshot, idx: number): number[] {
  const out: number[] = [];
  const cx = idx % map.size;
  const cy = (idx / map.size) | 0;
  for (let y = cy - ROCK_REACH; y <= cy + ROCK_REACH; y++) {
    for (let x = cx - ROCK_REACH; x <= cx + ROCK_REACH; x++) {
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

/** What a tile is drawn as: a ford has the river running on over it. */
function terrainOf(map: MapSnapshot, idx: number): number {
  return fordWater(map, idx) ? Terrain.water : map.terrain[idx]!;
}

/** 0 for land, 1 for fresh water, 2 for the sea. */
function waterKind(map: MapSnapshot, idx: number): number {
  if (terrainOf(map, idx) !== Terrain.water) return 0;
  return map.sea[idx] === 1 ? 2 : 1;
}
