/**
 * What a building's reach is on the ground, and which buildings it helps:
 * drawn while one is selected, hovered or being placed. Whom it helps is
 * asked of the sim's own rules (sim/auras.ts, sim/policies.ts).
 */
import type {BuildingSnap} from '../protocol/messages';
import type {ReachArea, ViewReach} from '../render/viewApi';
import {auraOn, inReach, type AuraSource} from '../sim/auras';
import {buildingDef} from '../sim/defs/buildings';
import {SIEGE_RADIUS} from '../sim/defs/combat';
import {footprintOf} from '../sim/footprint';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId, EntityId, Owner, PolicyId} from '../sim/ids/types';
import * as Upgrade from '../sim/ids/upgradeIdEnum.ts';
import {townSaleBonus} from '../sim/policies';
import {areaSpan, workCentre} from '../sim/workArea';

/** The building whose reach is asked after. */
export interface ReachSubject {
  /** -1 for one being placed. */
  id: EntityId;
  type: BuildingTypeId;
  owner: Owner;
  x: number;
  y: number;
  upgrades?: BuildingSnap['upgrades'];
  /** Where a movable work area is centred (sim/workArea.ts). */
  workX?: number;
  workY?: number;
}

/** The little rounding of a square ring's corners: too little to cut a tile
 * the sim counts out of the outline. */
const SQUARE_CORNER = 0.5;

/** Whether a building is at work, as the sim judges a shrine, a temple or a
 * castle town. */
export function isAtWork(b: BuildingSnap): boolean {
  return b.state === BuildingState.built && !b.paused && b.staffed;
}

/**
 * The ground a building reaches over, or null. A work area that can be moved
 * is a circle round its middle (sim/workArea.ts). Any other radius is a square
 * ring of tiles round the footprint: a building is in reach when any tile of
 * it lies inside (sim/auras.ts, footprintGap). Stone walls are measured
 * straight from the walls, so their corners are round.
 */
export function reachArea(b: ReachSubject): ReachArea | null {
  const def = buildingDef(b.type);
  if (def.movableArea) {
    const c = workCentre({...b, workX: b.workX ?? -1, workY: b.workY ?? -1});
    const span = areaSpan(def.radius);
    return {
      x0: c.x + 0.5 - span,
      y0: c.y + 0.5 - span,
      x1: c.x + 0.5 + span,
      y1: c.y + 0.5 + span,
      // Rounded all the way: a circle.
      corner: span,
    };
  }
  const f = footprintOf(b);
  const walls = b.upgrades?.includes(Upgrade.stoneWalls) === true;
  const radius = walls ? SIEGE_RADIUS : buildingDef(b.type).radius;
  if (radius === 0) return null;
  return {
    x0: f.x - radius,
    y0: f.y - radius,
    x1: f.x + f.side + radius,
    y1: f.y + f.side + radius,
    corner: walls ? radius : SQUARE_CORNER,
  };
}

/** The finished buildings of its owner that a building helps. */
function helpedBy(
  subject: ReachSubject,
  all: readonly BuildingSnap[],
  economyPolicy: PolicyId | 0,
): BuildingSnap[] {
  const placing = subject.id === -1;
  const others = all.filter(b => b.id !== subject.id);
  const mine = others.filter(
    b => b.owner === subject.owner && b.state === BuildingState.built,
  );
  if (buildingDef(subject.type).speedAura > 0) {
    const sources: AuraSource[] = others.filter(isAtWork);
    return mine.filter(b => {
      const its = auraOn(b, [subject], economyPolicy).bonus;
      if (its === 0) return false;
      const else_ = auraOn(b, sources, economyPolicy).bonus;
      // They do not add up. A new one helps only where it raises the bonus;
      // one that stands, unless a stronger one covers the building.
      return placing ? its > else_ : its >= else_;
    });
  }
  if (subject.type === B.scribeHouse) {
    return mine.filter(
      b =>
        b.type === B.ricePaddy &&
        inReach(subject, b) &&
        !(placing && b.surveyed),
    );
  }
  if (subject.type === B.castleTown) {
    const towns = others.filter(isAtWork);
    return mine.filter(
      b =>
        b.type === B.market &&
        townSaleBonus(b, [subject]) > 0 &&
        !(placing && townSaleBonus(b, towns) > 0),
    );
  }
  return [];
}

export function reachOf(
  subject: ReachSubject,
  buildings: Iterable<BuildingSnap>,
  economyPolicy: PolicyId | 0,
): ViewReach | null {
  const area = reachArea(subject);
  if (!area) return null;
  const helped = helpedBy(subject, [...buildings], economyPolicy);
  return {area, helped: helped.map(b => b.id)};
}
