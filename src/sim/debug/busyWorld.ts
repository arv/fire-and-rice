/**
 * The busy world the economy tests share: a strait with two harbours, a
 * headquarters, workplaces, markets and a fort, and the random orders
 * (economyFuzz.test.ts) that keep goods, people and boats in motion. Test
 * scaffolding only; nothing in the sim imports it.
 */
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import type {SimCommand} from '../commands.ts';
import {totalGoods} from '../defs/goods.ts';
import {BUYABLE_GOODS} from '../defs/market.ts';
import {UPGRADE_DEFS} from '../defs/upgrades.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {playMin} from '../map.ts';
import {isUpgrading} from '../systems/constructionCrew.ts';
import {boatOf} from '../systems/shipping.ts';
import {cargoSlice} from '../systems/shippingState.ts';
import {getSlice} from '../systems/system.ts';
import {bareWorld} from '../testUtils.ts';
import {
  isDead,
  killUnit,
  placeBuilding,
  tileChanged,
  type Building,
  type World,
} from '../world.ts';
import {buildCommand, plantGrove, spawnSettlers} from './scenario.ts';

export const SITES: BuildingTypeId[] = [
  B.woodcutter,
  B.charcoalKiln,
  B.market,
  B.market,
  B.fort,
  B.watchtower,
  B.ricePaddy,
  B.harbour,
  B.shrine,
  B.forester,
  B.scribeHouse,
];

export const SOLD = [GoodId.log, GoodId.stone, GoodId.rice, GoodId.charcoal];

export interface Strait {
  world: World;
  p0: number;
}

/** Sea in the north, a river southward from it, a headquarters east of the
 * river, a harbour each side, built workplaces and a fort to upgrade. */
export function strait(seed: number): Strait {
  const world = bareWorld(2, 96, seed);
  const p0 = playMin(world.map);
  const {size} = world.map;
  const flood = (x: number, y: number, sea: boolean): void => {
    const idx = tileIdx(x, y, size);
    world.map.terrain[idx] = Terrain.water;
    world.map.sea[idx] = sea ? 1 : 0;
    tileChanged(world, idx);
  };
  for (let y = p0; y < p0 + 8; y++) {
    for (let x = p0; x < p0 + 96; x++) flood(x, y, true);
  }
  for (let y = p0 + 8; y < p0 + 88; y++) {
    for (let x = p0 + 46; x < p0 + 49; x++) flood(x, y, false);
  }
  const put = (type: BuildingTypeId, x: number, y: number): Building =>
    placeBuilding(world, type, 0, p0 + x, p0 + y, {built: true});
  put(B.harbour, 34, 8);
  put(B.harbour, 56, 8);
  const hq = put(B.headquarters, 66, 14);
  hq.stock = {
    ...hq.stock,
    [GoodId.log]: 400,
    [GoodId.stone]: 300,
    [GoodId.pigIron]: 20,
    [GoodId.steel]: 10,
    [GoodId.gunpowder]: 10,
    [GoodId.coin]: 40,
    [GoodId.hammer]: 8,
    [GoodId.shovel]: 6,
    [GoodId.sickle]: 6,
    [GoodId.rice]: 30,
  };
  put(B.woodcutter, 58, 30);
  put(B.charcoalKiln, 62, 34);
  put(B.fort, 70, 40);
  put(B.watchtower, 54, 40);
  put(B.market, 74, 24);
  put(B.market, 24, 26);
  put(B.woodcutter, 20, 36);
  plantGrove(world, p0 + 50, p0 + 28, 12, 3);
  plantGrove(world, p0 + 10, p0 + 30, 12, 3);
  spawnSettlers(world, 0, p0 + 64, p0 + 20, 24);
  spawnSettlers(world, 0, p0 + 30, p0 + 20, 12);
  world.pendingDeltas.length = 0;
  return {world, p0};
}

function boatLoaded(world: World, id: number): boolean {
  return (getSlice(world, cargoSlice).get(id) ?? []).length > 0;
}

