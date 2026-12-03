/**
 * Tussocks standing in the meadows, brought over from the `japan` branch:
 * alpha-tested cards with a painted clump of blades, each tinted the colour
 * of the ground it stands on so it grows out of the turf. They gather in beds
 * of long grass with open ground between, and keep off bare earth, paths,
 * buildings and their yards, doorsteps and anything standing on the tile.
 *
 * Instanced in chunks that are drawn only when the camera can see them
 * (art/chunked.ts), refilled when the tiles in one change. Small on purpose
 * (about a third of a tile tall): people, goods and selection rings stand
 * clear of them.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {BuildingSnap, MapSnapshot} from '../protocol/messages.ts';
import {inBounds, tileIdx} from '../shared/grid.ts';
import {hash2} from '../shared/math.ts';
import {forEachKeptTile} from '../sim/footprint.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {Chunked} from './art/chunked.ts';
import {isOpen} from './art/landscapePlan.ts';
import {SNOW_ALBEDO, SNOW_UNIFORM, snowTint} from './art/seasonShader.ts';
import {fogged, type Fog} from './fog.ts';
import {heightAt} from './heights.ts';
import {meadowAt, meadowColour, soilShare} from './meadow.ts';
import {vnoise} from './noise.ts';
import {Painting, blend, pick, random, rgb} from './paintKit.ts';
import {MEADOW_SHARE, TERRAIN_COLOURS, grassOlive} from './palette.ts';
import {ribbonCover, type PerPath} from './pathRibbon.ts';
import {SNOW_BANKS, wearTexture} from './wearNoise.ts';
import {swaying} from './wind.ts';

const CLUMP = 'clump';
const MAX_PER_TILE = 4;
/** How a clump bends in the wind (wind.ts): its tips, a third of a tile up,
 * lean about a twentieth of a tile in a gust. */
const GRASS_SWAY = {bend: 0.3, top: 0.5, key: 'grass'};
/** How far a clump's tips stand over the ground's own brightness. */
const LIFT = 3.3;

const tint = new THREE.Color();
const olive = new THREE.Color(grassOlive);
const base = new THREE.Color(TERRAIN_COLOURS[Terrain.flat]!);
const DRY = new THREE.Color(1.5, 1.1, 0.55);
const cover: PerPath = {trail: 0, road: 0};
const matrix = new THREE.Matrix4();
const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const scale = new THREE.Vector3();

/** Half the sprite's width, north/south/east/west of where it stands. */
const LEAN = [
  [0.26, 0],
  [-0.26, 0],
  [0, 0.26],
  [0, -0.26],
] as const;

export class GrassField {
  readonly group = new THREE.Group();
  #map: MapSnapshot;
  #chunked: Chunked;
  #material: THREE.Material;
  #sprite: THREE.Texture;
  #geometry: THREE.BufferGeometry;
  #kept = new Set<number>();
  #stale = new Set<number>();

