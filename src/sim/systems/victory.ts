/**
 * How a match is decided (hand-off section 11): conquest (conquest.ts),
 * prestige (prestige.ts) and submission (submission.ts), which only changes
 * who still counts. This file judges the result, once a tick, after every
 * other system.
 *
 * A match may have a time limit (`outcome.deadline`): when it falls due,
 * the seat still in the running with the most prestige wins, and between
 * seats even on prestige the stronger army. Even on both, nobody wins.
 *
 * It decides; it stops nothing. Whoever owns the world (the sim worker, the
 * server) stops ticking it once the outcome is `over`.
 *
 * A campaign mission with a checklist is judged by it (objectives.ts): meeting
 * it all wins, and the rivals' fall ends nothing by itself. A rival can still
 * win by prestige.
 */
import {missionDef, type ObjectiveGoal} from '../defs/missions.ts';
import {EVERYONE} from '../events.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Match from '../ids/matchStateEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import {emit, type World} from '../world.ts';
import {applySurrender, seatedSlice, tickConquest} from './conquest.ts';
import {missionWinner} from './objectives.ts';
import {
  castleTimeSlice,
  forgetSamurai,
  honouredSlice,
  judgeCountdown,
  lapsedSlice,
  tickPrestige,
} from './prestige.ts';
import {
  applyAnswerSubmission,
  armyStrength,
  countsAsDefeated,
  harvestsSlice,
  streaksSlice,
  tickSubmission,
  tributeSlice,
} from './submission.ts';
import type {System} from './system.ts';

/** End the match. `winner` is -1 when nobody won. */
export function decide(world: World, winner: Owner): void {
  if (world.outcome.state === Match.over) return;
  world.outcome.state = Match.over;
  world.outcome.winner = winner;
  // Only a countdown that won is worth remembering.
  if (world.outcome.countdownBy !== winner) {
    world.outcome.countdownBy = NO_ID;
    world.outcome.countdownEnd = NO_ID;
  }
  emit(world, {kind: Event.matchOver, playerId: EVERYONE, winner});
}

/** A checklist's verdict, or else a countdown that has run out. */
function judgeMission(world: World, goals: readonly ObjectiveGoal[]): void {
  const winner = missionWinner(world, goals);
  const shogun = winner === undefined ? judgeCountdown(world) : NO_ID;
  if (shogun !== NO_ID) {
    decide(world, shogun);
    return;
  }
  if (winner === undefined) return;
  world.outcome.countdownBy = NO_ID;
  world.outcome.countdownEnd = NO_ID;
  decide(world, winner);
}

/**
 * The last seat that does not count as defeated wins. A match of one seat has
 * nobody to outlast: it ends, unwon, only when that seat is out.
 */
function judge(world: World): void {
  const goals = missionDef(world.missionId)?.objectives.map(o => o.goal);
  if (goals?.length) {
    judgeMission(world, goals);
    return;
  }
  const standing = world.players.filter(p => !countsAsDefeated(p));
  const alone = world.players.length === 1;
  if (standing.length <= (alone ? 0 : 1)) {
    // A countdown that did not run out is not what won.
    world.outcome.countdownBy = NO_ID;
    world.outcome.countdownEnd = NO_ID;
    decide(world, standing[0]?.id ?? NO_ID);
    return;
  }
  const shogun = judgeCountdown(world);
  if (shogun !== NO_ID) {
    decide(world, shogun);
    return;
  }
  const {outcome} = world;
  if (outcome.deadline !== NO_ID && world.tick >= outcome.deadline) {
    // A countdown still running is not what won.
    outcome.countdownBy = NO_ID;
    outcome.countdownEnd = NO_ID;
    outcome.byDeadline = true;
    decide(world, deadlineWinner(world));
  }
}

/** The seat the time limit gives the match to: the most prestige of the
 * seats in the running, then the strongest army of those; -1 on a tie in
 * both. */
function deadlineWinner(world: World): Owner {
  const standing = world.players.filter(p => !countsAsDefeated(p));
  const most = Math.max(...standing.map(p => p.prestige));
  const leaders = standing.filter(p => p.prestige === most);
  // In whole hundredths: a sum of fractions comes out a hair different in
  // another order, and equal armies must tie.
  const strength = new Map(
    leaders.map(p => [p.id, Math.round(armyStrength(world, p.id) * 100)]),
  );
  const strongest = Math.max(...strength.values());
  const best = leaders.filter(p => strength.get(p.id) === strongest);
  return best.length === 1 ? best[0]!.id : NO_ID;
}

function tickVictory(world: World): void {
  if (world.outcome.state === Match.over) return;
  tickSubmission(world);
  tickConquest(world);
  tickPrestige(world);
  judge(world);
}

export function victorySystem(): System {
  return {
    name: 'victory',
    slices: [
      harvestsSlice,
      streaksSlice,
      tributeSlice,
      seatedSlice,
      honouredSlice,
      castleTimeSlice,
      lapsedSlice,
    ],
    commands: {
      [K.answerSubmission]: applyAnswerSubmission,
      [K.surrender]: applySurrender,
    },
    tick: tickVictory,
    unitRemoved: forgetSamurai,
  };
}
