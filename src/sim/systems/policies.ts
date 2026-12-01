/**
 * The two permanent choices (hand-off section 8): taking them, the rice
 * stipends, and the warrior-farmers' autumn at home. What the choices do to
 * prices is market.ts's, to shrines and temples auras.ts's, to paddies
 * productionPaddy.ts's, and the samurai cap is soldiers.ts's. The numbers are
 * in defs/policies.ts.
 *
 * Stipends come out of the stores' shelves, as recruiting rice does: nobody
 * carries them to the soldier. What cannot be paid stays owed, and is paid
 * as soon as there is rice (stipendOwed is the seam for whatever else going
 * unpaid should do).
 */
import type {CommandOf} from '../commands.ts';
import {buildingDef} from '../defs/buildings.ts';
import {addGoods} from '../defs/goods.ts';
import {FARMER_AUTUMN_LEAVE, STIPEND_SHARES} from '../defs/policies.ts';
import {seasonAt, SEASON_TICKS} from '../defs/seasons.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {stipendRate} from '../policies.ts';
import {dict, int} from '../schema.ts';
import {
  findBuilding,
  isDead,
  walkableTilesNear,
  type PlayerState,
  type Unit,
  type World,
} from '../world.ts';
import {enterGarrison, garrisonOf, isMilitary} from './garrisons.ts';
import {awayInAutumnSlice} from './harvestLeave.ts';
import {bookings, unreserved, type Bookings} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {storesOf} from './logisticsPlaces.ts';
import {trimSamuraiOrders} from './soldiers.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** By seat: stipends earned and not yet paid, in shares of a rice. */
export const stipendSlice = defineSlice(
  'policies.stipends',
  dict(int(0)),
  () => new Map<Owner, number>(),
);

/** The whole rice a seat's soldiers are owed and have not had. */
export function stipendOwed(world: World, owner: Owner): number {
  return Math.floor(
    (getSlice(world, stipendSlice).get(owner) ?? 0) / STIPEND_SHARES,
  );
}

function applyChoosePolicy(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.choosePolicy>,
): void {
  const player = world.players[playerId];
  // Both open at tier II, and stay open once it has been reached.
  if (!player?.alive || player.tier < Tier.domain) return;
  const {policy} = cmd;
  if (policy === PolicyId.guilds || policy === PolicyId.freeMarkets) {
    if (player.economyPolicy === 0) player.economyPolicy = policy;
    return;
  }
  if (player.warriorPolicy !== 0) return;
  player.warriorPolicy = policy;
  if (policy === PolicyId.warriorFarmers) trimSamuraiOrders(world, playerId);
}

/** One rice off the shelf that has most that nobody has booked (the lowest
 * id on a tie). False if there is none. */
function drawRice(world: World, owner: Owner, booked: Bookings): boolean {
  let best;
  let most = 0;
  for (const store of storesOf(world, owner)) {
    const n = unreserved(booked, store, Good.rice);
    if (n > most) {
      best = store;
      most = n;
    }
  }
  if (!best) return false;
  addGoods(best.stock, Good.rice, -1);
  consume(world, Good.rice, 1);
  return true;
}

function payStipends(world: World): void {
  const owed = getSlice(world, stipendSlice);
  for (const unit of world.units.values()) {
    if (isDead(unit)) continue;
    const player = world.players[unit.owner];
    if (!player?.alive) continue;
    const rate = stipendRate(unit.kind, player.warriorPolicy);
    if (rate > 0) owed.set(unit.owner, (owed.get(unit.owner) ?? 0) + rate);
  }
  let booked: Bookings | undefined;
  for (const [owner, shares] of owed) {
    if (shares < STIPEND_SHARES || !world.players[owner]?.alive) continue;
    booked ??= bookings(world);
    let left = shares;
    while (left >= STIPEND_SHARES && drawRice(world, owner, booked)) {
      left -= STIPEND_SHARES;
    }
    owed.set(owner, left);
  }
}

/**
 * Autumn: half the ashigaru in each of a warrior-farmer's buildings, rounded
 * down, go home to the harvest. They are off the map, in no garrison, and
 * nobody's to order until winter; their places are held for them
 * (garrisons.ts).
 */
function leaveForHarvest(world: World, player: PlayerState): void {
  const away = getSlice(world, awayInAutumnSlice);
  for (const b of world.buildings.values()) {
    if (b.owner !== player.id || !isMilitary(b)) continue;
    const ashigaru = garrisonOf(world, b).filter(
      u => u.kind === UnitTypeId.ashigaru,
    );
    const going = Math.floor(ashigaru.length * FARMER_AUTUMN_LEAVE);
    if (going === 0) continue;
    // The healthiest go: the wounded stay where they heal.
    ashigaru.sort((a, z) => z.hp / z.maxHp - a.hp / a.maxHp || a.id - z.id);
    for (const unit of ashigaru.slice(0, going)) {
      unit.homeId = -1;
      away.set(unit.id, b.id);
    }
  }
}

/** Winter: they come back into the building they left. If it is gone, or its
 * places were filled over their heads, they turn up by its door (or where
 * they last stood) and look for another. */
function comeBack(world: World): void {
  const away = getSlice(world, awayInAutumnSlice);
  const homes = [...away];
  away.clear();
  for (const [unitId, buildingId] of homes) {
    const unit = world.units.get(unitId);
    if (!unit || isDead(unit)) continue;
    const b = findBuilding(world, buildingId);
    if (
      b &&
      isMilitary(b) &&
      b.owner === unit.owner &&
      garrisonOf(world, b).length < buildingDef(b.type).garrison
    ) {
      enterGarrison(world, unit, b);
    } else {
      standOutside(world, unit);
    }
  }
}

function standOutside(world: World, unit: Unit): void {
  const {size} = world.map;
  const x = Math.floor(unit.x);
  const y = Math.floor(unit.y);
  const spot = walkableTilesNear(world.map, x, y, 1)[0];
  unit.inside = false;
  unit.homeId = -1;
  if (spot === undefined) return;
  unit.x = (spot % size) + 0.5;
  unit.y = ((spot / size) | 0) + 0.5;
}

function turnSeason(world: World): void {
  if (world.tick % SEASON_TICKS !== 0) return;
  const season = seasonAt(world.tick);
  if (season === Season.winter) comeBack(world);
  if (season !== Season.autumn) return;
  for (const player of world.players) {
    if (player.alive && player.warriorPolicy === PolicyId.warriorFarmers) {
      leaveForHarvest(world, player);
    }
  }
}

export function policiesSystem(): System {
  return {
    name: 'policies',
    slices: [stipendSlice, awayInAutumnSlice],
    commands: {[K.choosePolicy]: applyChoosePolicy},
    tick(world) {
      turnSeason(world);
      payStipends(world);
    },
    unitRemoved(world, unit) {
      getSlice(world, awayInAutumnSlice).delete(unit.id);
    },
  };
}
