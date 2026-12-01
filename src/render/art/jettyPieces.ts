/**
 * A fishery's stage and jetty (../jetty.ts) as pieces of art to draw: the
 * piles the stage stands on, a level run of short stretches of deck, and
 * piles under it from the bed.
 */
import * as THREE from 'three';
import {
  DECK_PIECE,
  JETTY_PILES,
  STAGE_PILES,
} from '../../../tools/art/designs/buildings/fishery.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {heightAt} from '../heights.ts';
import {onJetty, type Jetty, type JettyMap, type Stage} from '../jetty.ts';
import type {ArtModel, BuildingKit} from './buildingKit.ts';

export interface JettyPiece {
  model: ArtModel;
  matrix: THREE.Matrix4;
  /** How far along the jetty it stands: a jetty is built from the land. */
  along: number;
}

/** The room between pairs of piles, and how far they stand into the bed and
 * over the planks, in tiles. */
const PILES_APART = 0.3;
const IN_BED = 0.05;
const OVER_DECK = 0.07;
/** The stage's piles and the landward part of a jetty's are there from the
 * start of the building. */
const FROM_START = -1;

export function jettyPieces(
  kit: BuildingKit,
  map: JettyMap,
  stage: Stage,
  jetty: Jetty | null,
): JettyPiece[] {
  const pieces: JettyPiece[] = [];
  const small = 1 / METRES_PER_TILE;
  const yaw = new THREE.Quaternion().setFromAxisAngle(
    THREE.Object3D.DEFAULT_UP,
    stage.turn,
  );
  const pile = (at: {x: number; z: number}, along: number): void => {
    const foot = heightAt(map, at.x, at.z) - IN_BED;
    pieces.push({
      model: kit.jettyPile(),
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(at.x, foot, at.z),
        yaw,
        // A metre high as made.
        new THREE.Vector3(small, stage.level + OVER_DECK - foot, small),
      ),
      along,
    });
  };
  for (const [x, z] of STAGE_PILES) {
    pile(onJetty(stage, z * small, x * small), FROM_START);
  }
  if (!jetty) return pieces;
  const count = Math.ceil(jetty.length / (DECK_PIECE * small));
  const run = jetty.length / count;
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) * run;
    const at = onJetty(jetty, along);
    pieces.push({
      model: kit.jettyDeck(),
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(at.x, stage.level, at.z),
        yaw,
        new THREE.Vector3(small, small, run / DECK_PIECE),
      ),
      along,
    });
  }
  // From the tip back to the stage.
  for (let along = jetty.length - 0.04; along > 0.1; along -= PILES_APART) {
    for (const across of JETTY_PILES) {
      pile(onJetty(jetty, along, across * small), along);
    }
  }
  return pieces;
}
