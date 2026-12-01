/**
 * Submission (hand-off section 11): the two-season rule, the answer, what a
 * vassal stops doing, what it sends, and all of it across a save.
 */
import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {goodCount} from '../defs/goods.ts';
import {
  PADDY_LOADS,
  PADDY_PLANT_TICKS,
  PADDY_REAP_TICKS,
  SEASON_TICKS,
} from '../defs/seasons.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as Ability from '../ids/abilityIdEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {
  Owner,
  PlayerKind as Kind,
  UnitTypeId as UnitKind,
} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  killUnit,
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {separate} from './separation.ts';
import {takeUpPost} from './staffing.ts';
import {
  armyStrength,
  countsAsDefeated,
  reapedRice,
  yearlyRice,
} from './submission.ts';

const {human, ai} = PlayerKind;
const {ashigaru, samurai, musketeer, settler} = UnitTypeId;

/** Where the play square starts: coordinates here are counted from it. */
const O = playMin(blankMap(64));

/** A flat world with these seats. */
function court(...kinds: Kind[]): World {
  const world = bareWorld(kinds.length);
  kinds.forEach((kind, i) => (world.players[i]!.kind = kind));
  return world;
}

function man(
  world: World,
  owner: Owner,
  x: number,
  y: number,
  kind: UnitKind = ashigaru,
): Unit {
  return spawnUnit(world, kind, owner, O + x + 0.5, O + y + 0.5);
}

/** `n` ashigaru for a seat, in its own corner, out of everybody's reach. */
function army(world: World, owner: Owner, n: number): Unit[] {
  const x = owner % 2 === 0 ? 2 : 40;
  const y = owner < 2 ? 2 : 40;
  return Array.from({length: n}, (_, i) => man(world, owner, x + i * 2, y));
}

/** A human at seat 0 who far outmatches the computer at seat 1: four
 * soldiers to one, and a harvest to none. */
function lopsided(...more: Kind[]): World {
  const world = court(human, ai, ...more);
  army(world, 0, 4);
  army(world, 1, 1);
  reapedRice(world, 0, 12);
  return world;
}

/** Run the last tick of the season under way, which is when seats are
 * measured. */
function endSeason(world: World): void {
  world.tick = Math.ceil((world.tick + 1) / SEASON_TICKS) * SEASON_TICKS - 1;
  run(world, 1);
}

function give(world: World, playerId: Owner, ...cmds: SimCommand[]): void {
  tickWorld(
    world,
    cmds.map(cmd => ({playerId, cmd})),
  );
}

const answer = (from: Owner, accept: boolean): SimCommand => ({
  kind: K.answerSubmission,
  from,
  accept,
});

/** Seat `vassal` offers itself to `lord` and is accepted, whatever the
 * measures say. */
function swear(world: World, vassal: Owner, lord: Owner): void {
  world.players[lord]!.offers.push(vassal);
  give(world, lord, answer(vassal, true));
  expect(world.players[vassal]!.lord).toBe(lord);
}

function offersMade(world: World): {playerId: number; from: number}[] {
  return world.pendingEvents.flatMap(e =>
    e.kind === Event.submissionOffered
      ? [{playerId: e.playerId, from: e.from}]
      : [],
  );
}

function built(
  world: World,
  owner: Owner,
  type: Building['type'],
  x: number,
  y: number,
): Building {
  return placeBuilding(world, type, owner, O + x, O + y, {built: true});
}

