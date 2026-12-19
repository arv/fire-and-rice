/**
 * Save, clone and hash come from one registration (worldType.ts). These
 * tests hold the three together:
 *  - nothing is on a world that the schema does not declare;
 *  - every field the schema declares changes the hash, survives a save and
 *    is not shared by a clone — found by walking the world, so a field added
 *    later is covered without editing this file;
 *  - a saved or cloned world ticks on exactly like the original, which is
 *    what catches state hidden outside the world.
 */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {cloneWorld} from './clone.ts';
import {createWorld} from './create.ts';
import {plantGrove} from './debug/scenario.ts';
import {doorTile, footprintOf} from './footprint.ts';
import {hashWorld} from './hash.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as Consumer from './ids/consumerIdEnum.ts';
import * as Crop from './ids/cropStageEnum.ts';
import * as GoodId from './ids/goodIdEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from './ids/types.ts';
import * as UnitTypeId from './ids/unitTypeIdEnum.ts';
import * as UpgradeId from './ids/upgradeIdEnum.ts';
import {MAP_SHAPE} from './map.ts';
import {deserializeWorld, serializeWorld} from './save.ts';
import {
  counts,
  dict,
  Hasher,
  int,
  list,
  record,
  SchemaError,
  type Type,
} from './schema.ts';
import {bowmenSlice, fleeingSlice} from './systems/bowmen.ts';
import {joinCrew} from './systems/constructionCrew.ts';
import {famineSlice} from './systems/famine.ts';
import {awayInAutumnSlice} from './systems/harvestLeave.ts';
import {harvestTallySlice} from './systems/harvestTally.ts';
import {leaveGoods} from './systems/logisticsHeaps.ts';
import {
  castleTimeSlice,
  honouredSlice,
  lapsedSlice,
} from './systems/prestige.ts';
import {raisePackHorse} from './systems/productionStable.ts';
import {boatOf} from './systems/shipping.ts';
import {cargoSlice, putOnQuay} from './systems/shippingState.ts';
import {spoilNewsSlice} from './systems/spoilage.ts';
import {leaveTrade, takeUpPost} from './systems/staffing.ts';
import {arrearsNewsSlice, stipendSlice} from './systems/stipendArrears.ts';
import {
  harvestsSlice,
  streaksSlice,
  tributeSlice,
} from './systems/submission.ts';
import {defineSlice, getSlice, type System} from './systems/system.ts';
import {varietySlice} from './systems/variety.ts';
import {weatherSlice} from './systems/weather.ts';
import {run} from './testUtils.ts';
import type {PlayerCommand} from './tick.ts';
import {
  BUILDING,
  PLAYER,
  UNIT,
  WORLD_CORE,
  placeBuilding,
  spawnUnit,
  tileChanged,
  type Building,
} from './world.ts';
import type {World} from './world.ts';
import {slicesOf, worldType} from './worldType.ts';

const TRANSIENT = [
  'slices',
  'pendingDeltas',
  'pendingEvents',
  'cache',
  'mapRevision',
];
/** Not state: nothing to keep in step. Slices are state, and are walked. */
const OUTSIDE_STATE = TRANSIENT.filter(k => k !== 'slices');

/** A world with a unit on the march, a site with goods, a little economy at
 * work and a body, so that every collection has something in it. */
