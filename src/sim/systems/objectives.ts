/**
 * A campaign mission's checklist: how far along each objective is, which have
 * been met (world.objectivesDone, which latches) and whether that decides the
 * mission. victory.ts asks once a tick, in place of its own judging.
 */
import {goodEntries} from '../defs/goods.ts';
import {MISSION_SEAT, type ObjectiveGoal} from '../defs/missions.ts';
import {unitDef} from '../defs/units.ts';
import * as State from '../ids/buildingStateEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import {isDead, type World} from '../world.ts';
import {flowSlice} from './history.ts';
import {populationOf} from './population.ts';
import {countsAsDefeated} from './submission.ts';
import {getSlice} from './system.ts';

export interface Progress {
  have: number;
  want: number;
}

function standingBuildings(world: World, type: number): number {
  let n = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== MISSION_SEAT || b.dead) continue;
    if (b.state === State.built && b.type === type) n++;
  }
  return n;
}

function stored(world: World, good: GoodId): number {
  let n = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== MISSION_SEAT || b.dead) continue;
    for (const [id, amount] of goodEntries(b.stock)) {
      if (id === good) n += amount;
    }
  }
  return n;
}

function soldiers(world: World, type: number | undefined): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner !== MISSION_SEAT || isDead(u) || !unitDef(u.kind).soldier) {
      continue;
    }
    if (type === undefined || u.kind === type) n++;
  }
  return n;
}

function measure(world: World, goal: ObjectiveGoal): Progress {
  const seat = world.players[MISSION_SEAT]!;
  const flow = () => getSlice(world, flowSlice).get(MISSION_SEAT);
  switch (goal.kind) {
    case 'buildings':
      return {
        have: standingBuildings(world, goal.building),
        want: goal.count,
      };
    case 'stored':
      return {have: stored(world, goal.good), want: goal.count};
    case 'made':
      return {have: flow()?.made[goal.good] ?? 0, want: goal.count};
    case 'used':
      return {have: flow()?.used[goal.good] ?? 0, want: goal.count};
    case 'population':
      return {have: populationOf(world, MISSION_SEAT), want: goal.count};
    case 'soldiers':
      return {have: soldiers(world, goal.unit), want: goal.count};
    case 'tier':
      return {have: seat.tier, want: goal.tier};
    case 'policies':
      return {
        have: Number(seat.economyPolicy > 0) + Number(seat.warriorPolicy > 0),
        want: 2,
      };
    case 'prestige':
      return {have: Math.floor(seat.prestige), want: goal.count};
    case 'rivalsBeaten': {
      const rivals = world.players.filter(p => p.id !== MISSION_SEAT);
      return {
        have: rivals.filter(countsAsDefeated).length,
        want: rivals.length,
      };
    }
  }
}

/** How far along an objective is. `have` never reads past `want`. */
export function progressOf(world: World, goal: ObjectiveGoal): Progress {
  const {have, want} = measure(world, goal);
  return {have: Math.min(have, want), want};
}

function isMet(world: World, goal: ObjectiveGoal): boolean {
  if (world.tick < (goal.notBefore ?? 0)) return false;
  const {have, want} = progressOf(world, goal);
  return have >= want;
}

/** Latch whatever is met now. True once every objective has been. */
export function latchObjectives(
  world: World,
  goals: readonly ObjectiveGoal[],
): boolean {
  let all = true;
  goals.forEach((goal, i) => {
    if (!world.objectivesDone[i] && isMet(world, goal)) {
      world.objectivesDone[i] = true;
    }
    all &&= world.objectivesDone[i] === true;
  });
  return all;
}

/**
 * Whether the checklist, or the player's fall, has decided the mission: the
 * winning seat, -1 for lost with no one winner, or undefined while it goes
 * on. Rivals falling does not by itself end a mission.
 */
export function missionWinner(
  world: World,
  goals: readonly ObjectiveGoal[],
): Owner | undefined {
  const player = world.players[MISSION_SEAT]!;
  if (countsAsDefeated(player)) {
    const standing = world.players.filter(p => !countsAsDefeated(p));
    return standing.length === 1 ? standing[0]!.id : NO_ID;
  }
  return latchObjectives(world, goals) ? MISSION_SEAT : undefined;
}
