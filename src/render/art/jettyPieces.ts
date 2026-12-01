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
const POSTS_APART = 0.5;

/** A number from 0 to 1 that is always the same for the same `n`. */
function chance(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * A harbour's jetty: a level run of deck with its arm across the end, and
 * mooring piles down both sides from where the ground falls away. Nothing in
 * it is quite regular: the boards are of several kinds laid in no order, and
 * the piles differ in height, lean a little and are not evenly spaced.
 */
export function pierPieces(
  kit: BuildingKit,
  map: JettyMap,
  pier: Pier,
): JettyPiece[] {
  const {decks, post, shaft} = kit.pier();
  const pieces: JettyPiece[] = [];
  const small = 1 / METRES_PER_TILE;
  const side = PIER_WIDTH / 2 + 0.01;
  // The same jetty is always laid the same way.
  let n = Math.round(pier.line.x * 31 + pier.line.z * 17);
  const lean = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const lay = (line: Jetty, after: number): void => {
    const yaw = new THREE.Quaternion().setFromAxisAngle(
      THREE.Object3D.DEFAULT_UP,
      line.turn,
    );
    const count = Math.ceil(line.length / (PIER_PIECE * small));
    const run = line.length / count;
    for (let i = 0; i < count; i++) {
      const along = (i + 0.5) * run;
      const at = onJetty(line, along);
      pieces.push({
        model: decks[Math.floor(chance(n++) * decks.length)]!,
        matrix: new THREE.Matrix4().compose(
          new THREE.Vector3(at.x, line.level, at.z),
          yaw,
          new THREE.Vector3(small, small, run / PIER_PIECE),
        ),
        along: after + along,
      });
    }
    for (let along = line.length - 0.06; along > 0.1; along -= POSTS_APART) {
      for (const across of [-side, side]) {
        const seed = n++;
        // One in five is missing, and none stands quite where it should.
        if (chance(seed) < 0.2 && along < line.length - 0.1) continue;
        const at = onJetty(
          line,
          along + (chance(seed + 0.3) - 0.5) * 0.12,
          across,
        );
        const foot = heightAt(map, at.x, at.z) - IN_BED;
        // Where the bank still stands as high as the planks, no pile.
        const under = line.level - 0.3 * small - foot;
        if (under <= 0.05) continue;
        const turn = chance(seed + 0.5) * Math.PI * 2;
        lean.setFromAxisAngle(
          axis.set(Math.cos(turn), 0, Math.sin(turn)),
          (chance(seed + 0.7) - 0.3) * 0.12,
        );
        pieces.push(
          {
            model: post,
            matrix: new THREE.Matrix4().compose(
              new THREE.Vector3(at.x, line.level, at.z),
              lean.clone().multiply(yaw),
              new THREE.Vector3(
                small,
                small * (0.7 + chance(seed + 0.9) * 0.7),
                small,
              ),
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
  lay(pier.line, 0);
  // The arm starts at the side of the planks it leaves.
  if (pier.arm) lay(pier.arm, pier.line.length);
  return pieces;
}