  constructor(
    map: MapSnapshot,
    fog: Fog,
    snow: THREE.IUniform<number>,
    /** The year's tint of the grass, as the ground has it (ground.ts). */
    season: THREE.IUniform<THREE.Vector4>,
    buildings: ReadonlyMap<number, BuildingSnap>,
  ) {
    this.#map = map;
    this.#sprite = grassSprite();
    this.#geometry = tuftQuads(0.6, 0.42);
    const material = new THREE.MeshLambertMaterial({
      map: this.#sprite,
      alphaTest: 0.5,
    });
    // Where snow lies, nearly all clumps are buried, and a few poke through it, dry
    // and tan with a little snow caught in them. Where it has gone they are
    // the season's own green, so each asks the ground's own snow where it
    // stands.
    material.onBeforeCompile = shader => {
      shader.uniforms['uSnow'] = snow;
      shader.uniforms['uSnowTint'] = snowTint;
      shader.uniforms['uWear'] = {value: wearTexture()};
      shader.uniforms['uGrassSeason'] = season;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uSnow;
uniform sampler2D uWear;
varying float vPokes;
varying float vLying;
${SNOW_BANKS}`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
vPokes = step( fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), 0.1 );
vLying = smoothstep( -0.05, 0.5, snowCover( uSnow ) - snowBanks( uWear, instanceMatrix[3].xz ) );
#else
vPokes = 1.0;
vLying = 0.0;
#endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform vec4 uGrassSeason;\nvarying float vPokes;\nvarying float vLying;\n${SNOW_UNIFORM}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  // The year turns the clumps as it does the turf they stand in
  // (groundTexture.ts).
  vec3 c = diffuseColor.rgb;
  float lum = dot(c, vec3(0.3, 0.59, 0.11));
  vec3 seasonal = uGrassSeason.rgb * clamp(pow(lum / 0.1, 0.8), 0.3, 2.0);
  diffuseColor.rgb = mix(c, seasonal, uGrassSeason.a);
}
{
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  vec3 straw = vec3(0.36, 0.27, 0.13) * clamp(pow(lum / 0.08, 0.7), 0.5, 1.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, straw, vLying * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_ALBEDO}, vLying * mix(0.94, 0.3, vPokes));
}`,
        );
    };
    material.customProgramCacheKey = () => 'meadow-clumps-season';
    this.#material = fogged(swaying(material, GRASS_SWAY), fog);
    this.#chunked = new Chunked(
      map.size,
      new Map([
        [
          CLUMP,
          {
            geometry: this.#geometry,
            material: this.#material,
            depth: undefined,
            shadow: false,
            receives: true,
            tinted: true,
          },
        ],
      ]),
    );
    this.group.add(this.#chunked.group);
    this.#kept = keptTiles(map.size, buildings);
    for (let i = 0; i < this.#chunkCount; i++) this.#stale.add(i);
  }

  get #chunkCount(): number {
    return this.#chunked.across ** 2;
  }

  /** After a change to the world: these tiles (all of them when null). */
  refresh(
    tiles: readonly number[] | null,
    buildings: ReadonlyMap<number, BuildingSnap>,
  ): void {
    const kept = keptTiles(this.#map.size, buildings);
    for (const i of kept) if (!this.#kept.has(i)) this.#touch(i);
    for (const i of this.#kept) if (!kept.has(i)) this.#touch(i);
    this.#kept = kept;
    if (tiles === null) {
      for (let i = 0; i < this.#chunkCount; i++) this.#stale.add(i);
      return;
    }
    for (const i of tiles) this.#touch(i);
  }

  frame(frustum: THREE.Frustum): void {
    for (const chunk of this.#stale) this.#fill(chunk);
    this.#stale.clear();
    this.#chunked.show(frustum);
  }

  /** How many clumps are drawn now. */
  get drawn(): number {
    return this.#chunked.drawn(CLUMP);
  }

  dispose(): void {
    this.#chunked.dispose();
    this.#geometry.dispose();
    this.#sprite.dispose();
    this.#material.dispose();
  }

  /** A tile's chunk is stale, and the chunks of the tiles beside it: a path
   * or a yard a tile away takes clumps from this one. */
  #touch(idx: number): void {
    const {size} = this.#map;
    const x = idx % size;
    const y = (idx / size) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!inBounds(x + dx, y + dy, size)) continue;
        this.#stale.add(this.#chunked.chunkOf(tileIdx(x + dx, y + dy, size)));
      }
    }
  }

  #fill(chunk: number): void {
    const map = this.#map;
    this.#chunked.clear(chunk);
    for (const i of this.#chunked.tiles(chunk)) {
      if (!this.#grows(i)) continue;
      const x = i % map.size;
      const y = (i / map.size) | 0;
      // Beds of long grass, and a stray clump here and there between.
      const bed = vnoise(65, x, y, 4.2);
      const roll = hash2(i, 401);
      const thick = bed > 0.5;
      const n = thick ? 2 + ((roll * 3) | 0) : roll < 0.3 ? 1 : 0;
      for (let k = 0; k < Math.min(n, MAX_PER_TILE); k++) {
        const px = x + 0.08 + hash2(i * 3 + k, 402) * 0.84;
        const pz = y + 0.08 + hash2(i * 3 + k, 403) * 0.84;
        // A few tufts stand inside a patch of bare earth, dry and pale; the
        // rest keep out of it.
        const worn = soilShare(map, px, pz) > 0.35;
        if (worn && hash2(i * 3 + k, 407) > 0.2) continue;
        if (this.#onPath(px, pz)) continue;
        const size = (thick ? 0.78 : 0.56) + hash2(i * 3 + k, 404) * 0.55;
        at.set(px, heightAt(map, px, pz) - 0.02, pz);
        turn.setFromAxisAngle(
          THREE.Object3D.DEFAULT_UP,
          hash2(i * 3 + k, 405) * Math.PI,
        );
        matrix.compose(at, turn, scale.setScalar(size));
        // The colour of the turf it grows from: the ground's own olive,
        // lightened or darkened as the picture of the meadow does.
        meadowColour(meadowAt(px, pz), tint);
        tint.r *= base.r / olive.r;
        tint.g *= base.g / olive.g;
        tint.b *= base.b / olive.b;
        tint.multiplyScalar(LIFT * (0.82 + hash2(i * 3 + k, 406) * 0.4));
        if (worn) tint.multiply(DRY);
        this.#chunked.add(chunk, CLUMP, matrix, tint);
      }
    }
    this.#chunked.close(chunk);
  }

  /** Whether clumps may stand on a tile at all. */
  #grows(i: number): boolean {
    const map = this.#map;
    const terrain = map.terrain[i]!;
    if (terrain !== Terrain.flat && terrain !== Terrain.wetFlat) return false;
    if (!isOpen(map, i, this.#kept)) return false;
    // Nor on the packed earth round a building, which reaches most of a
    // tile past its footprint.
    const x = i % map.size;
    const y = (i / map.size) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!inBounds(x + dx, y + dy, map.size)) continue;
        if (map.buildingAt[tileIdx(x + dx, y + dy, map.size)]! >= 0)
          return false;
      }
    }
    return MEADOW_SHARE[terrain]![0] > 0;
  }

  /**
   * A clump is trodden away once a path's ribbon reaches its roots. A dirt
   * trail keeps a little turf at its fringe, but paving leaves nothing:
   * where a stone reaches at all, no blade does.
   */
  #onPath(x: number, z: number): boolean {
    const map = this.#map;
    ribbonCover(map, x, z, cover);
    if (cover.trail > 0.35 || cover.road > 0.02) return true;
    for (const [dx, dz] of LEAN) {
      ribbonCover(map, x + dx, z + dz, cover);
      if (cover.road > 0.02) return true;
    }
    return false;
  }
}