describe('what is measured', () => {
  it('counts the living soldiers by type and rank, wherever they are', () => {
    const world = court(human, ai);
    expect(armyStrength(world, 0)).toBe(0);
    man(world, 0, 1, 1, ashigaru);
    man(world, 0, 3, 1, musketeer);
    const rider = man(world, 0, 5, 1, samurai);
    man(world, 0, 7, 1, settler);
    man(world, 1, 30, 1, ashigaru);
    expect(armyStrength(world, 0)).toBe(1 + 2 + 3);
    rider.inside = true;
    expect(armyStrength(world, 0)).toBe(6);
    rider.rank = 2;
    expect(armyStrength(world, 0)).toBeGreaterThan(6);
    killUnit(world, rider);
    expect(armyStrength(world, 0)).toBe(3);
  });

  it('counts the rice of the last four seasons', () => {
    const world = court(human, ai);
    reapedRice(world, 0, 7);
    for (let season = 0; season < 3; season++) {
      endSeason(world);
      expect(yearlyRice(world, 0)).toBe(7);
    }
    reapedRice(world, 0, 5);
    expect(yearlyRice(world, 0)).toBe(12);
    endSeason(world);
    expect(yearlyRice(world, 0)).toBe(5);
  });
});

describe('the offer', () => {
  it('comes at the second end of season in a row, once', () => {
    const world = lopsided();
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([]);
    expect(offersMade(world)).toEqual([]);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([1]);
    expect(offersMade(world)).toEqual([{playerId: 0, from: 1}]);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([1]);
    expect(offersMade(world)).toHaveLength(1);
  });

  it('is judged only when a season ends', () => {
    const world = lopsided();
    run(world, 100);
    endSeason(world);
    run(world, SEASON_TICKS - 1);
    expect(world.players[0]!.offers).toEqual([]);
    run(world, 1);
    expect(world.players[0]!.offers).toEqual([1]);
  });

  it('needs both army and rice under a third, not at it', () => {
    // [human soldiers, computer soldiers, human rice, computer rice]
    const cases: [number, number, number, number, boolean][] = [
      [4, 1, 12, 3, true],
      [3, 1, 12, 0, false],
      [4, 1, 12, 4, false],
      [4, 2, 12, 0, false],
      [0, 0, 12, 0, false],
      [4, 0, 0, 0, false],
      [4, 0, 1, 0, true],
    ];
    for (const [mine, theirs, rice, theirRice, offered] of cases) {
      const world = court(human, ai);
      army(world, 0, mine);
      army(world, 1, theirs);
      reapedRice(world, 0, rice);
      reapedRice(world, 1, theirRice);
      endSeason(world);
      endSeason(world);
      expect(
        world.players[0]!.offers,
        `${mine}:${theirs} soldiers, ${rice}:${theirRice} rice`,
      ).toEqual(offered ? [1] : []);
    }
  });

  it('starts the count over after a season that was not weak enough', () => {
    const world = lopsided();
    endSeason(world);
    const reinforcements = army(world, 1, 3);
    endSeason(world);
    for (const u of reinforcements) killUnit(world, u);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([]);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([1]);
  });

  it('is withdrawn at an end of season that finds the rival strong again', () => {
    const world = lopsided();
    endSeason(world);
    endSeason(world);
    army(world, 1, 3);
    // It stands until the season ends.
    run(world, 20);
    expect(world.players[0]!.offers).toEqual([1]);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([]);
    give(world, 0, answer(1, true));
    expect(world.players[1]!.lord).toBe(NO_ID);
  });

  it('is made to humans only', () => {
    const world = court(ai, ai);
    army(world, 0, 4);
    reapedRice(world, 0, 12);
    endSeason(world);
    endSeason(world);
    expect(world.players.flatMap(p => p.offers)).toEqual([]);
    expect(offersMade(world)).toEqual([]);
  });

  it('goes to each human it holds for, and the first to accept is lord', () => {
    const world = lopsided(human);
    army(world, 2, 4);
    reapedRice(world, 2, 12);
    endSeason(world);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([1]);
    expect(world.players[2]!.offers).toEqual([1]);
    give(world, 2, answer(1, true));
    expect(world.players[1]!.lord).toBe(2);
    expect(world.players[0]!.offers).toEqual([]);
    give(world, 0, answer(1, true));
    expect(world.players[1]!.lord).toBe(2);
    endSeason(world);
    endSeason(world);
    expect(world.players.flatMap(p => p.offers)).toEqual([]);
  });
});

