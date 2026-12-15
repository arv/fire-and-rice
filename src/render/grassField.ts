/**
 * The meadows' grass and flowers. Grass stands on every tile of meadow as a
 * carpet of clumps, each tinted the colour of the ground it stands on so it
 * grows out of the turf: near the camera a clump is a patch of single
 * blades, further out an alpha-tested card with a painted clump of blades.
 * It is thicker and longer in its beds, and keeps off bare earth, paths,
 * buildings and their yards, doorsteps and anything standing on the tile.
 * Painted flowers stand in it, in drifts (landscapePlan.ts, `bloomsAt`).
 *
 * Instanced in chunks that are drawn only when the camera can see them
 * (art/chunked.ts), refilled when the tiles in one change. Small on purpose
 * (about a fifth of a tile tall): people, goods and selection rings stand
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
import {bloomsAt, isOpen, KIKYO, NANOHANA, RENGE} from './art/landscapePlan.ts';
import {SNOW_ALBEDO, SNOW_UNIFORM, snowTint} from './art/seasonShader.ts';
import {fogged, type Fog} from './fog.ts';
import {fordWater, heightAt} from './heights.ts';
import {meadowAt, meadowColour, soilShare} from './meadow.ts';
import {vnoise} from './noise.ts';
import {Painting, blend, pick, random, rgb, type RGB} from './paintKit.ts';
import {MEADOW_SHARE, TERRAIN_COLOURS, grassOlive} from './palette.ts';
import {ribbonCover} from './pathRibbon.ts';
import {SNOW_BANKS, wearTexture} from './wearNoise.ts';
import {swaying} from './wind.ts';

const CLUMP = 'clump';
/** The painted flowers, in the order landscapePlan.ts counts them: what a
 * tuft's petals are coloured, and how big it stands, smallest and largest,
 * in tiles. Nanohana stands tall over the grass and renge low in it. */
const BLOOMS = [
  {key: 'nanohana', petal: 0xf8e642, size: [0.5, 0.76]},
  {key: 'renge', petal: 0xea86cc, size: [0.36, 0.48]},
  {key: 'kikyo', petal: 0x7068e0, size: [0.42, 0.58]},
].map(b => ({...b, petal: new THREE.Color(b.petal)}));
/** The flowers' stems and leaves, a little darker than the grass. */
const STEM = new THREE.Color(0x4c6a2c);
const MAX_PER_TILE = 24;
/** How a clump bends in the wind (wind.ts): its tips, a quarter of a tile
 * up, lean about a twentieth of a tile in a gust. */
const GRASS_SWAY = {bend: 0.7, top: 0.5, key: 'grass'};
/** How far a clump's tips stand over the ground's own brightness. */
const LIFT = 3.3;
/** The carpet thins with the distance from the camera, in tiles: whole to
 * THIN_FROM (past the usual view), and FAR_SHARE of it left from THIN_TO. */
const THIN_FROM = 26;
const THIN_TO = 40;
const FAR_SHARE = 0.2;
/** Single blades stand in for the cards near the camera: all blades to
 * BLADES_FROM tiles from it, all cards from BLADES_TO. */
const BLADES_FROM = 15;
const BLADES_TO = 24;
/** The blades' chunks are small, so that few stand past their reach. */
const BLADE_CHUNK = 4;

/** What the camera sees of the blades: no further than they reach. */
class Near extends THREE.Frustum {
  readonly eye = new THREE.Vector3();

  override intersectsSphere(sphere: THREE.Sphere): boolean {
    return (
      sphere.center.distanceTo(this.eye) < BLADES_TO + sphere.radius &&
      super.intersectsSphere(sphere)
    );
  }
}
const near = new Near();

const tint = new THREE.Color();
const olive = new THREE.Color(grassOlive);
const base = new THREE.Color(TERRAIN_COLOURS[Terrain.flat]!);
const DRY = new THREE.Color(1.5, 1.1, 0.55);
const matrix = new THREE.Matrix4();
const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const scale = new THREE.Vector3();

