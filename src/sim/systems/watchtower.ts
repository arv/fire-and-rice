import {buildingDef} from '../defs/buildings.ts';
/**
 * A watchtower's bows (Erik, 2026-12-10). Bows are kept in every watchtower.
 * When an enemy soldier comes within TOWER_ALARM_RADIUS of its middle, the
 * nearest workers inside that circle drop their work and run to it, as many
 * as it has places left (soldiers inside take places too). Everybody else
 * keeps working. Everybody inside but a musketeer, who has his own gun,
 * shoots at the nearest enemy soldier within TOWER_BOW_RANGE. When no enemy
 * is left in the circle, the workers come out and go back to work.
 *
 * A tower that falls kills nobody inside it: its workers come out and run to
 * their headquarters, and its soldiers come out to fight (garrisons.ts).
 *
 * Who is at the bows is bowmen.ts, so that garrisons and staffing can ask.
 */
import {
  TOWER_ALARM_RADIUS,
  TOWER_ARROW_DAMAGE,
  TOWER_ARROW_TICKS,
  TOWER_BOW_RANGE,
  WALL_REACH,
} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import type {EntityId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {
  findBuilding,
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {bowmenSlice, fleeingSlice, isAtTheBows} from './bowmen.ts';
import {distance, wallDistance} from './combatRules.ts';
import {hurtUnit} from './damage.ts';
import {garrisonOf} from './garrisons.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, stopWalking, walkRoute} from './movement.ts';
import {mayStrike} from './peace.ts';
import {leaveTrade} from './staffing.ts';
import {getSlice} from './system.ts';

function isTower(b: Building): boolean {
  return b.type === BuildingTypeId.watchtower && b.state === State.built;
}

/** The nearest enemy soldier within `radius` of a point, lower id first on
 * a tie. */
function nearestFoe(
  world: World,
  tower: Building,
  at: {x: number; y: number},
  radius: number,
): Unit | undefined {
  let best: Unit | undefined;
  let bestDist = radius;
  for (const e of world.units.values()) {
    if (isDead(e) || e.inside) continue;
    if (!unitDef(e.kind).soldier || !mayStrike(world, tower.owner, e)) {
      continue;
    }
    const d = distance(e, at.x, at.y);
    if (d < bestDist || (d === bestDist && best && e.id < best.id)) {
      best = e;
      bestDist = d;
    }
  }
  return best;
}

/** A worker who can drop what it is doing and run: at a post, empty-handed,
 * and not already away. Builders keep building. */
function canRun(world: World, u: Unit): boolean {
  return (
    u.kind === UnitTypeId.worker &&
    u.profession !== Profession.builder &&
    !isDead(u) &&
    !u.inside &&
    !isLaden(u) &&
    !isAtTheBows(world, u.id)
  );
}

/** Down from the bows, where it went in. */
function comeOut(u: Unit): void {
  u.inside = false;
  u.action = Action.idle;
}

/** Off the bows, out of the tower or from the way to it. One whose workplace
 * burned while it was there gives up the trade now (staffing.ts waits). */
function standDown(world: World, u: Unit): void {
  getSlice(world, bowmenSlice).delete(u.id);
  if (u.inside) comeOut(u);
  else stopWalking(u);
  if (!findBuilding(world, u.homeId)) leaveTrade(world, u);
}

/** Off to the headquarters, out of a tower that fell. */
function runHome(world: World, u: Unit): void {
  for (const hq of world.buildings.values()) {
    if (hq.dead || hq.owner !== u.owner) continue;
    if (hq.type !== BuildingTypeId.headquarters) continue;
    if (walkRoute(world, u, doorIdx(world, hq))) {
      getSlice(world, fleeingSlice).set(u.id, hq.id);
    }
    return;
  }
}

/** Those whose tower is gone or no longer one come out; those who were
 * running home and got there, or cannot, go back to work. */
function settle(world: World): void {
  const bowmen = getSlice(world, bowmenSlice);
  for (const [id, towerId] of bowmen) {
    const u = world.units.get(id);
    if (!u || isDead(u) || u.kind !== UnitTypeId.worker) {
      bowmen.delete(id);
      if (u && !isDead(u)) u.inside = false;
      continue;
    }
    const b = findBuilding(world, towerId);
    if (b && isTower(b)) continue;
    const wasInside = u.inside;
    standDown(world, u);
    if (wasInside && !b) runHome(world, u);
  }
  const fleeing = getSlice(world, fleeingSlice);
  for (const [id, hqId] of fleeing) {
    const u = world.units.get(id);
    if (!u || isDead(u) || !findBuilding(world, hqId) || !isWalking(u)) {
      fleeing.delete(id);
    }
  }
}

/** One tower: sound the alarm or the all-clear, and walk its workers in. */
function watch(world: World, tower: Building, mine: Unit[]): void {
  const at = footprintCentre(footprintOf(tower));
  const bowmen = getSlice(world, bowmenSlice);
  if (!nearestFoe(world, tower, at, TOWER_ALARM_RADIUS)) {
    for (const u of mine) standDown(world, u);
    return;
  }
  const door = doorIdx(world, tower);
  for (const u of mine) {
    if (u.inside) continue;
    if (wallDistance(u, footprintOf(tower)) <= WALL_REACH) {
      stopWalking(u);
      u.inside = true;
    } else if (!isWalking(u) && !walkRoute(world, u, door)) {
      standDown(world, u);
    }
  }
  let room =
    buildingDef(tower.type).garrison -
    garrisonOf(world, tower).length -
    mine.filter(u => bowmen.has(u.id)).length;
  while (room > 0) {
    let best: Unit | undefined;
    let bestDist = TOWER_ALARM_RADIUS;
    for (const u of world.units.values()) {
      if (u.owner !== tower.owner || !canRun(world, u)) continue;
      const d = distance(u, at.x, at.y);
      if (d < bestDist || (d === bestDist && best && u.id < best.id)) {
        best = u;
        bestDist = d;
      }
    }
    if (!best) return;
    stopWalking(best);
    // Somebody with no way there stays at work, and nobody else is sent in
    // its stead this tick.
    if (!walkRoute(world, best, door)) return;
    bowmen.set(best.id, tower.id);
    room--;
  }
}

/** Ticks since this archer's last arrow: each looses on a beat of its own,
 * at 0. The view reads it too, to draw the bow at the moment the sim
 * shoots. */
export function arrowBeat(tick: number, id: EntityId): number {
  return (tick + id) % TOWER_ARROW_TICKS;
}

/** Everybody inside a tower but a musketeer looses an arrow every
 * TOWER_ARROW_TICKS, each on a beat of its own, at the nearest enemy in
 * range. Between beats each keeps its eyes on whom it would shoot, so that
 * the view draws the arrow at the one it strikes; with nobody to shoot it
 * stands at ease. */
function shoot(world: World, tower: Building, archers: readonly Unit[]): void {
  const at = footprintCentre(footprintOf(tower));
  let foe = nearestFoe(world, tower, at, TOWER_BOW_RANGE);
  for (const u of archers) {
    if (u.kind === UnitTypeId.musketeer || isDead(u)) continue;
    // One arrow may have killed it already.
    if (foe && isDead(foe)) foe = nearestFoe(world, tower, at, TOWER_BOW_RANGE);
    if (!foe) {
      u.action = Action.idle;
      continue;
    }
    u.action = Action.fight;
    u.lookX = foe.x;
    u.lookY = foe.y;
    if (arrowBeat(world.tick, u.id) === 0) {
      hurtUnit(world, foe, TOWER_ARROW_DAMAGE, tower.owner);
    }
  }
}

export function tickWatchtowers(world: World): void {
  settle(world);
  const byTower = new Map<EntityId, Unit[]>();
  for (const [id, towerId] of getSlice(world, bowmenSlice)) {
    const list = byTower.get(towerId) ?? [];
    list.push(world.units.get(id)!);
    byTower.set(towerId, list);
  }
  for (const tower of world.buildings.values()) {
    if (tower.dead || !isTower(tower)) continue;
    const mine = byTower.get(tower.id) ?? [];
    watch(world, tower, mine);
    const inside = mine.filter(u => u.inside);
    shoot(world, tower, [...garrisonOf(world, tower), ...inside]);
  }
}

/** The watchtower whose deck a unit stands on: a worker at its bows, or a
 * soldier in its garrison. */
export function deckOf(world: World, u: Unit): Building | undefined {
  if (!u.inside || isDead(u)) return undefined;
  const id = getSlice(world, bowmenSlice).get(u.id) ?? u.homeId;
  const b = findBuilding(world, id);
  return b && isTower(b) ? b : undefined;
}

/** A body leaves the world: it is at no tower and running nowhere. */
export function forgetBowman(world: World, unit: Unit): void {
  getSlice(world, bowmenSlice).delete(unit.id);
  getSlice(world, fleeingSlice).delete(unit.id);
}