describe('the answer', () => {
  function offered(): World {
    const world = lopsided(human);
    endSeason(world);
    endSeason(world);
    return world;
  }

  it('can come only from the seat offered to', () => {
    const world = offered();
    give(world, 2, answer(1, true));
    give(world, 1, answer(1, true));
    give(world, 0, answer(2, true));
    give(world, 0, answer(0, true));
    expect(world.players.map(p => p.lord)).toEqual([NO_ID, NO_ID, NO_ID]);
    expect(world.players[0]!.offers).toEqual([1]);
  });

  it('accepting makes a vassal, which counts as defeated and plays on', () => {
    const world = offered();
    give(world, 0, answer(1, true));
    const vassal = world.players[1]!;
    expect(vassal.lord).toBe(0);
    expect(vassal.alive).toBe(true);
    expect(countsAsDefeated(vassal)).toBe(true);
    expect(countsAsDefeated(world.players[0]!)).toBe(false);
    expect(world.players[0]!.offers).toEqual([]);
  });

  it('refusing takes the offer away until two more weak seasons', () => {
    const world = offered();
    give(world, 0, answer(1, false));
    expect(world.players[0]!.offers).toEqual([]);
    expect(world.players[1]!.lord).toBe(NO_ID);
    expect(countsAsDefeated(world.players[1]!)).toBe(false);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([]);
    endSeason(world);
    expect(world.players[0]!.offers).toEqual([1]);
  });
});

