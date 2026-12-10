import {exactDist} from '../../shared/math.ts';
/**
 * A campaign mission's checklist: how far along each objective is, which have
 * been met (world.objectivesDone, which latches) and whether that decides the
 * mission. victory.ts asks once a tick, in place of its own judging.
 */
import {goodEntries} from '../defs/goods.ts';
import {
  isCamp,
  MISSION_SEAT,
  missionDef,
  type FailRule,
  type ObjectiveGoal,
} from '../defs/missions.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import * as State from '../ids/buildingStateEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import {isDead, type World} from '../world.ts';
import {flowSlice} from './history.ts';
import {plunderLost, plunderTaken} from './plunder.ts';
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

function soldiers(
  world: World,
  type: number | undefined,
  owner: Owner = MISSION_SEAT,
): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u) || !unitDef(u.kind).soldier) {
      continue;
    }
    if (type === undefined || u.kind === type) n++;
  }
  return n;
}

/** The player's soldiers out on the map within `radius` of a spot. */
function gathered(world: World, x: number, y: number, radius: number): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner !== MISSION_SEAT || isDead(u) || u.inside) continue;
    if (!unitDef(u.kind).soldier) continue;
    if (exactDist(u.x - x, u.y - y) <= radius) n++;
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
      // A band with no town cannot be beaten, and is not counted.
      const rivals = world.players.filter(
        p => p.id !== MISSION_SEAT && !isCamp(world.missionId, p.id),
      );
      return {
        have: rivals.filter(countsAsDefeated).length,
        want: rivals.length,
      };
    }
    case 'plundered':
      return {have: plunderTaken(world, MISSION_SEAT), want: goal.count};
    case 'survive': {
      // Counted in seconds, so that the screen can say how long is left.
      const from = missionDef(world.missionId)?.startTick ?? 0;
      return {
        have: Math.floor((world.tick - from) / TICKS_PER_SECOND),
        want: Math.ceil((goal.until - from) / TICKS_PER_SECOND),
      };
    }
    case 'gathered': {
      const home = world.starts[MISSION_SEAT]!;
      return {
        have: gathered(world, home.x + goal.dx, home.y + goal.dy, goal.radius),
        want: goal.count,
      };
    }
    case 'vassal':
      return {
        have: Number(world.players[goal.seat]?.lord === MISSION_SEAT),
        want: 1,
      };
    case 'armyGone':
      return {
        have: Number(soldiers(world, undefined, goal.seat) === 0),
        want: 1,
      };
  }
}

/** How far along an objective is. `have` never reads past `want`. */
export function progressOf(world: World, goal: ObjectiveGoal): Progress {
  const {have, want} = measure(world, goal);
  return {have: Math.min(have, want), want};
}

function isMet(world: World, goal: ObjectiveGoal): boolean {
  if (world.tick < (goal.notBefore ?? 0)) return false;
  if (goal.after !== undefined && !world.objectivesDone[goal.after]) {
    return false;
  }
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

/** Whether a mission's losing rule holds now. */
export function hasFailed(world: World, rule: FailRule): boolean {
  switch (rule.kind) {
    case 'soldiersBelow':
      return soldiers(world, undefined) < rule.count;
    case 'plunderLost':
      return plunderLost(world, MISSION_SEAT) >= rule.count;
    case 'seatFell':
      return world.players[rule.seat]?.alive === false;
  }
}

/**
 * Whether the checklist, the player's fall or a losing rule has decided the
 * mission: the winning seat, -1 for lost with no one winner, or undefined
 * while it goes on. Rivals falling does not by itself end a mission. What is
 * met on the tick a losing rule first holds still counts: a mission won and
 * lost at once is won.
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
  if (latchObjectives(world, goals)) return MISSION_SEAT;
  const fails = missionDef(world.missionId)?.fails ?? [];
  return fails.some(f => hasFailed(world, f.rule)) ? NO_ID : undefined;
}
