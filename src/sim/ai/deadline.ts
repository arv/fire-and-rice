/**
 * Playing to a match's time limit (sim/systems/victory.ts): when it falls
 * due, the seat in the running with the most prestige wins. A seat whose
 * profile plays to it puts its tea, the prestige a town can grow, before
 * the rest of the third tier; and in the last stretch (deadlineEndgameTicks)
 * it holds what it has while it leads, and goes after the leader with all it
 * has while it trails. Prestige is no secret: every seat sees every seat's.
 */
import type {AiPlanStep, AiProfile} from '../defs/ai.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import {countsAsDefeated} from '../systems/submission.ts';
import type {World} from '../world.ts';

/** Where a seat stands in the last stretch before the time limit: none
 * (no limit, a profile that does not play to it, or not yet), ahead, or
 * behind the seat it names. */
export type Endgame =
  | {stand: 'none'}
  | {stand: 'ahead'}
  | {stand: 'behind'; leader: Owner};

const NONE: Endgame = {stand: 'none'};

export function endgameOf(
  world: World,
  owner: Owner,
  profile: AiProfile,
): Endgame {
  const {deadline} = world.outcome;
  if (deadline === NO_ID || profile.deadlineEndgameTicks <= 0) return NONE;
  if (world.tick < deadline - profile.deadlineEndgameTicks) return NONE;
  const mine = world.players[owner]!.prestige;
  let leader: Owner = NO_ID;
  let best = mine;
  for (const p of world.players) {
    if (p.id === owner || countsAsDefeated(p)) continue;
    if (p.prestige > best) {
      best = p.prestige;
      leader = p.id;
    }
  }
  return leader === NO_ID ? {stand: 'ahead'} : {stand: 'behind', leader};
}

const TEA: readonly number[] = [B.teaPlantation, B.teaHouse];

/**
 * The plan a seat follows in a match with a time limit: its tea steps moved
 * up to the head of its third tier, so that ceremonies start as soon as a
 * castle lets them. The same plan where there is no limit, or the profile
 * does not play to one.
 */
export function deadlinePlan(
  world: World,
  profile: AiProfile,
): readonly AiPlanStep[] {
  const plan = profile.buildOrder;
  if (world.outcome.deadline === NO_ID || profile.deadlineEndgameTicks <= 0) {
    return plan;
  }
  const tea = plan.filter(s => TEA.includes(s.building));
  const first = plan.findIndex(
    s => s.from === Tier.province && !TEA.includes(s.building),
  );
  if (tea.length === 0 || first < 0) return plan;
  const rest = plan.filter(s => !TEA.includes(s.building));
  const at = rest.indexOf(plan[first]!);
  return [...rest.slice(0, at), ...tea, ...rest.slice(at)];
}
