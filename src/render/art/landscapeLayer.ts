/**
 * The landscape drawn with its art: resources, felled trees' stumps, the
 * small growth between, fish, moving water and smoke. What goes where is
 * landscapePlan.ts's; all of it is instanced by chunks (chunked.ts).
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import type {BuildingSnap, MapSnapshot} from '../../protocol/messages.ts';
import {inBounds, tileIdx} from '../../shared/grid.ts';
import {forEachKeptTile} from '../../sim/footprint.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import type {Bridge} from '../bridge.ts';
import {fogged, type Fog} from '../fog.ts';
import {heightAt, WATER_SURFACE} from '../heights.ts';
import {yearLook} from '../seasonLook.ts';
import {swaying, type Sway} from '../wind.ts';
import {artDepthMaterial, artMaterial, softened} from './artMaterial.ts';
import type {ArtAtlas} from './atlas.ts';
import {Butterflies} from './butterflies.ts';
import {Chunked, type Design} from './chunked.ts';
import {FallLayer} from './fallLayer.ts';
import {ForgeFire} from './forgeFire.ts';
import type {LandscapeKit} from './landscapeKit.ts';
import {
  FOUND_STAGE,
  isGrass,
  isOpen,
  nodesAt,
  scatterAt,
  schoolAt,
  stageSince,
  stumpAt,
  type Placed,
} from './landscapePlan.ts';
import {leafMaterial} from './paintedTrees.ts';
import {
  applyYear,
  disposeYear,
  makeSeasonUniforms,
  packSeed,
  seasonalLeaves,
  seasonalPlants,
  seasonalShadow,
  snowyRoofs,
  type PlantMode,
} from './seasonShader.ts';
import {FISH, RIPPLE, Shoal} from './shoal.ts';
import {Smoke} from './smoke.ts';
import {Water} from './water.ts';

/** How long a felled tree's stump is shown. The sim keeps no stumps: the
 * tile is free, and the stump only says what was just done there. */
const STUMP_MS = 150_000;
/** The most of a bed of sand that snow ever covers (seasonShader.ts). */
const BED_SNOW = 0.55;
/** How trees and ferns bend in the wind (wind.ts): a tall crown's top
 * leans about a twentieth of a tile in a gust, a fern's tips a little. */
const TREE_SWAY = {bend: 0.012, top: 3, key: 'tree'};
const FERN_SWAY = {bend: 0.25, top: 0.4, key: 'fern'};
/** And the pack's grass and reeds: a clump's tips lean as the meadow's own
 * do (grassField.ts), a reed's head a little further. */
const PLANT_SWAY: Partial<Record<PlantMode, Sway>> = {
  grass: {bend: 0.3, top: 0.5, key: 'tuft'},
  reed: {bend: 0.16, top: 1, key: 'reed'},
};

/** How the pack's small growth takes the year, by design. */
function plantMode(key: string): PlantMode | null {
  if (isGrass(key)) return 'grass';
  if (key === 'reed' || key === 'reedWide') return 'reed';
  if (key.startsWith('flowers')) return 'flower';
  if (key.startsWith('litter')) return 'litter';
  return null;
}

interface Sapling {
  /** The tick it was seen planted, or null for one found already there. */
  planted: number | null;
  stage: number;
}

export class LandscapeLayer {
  readonly group = new THREE.Group();
  readonly smoke: Smoke;
  readonly fire: ForgeFire;
  readonly water: Water;
  readonly butterflies: Butterflies;
  readonly falling: FallLayer;
  /** What the year's materials read; set by `setTime`. */
  readonly season = makeSeasonUniforms();
  #map: MapSnapshot;
  #fog: Fog;
  #kit: LandscapeKit;
  #chunked: Chunked;
  #shoal: Shoal;
  /** The bridges over the fords, drawn with the chunk they stand in. */
  #bridges: readonly Bridge[] = [];
  /** Never drawn: it holds the water's material, which the ground's sheet
   * takes, so that compiling `group` compiles that too. */
  #probe: THREE.Mesh;
  #materials: THREE.Material[];
  #kept = new Set<number>();
  /** The map as the chunks were last filled from it. */
  #nodes: Uint8Array;
  #heights: Float32Array;
  #saplings = new Map<number, Sapling>();
  /** When each stump appeared, by tile. */
  #stumps = new Map<number, number>();
  /** By chunk: the tiles with a sulfur vent. */
  #vents: number[][];
  /** Chunks to fill again before they are drawn. */
  #stale = new Set<number>();
  #tick = 0;
  /** Whether anything is shedding at this moment of the year. */
  #sheds = true;
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #tilt = new THREE.Quaternion();
  #scale = new THREE.Vector3();
  #normal = new THREE.Vector3();
  #tint = new THREE.Color();

