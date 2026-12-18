/**
 * How a match ends (hand-off section 11): conquest, surrender, prestige and
 * its countdown, the conquest-only setting, and all of it across a save.
 */
import {describe, expect, it} from 'vitest';
import {AiSeats} from '../aiSeats.ts';
import {createWorld} from '../create.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {
  PRESTIGE_COUNTDOWN_TICKS,
  PRESTIGE_GOAL,
  PRESTIGE_PER_RANK4_SAMURAI,
} from '../defs/prestige.ts';
import {minutes} from '../defs/time.ts';
import {hashWorld} from '../hash.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Match from '../ids/matchStateEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner, UnitTypeId as UnitKind} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  isDead,
  killUnit,
  placeBuilding,
  spawnUnit,
  type Building,
  type World,
} from '../world.ts';
import {promote} from './ranks.ts';

const O = playMin(blankMap(64));

function built(
  world: World,
  owner: Owner,
  type: Building['type'],
  x: number,
  y: number,
): Building {
  return placeBuilding(world, type, owner, O + x, O + y, {built: true});
}

/** Seats with a headquarters each, in their own corners. */
function match(seats: number): {world: World; hqs: Building[]} {
  const world = bareWorld(seats);
  const hqs = Array.from({length: seats}, (_, i) =>
    built(
      world,
      i,
      BuildingTypeId.headquarters,
      i % 2 === 0 ? 4 : 48,
      i < 2 ? 4 : 48,
    ),
  );
  run(world, 1);
  return {world, hqs};
}

function castle(world: World, owner: Owner, n = 0): Building {
  return built(world, owner, BuildingTypeId.castle, 16 + 4 * owner, 24 + 4 * n);
}

function eventsOf<K extends number>(world: World, kind: K) {
  return world.pendingEvents.filter(e => e.kind === kind);
}

const over = (world: World) => world.outcome.state === Match.over;

describe('conquest', () => {
  it('eliminates a seat with neither headquarters nor castle', () => {
    const {world, hqs} = match(3);
    const woodcutter = built(world, 1, BuildingTypeId.woodcutter, 30, 8);
    const man = spawnUnit(world, UnitTypeId.ashigaru, 1, O + 30.5, O + 20.5);
    destroyBuilding(world, hqs[1]!);
    run(world, 1);
    const fallen = world.players[1]!;
    expect(fallen.alive).toBe(false);
    expect(fallen.surrendered).toBe(false);
    expect(fallen.fallenTick).toBeGreaterThan(0);
    expect(isDead(man)).toBe(true);
    expect(world.buildings.has(woodcutter.id)).toBe(false);
    expect(eventsOf(world, Event.playerDefeated)).toMatchObject([
      {playerId: -1, loser: 1},
    ]);
    // Two others still stand.
    expect(over(world)).toBe(false);
    expect(checkInvariants(world).violations).toEqual([]);
  });

  it('spares a seat that keeps a finished castle, not one being built', () => {
    const {world, hqs} = match(2);
    const keep = castle(world, 1);
    destroyBuilding(world, hqs[1]!);
    run(world, 1);
    expect(world.players[1]!.alive).toBe(true);
    keep.state = BuildingState.site;
    run(world, 1);
    expect(world.players[1]!.alive).toBe(false);
  });

  it('lets the last seat standing win, once', () => {
    const {world, hqs} = match(3);
    destroyBuilding(world, hqs[0]!);
    destroyBuilding(world, hqs[2]!);
    run(world, 1);
    expect(world.outcome).toMatchObject({state: Match.over, winner: 1});
    run(world, 20);
    expect(eventsOf(world, Event.matchOver)).toMatchObject([{winner: 1}]);
  });

  it('ends with no winner when the last two fall together', () => {
    const {world, hqs} = match(2);
    for (const hq of hqs) destroyBuilding(world, hq);
    run(world, 1);
    expect(world.outcome).toMatchObject({state: Match.over, winner: NO_ID});
  });

  it('counts a vassal as defeated, and frees the vassals of the fallen', () => {
    const {world, hqs} = match(3);
    world.players[1]!.lord = 0;
    run(world, 1);
    expect(over(world)).toBe(false);
    destroyBuilding(world, hqs[0]!);
    run(world, 1);
    expect(world.players[1]!.lord).toBe(NO_ID);
    expect(over(world)).toBe(false);
    world.players[2]!.lord = 1;
    run(world, 1);
    expect(world.outcome).toMatchObject({state: Match.over, winner: 1});
  });

  it('withdraws the offers of and to a fallen seat', () => {
    const {world, hqs} = match(3);
    world.players[0]!.offers.push(2);
    destroyBuilding(world, hqs[2]!);
    run(world, 1);
    expect(world.players[0]!.offers).toEqual([]);
  });

  it('does not beat a seat that never had a seat of power', () => {
    const world = bareWorld(2);
    run(world, 10);
    expect(world.players.map(p => p.alive)).toEqual([true, true]);
    expect(over(world)).toBe(false);
  });

  it('leaves a match of one seat running', () => {
    const {world} = match(1);
    run(world, 10);
    expect(over(world)).toBe(false);
  });
});