describe('the end of fighting', () => {
  /** A soldier of each seat within reach of each other. */
  function atBlows(...more: Kind[]) {
    const world = court(human, ai, ...more);
    const mine = man(world, 0, 20, 20);
    const theirs = man(world, 1, 21, 20);
    return {world, mine, theirs};
  }

  it('ends a fight under way, both ways', () => {
    const {world, mine, theirs} = atBlows();
    run(world, 60);
    expect(mine.hp).toBeLessThan(mine.maxHp);
    expect(theirs.hp).toBeLessThan(theirs.maxHp);
    swear(world, 1, 0);
    const before = [mine.hp, theirs.hp];
    run(world, 200);
    expect([mine.hp, theirs.hp]).toEqual(before);
    expect(mine.targetId).toBe(NO_ID);
    expect(theirs.targetId).toBe(NO_ID);
  });

  it('holds whatever the vassal or its lord orders', () => {
    const {world, mine, theirs} = atBlows(human);
    const stranger = man(world, 2, 50, 50);
    swear(world, 1, 0);
    const near = {x: O + 20, y: O + 20, queue: false};
    for (const [seat, unit, foe] of [
      [1, theirs, mine],
      [0, mine, theirs],
    ] as const) {
      give(world, seat, {
        kind: K.attackTarget,
        unitIds: [unit.id],
        targetId: foe.id,
      });
      give(world, seat, {
        kind: K.attackMove,
        unitIds: [unit.id],
        ...near,
        half: false,
      });
      run(world, 100);
      give(world, seat, {kind: K.holdPosition, unitIds: [unit.id]});
      run(world, 100);
    }
    give(world, 1, {
      kind: K.patrol,
      unitIds: [theirs.id],
      ...near,
    });
    run(world, 100);
    expect(mine.hp).toBe(mine.maxHp);
    expect(theirs.hp).toBe(theirs.maxHp);
    expect(stranger.hp).toBe(stranger.maxHp);
  });

  it('leaves a vassal away from its town open to a third seat', () => {
    const world = court(human, ai, human);
    const theirs = man(world, 1, 21, 20);
    swear(world, 1, 0);
    const stranger = man(world, 2, 20, 20);
    run(world, 100);
    expect(theirs.hp).toBeLessThan(theirs.maxHp);
    expect(stranger.hp).toBe(stranger.maxHp);
    give(world, 1, {
      kind: K.attackTarget,
      unitIds: [theirs.id],
      targetId: stranger.id,
    });
    run(world, 100);
    expect(stranger.hp).toBe(stranger.maxHp);
  });

  it('takes down a spear wall and gives up an assault', () => {
    const world = court(human, ai);
    const hq = built(world, 1, BuildingTypeId.headquarters, 30, 30);
    const attacker = man(world, 0, 28, 31);
    const braced = man(world, 1, 10, 10);
    give(world, 1, {
      kind: K.useAbility,
      unitIds: [braced.id],
      ability: Ability.spearWall,
      x: 0,
      y: 0,
    });
    give(world, 0, {
      kind: K.attackTarget,
      unitIds: [attacker.id],
      targetId: hq.id,
    });
    run(world, 100);
    expect(attacker.order).toBe(Order.attack);
    expect(hq.hp).toBeLessThan(hq.maxHp);
    expect(braced.abilityOn).toBe(true);
    swear(world, 1, 0);
    expect(braced.abilityOn).toBe(false);
    expect(braced.order).toBe(Order.none);
    const hp = hq.hp;
    run(world, 100);
    expect(hq.hp).toBe(hp);
    expect(attacker.order).toBe(Order.none);
    // Ordered at it again, the lord's soldier only walks.
    give(world, 0, {
      kind: K.attackTarget,
      unitIds: [attacker.id],
      targetId: hq.id,
    });
    give(world, 0, {
      kind: K.attackMove,
      unitIds: [attacker.id],
      x: hq.x + 1,
      y: hq.y + 1,
      queue: false,
      half: false,
    });
    run(world, 100);
    expect(hq.hp).toBe(hp);
  });

  it('takes no order that names the other side', () => {
    const world = court(human, ai);
    const mine = man(world, 0, 10, 20);
    // Both in sight, so that the fog is not what turns the orders away.
    const theirs = man(world, 1, 15, 20, settler);
    const theirHq = built(world, 1, BuildingTypeId.headquarters, 13, 22);
    swear(world, 1, 0);
    give(world, 0, {
      kind: K.moveUnits,
      unitIds: [mine.id],
      x: O + 10,
      y: O + 25,
      queue: false,
    });
    // Neither the vassal's man nor its walls can be named, so the walk
    // under way is left alone.
    for (const targetId of [theirs.id, theirHq.id]) {
      give(world, 0, {kind: K.attackTarget, unitIds: [mine.id], targetId});
      expect(mine.order).toBe(Order.move);
    }
    run(world, 200);
    expect([Math.floor(mine.x) - O, Math.floor(mine.y) - O]).toEqual([10, 25]);
    // A click on the vassal's walls is a walk to them.
    give(world, 0, {
      kind: K.attackMove,
      unitIds: [mine.id],
      x: theirHq.x + 1,
      y: theirHq.y + 1,
      queue: false,
      half: false,
    });
    expect(mine.order).toBe(Order.attackMove);
    run(world, 300);
    expect(mine.order).toBe(Order.none);
    expect(theirHq.hp).toBe(theirHq.maxHp);
  });

  it("keeps a vassal's volley in its barrel", () => {
    const world = court(human, ai);
    const gun = man(world, 1, 20, 20, musketeer);
    gun.ammo = 5;
    const mine = man(world, 0, 25, 20, settler);
    swear(world, 1, 0);
    give(world, 1, {
      kind: K.useAbility,
      unitIds: [gun.id],
      ability: Ability.volley,
      x: Math.floor(mine.x),
      y: Math.floor(mine.y),
    });
    run(world, 100);
    expect(gun.ammo).toBe(5);
    expect(mine.hp).toBe(mine.maxHp);
    const tower = built(world, 0, BuildingTypeId.watchtower, 20, 25);
    give(world, 1, {
      kind: K.useAbility,
      unitIds: [gun.id],
      ability: Ability.volley,
      x: tower.x,
      y: tower.y,
    });
    run(world, 100);
    expect(gun.ammo).toBe(5);
    expect(tower.hp).toBe(tower.maxHp);
  });

  it('silences the walls between a lord and its vassal', () => {
    const world = court(human, ai);
    for (const [owner, x] of [
      [0, 10],
      [1, 40],
    ] as const) {
      const tower = built(world, owner, BuildingTypeId.watchtower, x, 20);
      const gun = man(world, owner, x, 18, musketeer);
      gun.ammo = 5;
      gun.inside = true;
      gun.homeId = tower.id;
    }
    swear(world, 1, 0);
    // A man of the other side under each tower, who will not fight either.
    const underMine = man(world, 1, 10, 23, settler);
    const underTheirs = man(world, 0, 40, 23, settler);
    const soldiers = [man(world, 1, 12, 23), man(world, 0, 42, 23)];
    run(world, 200);
    for (const u of [underMine, underTheirs, ...soldiers]) {
      expect(u.hp).toBe(u.maxHp);
    }
  });

  it('lays no siege between them', () => {
    const world = court(human, ai);
    const mine = built(world, 0, BuildingTypeId.castle, 10, 10);
    const theirs = built(world, 1, BuildingTypeId.castle, 40, 40);
    swear(world, 1, 0);
    man(world, 1, 10, 13);
    man(world, 0, 40, 43);
    run(world, 200);
    expect(mine.hp).toBe(mine.maxHp);
    expect(theirs.hp).toBe(theirs.maxHp);
  });

  it('makes way between them as within one side', () => {
    const meet = (peace: boolean) => {
      const world = court(human, ai);
      if (peace) swear(world, 1, 0);
      const walker = man(world, 0, 20, 20);
      const stander = man(world, 1, 20, 20);
      stander.x += 0.3;
      walker.path = [(O + 20) * world.map.size + O + 25];
      const held = separate(world).size;
      return {held, apart: Math.abs(stander.x - walker.x)};
    };
    // An enemy standing its ground is a wall, and the walker is put back
    // outside it at once.
    const enemies = meet(false);
    expect(enemies.held).toBe(1);
    expect(enemies.apart).toBeGreaterThanOrEqual(0.59);
    // At peace it is only a soft push, a little each tick.
    const friends = meet(true);
    expect(friends.held).toBe(0);
    expect(friends.apart).toBeGreaterThan(0.3);
    expect(friends.apart).toBeLessThan(0.5);
  });
});