  constructor(
    kit: LandscapeKit,
    atlas: ArtAtlas,
    fog: Fog,
    map: MapSnapshot,
    buildings: ReadonlyMap<number, BuildingSnap>,
    tick: number,
  ) {
    this.#kit = kit;
    this.#map = map;
    this.#fog = fog;
    this.#tick = tick;
    // Rocks and the land's props wear a cap of snow in winter.
    const capped = <M extends THREE.Material>(m: M): M => {
      snowyRoofs(m, false);
      return m;
    };
    const solid = fogged(capped(artMaterial(atlas, {alphaTest: 0})), fog);
    const cutOut = fogged(capped(artMaterial(atlas)), fog);
    // For a bed laid onto the ground, whatever the slope (artMaterial.ts).
    // Snow lies on it only in patches, so that it can still be found.
    const bed = artMaterial(atlas, {alphaTest: 0}, false, true);
    snowyRoofs(bed, false, BED_SNOW);
    const draped = softened(fogged(bed, fog));
    const depth = artDepthMaterial(atlas);
    const painted = leafMaterial(kit.woods.sheet);
    seasonalLeaves(painted, this.season);
    const leaves = fogged(swaying(painted, TREE_SWAY), fog);
    const fernMaterial = new THREE.MeshLambertMaterial({
      map: kit.woods.frond,
      alphaTest: 0.5,
    });
    seasonalLeaves(fernMaterial, this.season, false);
    const frond = fogged(swaying(fernMaterial, FERN_SWAY), fog);
    // The small growth that follows the year takes a material of its own
    // for each way it does (seasonShader.ts), cut out or solid as its design.
    const plants = new Map<string, THREE.Material>();
    const plantMaterial = (mode: PlantMode, cut: boolean): THREE.Material => {
      const id = `${mode}:${cut}`;
      let material = plants.get(id);
      if (!material) {
        const base = artMaterial(atlas, cut ? {} : {alphaTest: 0}, cut);
        seasonalPlants(base, this.season, mode);
        const sway = PLANT_SWAY[mode];
        material = fogged(sway ? swaying(base, sway) : base, fog);
        plants.set(id, material);
      }
      return material;
    };
    applyYear(this.season, yearLook(tick));
    // Trees' shadows thin with their leaves; below the trunk's height they
    // keep it.
    const shadowDepth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
    });
    seasonalShadow(shadowDepth, this.season, METRES_PER_TILE * 0.4);
    swaying(shadowDepth, TREE_SWAY);
    this.#materials = [
      solid,
      cutOut,
      draped,
      depth,
      leaves,
      frond,
      shadowDepth,
    ];
    this.#shoal = new Shoal(fog);
    const designs = new Map<string, Design>(this.#shoal.designs);
    for (const key of kit.keys()) {
      const {
        geometry,
        shadow,
        cut,
        paint,
        caster,
        draped: laid,
      } = kit.model(key);
      const atlased = paint === 'atlas';
      const mode = atlased ? plantMode(key) : null;
      designs.set(key, {
        geometry,
        material: mode
          ? plantMaterial(mode, cut)
          : atlased
            ? laid
              ? draped
              : cut
                ? cutOut
                : solid
            : paint === 'leaves'
              ? leaves
              : frond,
        depth: atlased && cut && !mode ? depth : undefined,
        shadow,
        caster,
        // What carries seeds in its colour, not a tint.
        tinted: !atlased || mode === 'flower' || mode === 'litter',
        casterDepth: caster && paint === 'leaves' ? shadowDepth : undefined,
      });
    }
    this.#materials.push(...plants.values());
    this.#chunked = new Chunked(map.size, designs);
    this.#vents = Array.from({length: this.#chunked.across ** 2}, () => []);
    this.smoke = new Smoke(fog);
    this.fire = new ForgeFire(fog);
    this.water = new Water(map, fog);
    this.butterflies = new Butterflies(map, fog);
    this.falling = new FallLayer(map, fog, this.season);
    const sheet = new THREE.PlaneGeometry();
    sheet.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(new Float32Array(12), 3),
    );
    this.#probe = new THREE.Mesh(sheet, this.water.material);
    this.#probe.receiveShadow = true;
    this.#probe.visible = false;
    this.group.add(
      this.#chunked.group,
      this.smoke.group,
      this.fire.mesh,
      this.butterflies.mesh,
      this.falling.points,
      this.#probe,
    );
    this.#nodes = map.node.slice();
    this.#heights = map.height.slice();
    this.#kept = keptTiles(map.size, buildings);
    for (let i = 0; i < map.node.length; i++) {
      if (map.node[i] === Node.sapling) this.#sow(i, null);
    }
    for (let i = 0; i < this.#vents.length; i++) this.#stale.add(i);
    this.setTime(tick);
  }

  /**
   * After a change to the world: these tiles (all of them when null). `nowMs`
   * is null when no sim made the change (the editor): then nothing was
   * felled or planted, it is only there or gone.
   */
  refresh(
    tiles: readonly number[] | null,
    buildings: ReadonlyMap<number, BuildingSnap>,
    nowMs: number | null,
  ): void {
    const map = this.#map;
    const kept = keptTiles(map.size, buildings);
    for (const i of kept) if (!this.#kept.has(i)) this.#touch(i);
    for (const i of this.#kept) if (!kept.has(i)) this.#touch(i);
    this.#kept = kept;
    const count = tiles?.length ?? map.node.length;
    let moved = false;
    for (let n = 0; n < count; n++) {
      const i = tiles ? tiles[n]! : n;
      if (map.height[i] !== this.#heights[i]) {
        this.#heights[i] = map.height[i]!;
        moved = true;
      }
      const node = map.node[i]!;
      const was = this.#nodes[i]!;
      this.#nodes[i] = node;
      // A whole new map says nothing of what was felled.
      if (tiles && nowMs !== null && was === Node.tree && node === Node.none) {
        this.#stumps.set(i, nowMs);
      }
      if (node !== Node.sapling) this.#saplings.delete(i);
      else if (!tiles || nowMs === null) this.#sow(i, null);
      else if (was !== Node.sapling) this.#sow(i, this.#tick);
      if (node !== Node.none || !tiles) this.#stumps.delete(i);
      this.#touch(i);
    }
    this.falling.touch();
    if (moved) this.water.sound();
  }

  /** The bridges over the rivers' fords (bridge.ts), now. */
  setBridges(bridges: readonly Bridge[]): void {
    for (const list of [this.#bridges, bridges]) {
      for (const b of list) this.#stale.add(this.#chunkAt(b.x, b.z));
    }
    this.#bridges = bridges;
  }

  #chunkAt(x: number, z: number): number {
    const {size} = this.#map;
    const tx = Math.min(size - 1, Math.max(0, Math.floor(x)));
    const tz = Math.min(size - 1, Math.max(0, Math.floor(z)));
    return this.#chunked.chunkOf(tileIdx(tx, tz, size));
  }

  /** The sim's clock, by which saplings grow. */
  setTime(tick: number): void {
    this.#tick = tick;
    const look = yearLook(tick);
    applyYear(this.season, look);
    this.#sheds = look.sheds;
    this.butterflies.setShare(look.butterflies);
    for (const [i, sapling] of this.#saplings) {
      if (sapling.planted === null) continue;
      const stage = stageSince(sapling.planted, tick);
      if (stage === sapling.stage) continue;
      sapling.stage = stage;
      this.#stale.add(this.#chunked.chunkOf(i));
    }
  }

  /** Before the buildings draw their smoke and fire. */
  begin(nowMs: number, frustum: THREE.Frustum): void {
    this.smoke.begin(nowMs, frustum);
    this.fire.begin(nowMs, frustum);
  }

  frame(nowMs: number, frustum: THREE.Frustum, x = 0, z = 0): void {
    for (const [i, since] of this.#stumps) {
      if (nowMs - since < STUMP_MS) continue;
      this.#stumps.delete(i);
      this.#stale.add(this.#chunked.chunkOf(i));
    }
    for (const chunk of this.#stale) this.#fill(chunk);
    this.#stale.clear();
    this.#chunked.show(frustum);
    this.water.frame(nowMs);
    this.#shoal.frame(nowMs);
    this.butterflies.frame(nowMs);
    this.falling.frame(nowMs, x, z, this.#sheds);
    this.#fume();
    this.smoke.end();
    this.fire.end();
  }

  /** The kit's geometry is shared with every view: only this view's copy of
   * it on the graphics chip goes. */
  dispose(): void {
    this.#chunked.dispose();
    this.#shoal.dispose();
    this.smoke.dispose();
    this.fire.dispose();
    this.water.dispose();
    this.butterflies.dispose();
    this.falling.dispose();
    this.#probe.geometry.dispose();
    for (const material of this.#materials) material.dispose();
    disposeYear(this.season);
  }

  #sow(i: number, planted: number | null): void {
    this.#saplings.set(i, {
      planted,
      stage: planted === null ? FOUND_STAGE : 0,
    });
  }

  /** A tile's chunk is stale, and those of the tiles round it: what lies on
   * a tile can depend on others up to two away (treeRoom). */
  #touch(idx: number): void {
    const {size} = this.#map;
    const x = idx % size;
    const y = (idx / size) | 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (!inBounds(x + dx, y + dy, size)) continue;
        this.#stale.add(this.#chunked.chunkOf(tileIdx(x + dx, y + dy, size)));
      }
    }
  }

  #fill(chunk: number): void {
    const map = this.#map;
    const vents = this.#vents[chunk]!;
    vents.length = 0;
    this.#chunked.clear(chunk);
    for (const i of this.#chunked.tiles(chunk)) {
      const node = map.node[i]!;
      if (node === Node.fish) {
        this.#addFish(chunk, i);
        continue;
      }
      if (node !== Node.none) {
        for (const placed of nodesAt(map, i, this.#saplings.get(i)?.stage)) {
          this.#add(chunk, placed);
        }
        if (node === Node.sulfurVent) vents.push(i);
        continue;
      }
      if (this.#stumps.has(i) && isOpen(map, i, this.#kept)) {
        this.#add(chunk, stumpAt(map.size, i));
        continue;
      }
      for (const placed of scatterAt(map, i, this.#kept)) {
        this.#add(chunk, placed);
      }
    }
    for (const b of this.#bridges) {
      if (this.#chunkAt(b.x, b.z) === chunk) this.#addBridge(chunk, b);
    }
    this.#chunked.close(chunk);
  }

  /** A bridge: the pack's piece, as long as the banks need, turned along the
   * river's crossing, with its ends on the ground. */
  #addBridge(chunk: number, b: Bridge): void {
    const small = 1 / METRES_PER_TILE;
    this.#at.set(b.x, b.level, b.z);
    this.#turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.turn);
    this.#scale.set(small * b.stretch, small, small);
    this.#tint.set(0xffffff);
    this.#chunked.add(
      chunk,
      b.key,
      this.#matrix.compose(this.#at, this.#turn, this.#scale),
      this.#tint,
    );
  }

  #addFish(chunk: number, i: number): void {
    const {x, z} = schoolAt(this.#map, i);
    this.#turn.identity();
    this.#scale.setScalar(1 / METRES_PER_TILE);
    this.#at.set(x, WATER_SURFACE - 0.01, z);
    this.#matrix.compose(this.#at, this.#turn, this.#scale);
    this.#chunked.add(chunk, FISH, this.#matrix);
    this.#chunked.add(chunk, RIPPLE, this.#matrix);
  }

  #add(chunk: number, placed: Placed): void {
    const map = this.#map;
    const {key, x, z} = placed;
    const {flat} = this.#kit.model(key);
    // Lily pads float; all else stands on the ground.
    const floats = key === 'lilypads';
    const y = floats ? WATER_SURFACE + 0.012 : heightAt(map, x, z);
    this.#at.set(x, y, z);
    this.#turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, placed.turn);
    if (flat && !floats) {
      const reach = 0.3;
      this.#normal
        .set(
          heightAt(map, x - reach, z) - heightAt(map, x + reach, z),
          reach * 2,
          heightAt(map, x, z - reach) - heightAt(map, x, z + reach),
        )
        .normalize();
      this.#tilt.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.#normal);
      this.#turn.premultiply(this.#tilt);
    }
    const tall = placed.scale / METRES_PER_TILE;
    const wide = tall * (placed.wide ?? 1);
    this.#scale.set(wide, tall, wide);
    if (placed.season) {
      const {kind, turn, shade} = placed.season;
      packSeed(kind, turn, shade, this.#tint);
    } else {
      this.#tint.set(0xffffff);
    }
    this.#chunked.add(
      chunk,
      key,
      this.#matrix.compose(this.#at, this.#turn, this.#scale),
      this.#tint,
    );
  }

  /** Smoke over the vents of the chunks in view. */
  #fume(): void {
    const {size} = this.#map;
    for (const chunk of this.#chunked.shown) {
      for (const i of this.#vents[chunk]!) {
        const x = i % size;
        const z = (i / size) | 0;
        if (!this.#fog.hasSeen(x, z)) continue;
        const y = heightAt(this.#map, x + 0.5, z + 0.5);
        this.smoke.fume(x + 0.52, y + 0.1, z + 0.51, i);
      }
    }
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