describe('surrender', () => {
  const surrender = (world: World, playerId: Owner) =>
    tickWorld(world, [{playerId, cmd: {kind: K.surrender}}]);

  it('takes the seat out and gives the other the match', () => {
    const {world} = match(2);
    surrender(world, 0);
    expect(world.players[0]).toMatchObject({alive: false, surrendered: true});
    expect(world.outcome).toMatchObject({state: Match.over, winner: 1});
    expect([...world.buildings.values()].every(b => b.owner === 1)).toBe(true);
  });

  it('ends a match of one seat with no winner', () => {
    const {world} = match(1);
    surrender(world, 0);
    expect(world.outcome).toMatchObject({state: Match.over, winner: NO_ID});
  });

  it('changes nothing once the match is decided', () => {
    const {world} = match(2);
    surrender(world, 0);
    surrender(world, 1);
    expect(world.players[1]!.alive).toBe(true);
    expect(world.outcome.winner).toBe(1);
  });
});

describe('prestige', () => {
  it('gives 20 for each samurai at rank 4, once each', () => {
    const {world} = match(2);
    const rider = spawnUnit(world, UnitTypeId.samurai, 0, O + 20.5, O + 20.5);
    const spear = spawnUnit(world, UnitTypeId.ashigaru, 0, O + 22.5, O + 20.5);
    spear.rank = 4;
    rider.rank = 3;
    run(world, 2);
    expect(world.players[0]!.prestige).toBe(0);
    promote(rider);
    run(world, 50);
    expect(world.players[0]!.prestige).toBe(PRESTIGE_PER_RANK4_SAMURAI);
    killUnit(world, rider);
    run(world, 200);
    expect(world.players[0]!.prestige).toBe(PRESTIGE_PER_RANK4_SAMURAI);
  });

  it('gives one a minute for each castle, in whole points', () => {
    const {world} = match(2);
    castle(world, 0, 0);
    castle(world, 0, 1);
    castle(world, 1);
    run(world, minutes(1) - 1);
    expect(world.players.map(p => p.prestige)).toEqual([1, 0]);
    run(world, 1);
    expect(world.players.map(p => p.prestige)).toEqual([2, 1]);
    run(world, minutes(2));
    expect(world.players.map(p => p.prestige)).toEqual([6, 3]);
  });
});