function busyWorld(): World {
  const world = createWorld({
    seed: 7,
    players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
  });
  const start = world.starts[0]!;
  const site = placeBuilding(
    world,
    BuildingTypeId.woodcutter,
    0,
    start.x + 5,
    start.y,
  );
  site.inputs = {[GoodId.log]: 2};
  site.outputs = {[GoodId.stone]: 1};
  site.stock = {[GoodId.rice]: 3};

  const place = (type: BuildingType, dx: number, dy: number, built = true) =>
    placeBuilding(world, type, 0, start.x + dx, start.y + dy, {built});
  /** A settler who already holds a post, standing at its building's door. */
  const hand = (b: Building) => {
    const door = doorTile(footprintOf(b), b.facing);
    const unit = spawnUnit(
      world,
      UnitTypeId.settler,
      0,
      door.x + 0.5,
      door.y + 0.5,
    );
    takeUpPost(world, unit, b);
    return unit;
  };
  // A woodcutter at work beside some trees, and one that stands idle with
  // its logs piling up.
  plantGrove(world, start.x - 7, start.y - 2, 4);
  hand(place(BuildingTypeId.woodcutter, -3, -1));
  place(BuildingTypeId.woodcutter, -3, 4).outputs = {[GoodId.log]: 5};
  // A kiln that takes in its logs.
  const kiln = place(BuildingTypeId.charcoalKiln, 1, -4);
  kiln.inputs = {[GoodId.log]: 2};
  hand(kiln);
  // A smith part way through a meal, with more spears to forge than there
  // are in store.
  world.players[0]!.smithy[0]!.keep = 9;
  const smithy = place(BuildingTypeId.smithy, -6, 5);
  smithy.inputs = {
    [GoodId.pigIron]: 2,
    [GoodId.charcoal]: 2,
    [GoodId.fish]: 2,
  };
  hand(smithy);
  // Ashigaru walking to a watchtower (a seat opens with none), and a castle
  // a settler is walking to, to be armed.
  for (let i = 0; i < 5; i++) {
    spawnUnit(world, UnitTypeId.ashigaru, 0, start.x + i - 2, start.y + 8);
  }
  const lookout = place(BuildingTypeId.watchtower, -9, 10);
  const castle = place(BuildingTypeId.castle, 12, -12);
  castle.inputs = {[GoodId.spear]: 1};
  castle.training = [UnitTypeId.ashigaru];
  castle.keepGarrisons = true;
  // A site being levelled by its builder, and two builders to spare: one
  // takes the other site, one waits.
  const uneven = place(BuildingTypeId.market, 5, 3, false);
  world.map.height[tileIdx(uneven.x, uneven.y, world.map.size)] = 0.3;
  hand(uneven);
  for (const dy of [7, 10]) {
    const paused = place(BuildingTypeId.woodcutter, 5, dy, false);
    hand(paused).homeId = -1;
    paused.workerId = -1;
    paused.paused = true;
  }

  // A tower becoming a fort, with its builder on it.
  const tower = place(BuildingTypeId.watchtower, -6, -9);
  tower.upgrade = UpgradeId.fort;
  tower.needs = {[GoodId.stone]: 1};
  tower.spent = {[GoodId.log]: 2};
  const crew = hand(place(BuildingTypeId.woodcutter, -9, -9));
  leaveTrade(world, crew);
  joinCrew(world, crew, tower);
  // A forester out planting, and a scribe with nothing to survey.
  hand(place(BuildingTypeId.forester, -9, -6));
  hand(place(BuildingTypeId.scribeHouse, 10, 7));
  // A market that has made a sale and begun another.
  const market = place(BuildingTypeId.market, 10, -5);
  market.sales = [GoodId.log, GoodId.rice];
  market.inputs = {[GoodId.rice]: 2, [GoodId.log]: 2};
  hand(market);
  world.players[0]!.priceCut = {[GoodId.stone]: 0.1};
  // And one that has begun to buy.
  const buyer = place(BuildingTypeId.market, 14, -5);
  buyer.inputs = {[GoodId.coin]: 6};
  hand(buyer);
  run(world, 2, [
    {
      playerId: 0,
      cmd: {
        kind: K.setMarketBuys,
        buildingId: buyer.id,
        orders: [{good: GoodId.stone, target: 50}],
      },
    },
  ]);
  market.progress = market.cycleTicks - 1;
  // One turned off the quarters.
  placeBuilding(world, BuildingTypeId.shrine, 0, start.x - 12, start.y - 6, {
    built: true,
    angle: 20,
  });
  const weired = place(BuildingTypeId.ricePaddy, 14, -10);
  weired.upgrades = [UpgradeId.irrigationWeir];

  const walkers = [...world.units.values()]
    .filter(u => u.owner === 0 && u.kind === UnitTypeId.settler)
    .slice(0, 4)
    .map(u => u.id);
  const veteran = [...world.units.values()].find(
    u => u.owner === 0 && u.kind === UnitTypeId.ashigaru,
  )!.id;
  const orders: PlayerCommand[] = [
    {
      playerId: 0,
      cmd: {
        kind: K.moveUnits,
        unitIds: [veteran],
        x: start.x - 12,
        y: start.y + 12,
        queue: false,
      },
    },
    {
      playerId: 0,
      cmd: {
        kind: K.moveUnits,
        unitIds: walkers,
        x: start.x - 12,
        y: start.y + 9,
        queue: false,
      },
    },
    {
      playerId: 0,
      cmd: {
        kind: K.setDistribution,
        good: GoodId.log,
        order: [Consumer.charcoalKiln, Consumer.construction],
      },
    },
  ];
  // Soldiers at blows, one of them with more of its route to walk.
  const soldier = (owner: number, dx: number) =>
    spawnUnit(
      world,
      UnitTypeId.ashigaru,
      owner,
      start.x + dx + 0.5,
      start.y + 13.5,
    );
  // A damaged castle eating its rice.
  const damaged = place(BuildingTypeId.castle, -9, 9);
  damaged.hp -= 100;
  damaged.inputs = {[GoodId.rice]: 2};
  const fighter = soldier(0, 8);
  soldier(1, 9);
  const march = {unitIds: [fighter.id], x: start.x + 8, y: start.y + 13};
  orders.push(
    {
      playerId: 0,
      cmd: {kind: K.attackMove, ...march, queue: false, half: false},
    },
    {playerId: 0, cmd: {kind: K.moveUnits, ...march, queue: true}},
  );
  // A planted paddy, food going stale at a door, and a stable that has
  // raised a pack horse.
  const paddy = place(BuildingTypeId.ricePaddy, -9, 7);
  paddy.crop = Crop.growing;
  paddy.cropLoads = 6;
  place(BuildingTypeId.fishery, 10, 5).outputs = {[GoodId.fish]: 3};
  // A harbour that has bought saltpetre for a powder mill with change to
  // spare, and a plantation whose bushes have leafed.
  world.players[0]!.economyPolicy = PolicyId.freeMarkets;
  place(BuildingTypeId.powderMill, 10, 9);
  const harbour = place(BuildingTypeId.harbour, 13, 9);
  harbour.inputs = {[GoodId.coin]: 6};
  // Salt water beside it, for its boat.
  const beside = tileIdx(harbour.x + 3, harbour.y + 1, world.map.size);
  world.map.terrain[beside] = Terrain.water;
  world.map.sea[beside] = 1;
  tileChanged(world, beside);
  const plantation = place(BuildingTypeId.teaPlantation, 13, 5);
  hand(harbour);
  hand(plantation);
  raisePackHorse(world, place(BuildingTypeId.stable, 9, -4));
  run(world, 45, orders);
  // Goods on the harbour's quay, and more aboard its boat.
  const line = {good: GoodId.log, count: 2, to: harbour.id, dest: damaged.id};
  putOnQuay(world, harbour, line);
  const boat = boatOf(world, harbour.id)!.unit;
  getSlice(world, cargoSlice)
    .get(boat.id)!
    .push({...line, since: 1});
  world.objectivesDone = [false];
  // A harvest counted, a rival's offer waiting, and tribute part owed.
  getSlice(world, harvestsSlice).set(0, [3, 0]);
  getSlice(world, varietySlice).home = 1;
  getSlice(world, varietySlice).omens = [0, 2];
  getSlice(world, streaksSlice).set(4, 2);
  getSlice(world, tributeSlice).set(1, 40);
  // Stipends part earned, and a soldier away at the harvest.
  getSlice(world, stipendSlice).set(0, 5000);
  const harvester = soldier(0, -12);
  harvester.inside = true;
  getSlice(world, awayInAutumnSlice).set(harvester.id, damaged.id);
  // A worker at a watchtower's bows, and one running home from a tower that
  // fell.
  const [archer, runner] = [...world.units.values()].filter(
    u => u.owner === 0 && u.kind === UnitTypeId.worker,
  );
  archer!.inside = true;
  getSlice(world, bowmenSlice).set(archer!.id, lookout.id);
  const hq = [...world.buildings.values()].find(
    b => b.owner === 0 && b.type === BuildingTypeId.headquarters,
  )!;
  getSlice(world, fleeingSlice).set(runner!.id, hq.id);
  // A seat told of a famine.
  getSlice(world, famineSlice).set(1, {tick: 20, hungry: true});
  // Rice reaped and some of it rotted, part of that not yet told, and a
  // seat told its soldiers are owed.
  getSlice(world, harvestTallySlice).set(0, {reaped: 12, rotted: 3});
  getSlice(world, spoilNewsSlice).set(0, {
    due: 1200,
    pending: [{good: GoodId.rice, n: 2, buildingId: damaged.id, x: 4.5, y: 6}],
  });
  getSlice(world, arrearsNewsSlice).set(1, {tick: 30, unpaid: true});
  world.players[0]!.offers = [1];
  // A samurai counted, a castle part way to its next point, and a countdown
  // that came to nothing. (The headquarters have seated both seats.)
  getSlice(world, honouredSlice).set(veteran, 1);
  getSlice(world, castleTimeSlice).set(0, 600);
  getSlice(world, lapsedSlice).set(1, 1);
  // Weather is summer's, which this world has not reached.
  getSlice(world, weatherSlice).typhoons = [{x: 3, y: 4, atTick: 9000}];
  // The refund of a building pulled down, lying where it stood.
  leaveGoods(world, 0, tileIdx(40, 44, world.map.size), {
    [GoodId.stone]: 2,
    [GoodId.log]: 1,
  });
  return world;
}