export class GrassField {
  readonly group = new THREE.Group();
  #map: MapSnapshot;
  #chunked: Chunked;
  #material: THREE.Material;
  #sprite: THREE.Texture;
  #geometry: THREE.BufferGeometry;
  #blades: Chunked;
  #patch: THREE.BufferGeometry;
  #shades: THREE.Texture;
  #bladeMaterial: THREE.Material;
  #blooms: {
    sprites: THREE.Texture[];
    geometry: THREE.BufferGeometry;
    materials: THREE.Material[];
  };
  #kept = new Set<number>();
  #stale = new Set<number>();

  constructor(
    map: MapSnapshot,
    fog: Fog,
    snow: THREE.IUniform<number>,
    /** The year's tint of the grass, as the ground has it (ground.ts). */
    season: THREE.IUniform<THREE.Vector4>,
    buildings: ReadonlyMap<number, BuildingSnap>,
    /** How far the year's flowers and spring's are open, 0..1
     * (seasonShader.ts). */
    bloom: {year: THREE.IUniform<number>; spring: THREE.IUniform<number>},
  ) {
    this.#map = map;
    const sprites = BLOOMS.map((_, kind) => flowerSprite(kind));
    this.#blooms = {
      sprites,
      geometry: tuftQuads(0.6, 0.6),
      materials: sprites.map((sprite, kind) =>
        fogged(
          swaying(
            bloomMaterial(
              sprite,
              kind === KIKYO ? bloom.year : bloom.spring,
              season,
              kind,
            ),
            BLOOM_SWAY,
          ),
          fog,
        ),
      ),
    };
    this.#sprite = grassSprite();
    this.#geometry = tuftQuads(0.6, 0.42);
    this.#shades = bladeShades();
    this.#patch = bladePatch();
    // Near the camera a clump is a patch of single blades; far from it,
    // where a blade is less than a pixel, the painted card. One gives way to
    // the other clump by clump.
    const make = (blades: boolean): THREE.Material => {
      const material = new THREE.MeshLambertMaterial(
        blades
          ? {map: this.#shades, side: THREE.DoubleSide}
          : {map: this.#sprite, alphaTest: 0.5},
      );
      // Where snow lies, nearly all clumps are buried out of sight, and a few
      // poke through it, short, dry and brown with a little frost on them.
      // Where it has gone they are the season's own green, so each asks the
      // ground's own snow where it stands.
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
// Buried where it lies, but for the few that poke through, short.
transformed *= 1.0 - vLying * mix( 1.0, 0.45, vPokes );
{
  // Far from the camera the carpet thins to a fifth: a clump there is a
  // few pixels, and the ground's own painting carries the meadow.
  float away = distance( cameraPosition, instanceMatrix[3].xyz );
  float keep = 1.0 - ${(1 - FAR_SHARE).toFixed(2)} * smoothstep( ${THIN_FROM.toFixed(1)}, ${THIN_TO.toFixed(1)}, away );
  float pick = fract( sin( dot( instanceMatrix[3].xz, vec2( 39.346, 11.135 ) ) ) * 24634.6345 );
  transformed *= 1.0 - smoothstep( keep - 0.06, keep, pick );
  float far = smoothstep( ${BLADES_FROM.toFixed(1)}, ${BLADES_TO.toFixed(1)}, away );
  float turn = fract( pick * 7.31 ) * 0.7;
  float card = smoothstep( turn, turn + 0.3, far );
  transformed *= ${blades ? '1.0 - card' : 'card'};
}
#else
vPokes = 1.0;
vLying = 0.0;
#endif`,
          );
        shader.fragmentShader = shader.fragmentShader
          // Both faces of a blade are lit as its top: the normal is not
          // turned for the back.
          .replace(
            '#include <normal_fragment_begin>',
            blades
              ? 'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;'
              : '#include <normal_fragment_begin>',
          )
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
  vec3 straw = vec3(0.3, 0.21, 0.11) * clamp(pow(lum / 0.08, 0.7), 0.6, 1.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, straw, vLying * 0.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_ALBEDO}, vLying * 0.18);
}`,
          );
      };
      material.customProgramCacheKey = () =>
        `meadow-clumps-season:${blades ? 'blades' : 'cards'}`;
      return fogged(swaying(material, GRASS_SWAY), fog);
    };
    this.#material = make(false);
    this.#bladeMaterial = make(true);
    this.#blades = new Chunked(
      map.size,
      new Map([
        [
          CLUMP,
          {
            geometry: this.#patch,
            material: this.#bladeMaterial,
            depth: undefined,
            shadow: false,
            receives: true,
            tinted: true,
          },
        ],
      ]),
      BLADE_CHUNK,
    );
    this.group.add(this.#blades.group);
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
        ...BLOOMS.map(
          ({key}, n) =>
            [
              key,
              {
                geometry: this.#blooms.geometry,
                material: this.#blooms.materials[n]!,
                depth: undefined,
                shadow: false,
                receives: true,
                tinted: true,
              },
            ] as const,
        ),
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

  frame(frustum: THREE.Frustum, camera: THREE.Camera): void {
    for (const chunk of this.#stale) this.#fill(chunk);
    this.#stale.clear();
    this.#chunked.show(frustum);
    // The blades reach only so far: their chunks past that are not drawn.
    near.copy(frustum);
    near.eye.copy(camera.position);
    this.#blades.show(near);
  }

  /** How many clumps are drawn now. */
  get drawn(): number {
    return this.#chunked.drawn(CLUMP);
  }

  dispose(): void {
    this.#chunked.dispose();
    this.#blades.dispose();
    this.#patch.dispose();
    this.#shades.dispose();
    this.#bladeMaterial.dispose();
    this.#geometry.dispose();
    this.#blooms.geometry.dispose();
    for (const sprite of this.#blooms.sprites) sprite.dispose();
    for (const material of this.#blooms.materials) material.dispose();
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
    // The blades' chunks are smaller: those this one covers.
    const within = new Set<number>();
    for (const i of this.#chunked.tiles(chunk)) {
      within.add(this.#blades.chunkOf(i));
    }
    for (const b of within) this.#blades.clear(b);
    /** Whether grass grows on the tiles clumps have reached over to. */
    const beside = new Map<number, boolean>();
    for (const i of this.#chunked.tiles(chunk)) {
      if (!this.#grows(i)) continue;
      const x = i % map.size;
      const y = (i / map.size) | 0;
      // A carpet: grass on every tile of meadow, low and close, thicker and
      // longer in its beds, with a tussock standing over it here and there.
      const bed = vnoise(65, x, y, 4.2);
      const roll = hash2(i, 401);
      const lush = Math.min(1, Math.max(0, (bed - 0.3) / 0.4));
      const n = 12 + ((lush * 8 + roll * 4) | 0);
      for (let k = 0; k < Math.min(n, MAX_PER_TILE); k++) {
        const px = x - 0.1 + hash2(i * 32 + k, 402) * 1.2;
        const pz = y - 0.1 + hash2(i * 32 + k, 403) * 1.2;
        // A few tufts stand inside a patch of bare earth, dry and pale; the
        // rest keep out of it.
        const worn = soilShare(map, px, pz) > 0.35;
        if (worn && hash2(i * 32 + k, 407) > 0.2) continue;
        if (this.#onPath(px, pz)) continue;
        // One that reaches over the tile's edge stands on its neighbour,
        // which may be water, a yard or the forest floor.
        const on = tileIdx(Math.floor(px), Math.floor(pz), map.size);
        if (on !== i) {
          if (!inBounds(Math.floor(px), Math.floor(pz), map.size)) continue;
          let grows = beside.get(on);
          if (grows === undefined) beside.set(on, (grows = this.#grows(on)));
          if (!grows) continue;
        }
        const tussock = hash2(i * 32 + k, 409) < 0.02 + lush * 0.04;
        const size = tussock
          ? 0.5 + hash2(i * 32 + k, 404) * 0.3
          : 0.26 + lush * 0.1 + hash2(i * 32 + k, 404) * 0.18;
        // Each its own shape: squat or drawn up, and one way round or the
        // other, so no two beside each other are the one picture.
        const tall = size * (0.75 + hash2(i * 32 + k, 410) * 0.6);
        const wide = hash2(i * 32 + k, 411) < 0.5 ? size : -size;
        at.set(px, heightAt(map, px, pz) - 0.02, pz);
        turn.setFromAxisAngle(
          THREE.Object3D.DEFAULT_UP,
          hash2(i * 32 + k, 405) * Math.PI,
        );
        matrix.compose(at, turn, scale.set(wide, tall, size));
        // The colour of the turf it grows from: the ground's own olive,
        // lightened or darkened as the picture of the meadow does.
        meadowColour(meadowAt(px, pz), tint);
        tint.r *= base.r / olive.r;
        tint.g *= base.g / olive.g;
        tint.b *= base.b / olive.b;
        tint.multiplyScalar(LIFT * (0.82 + hash2(i * 32 + k, 406) * 0.4));
        if (worn) tint.multiply(DRY);
        this.#chunked.add(chunk, CLUMP, matrix, tint);
        this.#blades.add(this.#blades.chunkOf(i), CLUMP, matrix, tint);
      }
      // Flowers standing in it, their heads just over the grass.
      for (const b of bloomsAt(map, i, this.#kept)) {
        if (this.#onPath(b.x, b.z) || soilShare(map, b.x, b.z) > 0.35) continue;
        const bloom = BLOOMS[b.kind]!;
        const size =
          bloom.size[0]! + b.size * (bloom.size[1]! - bloom.size[0]!);
        at.set(b.x, heightAt(map, b.x, b.z) - 0.01, b.z);
        turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.turn * Math.PI);
        matrix.compose(
          at,
          turn,
          scale.set((b.turn * 16) % 1 < 0.5 ? size : -size, size, size),
        );
        tint.copy(bloom.petal).multiplyScalar(0.85 + b.turn * 0.3);
        this.#chunked.add(chunk, bloom.key, matrix, tint);
      }
    }
    this.#chunked.close(chunk);
    for (const b of within) this.#blades.close(b);
  }

  /** Whether clumps may stand on a tile at all. */
  #grows(i: number): boolean {
    const map = this.#map;
    const terrain = map.terrain[i]!;
    if (terrain !== Terrain.flat && terrain !== Terrain.wetFlat) return false;
    // Nor in the river over a ford.
    if (fordWater(map, i)) return false;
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

  /** A clump is trodden away once a trail's ribbon reaches its roots, but for
   * a little turf at the fringe. */
  #onPath(x: number, z: number): boolean {
    return ribbonCover(this.#map, x, z) > 0.35;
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

/**
 * A patch of single blades of grass: each a narrow curved strip
 * that tapers to a point, standing where it likes in the patch and leaning
 * its own way. Normals point up, as the cards' do.
 */
function bladePatch(): THREE.BufferGeometry {
  const next = random(0x91a7);
  const LEVELS = 2;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < 110; b++) {
    const far = Math.sqrt(next()) * 0.6;
    const round = next() * Math.PI * 2;
    const ox = Math.cos(round) * far;
    const oz = Math.sin(round) * far;
    const face = next() * Math.PI * 2;
    // Across the blade, and the way it leans.
    const ax = Math.cos(face);
    const az = Math.sin(face);
    const lx = -az;
    const lz = ax;
    const tall = 0.16 + next() * 0.2;
    const lean = 0.03 + next() * 0.12;
    const wide = 0.011 + next() * 0.007;
    const shade = (Math.floor(next() * 4) + 0.5) / 4;
    const first = position.length / 3;
    for (let l = 0; l <= LEVELS; l++) {
      const t = l / LEVELS;
      const half = l === LEVELS ? 0 : wide * (1 - t * 0.75);
      const y = tall * (t - 0.18 * t * t);
      const out = lean * t * t;
      for (const side of l === LEVELS ? [0] : [-1, 1]) {
        position.push(
          ox + ax * half * side + lx * out,
          y,
          oz + az * half * side + lz * out,
        );
        uv.push(shade, t);
      }
    }
    for (let l = 0; l < LEVELS - 1; l++) {
      const i = first + l * 2;
      index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
    const top = first + (LEVELS - 1) * 2;
    index.push(top, top + 1, top + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      Array.from({length: position.length}, (_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setIndex(index);
  return geometry;
}

/** The blades' colours: across, four tips; up, root to tip. */
function bladeShades(): THREE.Texture {
  const root = rgb(0x46543a);
  const tips = [0xf4f6bc, 0xdde8a4, 0xc4d890, 0xfaf0b0].map(rgb);
  const ROWS = 8;
  const data = new Uint8Array(4 * ROWS * 4);
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < 4; col++) {
      const c = blend(root, tips[col]!, (row / (ROWS - 1)) ** 0.8);
      data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], (row * 4 + col) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, 4, ROWS);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** How a tuft of flowers nods in the wind (wind.ts). */
const BLOOM_SWAY = {bend: 0.5, top: 0.5, key: 'bloom'};

/**
 * What draws the flowers' cards. The picture is green where it is stem and
 * leaf and grey where it is petal: the stems take the grass's colour for the
 * season, and the petals the colour each tuft brings. A tuft opens when the
 * year reaches its own moment, each from where it stands, and is nothing
 * while shut.
 */
function bloomMaterial(
  sprite: THREE.Texture,
  open: THREE.IUniform<number>,
  season: THREE.IUniform<THREE.Vector4>,
  n: number,
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({map: sprite, alphaTest: 0.5});
  material.onBeforeCompile = shader => {
    shader.uniforms['uOpen'] = open;
    shader.uniforms['uGrassSeason'] = season;
    shader.uniforms['uStem'] = {value: STEM};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOpen;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  float own = fract( sin( dot( instanceMatrix[3].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  float opened = clamp( ( uOpen - own * 0.8 ) / 0.18, 0.0, 1.0 );
  transformed *= opened * opened * ( 3.0 - 2.0 * opened );
}
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec4 uGrassSeason;\nuniform vec3 uStem;',
      )
      .replace(
        '#include <color_fragment>',
        `{
  vec3 paint = diffuseColor.rgb;
  float petal = smoothstep( 0.35, 0.75, paint.b / max( paint.g, 0.001 ) );
  vec3 stem = mix( uStem, uGrassSeason.rgb * 1.6, uGrassSeason.a * 0.8 ) * paint.g * 2.2;
  vec3 tuft = vec3( 1.0 );
#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
  tuft = vColor.rgb;
#endif
  diffuseColor.rgb = mix( stem, tuft * paint.g, petal );
}`,
      );
  };
  material.customProgramCacheKey = () => `meadow-bloom:${n}`;
  return material;
}

/**
 * A tuft of one kind of flower, painted in two inks for bloomMaterial: green
 * stems and leaves, and grey petals, darker where they are in shade.
 */
function flowerSprite(kind: number): THREE.Texture {
  const art = new Painting(256);
  const next = random(0x51f3 + kind * 977);
  const stem = (v: number): RGB => [0, v, 0];
  const grey = (v: number): RGB => [v, v, v];
  /** A stem from the root to a head, with leaves on its way up. */
  const stalk = (
    spread: number,
    reach: number,
    hy: number,
    leaves: number,
    leaf: number,
  ): [number, number] => {
    const x = 128 + spread * 56;
    const hx = Math.max(24, Math.min(232, 128 + spread * reach));
    art.blade(x, 2, hx, hy, 5, 3, stem(0.3), stem(0.46), 1, -spread * 24);
    for (let l = 0; l < leaves; l++) {
      const t = 0.12 + (l / leaves) * 0.55 + next() * 0.08;
      art.leaf(
        x + (hx - x) * t,
        2 + (hy - 2) * t,
        leaf * (0.8 + next() * 0.4),
        leaf * 0.28,
        Math.PI / 2 + (l % 2 === 0 ? -1 : 1) * (0.55 + next() * 0.5),
        stem(0.42),
        stem(0.3),
      );
    }
    return [hx, hy];
  };
  /** Petals round a middle: `points` of them, each `long` and `wide`. */
  const flower = (
    x: number,
    y: number,
    points: number,
    long: number,
    wide: number,
    shade: number,
  ): void => {
    const round = next() * Math.PI * 2;
    for (let k = 0; k < points; k++) {
      const a = round + (k / points) * Math.PI * 2;
      art.leaf(
        x + Math.cos(a) * long * 0.5,
        y + Math.sin(a) * long * 0.5,
        long,
        wide,
        a,
        grey(shade),
        grey(shade * 0.86),
      );
    }
  };
  const order = (i: number, count: number): number =>
    ((i * 5) % count) / (count - 1) - 0.5 + (next() - 0.5) * 0.1;
  if (kind === NANOHANA) {
    // Rapeseed: tall stems, each topped with a loose spike of small
    // four-petalled flowers, the buds at its tip still shut.
    const count = 5;
    for (let i = 0; i < count; i++) {
      const spread = order(i, count);
      const [hx, hy] = stalk(spread, 150, 150 + next() * 50, 3, 44);
      const lean = spread * 0.5;
      for (let f = 0; f < 11; f++) {
        const up = f / 10;
        const out = (1 - up) * 17 * (f % 2 === 0 ? -1 : 1) * (0.5 + next());
        flower(
          hx + out + lean * up * 40,
          hy - 6 + up * 46,
          4,
          11 - up * 5,
          6.5 - up * 2.5,
          0.72 + next() * 0.28,
        );
      }
    }
  } else if (kind === RENGE) {
    // Milk vetch: short stems over small paired leaflets, each with a round
    // head of upright petals like a little crown.
    const count = 7;
    for (let i = 0; i < count; i++) {
      const spread = order(i, count);
      const [hx, hy] = stalk(spread, 185, 150 + next() * 70, 5, 20);
      const petals = 9;
      for (let k = 0; k < petals; k++) {
        const a = Math.PI * (0.08 + (k / (petals - 1)) * 0.84);
        art.leaf(
          hx + Math.cos(a) * 14,
          hy + Math.sin(a) * 14,
          28,
          11,
          a,
          grey(0.7 + next() * 0.3),
          grey(0.62),
        );
      }
    }
  } else {
    // Bellflower: slender stems, each with one or two five-pointed stars,
    // and a round bud waiting below.
    const count = 5;
    for (let i = 0; i < count; i++) {
      const spread = order(i, count);
      const [hx, hy] = stalk(spread, 180, 130 + next() * 85, 4, 36);
      flower(hx, hy, 5, 30, 17, 0.78 + next() * 0.22);
      art.disc(hx, hy, 4, 4, grey(0.5));
      if (next() < 0.6) {
        const side = spread < 0 ? 1 : -1;
        art.disc(hx + side * 20, hy - 30, 8, 10, grey(0.6));
      }
    }
  }
  return art.texture({cutout: 0.5});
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