describe('the countdown', () => {
  /** Seat 0 at the goal with a castle, and its countdown announced. */
  function counting(seats = 2): World {
    const {world} = match(seats);
    castle(world, 0);
    world.players[0]!.prestige = PRESTIGE_GOAL;
    run(world, 1);
    return world;
  }
  const runOut = (world: World) =>
    run(world, world.outcome.countdownEnd - world.tick);

  it('starts at the goal, is told to everyone, and wins five minutes on', () => {
    const world = counting();
    const {countdownBy, countdownEnd} = world.outcome;
    expect(countdownBy).toBe(0);
    expect(countdownEnd).toBe(world.tick - 1 + PRESTIGE_COUNTDOWN_TICKS);
    expect(eventsOf(world, Event.prestigeCountdown)).toMatchObject([
      {playerId: -1, leader: 0, endTick: countdownEnd},
    ]);
    runOut(world);
    expect(over(world)).toBe(false);
    run(world, 1);
    expect(world.outcome).toMatchObject({
      state: Match.over,
      winner: 0,
      countdownBy: 0,
    });
  });

  it('does not start below the goal, or on a shared lead', () => {
    const {world} = match(2);
    world.players[0]!.prestige = PRESTIGE_GOAL - 1;
    run(world, 5);
    expect(world.outcome.countdownBy).toBe(NO_ID);
    world.players[0]!.prestige = PRESTIGE_GOAL;
    world.players[1]!.prestige = PRESTIGE_GOAL;
    run(world, 5);
    expect(world.outcome.countdownBy).toBe(NO_ID);
  });

  it('lapses if the lead is lost, and passes to the new leader', () => {
    const world = counting();
    castle(world, 1);
    world.players[1]!.prestige = PRESTIGE_GOAL + 100;
    run(world, 10);
    // Only the end is judged.
    expect(world.outcome.countdownBy).toBe(0);
    runOut(world);
    run(world, 1);
    expect(over(world)).toBe(false);
    expect(world.outcome.countdownBy).toBe(1);
    runOut(world);
    run(world, 1);
    expect(world.outcome.winner).toBe(1);
  });

  it('lapses without a castle, and waits for one to start again', () => {
    const world = counting();
    const keep = [...world.buildings.values()].find(
      b => b.type === BuildingTypeId.castle,
    )!;
    destroyBuilding(world, keep);
    runOut(world);
    run(world, 100);
    expect(over(world)).toBe(false);
    expect(world.outcome.countdownBy).toBe(NO_ID);
    castle(world, 0, 1);
    run(world, 1);
    expect(world.outcome.countdownBy).toBe(0);
  });

  it('is called off when its seat is eliminated', () => {
    const world = counting(3);
    tickWorld(world, [{playerId: 0, cmd: {kind: K.surrender}}]);
    expect(world.outcome.countdownBy).toBe(NO_ID);
    expect(over(world)).toBe(false);
  });

  it('is not what won when conquest ends the match first', () => {
    const world = counting();
    tickWorld(world, [{playerId: 1, cmd: {kind: K.surrender}}]);
    expect(world.outcome).toMatchObject({
      state: Match.over,
      winner: 0,
      countdownBy: NO_ID,
    });
  });

  it('never starts under conquest only, though prestige is counted', () => {
    const {world} = match(2);
    world.outcome.conquestOnly = true;
    castle(world, 0);
    world.players[0]!.prestige = PRESTIGE_GOAL;
    run(world, minutes(1));
    expect(world.outcome.countdownBy).toBe(NO_ID);
    expect(world.players[0]!.prestige).toBe(PRESTIGE_GOAL + 1);
  });

  it('is taken from the match setting', () => {
    const players = [{kind: PlayerKind.human}];
    expect(createWorld({seed: 1, players}).outcome.conquestOnly).toBe(false);
    expect(
      createWorld({seed: 1, players, conquestOnly: true}).outcome.conquestOnly,
    ).toBe(true);
  });

  it('goes on the same from a save', () => {
    const world = counting();
    const rider = spawnUnit(world, UnitTypeId.samurai, 0, O + 20.5, O + 20.5);
    rider.rank = 4;
    run(world, 700);
    const loaded = deserializeWorld(serializeWorld(world));
    for (const w of [world, loaded]) run(w, PRESTIGE_COUNTDOWN_TICKS);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    expect(loaded.outcome.winner).toBe(0);
  });
});

