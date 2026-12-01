/**
 * A fitted jetty (../jetty.ts) as pieces of art to draw: a run of short
 * stretches of deck that comes down to the water, and pairs of piles under
 * it from the bed.
 */
import * as THREE from 'three';
import {DECK_PIECE} from '../../../tools/art/designs/buildings/fishery.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import type {Footprint} from '../../sim/footprint.ts';
import {heightAt} from '../heights.ts';
import {
  deckHeight,
  onJetty,
  yardEnd,
  type Jetty,
  type JettyMap,
} from '../jetty.ts';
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
const OVER_DECK = 0.08;

export function jettyPieces(
  kit: BuildingKit,
  map: JettyMap,
  f: Footprint,
  jetty: Jetty,
  floor: number,
): JettyPiece[] {
  const pieces: JettyPiece[] = [];
  const small = 1 / METRES_PER_TILE;
  const yaw = new THREE.Quaternion().setFromAxisAngle(
    THREE.Object3D.DEFAULT_UP,
    jetty.turn,
  );
  const height = (along: number): number =>
    deckHeight(map, f, jetty, floor, along);
  const count = Math.ceil(jetty.length / (DECK_PIECE * small));
  const run = jetty.length / count;
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) * run;
    const from = height(i * run);
    const to = height((i + 1) * run);
    const at = onJetty(jetty, along);
    const pitch = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      Math.atan2(from - to, run),
    );
    pieces.push({
      model: kit.jettyDeck(),
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(at.x, (from + to) / 2, at.z),
        yaw.clone().multiply(pitch),
        // Stretched to the slope's length.
        new THREE.Vector3(
          small,
          small,
          Math.hypot(run, from - to) / DECK_PIECE,
        ),
      ),
      along,
    });
  }
  // From the tip back to where the yard ends.
  for (
    let along = jetty.length - 0.04;
    along > yardEnd();
    along -= PILES_APART
  ) {
    const at = onJetty(jetty, along);
    const foot = heightAt(map, at.x, at.z) - IN_BED;
    const head = height(along) + OVER_DECK;
    pieces.push({
      model: kit.jettyPiles(),
      matrix: new THREE.Matrix4().compose(
        new THREE.Vector3(at.x, foot, at.z),
        yaw,
        // The pair is a metre high as made.
        new THREE.Vector3(small, head - foot, small),
      ),
      along,
    });
  }
  return pieces;
}
