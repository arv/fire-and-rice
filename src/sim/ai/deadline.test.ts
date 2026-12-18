/** How the computer plays to a match's time limit (sim/ai/deadline.ts). */
import {describe, expect, it} from 'vitest';
import {aiProfile} from '../defs/ai.ts';
import {minutes} from '../defs/time.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import {bareWorld} from '../testUtils.ts';
import type {World} from '../world.ts';
import {deadlinePlan, endgameOf} from './deadline.ts';

const hard = aiProfile(Difficulty.hard);
const easy = aiProfile(Difficulty.easy);

/** Three seats, in the last stretch of a 45-minute match. */
function lateMatch(prestige: readonly number[]): World {
  const world = bareWorld(prestige.length);
  world.outcome.deadline = minutes(45);
  world.tick = minutes(45) - hard.deadlineEndgameTicks;
  prestige.forEach((n, i) => (world.players[i]!.prestige = n));
  return world;
}

describe('the last stretch before a time limit', () => {
  it('finds a seat ahead, or behind the one that leads', () => {
    const world = lateMatch([50, 80, 60]);
    expect(endgameOf(world, 1, hard)).toEqual({stand: 'ahead'});
    expect(endgameOf(world, 0, hard)).toEqual({stand: 'behind', leader: 1});
    expect(endgameOf(world, 2, hard)).toEqual({stand: 'behind', leader: 1});
  });

  it('counts a tie on prestige as ahead', () => {
    expect(endgameOf(lateMatch([80, 80]), 0, hard)).toEqual({stand: 'ahead'});
  });

  it('passes over a seat that is out or a vassal', () => {
    const world = lateMatch([50, 90, 80]);
    world.players[1]!.lord = 2;
    expect(endgameOf(world, 0, hard)).toEqual({stand: 'behind', leader: 2});
    world.players[2]!.alive = false;
    expect(endgameOf(world, 0, hard)).toEqual({stand: 'ahead'});
  });

  it('is not reached before the stretch, without a limit, or by Easy', () => {
    const world = lateMatch([50, 80]);
    expect(endgameOf(world, 0, easy)).toEqual({stand: 'none'});
    world.tick -= 1;
    expect(endgameOf(world, 0, hard)).toEqual({stand: 'none'});
    world.tick += 1;
    world.outcome.deadline = NO_ID;
    expect(endgameOf(world, 0, hard)).toEqual({stand: 'none'});
  });
});

describe('the plan under a time limit', () => {
  const tea = [B.teaPlantation, B.teaHouse] as readonly number[];

  it('puts the tea at the head of the third tier, the rest in order', () => {
    const world = lateMatch([0, 0]);
    const plan = deadlinePlan(world, hard);
    const third = plan.filter(s => s.from === Tier.province);
    expect(third.slice(0, 2).map(s => s.building)).toEqual(tea);
    const without = (steps: typeof plan) =>
      steps.filter(s => !tea.includes(s.building));
    expect(without(plan)).toEqual(without(hard.buildOrder));
    expect(plan).toHaveLength(hard.buildOrder.length);
  });

  it('is the plan as it was without a limit, or for Easy', () => {
    const world = lateMatch([0, 0]);
    expect(deadlinePlan(world, easy)).toBe(easy.buildOrder);
    world.outcome.deadline = NO_ID;
    expect(deadlinePlan(world, hard)).toBe(hard.buildOrder);
  });
});