/** The tiles in front of the buildings' doors, and along the sides of the
 * turned ones. */
function keptTiles(
  size: number,
  buildings: ReadonlyMap<number, BuildingSnap>,
): Set<number> {
  const out = new Set<number>();
  for (const b of buildings.values()) {
    forEachKeptTile(b, (x, y) => {
      if (inBounds(x, y, size)) out.add(tileIdx(x, y, size));
    });
  }
  return out;
}

/**
 * A tussock's carrier: three cards set round the same root, each leaning
 * out a little, so it reads as a clump from the side and from above. Both
 * facings, and normals straight up so they take the light of the ground.
 * Feet at y=0.
 */
function tuftQuads(width: number, height: number): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const card = new THREE.PlaneGeometry(width, height);
    card.translate(0, height / 2, 0);
    card.rotateX(-0.34);
    card.translate(0, 0, 0.03);
    card.rotateY((k / 3) * Math.PI * 2);
    const back = card.clone();
    const index = back.index!;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      index.setX(i, index.getX(i + 1));
      index.setX(i + 1, a);
    }
    cards.push(card, back);
  }
  const merged = mergeGeometries(cards);
  const normals = merged.attributes['normal']!;
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  return merged;
}

/** A clump of blades, painted pale: the tint the ground gives colours it. */
function grassSprite(): THREE.Texture {
  const art = new Painting(256);
  const next = random(0x6a55);
  const root = rgb(0x46543a);
  const tips = [0xf4f6bc, 0xdde8a4, 0xc4d890, 0xfaf0b0].map(rgb);
  const dry = rgb(0xf0d490);
  const count = 58;
  for (let i = 0; i < count; i++) {
    // The back of the clump first, dimmer.
    const light = 0.35 + 0.65 * (i / count);
    const spread = (next() - 0.5) * 2;
    const x = 128 + spread * 62;
    const tall = (215 - Math.abs(spread) * 95) * (0.45 + next() * 0.55);
    const lean = spread * 70 + (next() - 0.5) * 60;
    const tip = next() < 0.08 ? dry : pick(next, tips);
    art.blade(
      x,
      2,
      Math.max(6, Math.min(250, x + lean)),
      Math.min(250, 8 + tall),
      6.5 + next() * 3.5,
      1.2,
      root,
      blend(root, tip, light),
      1,
      -spread * 18 + (next() - 0.5) * 22,
    );
  }
  return art.texture({cutout: 0.5});
}
