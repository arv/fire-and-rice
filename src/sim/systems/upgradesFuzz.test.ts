/**
 * Random mayhem against upgrades, markets, foresters and scribes: upgrades
 * ordered anywhere, buildings knocked down with a builder on the way, people
 * killed, work paused and sales switched about. No good may appear or vanish
 * unrecorded, no builder's place may leak, no two buildings may claim the
 * same ground, and a save loaded half way must carry on like the original.
 */
import {describe, expect, it} from 'vitest';
import {Rng} from '../../shared/rng.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {
  buildCommand,
  plantGrove,
  spawnSettlers,
  village,
} from '../debug/scenario.ts';
import {UPGRADE_DEFS} from '../defs/upgrades.ts';
import {
  footprintOf,
  forEachFootprintTile,
  reservedFootprint,
} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld} from '../tick.ts';
import {isDead, killUnit, placeBuilding, type World} from '../world.ts';
import {builderOf, crewSlice, isUpgrading} from './constructionCrew.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {getSlice} from './system.ts';

const TYPES = [
  BuildingTypeId.watchtower,
  BuildingTypeId.watchtower,
  BuildingTypeId.fort,
  BuildingTypeId.ricePaddy,
  BuildingTypeId.market,
  BuildingTypeId.shrine,
  BuildingTypeId.forester,
  BuildingTypeId.scribeHouse,
  BuildingTypeId.charcoalKiln,
  BuildingTypeId.woodcutter,
];

const SOLD = [GoodId.log, GoodId.stone, GoodId.rice, GoodId.hammer];

/** The upgrade slice and the ground, which the shared checks know nothing
 * about. */
function checkUpgrades(world: World): string[] {
  const out: string[] = [];
  for (const [id] of getSlice(world, crewSlice)) {
    const b = world.buildings.get(id);
    if (!b || (!b.dead && !isUpgrading(b))) out.push(`crew of nothing: ${id}`);
  }
  const claimed = new Map<string, number>();
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    const builder = isUpgrading(b) ? builderOf(world, b) : undefined;
    if (builder && builder.id === b.workerId) {
      out.push(`building ${b.id}: one person, two places`);
    }
    if (b.upgrade === 0 && Object.keys(b.needs).length > 0 && b.state === 1) {
      out.push(`building ${b.id}: needs goods for nothing`);
    }
    forEachFootprintTile(reservedFootprint(b) ?? footprintOf(b), (x, y) => {
      const other = claimed.get(`${x},${y}`);
      if (other !== undefined) out.push(`${x},${y}: ${other} and ${b.id}`);
      claimed.set(`${x},${y}`, b.id);
    });
  }
  return out;
}

function mischief(
  world: World,
  rng: Rng,
  at: {x: number; y: number},
): SimCommand[] {
  const roll = rng.next();
  const people = [...world.units.values()].filter(
    u => !isDead(u) && u.kind !== UnitTypeId.ashigaru,
  );
  const others = [...world.buildings.values()].filter(
    b => !b.dead && b.type !== BuildingTypeId.headquarters,
  );
  if (others.length === 0 || roll < 0.3) {
    return [
      buildCommand(
        rng.pick(TYPES),
        at.x - 14 + rng.int(30),
        at.y - 14 + rng.int(28),
      ),
    ];
  }
  if (roll < 0.55) {
    // Mostly an upgrade that fits the building; now and then any at all.
    const fits = others.flatMap(b =>
      UPGRADE_DEFS.filter(u => u.on === b.type).map(u => [b.id, u.id] as const),
    );
    const [buildingId, upgrade] =
      fits.length > 0 && rng.next() < 0.85
        ? rng.pick(fits)
        : [rng.pick(others).id, rng.pick(UPGRADE_DEFS).id];
    return [{kind: K.upgrade, buildingId, upgrade}];
  }
  const b = rng.pick(others);
  if (roll < 0.62) {
    if (others.length > 8) return [{kind: K.demolish, buildingId: b.id}];
  } else if (roll < 0.7) {
    // More often back to work than not, or everything ends up paused.
    return [{kind: K.setPaused, buildingId: b.id, paused: rng.next() < 0.3}];
  } else if (roll < 0.82) {
    const goods = SOLD.filter(() => rng.next() < 0.5);
    return [{kind: K.setMarketSales, buildingId: b.id, goods}];
  } else if (roll < 0.9) {
    if (people.length > 14) killUnit(world, rng.pick(people));
  } else if (roll < 0.94) {
    const unitIds = [0, 1, 2].map(() => rng.pick(people).id);
    const x = at.x - 10 + rng.int(20);
    return [
      {kind: K.moveUnits, unitIds, x, y: at.y + rng.int(10), queue: false},
    ];
  } else if (people.length < 40) {
    spawnSettlers(world, 0, at.x + 2, at.y + 6, 3);
  }
  return [];
}

function mayhem(seed: number, ticks: number): Map<number, number> {
  const v = village(30, 64, seed);
  const {world, hq, at} = v;
  hq.stock = {
    ...hq.stock,
    // Nobody here keeps up the wood supply.
    [GoodId.log]: 900,
    [GoodId.stone]: 500,
    [GoodId.pigIron]: 40,
    [GoodId.steel]: 20,
    [GoodId.gunpowder]: 20,
    [GoodId.coin]: 60,
    [GoodId.hammer]: 8,
    [GoodId.shovel]: 8,
    [GoodId.sickle]: 8,
  };
  plantGrove(world, at.x - 22, at.y - 14, 12, 3, 28);
  // A fort and a castle to begin with, so that every tier's upgrades come up.
  placeBuilding(world, BuildingTypeId.castle, 0, at.x + 18, at.y - 18, {
    built: true,
  });
  const rng = new Rng(seed * 6151);
  const mark = markLedger(world);
  /** Upgrades finished, by id. */
  const done = new Map<number, number>();
  const going = new Map<number, number>();
  let commands: SimCommand[] = [];

  for (let t = 0; t < ticks; t++) {
    tickWorld(
      world,
      commands.map(cmd => ({playerId: 0, cmd})),
    );
    commands = [];
    for (const b of world.buildings.values()) {
      const was = going.get(b.id);
      if (was !== undefined && !b.dead && b.upgrade === 0) {
        done.set(was, (done.get(was) ?? 0) + 1);
      }
      if (b.upgrade === 0) going.delete(b.id);
      else going.set(b.id, b.upgrade);
    }
    if (t % 29 === 7) commands = mischief(world, rng, at);

    if (t % 83 === 0 || t === ticks - 1) {
      const where = `seed ${seed} tick ${world.tick}`;
      expect(checkInvariants(world).violations, where).toEqual([]);
      expect(checkUpgrades(world), where).toEqual([]);
      expect(checkLedger(world, mark), where).toEqual([]);
    }
    if (t === Math.floor(ticks / 2)) {
      const loaded = deserializeWorld(serializeWorld(world));
      for (let i = 0; i < 600; i++) {
        tickWorld(world, []);
        tickWorld(loaded, []);
      }
      expect(hashWorld(loaded), `seed ${seed}`).toBe(hashWorld(world));
    }
  }
  return done;
}

describe('fuzz: upgrades, markets and fieldwork under mayhem', () => {
  it.each([1, 2, 3, 4])(
    'seed %i',
    seed => {
      const done = mayhem(seed, 16_000);
      // The test means nothing if no upgrade ever finished.
      expect([...done.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(2);
    },
    180_000,
  );
});
