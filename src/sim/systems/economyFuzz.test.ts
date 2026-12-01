/**
 * Everything that can be undone, undone at random moments (lesson L3 of the
 * old game's fixes): sites part-paid, buildings upgrading, markets selling,
 * harbours with boats under way and staffed workplaces mid-cycle are
 * demolished, paused, resumed, reprioritised, garrisoned and had their sales
 * switched while goods are in flight. After EVERY tick the shared invariants
 * hold, goods are conserved by the ledger, no upgrade crew outlives its
 * building and no consignment sails to a building that is gone.
 *
 * Seeded and deterministic. VITE_SERF_FUZZ_TICKS=n runs it longer (and over more
 * seeds with VITE_SERF_FUZZ_SEEDS=n, from VITE_SERF_FUZZ_FIRST_SEED=n).
 */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {Rng} from '../../shared/rng.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {buildCommand, plantGrove, spawnSettlers} from '../debug/scenario.ts';
import {totalGoods} from '../defs/goods.ts';
import {UPGRADE_DEFS} from '../defs/upgrades.ts';
import {footprintOf, forEachFootprintTile} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  isDead,
  killUnit,
  placeBuilding,
  tileChanged,
  type Building,
  type World,
} from '../world.ts';
import {builderOf, crewSlice, isUpgrading} from './constructionCrew.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {boatOf} from './shipping.ts';
import {cargoSlice, consignments} from './shippingState.ts';
import {getSlice} from './system.ts';

const TICKS = Number(
  (import.meta.env.VITE_SERF_FUZZ_TICKS as string | undefined) ?? 6000,
);
const SEEDS = Number(
  (import.meta.env.VITE_SERF_FUZZ_SEEDS as string | undefined) ?? 4,
);
const FIRST_SEED = Number(
  (import.meta.env.VITE_SERF_FUZZ_FIRST_SEED as string | undefined) ?? 1,
);

const SITES: BuildingTypeId[] = [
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

/** What the mayhem actually reached, summed over seeds. */
const reached: Record<string, number> = {};
const reach = (what: string): void => {
  reached[what] = (reached[what] ?? 0) + 1;
};

const SOLD = [GoodId.log, GoodId.stone, GoodId.rice, GoodId.charcoal];

interface Strait {
  world: World;
  p0: number;
}

/** Sea in the north, a river southward from it, a headquarters east of the
 * river, a harbour each side, built workplaces and a fort to upgrade. */
function strait(seed: number): Strait {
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

/** What the shared checks know nothing about. */
function extraChecks(world: World): string[] {
  const out: string[] = [];
  for (const [id] of getSlice(world, crewSlice)) {
    const b = world.buildings.get(id);
    if (!b || (!b.dead && !isUpgrading(b))) out.push(`crew of nothing: ${id}`);
  }
  const claimed = new Map<number, number>();
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    const builder = isUpgrading(b) ? builderOf(world, b) : undefined;
    if (builder && builder.id === b.workerId) {
      out.push(`building ${b.id}: one person, two places`);
    }
    if (b.upgrade === 0 && b.state === 1 && Object.keys(b.needs).length > 0) {
      out.push(`building ${b.id}: needs goods for nothing`);
    }
    forEachFootprintTile(footprintOf(b), (x, y) => {
      const idx = tileIdx(x, y, world.map.size);
      const other = claimed.get(idx);
      if (other !== undefined) out.push(`${x},${y}: ${other} and ${b.id}`);
      claimed.set(idx, b.id);
    });
  }
  for (const line of consignments(world)) {
    // (The building it is wanted at may be gone; the harbour it sails to may not.)
    const to = world.buildings.get(line.to);
    if (!to || to.dead) out.push(`consignment sailing to gone ${line.to}`);
  }
  return out;
}

function boatLoaded(world: World, id: number): boolean {
  return (getSlice(world, cargoSlice).get(id) ?? []).length > 0;
}

function mischief(
  world: World,
  rng: Rng,
  p0: number,
  keep: Set<number>,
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

function mayhem(seed: number, ticks: number): number {
  const {world, p0} = strait(seed);
  const rng = new Rng(seed * 104729);
  const keep = new Set(
    [...world.buildings.values()]
      .filter(b => b.type === B.harbour)
      .map(b => b.id),
  );
  const mark = markLedger(world);
  let commands: SimCommand[] = [];
  let shipped = 0;
  const upgrading = new Set<number>();
  for (let t = 0; t < ticks; t++) {
    tickWorld(
      world,
      commands.map(cmd => ({playerId: 0, cmd})),
    );
    commands = [];
    for (const _ of consignments(world)) shipped++;
    for (const b of world.buildings.values()) {
      if (!b.dead && b.state === 1 && isUpgrading(b)) upgrading.add(b.id);
      if (!b.dead && b.sales.length > 0 && b.paused) reach('paused market');
    }
    if (t % 23 === 5) commands = mischief(world, rng, p0, keep);
    // Always something wanted across the river, so that boats keep sailing.
    if (t % 300 === 1) {
      commands.push(
        buildCommand(
          rng.pick([B.market, B.fort, B.shrine, B.woodcutter]),
          p0 + 14 + rng.int(24),
          p0 + 12 + rng.int(30),
        ),
      );
    }
    const where = `seed ${seed} tick ${world.tick}`;
    expect(checkInvariants(world).violations, where).toEqual([]);
    expect(extraChecks(world), where).toEqual([]);
    expect(checkLedger(world, mark), where).toEqual([]);
    if (t === Math.floor(ticks / 2)) {
      const loaded = deserializeWorld(serializeWorld(world));
      for (let i = 0; i < 300; i++) {
        tickWorld(world, []);
        tickWorld(loaded, []);
      }
      expect(hashWorld(loaded), `seed ${seed}`).toBe(hashWorld(world));
    }
  }
  for (let i = 0; i < upgrading.size; i++) reach('upgrade begun');
  return shipped;
}

describe('fuzz: undoing things at random moments leaks nothing', () => {
  let sailed = 0;
  it.each(Array.from({length: SEEDS}, (_, i) => i + FIRST_SEED))(
    'seed %i',
    seed => {
      sailed += mayhem(seed, TICKS);
    },
    600_000,
  );

  it('sailed, or the test meant nothing', () => {
    expect(sailed).toBeGreaterThan(0);
    // Only a run of the usual size says anything about what was reached.
    if (SEEDS >= 4 && TICKS >= 6000) {
      for (const what of [
        'demolished a part-paid site',
        'demolished an upgrade',
        'demolished a staffed workplace',
        'demolished a market on sale',
        'sank a loaded boat',
        'garrison order',
        'upgrade begun',
      ]) {
        expect(reached[what] ?? 0, what).toBeGreaterThan(0);
      }
    }
  });
});