describe('a vassal defending its town', () => {
  /** Seat 1 serves seat 0 and seat 2 is nobody's friend. The vassal's
   * headquarters covers x 30..32, so its town reaches west to x 20. */
  function town() {
    const world = court(human, ai, human);
    const hq = built(world, 1, BuildingTypeId.headquarters, 30, 30);
    swear(world, 1, 0);
    return {world, hq};
  }

  const volleyAt = (gun: Unit, x: number, y: number): SimCommand => ({
    kind: K.useAbility,
    unitIds: [gun.id],
    ability: Ability.volley,
    x: Math.floor(x),
    y: Math.floor(y),
  });

  it("fights a third seat's soldiers near its buildings", () => {
    const {world} = town();
    const guard = man(world, 1, 26, 31);
    const raider = man(world, 2, 25, 31);
    run(world, 100);
    expect(raider.hp).toBeLessThan(raider.maxHp);
    expect(guard.hp).toBeLessThan(guard.maxHp);
  });

  it('does not strike back away from them, a site of its own or not', () => {
    const {world} = town();
    // Nothing unfinished is a town to defend: a site laid far off would
    // otherwise take the fight with it.
    placeBuilding(world, BuildingTypeId.woodcutter, 1, O + 8, O + 10);
    const stray = man(world, 1, 6, 10);
    const raider = man(world, 2, 5, 10);
    run(world, 100);
    expect(stray.hp).toBeLessThan(stray.maxHp);
    expect(raider.hp).toBe(raider.maxHp);
    expect(stray.targetId).toBe(NO_ID);
  });

  it('lets go of whoever leaves, and follows no further', () => {
    const {world} = town();
    const guard = man(world, 1, 26, 31);
    const raider = man(world, 2, 24, 31);
    run(world, 5);
    expect(guard.targetId).toBe(raider.id);
    give(world, 2, {
      kind: K.moveUnits,
      unitIds: [raider.id],
      x: O + 3,
      y: O + 31,
      queue: false,
    });
    run(world, 400);
    expect(raider.x).toBeLessThan(O + 5);
    expect(guard.targetId).toBe(NO_ID);
    expect(guard.x).toBeGreaterThan(O + 18);
  });

  it('never turns on a foe outside its town that bars its way', () => {
    const {world} = town();
    const guard = man(world, 1, 15, 31);
    // One intruder just inside the town, and one standing just outside it,
    // in the way.
    const intruder = man(world, 2, 20, 31);
    const barrier = man(world, 2, 17, 31);
    give(world, 2, {
      kind: K.holdPosition,
      unitIds: [intruder.id, barrier.id],
    });
    let targeted = false;
    for (let t = 0; t < 100; t++) {
      run(world, 1);
      targeted ||= guard.targetId === barrier.id;
    }
    expect(targeted).toBe(false);
    expect(barrier.hp).toBe(barrier.maxHp);
  });

  it("leaves a third seat's workers and walls alone, ordered or not", () => {
    const {world} = town();
    const tower = built(world, 2, BuildingTypeId.watchtower, 22, 31);
    const worker = man(world, 2, 25, 33, settler);
    const soldier = man(world, 1, 24, 32);
    const gun = man(world, 1, 26, 33, musketeer);
    gun.ammo = 5;
    run(world, 100);
    for (const targetId of [tower.id, worker.id]) {
      give(world, 1, {
        kind: K.attackTarget,
        unitIds: [soldier.id],
        targetId,
      });
      run(world, 100);
    }
    for (const at of [tower, worker]) {
      give(world, 1, volleyAt(gun, at.x, at.y));
      run(world, 100);
    }
    expect(tower.hp).toBe(tower.maxHp);
    expect(worker.hp).toBe(worker.maxHp);
    expect(gun.ammo).toBe(5);
  });

  it('volleys a soldier in its town, and fires on one from its walls', () => {
    const {world} = town();
    const gun = man(world, 1, 25, 25, musketeer);
    gun.ammo = 5;
    const raider = man(world, 2, 25, 29, samurai);
    give(world, 1, volleyAt(gun, raider.x, raider.y));
    run(world, 2);
    expect(gun.ammo).toBe(4);

    const {world: other} = town();
    const tower = built(other, 1, BuildingTypeId.watchtower, 30, 20);
    const lookout = man(other, 1, 30, 18, musketeer);
    lookout.ammo = 5;
    lookout.inside = true;
    lookout.homeId = tower.id;
    man(other, 2, 25, 20, samurai);
    run(other, 20);
    expect(lookout.ammo).toBeLessThan(5);
  });

  it('besieges nobody, and can itself be besieged by a third seat', () => {
    const {world} = town();
    const theirCastle = built(world, 2, BuildingTypeId.castle, 22, 40);
    const ownCastle = built(world, 1, BuildingTypeId.castle, 40, 40);
    man(world, 1, 22, 43);
    man(world, 2, 40, 43);
    run(world, 200);
    expect(theirCastle.hp).toBe(theirCastle.maxHp);
    expect(ownCastle.hp).toBeLessThan(ownCastle.maxHp);
  });

  it('is at peace with another vassal of its lord', () => {
    const world = court(human, ai, ai);
    built(world, 1, BuildingTypeId.headquarters, 30, 30);
    built(world, 2, BuildingTypeId.headquarters, 20, 30);
    swear(world, 1, 0);
    swear(world, 2, 0);
    const one = man(world, 1, 27, 31);
    const two = man(world, 2, 26, 31);
    run(world, 200);
    expect(one.hp).toBe(one.maxHp);
    expect(two.hp).toBe(two.maxHp);
  });
});

