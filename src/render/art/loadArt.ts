/**
 * Loads the art from the dev server's private folders. Only gameArt.ts
 * imports this, dynamically.
 */
import {loadArtLibrary} from '../../../tools/art/lib/artLibrary.ts';
import type {Fog} from '../fog.ts';
import {ArtAtlas} from './atlas.ts';
import {BuildingKit} from './buildingKit.ts';
import {BuildingLayer} from './buildingLayer.ts';
import {PeopleLayer, type CarryLook} from './peopleLayer.ts';
import {makeUnitKit} from './unitKit.ts';

export interface GameArt {
  /** Layers that draw one view's buildings, and its people. */
  buildingLayer(fog: Fog): BuildingLayer;
  peopleLayer(fog: Fog): PeopleLayer;
  /** How long loading took, in milliseconds, for the console and tests. */
  loadMs: number;
}

/** `?carry=back` or `arms` in the address shows the other ways a carrier
 * could bear goods. */
function carryLook(): CarryLook {
  const asked = new URLSearchParams(location.search).get('carry');
  return asked === 'back' || asked === 'arms' ? asked : 'yoke';
}

export async function loadArt(): Promise<GameArt> {
  const start = performance.now();
  const library = await loadArtLibrary('/art/');
  const atlas = new ArtAtlas();
  const buildings = await BuildingKit.make(library, atlas);
  const builtMs = performance.now() - start;
  const units = await makeUnitKit(library, atlas);
  const loadMs = performance.now() - start;
  console.info(
    `Art ready in ${loadMs.toFixed(0)} ms: buildings ${builtMs.toFixed(0)} ms, ` +
      `people ${(loadMs - builtMs).toFixed(0)} ms, ${atlas.layers} textures.`,
  );
  return {
    buildingLayer: fog => new BuildingLayer(buildings, atlas, fog),
    peopleLayer: fog => new PeopleLayer(units, atlas, fog, carryLook()),
    loadMs,
  };
}