type Path = (string | number)[];

/**
 * Every leaf of a world's state: the places a copy could go wrong. In the
 * core, the first element of each collection speaks for the rest, which
 * share its record type. In the slices every element is walked (`all`), as
 * their types are whatever a system wrote.
 */
function leaves(value: unknown, path: Path = [], all = false): Path[] {
  if (ArrayBuffer.isView(value)) return [[...path, 0]];
  const walkAll = all || path[0] === 'slices';
  if (value instanceof Map) {
    const keys = [...value.keys()] as (number | string)[];
    return keys.length === 0
      ? [path]
      : (walkAll ? keys : keys.slice(0, 1)).flatMap(k =>
          leaves(value.get(k), [...path, k], walkAll),
        );
  }
  if (Array.isArray(value)) {
    return value.length === 0
      ? [path]
      : (walkAll ? value : value.slice(0, 1)).flatMap((v, i) =>
          leaves(v, [...path, i], walkAll),
        );
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value);
    if (entries.length === 0) return [path];
    return entries.flatMap(([k, v]) => leaves(v, [...path, k], walkAll));
  }
  return [path];
}

function step(target: unknown, key: string | number): unknown {
  return target instanceof Map
    ? target.get(key)
    : (target as Record<string | number, unknown>)[key];
}

/** Change the leaf at `path` in place. */
function disturb(world: World, path: Path): void {
  let target: unknown = world;
  for (const key of path.slice(0, -1)) target = step(target, key);
  const key = path.at(-1)!;
  const value = step(target, key);
  const set = (v: unknown): void => {
    if (target instanceof Map) target.set(key, v);
    else (target as Record<string | number, unknown>)[key] = v;
  };
  if (typeof value === 'number') set(value + 1);
  else if (typeof value === 'boolean') set(!value);
  else if (Array.isArray(value)) value.push(1);
  else if (value instanceof Map) value.set(1, 1);
  else if (typeof value === 'object' && value !== null) {
    (value as Record<number, number>)[GoodId.log] = 9;
  } else throw new Error(`cannot disturb ${path.join('.')}`);
}

