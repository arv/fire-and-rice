/**
 * How each building stands in the view: which way its model is turned, and a
 * fishery's jetty. The placement ghost, the site and the finished building
 * all come here (stanceOf), so that they cannot differ. Fisheries are worked
 * out together so that no two jetties meet: an older one's is laid first and
 * a newer one keeps clear of it. Once laid, a jetty is never laid again, so
 * that no hut swings while its player watches.
 */
import type {BuildingSnap} from '../protocol/messages.ts';
import {footprintOf, type Facing} from '../sim/footprint.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  EntityId,
} from '../sim/ids/types.ts';
import type {MapView} from '../sim/map.ts';
import {seaSide} from '../sim/sea.ts';
import {fitJetty, stageAt, waterSide, type Jetty, type Stage} from './jetty.ts';
import {fitPier, type Pier} from './pier.ts';
import {angleTurn} from './piles.ts';

/** The turn that takes a model's door, to the south, to each facing. */
export function facingTurn(facing: number): number {
  return [0, -Math.PI / 2, Math.PI, Math.PI / 2][facing]!;
}

/** How a building stands in the view. */
export interface Stance {
  /** The turn its model is given. */
  turn: number;
  /** A fishery's stage: where its model stands, and how high. Others stand
   * in the middle of their footprints, on their floors. */
  stage: Stage | null;
  /** A fishery's, where one reaches water. */
  jetty: Jetty | null;
  /** A harbour's, where one reaches the sea. */
  pier: Pier | null;
}

/**
 * The turn a building's model is given: the way its door looks, but for those that go
 * to the water instead. A harbour's water, modelled to the south, goes to the
 * side the sea is on, and a pier runs out from it (pier.ts). A fishery turns until a jetty from its door runs out
 * over real water (jetty.ts), clear of the jetties in `taken`.
 */
export function stanceOf(
  map: MapView,
  b: {
    type: BuildingType;
    x: number;
    y: number;
    facing: Facing;
    angle: number;
  },
  taken: readonly Jetty[] = [],
): Stance {
  const f = footprintOf(b);
  if (b.type === BuildingTypeId.fishery) {
    const jetty = fitJetty(map, f, taken);
    if (jetty) {
      const {turn, level, stage} = jetty;
      return {turn, stage: {turn, level, ...stage}, jetty, pier: null};
    }
    const turn = facingTurn(waterSide(map, f, b.facing) ?? b.facing);
    return {turn, stage: stageAt(map, f, turn), jetty: null, pier: null};
  }
  if (b.type === BuildingTypeId.harbour) {
    const sea = seaSide(map, f);
    const pier = sea === null ? null : fitPier(map, f, sea);
    return {turn: facingTurn(sea ?? b.facing), stage: null, jetty: null, pier};
  }
  return {turn: angleTurn(b.angle), stage: null, jetty: null, pier: null};
}

export class JettyFits {
  #fits = new Map<EntityId, {x: number; y: number; stance: Stance}>();
  #laid: readonly Jetty[] = [];

  stances(
    map: MapView,
    buildings: ReadonlyMap<EntityId, BuildingSnap>,
  ): Map<EntityId, Stance> {
    const fisheries = [...buildings.values()]
      .filter(b => b.type === BuildingTypeId.fishery)
      .sort((a, b) => a.id - b.id);
    const kept = new Map<EntityId, {x: number; y: number; stance: Stance}>();
    // Those already laid first: a newcomer gives way to them.
    for (const {id, x, y} of fisheries) {
      const fit = this.#fits.get(id);
      if (fit?.x === x && fit.y === y) kept.set(id, fit);
    }
    const laid = [...kept.values()].flatMap(f => f.stance.jetty ?? []);
    for (const b of fisheries) {
      if (kept.has(b.id)) continue;
      const stance = stanceOf(map, b, laid);
      kept.set(b.id, {x: b.x, y: b.y, stance});
      if (stance.jetty) laid.push(stance.jetty);
    }
    this.#fits = kept;
    this.#laid = laid;
    return new Map([...kept].map(([id, f]) => [id, f.stance]));
  }

  /** Every jetty laid, as last worked out. */
  jetties(): readonly Jetty[] {
    return this.#laid;
  }
}
