import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {
  buildCommand,
  spawnSettlers,
  village,
  type Village,
} from '../debug/scenario.ts';
import {
  AUTO_ARM_SPARE_CARRIERS,
  MAX_TRAINING_QUEUE,
  SMITHY_DEFAULTS,
} from '../defs/economy.ts';
import {goodCount, totalGoods, type GoodAmounts} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import {upgradeDef} from '../defs/upgrades.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  UnitTypeId as UnitType,
} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as UpgradeId from '../ids/upgradeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {isCarrier} from './logisticsJobs.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {populationOf} from './population.ts';
import {atRank} from './ranks.ts';
import {takeUpPost} from './staffing.ts';

const MINUTE = 20 * 60;

/** A village whose headquarters recruits nobody, so that people can be
 * counted. */
function quiet(settlers = 12, stock: GoodAmounts = {}): Village {
  const v = village(settlers);
  delete v.hq.stock[GoodId.rice];
  Object.assign(v.hq.stock, stock);
  return v;
}

function built(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

function man(world: World, b: Building): Unit {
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
}

function orders(world: World, ...cmds: SimCommand[]): void {
  tickWorld(
    world,
    cmds.map(cmd => ({playerId: 0, cmd})),
  );
}

function ofKind(world: World, kind: UnitType): Unit[] {
  return [...world.units.values()].filter(u => u.kind === kind);
}

function carriers(world: World): number {
  return [...world.units.values()].filter(isCarrier).length;
}

function runUntil(world: World, limit: number, done: () => boolean): number {
  for (let t = 0; t < limit; t++) {
    if (done()) return t;
    tickWorld(world, []);
  }
  throw new Error(`not done after ${limit} ticks`);
}

function clean(world: World): void {
  expect(checkInvariants(world).violations).toEqual([]);
}

const order = (b: Building, unit: UnitType): SimCommand => ({
  kind: K.assembleSoldier,
  buildingId: b.id,
  unit,
});

const keep = (b: Building, on = true): SimCommand => ({
  kind: K.setKeepGarrisons,
  buildingId: b.id,
  on,
});

describe('ordering a soldier', () => {
  it('turns a carrier and a spear into an ashigaru at the headquarters', () => {
    const v = quiet();
    const {world, hq} = v;
    const mark = markLedger(world);
    orders(world, order(hq, UnitTypeId.ashigaru));
    expect(hq.training).toEqual([UnitTypeId.ashigaru]);
    runUntil(world, MINUTE, () => hq.training.length === 0);
    const [soldier] = ofKind(world, UnitTypeId.ashigaru);
    expect(soldier!.hp).toBe(unitDef(UnitTypeId.ashigaru).hp);
    expect(soldier!.maxHp).toBe(unitDef(UnitTypeId.ashigaru).hp);
    expect(goodCount(hq.stock, GoodId.spear)).toBe(2);
    expect(populationOf(world, 0)).toBe(12);
    expect(carriers(world)).toBe(11);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('waits for its equipment, and can be taken back', () => {
    const v = quiet();
    const {world, hq} = v;
    delete hq.stock[GoodId.spear];
    orders(
      world,
      order(hq, UnitTypeId.samurai),
      order(hq, UnitTypeId.ashigaru),
    );
    run(world, MINUTE);
    expect(hq.training).toHaveLength(2);
    expect(carriers(world)).toBe(12);
    // A spear arrives: the ashigaru does not wait behind the samurai.
    hq.stock[GoodId.spear] = 1;
    runUntil(world, MINUTE, () => hq.training.length === 1);
    expect(ofKind(world, UnitTypeId.ashigaru)).toHaveLength(1);
    orders(world, {
      kind: K.cancelSoldier,
      buildingId: hq.id,
      unit: UnitTypeId.samurai,
    });
    expect(hq.training).toEqual([]);
  });

  it('arms a musketeer and a samurai from their own equipment', () => {
    const v = quiet(12, {
      [GoodId.matchlock]: 1,
      [GoodId.sword]: 1,
      [GoodId.armour]: 1,
      [GoodId.horse]: 1,
    });
    const {world, hq} = v;
    const mark = markLedger(world);
    orders(
      world,
      order(hq, UnitTypeId.musketeer),
      order(hq, UnitTypeId.samurai),
    );
    runUntil(world, 2 * MINUTE, () => hq.training.length === 0);
    expect(ofKind(world, UnitTypeId.musketeer)).toHaveLength(1);
    const [samurai] = ofKind(world, UnitTypeId.samurai);
    expect(samurai!.hp).toBe(unitDef(UnitTypeId.samurai).hp);
    for (const good of [GoodId.sword, GoodId.armour, GoodId.horse]) {
      expect(hq.stock[good]).toBeUndefined();
    }
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('arms nobody twice for one spear', () => {
    const v = quiet(12, {[GoodId.spear]: 2});
    const {world, hq} = v;
    for (let i = 0; i < 5; i++) orders(world, order(hq, UnitTypeId.ashigaru));
    run(world, 2 * MINUTE);
    expect(ofKind(world, UnitTypeId.ashigaru)).toHaveLength(2);
    expect(hq.training).toHaveLength(3);
    expect(hq.stock[GoodId.spear]).toBeUndefined();
    clean(world);
  });

  it('is refused anywhere else, for civilians, and past a full queue', () => {
    const v = quiet();
    const {world, hq} = v;
    const hut = built(v, BuildingTypeId.woodcutter, -8, 0);
    orders(world, order(hut, UnitTypeId.ashigaru));
    orders(world, order(hq, UnitTypeId.packHorse));
    expect(hut.training).toEqual([]);
    expect(hq.training).toEqual([]);
    delete hq.stock[GoodId.spear];
    orders(
      world,
      ...Array.from({length: MAX_TRAINING_QUEUE + 3}, () =>
        order(hq, UnitTypeId.ashigaru),
      ),
    );
    expect(hq.training).toHaveLength(MAX_TRAINING_QUEUE);
  });

  it('happens at a castle with equipment carriers bring it', () => {
    const v = quiet();
    const {world} = v;
    const castle = built(v, BuildingTypeId.castle, -8, 8);
    const mark = markLedger(world);
    orders(world, order(castle, UnitTypeId.ashigaru));
    runUntil(world, 3 * MINUTE, () => castle.training.length === 0);
    expect(ofKind(world, UnitTypeId.ashigaru)).toHaveLength(1);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });
});

describe('garrisons', () => {
  /** Five soldiers who have had no orders, before the headquarters. */
  function veterans(v: Village): void {
    for (let i = 0; i < 5; i++) {
      spawnUnit(
        v.world,
        UnitTypeId.ashigaru,
        0,
        v.at.x + i + 0.5,
        v.at.y + 8.5,
      );
    }
  }

  it('take in soldiers who have had no orders, up to their room', () => {
    const v = quiet();
    const {world} = v;
    veterans(v);
    const tower = built(v, BuildingTypeId.watchtower, -8, 6);
    run(world, MINUTE);
    const inside = ofKind(world, UnitTypeId.ashigaru).filter(u => u.inside);
    expect(inside).toHaveLength(2);
    expect(inside.every(u => u.homeId === tower.id)).toBe(true);
    clean(world);
  });

  it('leave a soldier the player has ordered where he is', () => {
    const v = quiet();
    const {world, at} = v;
    veterans(v);
    const sent = ofKind(world, UnitTypeId.ashigaru).map(u => u.id);
    orders(world, {
      kind: K.moveUnits,
      unitIds: sent,
      x: at.x + 8,
      y: at.y + 8,
      queue: false,
    });
    run(world, MINUTE);
    built(v, BuildingTypeId.watchtower, -8, 6);
    run(world, MINUTE);
    expect(ofKind(world, UnitTypeId.ashigaru).some(u => u.inside)).toBe(false);
  });

  it('leave a soldier who is told to stop on his way in', () => {
    const v = quiet();
    const {world} = v;
    veterans(v);
    built(v, BuildingTypeId.watchtower, -14, 6);
    run(world, 30);
    const ids = ofKind(world, UnitTypeId.ashigaru).map(u => u.id);
    orders(world, {kind: K.stopUnits, unitIds: ids});
    run(world, MINUTE);
    expect(ofKind(world, UnitTypeId.ashigaru).some(u => u.inside)).toBe(false);
    clean(world);
  });

  it('let a soldier on his way in finish a fight', () => {
    const v = quiet();
    const {world, at} = v;
    const mine = spawnUnit(
      world,
      UnitTypeId.ashigaru,
      0,
      at.x + 0.5,
      at.y + 8.5,
    );
    built(v, BuildingTypeId.watchtower, -14, 6);
    run(world, 30);
    // Another player's, a step away, who will not move.
    world.players.push({...world.players[0]!, id: 1});
    const foe = spawnUnit(world, UnitTypeId.ashigaru, 1, mine.x + 1, mine.y);
    const from = mine.x;
    run(world, 60);
    expect(mine.targetId).toBe(foe.id);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    // He stays at it, and does not walk on toward the tower to the west.
    expect(from - mine.x).toBeLessThan(2);
    expect(mine.inside).toBe(false);
  });

  it('turn their soldiers out when destroyed', () => {
    const v = quiet();
    const {world} = v;
    veterans(v);
    const tower = built(v, BuildingTypeId.watchtower, -8, 6);
    run(world, MINUTE);
    destroyBuilding(world, tower);
    run(world, 2);
    const soldiers = ofKind(world, UnitTypeId.ashigaru);
    expect(soldiers.some(u => u.inside)).toBe(false);
    expect(soldiers).toHaveLength(5);
    clean(world);
  });

  it('are kept full when asked, leaving carriers behind', () => {
    const v = quiet(14, {[GoodId.spear]: 20});
    const {world, hq} = v;
    built(v, BuildingTypeId.fort, -9, 6);
    built(v, BuildingTypeId.fort, -9, 10);
    orders(world, keep(hq));
    run(world, 3 * MINUTE);
    // Ten places, but only so many carriers to spare.
    const armed = ofKind(world, UnitTypeId.ashigaru);
    expect(armed).toHaveLength(14 - AUTO_ARM_SPARE_CARRIERS);
    expect(armed.every(u => u.inside)).toBe(true);
    expect(carriers(world)).toBe(AUTO_ARM_SPARE_CARRIERS);
    spawnSettlers(world, 0, v.at.x + 1, v.at.y + 5, 10);
    run(world, 3 * MINUTE);
    expect(ofKind(world, UnitTypeId.ashigaru)).toHaveLength(10);
    expect(goodCount(hq.stock, GoodId.spear)).toBe(10);
    clean(world);
  });

  it('are filled past an order that cannot be', () => {
    const v = quiet(14, {[GoodId.spear]: 20});
    const {world, hq} = v;
    built(v, BuildingTypeId.watchtower, -8, 6);
    // No sword, armour or horse: this one waits.
    orders(world, order(hq, UnitTypeId.samurai), keep(hq));
    run(world, 2 * MINUTE);
    expect(
      ofKind(world, UnitTypeId.ashigaru).filter(u => u.inside),
    ).toHaveLength(2);
    expect(hq.training).toEqual([UnitTypeId.samurai]);
  });

  it('can be filled from a castle, which has spears brought ahead', () => {
    const v = quiet(18, {[GoodId.spear]: 20});
    const {world} = v;
    const castle = built(v, BuildingTypeId.castle, -9, 8);
    const mark = markLedger(world);
    orders(world, keep(castle));
    run(world, 6 * MINUTE);
    // Its own ten places, as far as the carriers go.
    const inside = ofKind(world, UnitTypeId.ashigaru).filter(u => u.inside);
    expect(inside).toHaveLength(10);
    expect(carriers(world)).toBe(8);
    expect(castle.inputs[GoodId.spear] ?? 0).toBe(0);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('send nobody to be armed when there is no room for him', () => {
    const v = quiet(14, {[GoodId.spear]: 20});
    const {world, hq} = v;
    orders(world, keep(hq));
    run(world, MINUTE);
    expect(ofKind(world, UnitTypeId.ashigaru)).toHaveLength(0);
  });
});

describe('sake', () => {
  function manned(v: Village): Unit[] {
    for (let i = 0; i < 2; i++) {
      spawnUnit(
        v.world,
        UnitTypeId.ashigaru,
        0,
        v.at.x + i + 0.5,
        v.at.y + 8.5,
      );
    }
    built(v, BuildingTypeId.watchtower, -8, 6);
    return ofKind(v.world, UnitTypeId.ashigaru);
  }

  it('raises a garrison to rank 2, one cup a step', () => {
    const v = quiet(8, {[GoodId.sake]: 9});
    const {world, hq} = v;
    const soldiers = manned(v);
    const mark = markLedger(world);
    run(world, 5 * MINUTE);
    expect(soldiers.map(u => u.rank)).toEqual([2, 2]);
    expect(soldiers[0]!.maxHp).toBe(atRank(120, 2));
    expect(soldiers[0]!.hp).toBe(atRank(120, 2));
    expect(goodCount(hq.stock, GoodId.sake)).toBe(5);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('raises ashigaru to rank 3 once the seat holds a castle', () => {
    const v = quiet(8, {[GoodId.sake]: 9});
    const {world, hq} = v;
    const soldiers = manned(v);
    built(v, BuildingTypeId.castle, 6, 8);
    run(world, 6 * MINUTE);
    expect(soldiers.map(u => u.rank)).toEqual([3, 3]);
    expect(goodCount(hq.stock, GoodId.sake)).toBe(3);
  });
});

/** A smithy with a smith, fed, and what it forges from. */
function forge(v: Village): Building {
  const smithy = built(v, BuildingTypeId.smithy, -6, 0);
  smithy.inputs = {
    [GoodId.pigIron]: 4,
    [GoodId.charcoal]: 4,
    [GoodId.fish]: 2,
  };
  Object.assign(v.hq.stock, {
    [GoodId.pigIron]: 20,
    [GoodId.charcoal]: 20,
    [GoodId.fish]: 20,
  });
  man(v.world, smithy);
  return smithy;
}

describe('the smithy', () => {
  it('forges until what it is to keep is in store, then rests', () => {
    const v = quiet();
    const {world, hq} = v;
    delete hq.stock[GoodId.spear];
    const smithy = forge(v);
    run(world, 8 * MINUTE);
    // The default list: three spears, and nothing else.
    expect(goodCount(hq.stock, GoodId.spear)).toBe(3);
    expect(smithy.outputs).toEqual({});
    expect(smithy.status).toBe(Status.ok);
    expect(smithy.progress).toBe(0);
    clean(world);
  });

  it('keeps them in the order given', () => {
    const v = quiet();
    const {world, hq} = v;
    delete hq.stock[GoodId.spear];
    const smithy = forge(v);
    orders(world, {
      kind: K.setSmithyPriorities,
      targets: [
        {good: GoodId.armour, keep: 1},
        {good: GoodId.log, keep: 9},
        {good: GoodId.spear, keep: 1},
      ],
    });
    const list = world.players[0]!.smithy;
    expect(list.slice(0, 2)).toEqual([
      {good: GoodId.armour, keep: 1},
      {good: GoodId.spear, keep: 1},
    ]);
    expect(list).toHaveLength(SMITHY_DEFAULTS.length);
    // Counted from the forge's door on: a carrier may take a cycle to come.
    const made = (good: Parameters<typeof goodCount>[1]): number =>
      goodCount(hq.stock, good) + goodCount(smithy.outputs, good);
    runUntil(world, 4 * MINUTE, () => made(GoodId.armour) > 0);
    expect(made(GoodId.spear)).toBe(0);
    runUntil(world, 4 * MINUTE, () => goodCount(hq.stock, GoodId.spear) > 0);
    run(world, 3 * MINUTE);
    expect(goodCount(hq.stock, GoodId.armour)).toBe(1);
    expect(goodCount(hq.stock, GoodId.spear)).toBe(1);
    expect(smithy.progress).toBe(0);
  });

  it('forges a tool a post waits for before anything on its list', () => {
    const v = quiet();
    const {world, hq} = v;
    delete hq.stock[GoodId.spear];
    delete hq.stock[GoodId.axe];
    // The hut first, so that it has said what it lacks before the smith
    // starts.
    const hut = built(v, BuildingTypeId.woodcutter, -10, 4);
    const smithy = forge(v);
    // Spears are on its list and none is in store; the axe still comes
    // first.
    runUntil(world, 3 * MINUTE, () => totalGoods(smithy.outputs) > 0);
    expect(smithy.outputs).toEqual({[GoodId.axe]: 1});
    runUntil(world, 3 * MINUTE, () => hut.workerId >= 0);
    // And only the one.
    expect(hq.stock[GoodId.axe]).toBeUndefined();
    clean(world);
  });

  it('forges what a soldier on order lacks', () => {
    const v = quiet();
    const {world, hq} = v;
    delete hq.stock[GoodId.spear];
    forge(v);
    orders(
      world,
      {kind: K.setSmithyPriorities, targets: [{good: GoodId.spear, keep: 0}]},
      order(hq, UnitTypeId.ashigaru),
    );
    runUntil(world, 3 * MINUTE, () => hq.training.length === 0);
    run(world, 3 * MINUTE);
    expect(hq.stock[GoodId.spear]).toBeUndefined();
    expect(ofKind(world, UnitTypeId.ashigaru)).toHaveLength(1);
  });

  it('makes no matchlocks before tier III', () => {
    const v = quiet();
    const {world, hq} = v;
    forge(v);
    orders(world, {
      kind: K.setSmithyPriorities,
      targets: [{good: GoodId.matchlock, keep: 1}],
    });
    run(world, 4 * MINUTE);
    expect(hq.stock[GoodId.matchlock]).toBeUndefined();
    world.players[0]!.tier = Tier.province;
    runUntil(
      world,
      6 * MINUTE,
      () => goodCount(hq.stock, GoodId.matchlock) > 0,
    );
  });
});

describe('people and saving', () => {
  it('ticks on the same from a save taken in the middle of it all', () => {
    const v = village(14);
    const {world, hq} = v;
    Object.assign(hq.stock, {[GoodId.spear]: 4, [GoodId.sake]: 3});
    built(v, BuildingTypeId.watchtower, -8, 6);
    built(v, BuildingTypeId.castle, 8, 8);
    forge(v);
    orders(world, keep(hq), order(hq, UnitTypeId.ashigaru));
    for (let t = 0; t < 12; t++) {
      run(world, 97);
      const loaded = deserializeWorld(serializeWorld(world));
      run(world, 41);
      run(loaded, 41);
      expect(hashWorld(loaded), `at tick ${world.tick}`).toBe(hashWorld(world));
      clean(world);
    }
  });
});

describe('folded steel', () => {
  const GEAR: GoodAmounts = {
    [GoodId.sword]: 2,
    [GoodId.armour]: 2,
    [GoodId.horse]: 2,
  };

  /** A swordsmith of `owner`'s with the upgrade in. */
  function folding(v: Village, owner = 0, dx = 8): Building {
    const b = placeBuilding(
      v.world,
      BuildingTypeId.swordsmith,
      owner,
      v.at.x + dx,
      v.at.y,
      {built: true},
    );
    b.upgrades = [UpgradeId.foldedSteel];
    return b;
  }

  /** Arm one more at the headquarters and give him back. */
  function armed(v: Village, kind: UnitType = UnitTypeId.samurai): Unit {
    const {world, hq} = v;
    const before = new Set(ofKind(world, kind));
    orders(world, order(hq, kind));
    runUntil(world, MINUTE, () => hq.training.length === 0);
    return ofKind(world, kind).find(u => !before.has(u))!;
  }

  function expectRank(unit: Unit, rank: number): void {
    const hp = atRank(unitDef(unit.kind).hp, rank);
    expect(unit.rank).toBe(rank);
    expect(unit.hp).toBe(hp);
    expect(unit.maxHp).toBe(hp);
  }

  const buy = (b: Building): SimCommand => ({
    kind: K.upgrade,
    buildingId: b.id,
    upgrade: UpgradeId.foldedSteel,
  });

  it('starts a new samurai at rank 1, with swords it already had', () => {
    // The swords were in store before there was any swordsmith.
    const v = quiet(12, GEAR);
    folding(v);
    const mark = markLedger(v.world);
    expectRank(armed(v), 1);
    // One swordsmith serves them all.
    expectRank(armed(v), 1);
    expect(checkLedger(v.world, mark)).toEqual([]);
    clean(v.world);
  });

  it('leaves a samurai at rank 0 without it', () => {
    const v = quiet(12, GEAR);
    built(v, BuildingTypeId.swordsmith, 8, 0);
    expectRank(armed(v), 0);
  });

  it('ranks nobody but samurai', () => {
    const v = quiet();
    folding(v);
    expectRank(armed(v, UnitTypeId.ashigaru), 0);
  });

  it('serves only its owner', () => {
    const v = quiet(12, GEAR);
    folding(v, 1);
    expectRank(armed(v), 0);
  });

  it('ends with the swordsmith, and those armed keep their rank', () => {
    const v = quiet(12, GEAR);
    const smith = folding(v);
    const first = armed(v);
    destroyBuilding(v.world, smith);
    expectRank(armed(v), 0);
    expectRank(first, 1);
  });

  it('serves once it is installed, not while it is going in', () => {
    const v = quiet(12, {...GEAR, [GoodId.steel]: 4});
    built(v, BuildingTypeId.castle, 8, -8);
    const smith = built(v, BuildingTypeId.swordsmith, 8, 0);
    const second = built(v, BuildingTypeId.swordsmith, 8, 8);
    orders(v.world, buy(smith));
    expect(smith.needs).toEqual(upgradeDef(UpgradeId.foldedSteel).cost);
    // It is on its way to them all, so it cannot be paid for twice.
    orders(v.world, buy(second));
    expect(second.upgrade).toBe(0);
    expectRank(armed(v), 0);
    runUntil(v.world, 6 * MINUTE, () => smith.upgrades.length > 0);
    expect(second.upgrades).toEqual([UpgradeId.foldedSteel]);
    expectRank(armed(v), 1);
    orders(v.world, buy(second));
    expect(second.upgrade).toBe(0);
    // Losing the one that paid for it loses nothing while another stands.
    destroyBuilding(v.world, smith);
    orders(v.world, buy(second));
    expect(second.upgrade).toBe(0);
    expect(second.upgrades).toEqual([UpgradeId.foldedSteel]);
    clean(v.world);
  });

  it('goes into a swordsmith finished later', () => {
    const v = quiet(12, {
      [GoodId.log]: 3,
      [GoodId.stone]: 3,
      [GoodId.pigIron]: 1,
    });
    built(v, BuildingTypeId.castle, 8, -8);
    folding(v, 0, -8);
    const mark = markLedger(v.world);
    orders(
      v.world,
      buildCommand(BuildingTypeId.swordsmith, v.at.x + 8, v.at.y),
    );
    const site = [...v.world.buildings.values()].at(-1)!;
    expect(site.upgrades).toEqual([]);
    runUntil(v.world, 8 * MINUTE, () => site.state === State.built);
    expect(site.upgrades).toEqual([UpgradeId.foldedSteel]);
    expect(checkLedger(v.world, mark)).toEqual([]);
    clean(v.world);
  });

  it('goes into one built at once, and not into another seat’s', () => {
    const v = quiet(12);
    built(v, BuildingTypeId.castle, 8, -8);
    folding(v, 0, -8);
    const foreign = placeBuilding(
      v.world,
      BuildingTypeId.swordsmith,
      1,
      v.at.x + 8,
      v.at.y + 8,
      {built: true},
    );
    v.world.admin.instantBuild = true;
    orders(
      v.world,
      buildCommand(BuildingTypeId.swordsmith, v.at.x + 8, v.at.y),
    );
    const placed = [...v.world.buildings.values()].at(-1)!;
    expect(placed.upgrades).toEqual([UpgradeId.foldedSteel]);
    expect(foreign.upgrades).toEqual([]);
  });

  it('can be bought again once every swordsmith is lost', () => {
    const v = quiet(12);
    built(v, BuildingTypeId.castle, 8, -8);
    destroyBuilding(v.world, folding(v));
    const next = built(v, BuildingTypeId.swordsmith, 8, 8);
    orders(v.world, buy(next));
    expect(next.upgrade).toBe(UpgradeId.foldedSteel);
  });
});
