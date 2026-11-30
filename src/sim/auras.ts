/**
 * Shrines and temples (hand-off sections 6 and 8): buildings within reach
 * work faster. The bonuses do not stack; the higher one applies. The sim
 * works by this and the building panel reports it.
 */
import {buildingDef} from './defs/buildings.ts';
import {FREE_MARKET_AURA_FACTOR} from './defs/policies.ts';
import {footprintOf, type Footprint} from './footprint.ts';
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

/** Whether `b` stands within a building's working radius. */
export function inReach(
  source: {type: BuildingTypeId; x: number; y: number},
  b: {type: BuildingTypeId; x: number; y: number},
): boolean {
  const {radius} = buildingDef(source.type);
  return footprintGap(footprintOf(source), footprintOf(b)) <= radius;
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
