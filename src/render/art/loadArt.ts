import type * as THREE from 'three';
/**
 * Loads the art from the dev server's private folders. Only gameArt.ts
 * imports this, dynamically.
 */
import {loadArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import type {BuildingSnap, MapSnapshot} from '../../protocol/messages.ts';
import {fogged, type Fog} from '../fog.ts';
import {artDepthMaterial, artMaterial} from './artMaterial.ts';
import {ArtAtlas} from './atlas.ts';
import {BuildingKit} from './buildingKit.ts';
import {BuildingLayer} from './buildingLayer.ts';
import {GoodsKit} from './goodsKit.ts';
import {LandscapeKit} from './landscapeKit.ts';
import {LandscapeLayer} from './landscapeLayer.ts';
import {PeopleLayer} from './peopleLayer.ts';
import {makeUnitKit} from './unitKit.ts';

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
  /** False with `?landscape=0` in the address, which keeps the ground's
   * stand-ins beside the rest of the art, for comparing the two. */
  landscape: boolean;
  /** And its ground's: resources, small growth, water and smoke. */
  landscapeLayer(
    fog: Fog,
    map: MapSnapshot,
    buildings: ReadonlyMap<number, BuildingSnap>,
    tick: number,
  ): LandscapeLayer;
  /** How long loading took, in milliseconds, for the console and tests. */
  loadMs: number;
}

export async function loadArt(
  report: (done: number) => void = () => {},
): Promise<GameArt> {
  const start = performance.now();
  const library = await loadArtLibrary('/art/');
  report(1);
  const atlas = new ArtAtlas();
  const buildings = await BuildingKit.make(library, atlas);
  report(2);
  const builtMs = performance.now() - start;
  const units = await makeUnitKit(library, atlas);
  report(3);
  const goods = await GoodsKit.make(library, atlas);
  report(4);
  const landscape = await LandscapeKit.make(library, atlas);
  report(5);
  const loadMs = performance.now() - start;
  console.info(
    `Art ready in ${loadMs.toFixed(0)} ms: buildings ${builtMs.toFixed(0)} ms, ` +
      `people ${(loadMs - builtMs).toFixed(0)} ms, ${atlas.layers} textures.`,
  );
  return {
    goods: fog => ({
      kit: goods,
      material: fogged(artMaterial(atlas), fog),
      depth: artDepthMaterial(atlas),
    }),
    buildingLayer: fog => new BuildingLayer(buildings, atlas, fog),
    peopleLayer: fog => new PeopleLayer(units, atlas, fog),
    landscape: new URLSearchParams(location.search).get('landscape') !== '0',
    landscapeLayer: (fog, map, standing, tick) =>
      new LandscapeLayer(landscape, atlas, fog, map, standing, tick),
    loadMs,
  };
}