export function mischief(
  world: World,
  rng: Rng,
  p0: number,
  keep: Set<number>,
  reach: (what: string) => void = () => {},
): SimCommand[] {
  const roll = rng.next();
  const people = [...world.units.values()].filter(
    u => !isDead(u) && u.kind === U.settler,
  );
  const worldly = [...world.buildings.values()].filter(
    b => !b.dead && b.type !== B.headquarters,
  );
  if (worldly.length === 0 || roll < 0.14) {
    return [
      buildCommand(
        rng.pick(SITES),
        p0 + 8 + rng.int(80),
        p0 + 10 + rng.int(60),
      ),
    ];
  }
  const b = rng.pick(worldly);
  if (roll < 0.28) {
    const fits = worldly.flatMap(x =>
      UPGRADE_DEFS.filter(u => u.on === x.type).map(u => [x.id, u.id] as const),
    );
    if (fits.length === 0) return [];
    const [buildingId, upgrade] = rng.pick(fits);
    return [{kind: K.upgrade, buildingId, upgrade}];
  }
  if (roll < 0.33) {
    // Demolish, preferring what is mid-something. The first harbours mostly
    // stand, or nothing would sail.
    const busy = worldly.filter(
      x => x.state === 0 || isUpgrading(x) || x.workerId !== 0,
    );
    const target = busy.length > 0 && rng.next() < 0.7 ? rng.pick(busy) : b;
    if (worldly.length > 6 && (!keep.has(target.id) || rng.next() < 0.1)) {
      if (target.state === 0 && totalGoods(target.spent) > 0) {
        reach('demolished a part-paid site');
      }
      if (isUpgrading(target)) reach('demolished an upgrade');
      if (target.workerId !== -1) reach('demolished a staffed workplace');
      if (target.sales.length > 0) reach('demolished a market on sale');
      if (boatOf(world, target.id)?.load) reach('demolished a loaded harbour');
      if (totalGoods(target.quay) > 0) reach('demolished a laden quay');
      return [{kind: K.demolish, buildingId: target.id}];
    }
  } else if (roll < 0.45) {
    return [{kind: K.setPaused, buildingId: b.id, paused: rng.next() < 0.5}];
  } else if (roll < 0.52) {
    return [
      {kind: K.setSitePriority, buildingId: b.id, priority: rng.next() < 0.6},
    ];
  } else if (roll < 0.58) {
    const orders = BUYABLE_GOODS.filter(() => rng.next() < 0.2).map(good => ({
      good,
      target: 1 + rng.int(12),
    }));
    return [{kind: K.setMarketBuys, buildingId: b.id, orders}];
  } else if (roll < 0.64) {
    const goods = SOLD.filter(() => rng.next() < 0.5);
    return [{kind: K.setMarketSales, buildingId: b.id, goods}];
  } else if (roll < 0.72) {
    if (people.length > 10) killUnit(world, rng.pick(people));
  } else if (roll < 0.76) {
    // A boat sunk with its load.
    const boats = [...world.units.values()].filter(
      u => u.kind === U.boat && !isDead(u),
    );
    if (boats.length > 0) {
      const boat = rng.pick(boats);
      if (boat.carryCount > 0 || boatLoaded(world, boat.id))
        reach('sank a loaded boat');
      killUnit(world, boat);
    }
  } else if (roll < 0.86) {
    if (people.length > 3) {
      reach('garrison order');
      const unitIds = [0, 1, 2].map(() => rng.pick(people).id);
      return [{kind: K.garrison, unitIds, buildingId: b.id}];
    }
  } else if (roll < 0.92) {
    return [{kind: K.ungarrison, buildingId: b.id, count: 1 + rng.int(4)}];
  } else if (roll < 0.95) {
    return [{kind: K.setKeepGarrisons, buildingId: b.id, on: rng.next() < 0.5}];
  } else if (people.length < 45) {
    spawnSettlers(world, 0, p0 + 64, p0 + 20, 2);
    spawnSettlers(world, 0, p0 + 30, p0 + 20, 2);
  }
  return [];
}