/** A computer seat's manned paddy, and both seats' headquarters. Nobody is
 * recruited or sent hauling, so the rice stays where it is put. */
function farmed() {
  const world = court(human, ai);
  const lordHq = built(world, 0, BuildingTypeId.headquarters, 5, 5);
  const vassalHq = built(world, 1, BuildingTypeId.headquarters, 40, 40);
  lordHq.paused = true;
  vassalHq.paused = true;
  const paddy = built(world, 1, BuildingTypeId.ricePaddy, 30, 30);
  const door = doorTile(footprintOf(paddy), paddy.facing);
  const farmer = spawnUnit(world, settler, 1, door.x + 0.5, door.y + 0.5);
  takeUpPost(world, farmer, paddy);
  return {world, lordHq, vassalHq, paddy};
}

/** Plant in spring, then reap the whole field in autumn. */
function harvest(world: World): void {
  run(world, PADDY_PLANT_TICKS + 2);
  world.tick = 2 * SEASON_TICKS;
  run(world, PADDY_REAP_TICKS + 20);
}

describe('the tribute', () => {
  it("sends a fifth of a vassal's harvest to the lord's headquarters", () => {
    const {world, lordHq, paddy} = farmed();
    swear(world, 1, 0);
    const mark = markLedger(world);
    harvest(world);
    const sent = goodCount(lordHq.stock, GoodId.rice);
    expect(sent).toBe(Math.floor(PADDY_LOADS * 0.2));
    expect(paddy.outputs).toEqual({
      [GoodId.rice]: PADDY_LOADS - sent,
      [GoodId.straw]: PADDY_LOADS,
    });
    // The vassal grew it all.
    expect(yearlyRice(world, 1)).toBe(PADDY_LOADS);
    expect(yearlyRice(world, 0)).toBe(0);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('takes nothing from a seat that has no lord', () => {
    const {world, lordHq, paddy} = farmed();
    harvest(world);
    expect(goodCount(lordHq.stock, GoodId.rice)).toBe(0);
    expect(goodCount(paddy.outputs, GoodId.rice)).toBe(PADDY_LOADS);
  });

  it('carries the fraction over, so that every fifth rice goes', () => {
    const {world, lordHq} = farmed();
    swear(world, 1, 0);
    const kept = Array.from({length: 10}, () => reapedRice(world, 1, 1));
    expect(kept).toEqual([1, 1, 1, 1, 0, 1, 1, 1, 1, 0]);
    expect(goodCount(lordHq.stock, GoodId.rice)).toBe(2);
  });

  it('goes to another store of the lord that takes rice', () => {
    const world = court(human, ai);
    const granary = built(world, 0, BuildingTypeId.granary, 10, 10);
    swear(world, 1, 0);
    expect(reapedRice(world, 1, 5)).toBe(4);
    expect(goodCount(granary.stock, GoodId.rice)).toBe(1);
  });

  it('stays with the vassal while the lord has nowhere to put it', () => {
    const world = court(human, ai);
    swear(world, 1, 0);
    expect(reapedRice(world, 1, 10)).toBe(10);
  });
});

describe('across a save', () => {
  /** The world and a loaded copy of it, both run on through `then`. */
  function bothWays(world: World, then: (w: World) => void): World {
    const loaded = deserializeWorld(serializeWorld(world));
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    then(world);
    then(loaded);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    return loaded;
  }

  it('keeps the count and the harvest', () => {
    const world = lopsided();
    endSeason(world);
    const loaded = bothWays(world, endSeason);
    expect(loaded.players[0]!.offers).toEqual([1]);
    expect(yearlyRice(loaded, 0)).toBe(12);
  });

  it('keeps a waiting offer', () => {
    const world = lopsided();
    endSeason(world);
    endSeason(world);
    const loaded = bothWays(world, w => give(w, 0, answer(1, true)));
    expect(loaded.players[1]!.lord).toBe(0);
  });

  it('keeps the vassal, its peace and the fraction owed', () => {
    const {world, lordHq} = farmed();
    swear(world, 1, 0);
    reapedRice(world, 1, 3);
    const loaded = bothWays(world, w => {
      reapedRice(w, 1, 2);
      run(w, 20);
    });
    expect(loaded.players[1]!.lord).toBe(0);
    expect(goodCount(loaded.buildings.get(lordHq.id)!.stock, GoodId.rice)).toBe(
      1,
    );
  });
});
