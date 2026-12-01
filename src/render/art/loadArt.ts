import type * as THREE from 'three';
/**
 * Loads the art from the dev server's private folders. Only gameArt.ts
 * imports this, dynamically.
 */
import {loadArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import {fogged, type Fog} from '../fog.ts';
import {artDepthMaterial, artMaterial} from './artMaterial.ts';
import {ArtAtlas} from './atlas.ts';
import {BuildingKit} from './buildingKit.ts';
import {BuildingLayer} from './buildingLayer.ts';
import {GoodsKit} from './goodsKit.ts';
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
  /** How long loading took, in milliseconds, for the console and tests. */
  loadMs: number;
}

export async function loadArt(): Promise<GameArt> {
  const start = performance.now();
  const library = await loadArtLibrary('/art/');
  const atlas = new ArtAtlas();
  const buildings = await BuildingKit.make(library, atlas);
  const builtMs = performance.now() - start;
  const units = await makeUnitKit(library, atlas);
  const goods = await GoodsKit.make(library, atlas);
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
    loadMs,
  };
}