function declared(shape: {fields: object}, value: object): void {
  expect(Object.keys(value).sort()).toEqual(Object.keys(shape.fields).sort());
}

describe('the world schema', () => {
  it('is tried on a world with something in every slice', () => {
    const world = busyWorld();
    for (const [name, value] of world.slices) {
      const entries =
        value instanceof Map
          ? value.size
          : Array.isArray(value)
            ? value.length
            : Object.values(value as object).filter(
                v => Object.keys(v as object).length > 0,
              ).length;
      expect(entries, `slice ${name} is empty`).toBeGreaterThan(0);
    }
  });

  it('declares every property a world and its records have', () => {
    const world = busyWorld();
    expect(
      Object.keys(world)
        .filter(k => !TRANSIENT.includes(k))
        .sort(),
    ).toEqual(Object.keys(WORLD_CORE.fields).sort());
    for (const u of world.units.values()) declared(UNIT, u);
    for (const b of world.buildings.values()) declared(BUILDING, b);
    for (const p of world.players) declared(PLAYER, p);
    declared(MAP_SHAPE, world.map);
  });

  it('keeps hash, save and clone in step for every field', () => {
    const world = busyWorld();
    const hash = hashWorld(world);
    // An empty slices map is one "leaf" with nothing to disturb.
    const paths = leaves(world).filter(
      p =>
        !OUTSIDE_STATE.includes(p[0] as string) &&
        !(p[0] === 'slices' && p.length === 1),
    );
    expect(paths.length).toBeGreaterThan(60);
    for (const path of paths) {
      const name = path.join('.');
      const changed = cloneWorld(world);
      expect(hashWorld(changed), `clone: ${name}`).toBe(hash);
      disturb(changed, path);
      expect(hashWorld(changed), `hash misses ${name}`).not.toBe(hash);
      // The clone shared nothing with the original.
      expect(hashWorld(world), `clone shares ${name}`).toBe(hash);
    }
  });

  it('round-trips a save to the same world', () => {
    const world = busyWorld();
    const loaded = deserializeWorld(serializeWorld(world));
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    expect(loaded.units).toEqual(world.units);
    expect(loaded.buildings).toEqual(world.buildings);
    expect(loaded.map).toEqual(world.map);
    expect(loaded.slices).toEqual(world.slices);
  });

  it('ticks a loaded and a cloned world exactly like the original', () => {
    const world = busyWorld();
    const loaded = deserializeWorld(serializeWorld(world));
    const cloned = cloneWorld(world);
    run(world, 300);
    run(loaded, 300);
    run(cloned, 300);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    expect(hashWorld(cloned)).toBe(hashWorld(world));
  });

  it('refuses a save from another version or another shape', () => {
    const file = JSON.parse(serializeWorld(busyWorld())) as Record<
      string,
      unknown
    >;
    expect(() =>
      deserializeWorld(JSON.stringify({...file, version: 10})),
    ).toThrow(/another version/);
    expect(() =>
      deserializeWorld(JSON.stringify({...file, schema: 'deadbeef'})),
    ).toThrow(/shaped differently/);
  });
});

