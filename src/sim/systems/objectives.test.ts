/** A mission's checklist: what each kind of objective counts, that a met one
 * stays met, and what decides the mission. */
import {describe, expect, it} from 'vitest';
import type {ObjectiveGoal} from '../defs/missions.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld} from '../testUtils.ts';
import {killUnit, placeBuilding, spawnUnit, type World} from '../world.ts';
import {eliminate} from './conquest.ts';
import {produce, consume} from './logisticsLedger.ts';
import {latchObjectives, missionWinner, progressOf} from './objectives.ts';

const O = playMin(blankMap(64));

function world(seats = 1): World {
  const w = bareWorld(seats);
  w.objectivesDone = [false, false, false];
  return w;
}

function built(w: World, type: number, x: number, owner = 0, done = true) {
  return placeBuilding(w, type as never, owner, O + x, O + 4, {built: done});
}

function have(w: World, goal: ObjectiveGoal): number {
  return progressOf(w, goal).have;
}

describe('what an objective counts', () => {
  it('counts only the finished buildings of the player', () => {
    const w = world(2);
    built(w, BuildingTypeId.woodcutter, 0);
    built(w, BuildingTypeId.woodcutter, 4, 0, false);
    built(w, BuildingTypeId.woodcutter, 8, 1);
    const goal: ObjectiveGoal = {
      kind: 'buildings',
      building: BuildingTypeId.woodcutter,
      count: 2,
    };
    expect(progressOf(w, goal)).toEqual({have: 1, want: 2});
  });

  it('counts what is in store, not what waits at a door', () => {
    const w = world();
    const hq = built(w, BuildingTypeId.headquarters, 0);
    hq.stock = {[GoodId.charcoal]: 3};
    const kiln = built(w, BuildingTypeId.charcoalKiln, 8);
    kiln.outputs = {[GoodId.charcoal]: 5};
    expect(
      have(w, {kind: 'stored', good: GoodId.charcoal, count: 10}),
    ).toBe(3);
  });

  it('counts goods made and used since the start, and never past enough', () => {
    const w = world(2);
    produce(w, 0, GoodId.rice, 9);
    produce(w, 1, GoodId.rice, 100);
    consume(w, 0, GoodId.rice, 4);
    expect(have(w, {kind: 'made', good: GoodId.rice, count: 20})).toBe(9);
    expect(have(w, {kind: 'used', good: GoodId.rice, count: 20})).toBe(4);
    expect(have(w, {kind: 'made', good: GoodId.rice, count: 5})).toBe(5);
  });

  it('counts people and soldiers alive', () => {
    const w = world();
    spawnUnit(w, UnitTypeId.settler, 0, O + 1, O + 1);
    const spear = spawnUnit(w, UnitTypeId.ashigaru, 0, O + 2, O + 1);
    spawnUnit(w, UnitTypeId.samurai, 0, O + 3, O + 1);
    expect(have(w, {kind: 'population', count: 9})).toBe(3);
    expect(have(w, {kind: 'soldiers', count: 9})).toBe(2);
    const spears: ObjectiveGoal = {
      kind: 'soldiers',
      count: 9,
      unit: UnitTypeId.ashigaru,
    };
    expect(have(w, spears)).toBe(1);
    killUnit(w, spear);
    expect(have(w, spears)).toBe(0);
  });

  it('reads tier, policies and prestige off the seat', () => {
    const w = world();
    const seat = w.players[0]!;
    seat.tier = Tier.domain;
    seat.economyPolicy = Policy.guilds;
    seat.prestige = 7.5;
    expect(progressOf(w, {kind: 'tier', tier: Tier.province})).toEqual({
      have: Tier.domain,
      want: Tier.province,
    });
    expect(progressOf(w, {kind: 'policies'})).toEqual({have: 1, want: 2});
    expect(have(w, {kind: 'prestige', count: 60})).toBe(7);
  });

  it('counts the rivals who are out or have submitted', () => {
    const w = world(3);
    expect(progressOf(w, {kind: 'rivalsBeaten'})).toEqual({have: 0, want: 2});
    eliminate(w, 1, false);
    w.players[2]!.lord = 0;
    expect(progressOf(w, {kind: 'rivalsBeaten'})).toEqual({have: 2, want: 2});
  });
});

describe('latching', () => {
  const people: ObjectiveGoal = {kind: 'population', count: 1};

  it('keeps an objective met once it has been', () => {
    const w = world();
    const one = spawnUnit(w, UnitTypeId.settler, 0, O + 1, O + 1);
    expect(latchObjectives(w, [people])).toBe(true);
    killUnit(w, one);
    expect(latchObjectives(w, [people])).toBe(true);
    expect(w.objectivesDone[0]).toBe(true);
  });

  it('asks for every one, met at one time or another', () => {
    const w = world();
    const goals: ObjectiveGoal[] = [
      people,
      {kind: 'made', good: GoodId.log, count: 1},
    ];
    expect(latchObjectives(w, goals)).toBe(false);
    produce(w, 0, GoodId.log, 1);
    expect(latchObjectives(w, goals)).toBe(false);
    spawnUnit(w, UnitTypeId.settler, 0, O + 1, O + 1);
    expect(latchObjectives(w, goals)).toBe(true);
  });

  it('holds back one that has a time to wait for', () => {
    const w = world();
    spawnUnit(w, UnitTypeId.settler, 0, O + 1, O + 1);
    const later: ObjectiveGoal = {...people, notBefore: 100};
    w.tick = 99;
    expect(latchObjectives(w, [later])).toBe(false);
    w.tick = 100;
    expect(latchObjectives(w, [later])).toBe(true);
  });

  it('is saved with the world', () => {
    const w = world();
    w.objectivesDone = [true, false, true];
    expect(deserializeWorld(serializeWorld(w)).objectivesDone).toEqual([
      true,
      false,
      true,
    ]);
  });
});

describe('what decides a mission', () => {
  const never: ObjectiveGoal = {kind: 'population', count: 99};

  it('goes on while something is unmet, even with the rivals gone', () => {
    const w = world(2);
    eliminate(w, 1, false);
    expect(missionWinner(w, [never])).toBeUndefined();
  });

  it('is won once all is met', () => {
    const w = world(2);
    expect(missionWinner(w, [{kind: 'population', count: 0}])).toBe(0);
  });

  it('is lost when the player is out, to whoever is left', () => {
    const w = world(2);
    eliminate(w, 0, false);
    expect(missionWinner(w, [never])).toBe(1);
  });

  it('is lost to nobody when the player was alone or more are left', () => {
    for (const seats of [1, 3]) {
      const w = world(seats);
      eliminate(w, 0, true);
      expect(missionWinner(w, [never])).toBe(NO_ID);
    }
  });
});