describe('the deadline', () => {
  /** Two seats whose match falls due in `ticks`: it is judged on the tick
   * after, as a countdown's end is. */
  function due(ticks: number): World {
    const {world} = match(2);
    world.outcome.deadline = world.tick + ticks;
    return world;
  }

  it('is taken from the match setting, in minutes from the start', () => {
    const players = [{kind: PlayerKind.human}, {kind: PlayerKind.ai}];
    expect(createWorld({seed: 1, players}).outcome.deadline).toBe(NO_ID);
    expect(
      createWorld({seed: 1, players, deadlineMinutes: 45}).outcome.deadline,
    ).toBe(minutes(45));
  });

  it('is no setting of a match that prestige cannot win', () => {
    const players = [{kind: PlayerKind.human}, {kind: PlayerKind.ai}];
    const world = createWorld({
      seed: 1,
      players,
      conquestOnly: true,
      deadlineMinutes: 45,
    });
    expect(world.outcome.deadline).toBe(NO_ID);
  });

  it('gives the match to the prestige leader when it falls due', () => {
    const world = due(10);
    world.players[0]!.prestige = 30;
    world.players[1]!.prestige = 10;
    run(world, 10);
    expect(over(world)).toBe(false);
    run(world, 1);
    expect(world.outcome).toMatchObject({
      state: Match.over,
      winner: 0,
      byDeadline: true,
      countdownBy: NO_ID,
    });
    expect(eventsOf(world, Event.matchOver)).toMatchObject([{winner: 0}]);
  });

  it('breaks a tie on prestige by the stronger army', () => {
    const world = due(10);
    world.players[0]!.prestige = 30;
    world.players[1]!.prestige = 30;
    spawnUnit(world, UnitTypeId.ashigaru, 1, O + 40.5, O + 40.5);
    run(world, 11);
    expect(world.outcome).toMatchObject({winner: 1, byDeadline: true});
  });

  it('ends with no winner when prestige and armies are both even', () => {
    const world = due(10);
    world.players[0]!.prestige = 30;
    world.players[1]!.prestige = 30;
    run(world, 11);
    expect(world.outcome).toMatchObject({
      state: Match.over,
      winner: NO_ID,
      byDeadline: true,
    });
  });

  it('ties equal armies, whatever order their soldiers came in', () => {
    const world = due(10);
    world.players[0]!.prestige = 30;
    world.players[1]!.prestige = 30;
    const A = UnitTypeId.ashigaru;
    const S = UnitTypeId.samurai;
    const M = UnitTypeId.musketeer;
    // The same six soldiers, two of them listed the other way round: summed
    // as they come, the two armies differ in the last bit.
    const army: [UnitKind, number][][] = [
      [
        [A, 1],
        [S, 2],
        [M, 3],
        [A, 2],
        [S, 4],
        [A, 0],
      ],
      [
        [A, 1],
        [S, 2],
        [A, 2],
        [M, 3],
        [S, 4],
        [A, 0],
      ],
    ];
    army.forEach((soldiers, owner) =>
      soldiers.forEach(([kind, rank], i) => {
        const u = spawnUnit(
          world,
          kind,
          owner,
          O + 30.5 + i,
          O + 30.5 + 4 * owner,
        );
        u.rank = rank;
      }),
    );
    run(world, 11);
    expect(world.outcome).toMatchObject({winner: NO_ID, byDeadline: true});
  });

  it('is no setting of a match of one seat', () => {
    const players = [{kind: PlayerKind.human}];
    expect(
      createWorld({seed: 1, players, deadlineMinutes: 45}).outcome.deadline,
    ).toBe(NO_ID);
  });

  it('passes over a vassal, whatever its prestige', () => {
    const {world} = match(3);
    world.outcome.deadline = world.tick + 10;
    world.players[0]!.prestige = 10;
    world.players[1]!.prestige = 5;
    world.players[2]!.prestige = 99;
    world.players[2]!.lord = 1;
    run(world, 11);
    expect(world.outcome).toMatchObject({winner: 0, byDeadline: true});
  });

  it('gives a running countdown no say: the lead at the deadline wins', () => {
    const world = due(10);
    castle(world, 0);
    world.players[0]!.prestige = PRESTIGE_GOAL;
    run(world, 1);
    expect(world.outcome.countdownBy).toBe(0);
    world.players[1]!.prestige = PRESTIGE_GOAL + 50;
    run(world, 10);
    expect(world.outcome).toMatchObject({
      winner: 1,
      byDeadline: true,
      countdownBy: NO_ID,
    });
  });

  it('is not what won when conquest ends the match first', () => {
    const world = due(1);
    world.players[1]!.prestige = 50;
    tickWorld(world, [{playerId: 1, cmd: {kind: K.surrender}}]);
    expect(world.outcome).toMatchObject({winner: 0, byDeadline: false});
  });

  it('goes on the same from a save', () => {
    const world = due(500);
    world.players[1]!.prestige = 3;
    run(world, 100);
    const loaded = deserializeWorld(serializeWorld(world));
    for (const w of [world, loaded]) run(w, 401);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    expect(loaded.outcome).toMatchObject({winner: 1, byDeadline: true});
  });
});

describe('the computer seats', () => {
  it('go quiet when eliminated, and after the end', () => {
    const world = createWorld({
      seed: 7,
      players: [
        {kind: PlayerKind.ai},
        {kind: PlayerKind.ai},
        {kind: PlayerKind.ai},
      ],
    });
    const ai = new AiSeats(world);
    const ordered = (ticks: number): Set<Owner> => {
      const seats = new Set<Owner>();
      for (let t = 0; t < ticks; t++) {
        const commands = ai.decide(world);
        for (const c of commands) seats.add(c.playerId);
        tickWorld(world, commands);
      }
      return seats;
    };
    expect(ordered(600)).toEqual(new Set([0, 1, 2]));
    tickWorld(world, [{playerId: 2, cmd: {kind: K.surrender}}]);
    expect(ordered(1200).has(2)).toBe(false);
    tickWorld(world, [{playerId: 1, cmd: {kind: K.surrender}}]);
    expect(world.outcome.winner).toBe(0);
    expect(ordered(1200).size).toBe(0);
    expect(checkInvariants(world).violations).toEqual([]);
  });
});