describe('a system slice', () => {
  const JOB = record({from: int(), loads: counts()});
  const jobs = defineSlice('test.jobs', dict(JOB), () => new Map());
  const queue = defineSlice('test.queue', list(int()), () => [] as number[]);
  const system: System = {name: 'test', slices: [queue, jobs]};

  function worldWithSlices(): {world: World; type: Type<World>} {
    const world = busyWorld();
    for (const s of system.slices!) world.slices.set(s.name, s.init());
    getSlice(world, jobs).set(1, {from: 2, loads: {[GoodId.log]: 1}});
    getSlice(world, queue).push(4);
    const type = worldType(slicesOf([system]));
    return {world, type};
  }

  const digest = (type: Type<World>, world: World): number => {
    const h = new Hasher();
    type.hash(h, world);
    return h.digest();
  };

  it('is saved, cloned and hashed by being listed', () => {
    const {world, type} = worldWithSlices();
    const loaded = type.decode(
      JSON.parse(JSON.stringify(type.encode(world))) as unknown,
    );
    expect(digest(type, loaded)).toBe(digest(type, world));
    expect(getSlice(loaded, jobs)).toEqual(getSlice(world, jobs));
    const cloned = type.clone(world);
    getSlice(cloned, jobs).get(1)!.loads[GoodId.log] = 5;
    expect(getSlice(world, jobs).get(1)!.loads[GoodId.log]).toBe(1);
    expect(digest(type, cloned)).not.toBe(digest(type, world));
  });

  it('is ordered by name, and two may not share one', () => {
    expect(slicesOf([system]).map(s => s.name)).toEqual([
      'test.jobs',
      'test.queue',
    ]);
    expect(() => slicesOf([system, system])).toThrow(/two slices/);
  });

  it('refuses a save missing it', () => {
    const {world, type} = worldWithSlices();
    const raw = type.encode(world) as {slices: Record<string, unknown>};
    delete raw.slices['test.queue'];
    expect(() => type.decode(raw)).toThrow(SchemaError);
  });
});
