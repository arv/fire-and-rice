/**
 * Shrines and temples (hand-off sections 6 and 8): buildings within reach
 * work faster. The bonuses do not stack; the higher one applies. The sim
 * works by this and the building panel reports it.
 */
import {buildingDef} from './defs/buildings.ts';
import {FREE_MARKET_AURA_FACTOR} from './defs/policies.ts';
import {footprintOf, type Footprint} from './footprint.ts';
import * as B from './ids/buildingTypeIdEnum.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import type {BuildingTypeId, Owner, PolicyId as Policy} from './ids/types.ts';

/** A shrine or temple that is at work: built, not paused, its priest or
 * monks there. The caller says which those are. */
export interface AuraSource {
  type: BuildingTypeId;
  owner: Owner;
  x: number;
  y: number;
}

/** Tiles between two footprints, counted as a square ring: 1 when they
 * touch, 0 when they overlap. */
export function footprintGap(a: Footprint, b: Footprint): number {
  const gapX = Math.max(a.x - (b.x + b.side - 1), b.x - (a.x + a.side - 1));
  const gapY = Math.max(a.y - (b.y + b.side - 1), b.y - (a.y + a.side - 1));
  return Math.max(0, gapX, gapY);
}

/**
 * A reach of `radius` round a footprint is a circle about its middle, holding
 * about as many tiles as the square ring of that radius would (for one tile,
 * exactly as many: sim/workArea.ts). This is the largest squared distance a
 * tile in it may lie from the middle, in half tiles, so that it is whole.
 */
function reachLimit(side: number, radius: number): number {
  const across = side + 2 * radius;
  return Math.floor((across * across * 5) / 4);
}

/** How far from a footprint's middle its reach of `radius` goes, in tiles:
 * the ring drawn round it. */
export function reachSpan(side: number, radius: number): number {
  return Math.sqrt(reachLimit(side, radius) + 0.5) / 2;
}

/** Half tiles along one axis from a footprint's middle to the nearest tile's
 * middle among `side` tiles from `from`. */
function halvesTo(middle: number, from: number, side: number): number {
  const first = 2 * from + 1;
  const last = first + 2 * (side - 1);
  if (middle < first) return first - middle;
  if (middle > last) return middle - last;
  // A tile's middle is an odd number of halves: on it, or one half off.
  return middle % 2 === 0 ? 1 : 0;
}

/** Whether any tile of `b` lies in the reach of `radius` round `a`. */
export function footprintInReach(
  a: Footprint,
  b: Footprint,
  radius: number,
): boolean {
  const dx = halvesTo(2 * a.x + a.side, b.x, b.side);
  const dy = halvesTo(2 * a.y + a.side, b.y, b.side);
  return dx * dx + dy * dy <= reachLimit(a.side, radius);
}

/** Whether `b` stands within a building's working radius. */
export function inReach(
  source: {type: BuildingTypeId; x: number; y: number},
  b: {type: BuildingTypeId; x: number; y: number},
): boolean {
  const {radius} = buildingDef(source.type);
  return footprintInReach(footprintOf(source), footprintOf(b), radius);
}

/**
 * Whether a building does work a shrine or temple speeds up: one that runs a
 * cycle of its own. A paddy and a tea plantation work to the year, and a
 * castle town's coin comes at a set rate.
 */
export function hasPacedWork(type: BuildingTypeId): boolean {
  return (
    buildingDef(type).recipes.length > 0 ||
    type === B.forester ||
    type === B.scribeHouse ||
    type === B.market ||
    type === B.harbour
  );
}

export interface AuraBonus {
  /** 0.1 = works 10% faster. */
  bonus: number;
  /** The kind of building giving it, or 0 for none. */
  from: BuildingTypeId | 0;
}

/** The best bonus a seat's own shrines and temples give a building. */
export function auraOn(
  b: {type: BuildingTypeId; owner: Owner; x: number; y: number},
  sources: Iterable<AuraSource>,
  economyPolicy: Policy | 0 = 0,
): AuraBonus {
  let best: AuraBonus = {bonus: 0, from: 0};
  if (!hasPacedWork(b.type)) return best;
  for (const source of sources) {
    if (source.owner !== b.owner) continue;
    const {speedAura} = buildingDef(source.type);
    if (speedAura <= best.bonus || !inReach(source, b)) continue;
    best = {bonus: speedAura, from: source.type};
  }
  // Under free markets the temples resent their owner.
  if (economyPolicy === PolicyId.freeMarkets) {
    best.bonus *= FREE_MARKET_AURA_FACTOR;
  }
  return best;
}
