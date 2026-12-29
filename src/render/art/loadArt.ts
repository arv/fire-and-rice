import type * as THREE from 'three';
/**
 * Loads the art: from the dev server's private folders, or the finished files
 * in a production build. Only gameArt.ts imports this, dynamically.
 */
import {loadArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import type {BuildingSnap, MapSnapshot} from '../../protocol/messages.ts';
import type {UnitRow} from '../../protocol/sabLayout.ts';
import {fogged, type Fog} from '../fog.ts';
import {startMark} from '../startMark.ts';
import type {ViewWorld} from '../viewApi.ts';
import {artDepthMaterial, artMaterial} from './artMaterial.ts';
import {castOf, type Cast, type LaterArt} from './artSplit.ts';
import {ArtAtlas, type AtlasLayers} from './atlas.ts';
import {BuildingKit, type BuildingSnapshot} from './buildingKit.ts';
import {BuildingLayer} from './buildingLayer.ts';
import {GoodsKit} from './goodsKit.ts';
import {LandscapeKit} from './landscapeKit.ts';
import {LandscapeLayer} from './landscapeLayer.ts';
import {decodePack, encodePack} from './pack.ts';
import {PeopleLayer} from './peopleLayer.ts';
import {fetchShippedArt, SHIPPED_ART} from './shippedArt.ts';
import {makeUnitKit, type PersonModel, type UnitKit} from './unitKit.ts';
import {WildlifeLayer} from './wildlifeLayer.ts';

/** What goodsLayer.ts draws one view's goods with. */
export interface GoodsArt {
  kit: GoodsKit;
  material: THREE.Material;
  /** For the shadows, with the leaves' holes in them. */
  depth: THREE.Material;
}

export interface GameArt {
  goods(fog: Fog): GoodsArt;
  /** Layers that draw one view's buildings, and its people. */
  buildingLayer(fog: Fog): BuildingLayer;
  peopleLayer(fog: Fog): PeopleLayer;
  /** The deer and foxes that wander the ground, as scenery. */
  wildlifeLayer(fog: Fog): WildlifeLayer;
  /** And its ground's: resources, small growth, water and smoke. */
  landscapeLayer(
    fog: Fog,
    map: MapSnapshot,
    buildings: ReadonlyMap<number, BuildingSnap>,
    tick: number,
  ): LandscapeLayer;
  /** How long loading took, in milliseconds, for the console and tests. */
  loadMs: number;
  /** Resolves when every texture has pixels. From a pack they arrive
   * apart from the rest, so a layer made before then may be set up and have
   * its shaders compiled, but not be drawn. A build's may be small ones
   * first. */
  ready: Promise<void>;
  /** Resolves when every design is here. A build's come in two parts
   * (artSplit.ts), and until then only what the village behind the menu
   * shows may be drawn: `covers` says whether a world is that. */
  complete: Promise<void>;
  covers(world: Pick<ViewWorld, 'buildings'>, units: UnitRow[]): boolean;
  /** The textures that came with the second part, for a warm-up to hand the
   * chip before a match asks. */
  laterTextures(): THREE.Texture[];
  /** Gives `renderer` the textures whole, once they are here, if it has
   * smaller ones, and then their relief; resolves when it draws with them
   * (ArtAtlas.sharpen, `raise`). */
  sharpen(renderer: THREE.WebGLRenderer): Promise<void>;
}

/** What the pack holds: everything loadArt makes the layers from. */
interface Kits {
  atlas: AtlasLayers;
  /** The atlas's, which comes with the second part of a build's
   * (artSplit.ts). */
  relief?: Uint8Array;
  buildings: BuildingSnapshot;
  units: UnitKit;
  goods: ReturnType<GoodsKit['snapshot']>;
  landscape: ReturnType<LandscapeKit['snapshot']>;
}

/** `?pack=0` in the address assembles the art from the pieces and keeps no
 * pack, for comparing the two and for timing the long way. */
function packOff(): boolean {
  return new URLSearchParams(location.search).get('pack') === '0';
}

interface Stored {
  bytes: ArrayBuffer | null;
  pixels: Promise<Uint8Array>;
  /** The pixels at a quarter of the size, which a build has too. */
  small?: Promise<Uint8Array>;
  /** The second part of a build's pack. */
  rest?: Promise<ArrayBuffer>;
  /** The key to send a pack under, where the dev server wants one. */
  key: string | null;
}

/** The pack the dev server holds for the current sources, or null and the key
 * to send one under. The atlas's pixels are asked for in the same breath, and
 * come as a promise of their own. */
async function fetchPack(): Promise<Stored> {
  const pixels = fetch('/artpack/current.atlas').then(async response => {
    if (!response.ok) throw new Error(`no atlas: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  });
  // A pack that is not there leaves this unread.
  pixels.catch(() => undefined);
  try {
    const response = await fetch('/artpack/current');
    const key = response.headers.get('X-Art-Key');
    if (!response.ok) return {bytes: null, pixels, key};
    return {bytes: await response.arrayBuffer(), pixels, key};
  } catch {
    return {bytes: null, pixels, key: null};
  }
}

/** The art a build carries, which the page asked for as it started. */
async function shippedPack(): Promise<Stored> {
  const art = fetchShippedArt();
  const bytes = (buffer: ArrayBuffer): Uint8Array => new Uint8Array(buffer);
  const pixels = art.whole.then(bytes);
  const small = art.small.then(bytes);
  for (const file of [pixels, small]) file.catch(() => undefined);
  art.rest.catch(() => undefined);
  return {bytes: await art.pack, pixels, small, rest: art.rest, key: null};
}

/** Sends what was assembled, once the match is up, so that the next start
 * reads it. A failure only means the next start assembles again. */
function savePack(key: string, kits: Kits, pixels: Uint8Array): void {
  setTimeout(() => {
    void (async () => {
      const t0 = performance.now();
      const bytes = encodePack(kits);
      // The pixels first: a pack that is there must come with its atlas.
      await fetch(`/artpack/current.atlas?key=${key}`, {
        method: 'PUT',
        body: pixels as BodyInit,
      });
      const response = await fetch(`/artpack/current?key=${key}`, {
        method: 'PUT',
        body: bytes as BodyInit,
      });
      console.info(
        `Art pack ${response.ok ? 'saved' : `refused (${response.status})`}: ` +
          `${(bytes.byteLength / 1048576).toFixed(0)} MB in ` +
          `${(performance.now() - t0).toFixed(0)} ms.`,
      );
    })().catch((error: unknown) => console.warn('Art pack not saved:', error));
  }, 4000);
}

/**
 * Makes the art a production build carries, and gives it to the dev server:
 * tools/art/shipArt.mjs calls this in a browser. It is the pack with every look
 * a paddy can take, as a build has no pieces to make one from later.
 */
export async function makeShippedArt(): Promise<number> {
  const library = await loadArtLibrary('/art/');
  const atlas = new ArtAtlas();
  const buildings = await BuildingKit.make(library, atlas);
  await buildings.makeEveryPaddy();
  const units = await makeUnitKit(library, atlas);
  const goods = await GoodsKit.make(library, atlas);
  const landscape = await LandscapeKit.make(library, atlas);
  const {layers, relief, data} = atlas.snapshot();
  const bytes = encodePack({
    atlas: layers,
    relief,
    buildings: buildings.snapshot(),
    units,
    goods: goods.snapshot(),
    landscape: landscape.snapshot(),
  } satisfies Kits);
  const key = (await fetch('/artpack/ship')).headers.get('X-Art-Key');
  for (const [name, body] of [
    ['ship.atlas', data],
    ['ship', bytes],
  ] as const) {
    const response = await fetch(`/artpack/${name}?key=${key}`, {
      method: 'PUT',
      body: body as BodyInit,
    });
    if (!response.ok) throw new Error(`${name} refused: ${response.status}`);
  }
  return data.byteLength + bytes.byteLength;
}

export async function loadArt(
  report: (done: number) => void = () => {},
): Promise<GameArt> {
  const start = performance.now();
  startMark('art-start');
  // The pieces and the pack are asked for at once. A pack makes the pieces
  // unnecessary, so what they cost is a manifest.
  // A build has no pieces, only the finished art.
  const pieces = SHIPPED_ART ? null : loadArtLibrary('/art/');
  pieces?.catch(() => undefined);
  const stored: Stored = SHIPPED_ART
    ? await shippedPack()
    : packOff()
      ? {bytes: null, pixels: Promise.resolve(new Uint8Array()), key: null}
      : await fetchPack();
  let kits: Kits | null = null;
  if (stored.bytes) {
    startMark('art-pack-fetched');
    try {
      kits = decodePack(stored.bytes) as Kits;
      startMark('art-pack-decoded');
    } catch (error) {
      console.warn('The art pack is unreadable; assembling the art:', error);
    }
  }
  let atlas: ArtAtlas;
  let buildings: BuildingKit;
  let units: UnitKit;
  let goods: GoodsKit;
  let landscape: LandscapeKit;
  if (kits) {
    atlas = ArtAtlas.restore(kits.atlas, stored.pixels, stored.small);
    if (kits.relief) atlas.giveRelief(kits.relief);
    buildings = BuildingKit.restore(kits.buildings, pieces, atlas);
    units = kits.units;
    goods = GoodsKit.restore(kits.goods);
    landscape = LandscapeKit.restore(kits.landscape);
    for (let step = 1; step <= 5; step++) report(step);
    startMark('art-restored');
  } else {
    if (!pieces) throw new Error('the art this build carries did not load');
    const library = await pieces;
    report(1);
    startMark('art-library');
    atlas = new ArtAtlas();
    buildings = await BuildingKit.make(library, atlas);
    report(2);
    startMark('art-buildings');
    units = await makeUnitKit(library, atlas);
    report(3);
    startMark('art-people');
    goods = await GoodsKit.make(library, atlas);
    report(4);
    startMark('art-goods');
    landscape = await LandscapeKit.make(library, atlas);
    report(5);
    startMark('art-landscape');
    if (stored.key) {
      const {layers, relief, data} = atlas.snapshot();
      savePack(
        stored.key,
        {
          atlas: layers,
          relief,
          buildings: buildings.snapshot(),
          units,
          goods: goods.snapshot(),
          landscape: landscape.snapshot(),
        },
        data,
      );
    }
  }
  const later: THREE.Texture[] = [];
  /** A build's, once its second part is here. */
  let relief: Uint8Array | null = null;
  const complete = (stored.rest ?? Promise.resolve(null)).then(bytes => {
    if (!bytes) return;
    const rest = decodePack(bytes) as LaterArt;
    relief = rest.relief;
    buildings.add(rest.buildings);
    const people = units.people as Map<string, PersonModel>;
    for (const [key, model] of rest.people) {
      people.set(key, model);
      later.push(model.bake.texture);
    }
    startMark('art-complete');
  });
  complete.catch(() => undefined);
  const covers = (world: Pick<ViewWorld, 'buildings'>, rows: UnitRow[]) => {
    const cast: Cast = castOf(world.buildings.values(), rows);
    return (
      [...cast.buildings].every(name => buildings.has(name)) &&
      [...cast.people].every(name => units.people.has(name))
    );
  };
  const loadMs = performance.now() - start;
  console.info(
    `Art ready in ${loadMs.toFixed(0)} ms (${kits ? 'from the pack' : 'assembled'}), ` +
      `${atlas.layers} textures.`,
  );
  void atlas.ready.then(() => startMark('art-pixels'));
  void atlas.whole.then(
    () => startMark('art-whole'),
    () => undefined,
  );
  return {
    goods: fog => ({
      kit: goods,
      material: fogged(artMaterial(atlas), fog),
      depth: artDepthMaterial(atlas),
    }),
    buildingLayer: fog => new BuildingLayer(buildings, atlas, fog),
    peopleLayer: fog => new PeopleLayer(units, atlas, fog),
    wildlifeLayer: fog => new WildlifeLayer(units.wildlife, atlas, fog),
    landscapeLayer: (fog, map, standing, tick) =>
      new LandscapeLayer(landscape, atlas, fog, map, standing, tick),
    loadMs,
    ready: atlas.ready,
    complete,
    covers,
    laterTextures: () => later,
    sharpen: async renderer => {
      await atlas.sharpen(renderer);
      startMark('art-sharp');
      await complete;
      if (relief) await atlas.raise(renderer, relief);
    },
  };
}
