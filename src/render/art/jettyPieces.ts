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
import {PIER_PIECE} from '../../../tools/art/designs/buildings/harbour.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {heightAt} from '../heights.ts';
import {onJetty, type Jetty, type JettyMap, type Stage} from '../jetty.ts';
import {PIER_WIDTH, type Pier} from '../pier.ts';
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

/** The room between a pier's pairs of mooring piles. */
const POSTS_APART = 0.45;

/** A harbour's jetty: a level run of deck with its arm across the end, and
 * mooring piles down both sides from where the ground falls away. */
export function pierPieces(
  kit: BuildingKit,
  map: JettyMap,
  pier: Pier,
): JettyPiece[] {
  const {deck, post, shaft} = kit.pier();
  const pieces: JettyPiece[] = [];
  const small = 1 / METRES_PER_TILE;
  const side = PIER_WIDTH / 2 + 0.02;
  const lay = (line: Jetty, from: number, after: number): void => {
    const yaw = new THREE.Quaternion().setFromAxisAngle(
      THREE.Object3D.DEFAULT_UP,
      line.turn,
    );
    const reach = line.length - from;
    const count = Math.ceil(reach / (PIER_PIECE * small));
    const run = reach / count;
    for (let i = 0; i < count; i++) {
      const along = from + (i + 0.5) * run;
      const at = onJetty(line, along);
      pieces.push({
        model: deck,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(at.x, line.level, at.z),
          yaw,
          new THREE.Vector3(small, small, run / PIER_PIECE),
        ),
        along: after + along,
      });
    }
    for (
      let along = line.length - 0.05;
      along > from + 0.1;
      along -= POSTS_APART
    ) {
      for (const across of [-side, side]) {
        const at = onJetty(line, along, across);
        const foot = heightAt(map, at.x, at.z) - IN_BED;
        // Where the bank still stands as high as the planks, no pile.
        const under = line.level - 0.3 * small - foot;
        if (under <= 0.05) continue;
        pieces.push(
          {
            model: post,
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(at.x, line.level, at.z),
              yaw,
              new THREE.Vector3(small, small, small),
            ),
            along: after + along,
          },
          {
            model: shaft,
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(at.x, foot, at.z),
              yaw,
              new THREE.Vector3(small, under, small),
            ),
            along: after + along,
          },
        );
      }
    }
  };
  lay(pier.line, 0, 0);
  // The arm starts at the side of the planks it leaves.
  if (pier.arm) lay(pier.arm, PIER_WIDTH, pier.line.length - PIER_WIDTH);
  return pieces;
}
