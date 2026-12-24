/**
 * The two permanent choices (hand-off section 8), as a computer seat makes
 * them and plays to them. It takes each as soon as tier II opens it, by the
 * odds its profile gives and a roll of the match's own dice, so that two
 * matches between the same seats need not go alike. Whatever it took, it
 * reads back from the world, so a brain made later plays the same choice:
 *
 * - warrior-farmers keep ashigaru in the strongholds by their paddies, for
 *   the paddy bonus, and set out on nothing in autumn, when half of those
 *   are home at the harvest;
 * - a warrior class feeds its army: more paddies, nobody armed it could not
 *   pay for a while, and samurai without limit from the third tier. Its
 *   garrisons are full in autumn, so it strikes a warrior-farmer then;
 * - free markets build a market early and trade at their higher prices;
 *   guilds build one late, to sell the sake they craft.
 *
 * The plan's buildings for each choice are the steps of defs/ai.ts marked
 * with it.
 */
import {Rng} from '../../shared/rng.ts';
import {footprintInReach} from '../auras.ts';
import type {SimCommand} from '../commands.ts';
import {AI_STIPEND_MINUTES, type AiPlanStep} from '../defs/ai.ts';
import {goodCount} from '../defs/goods.ts';
import {missionAllowsPolicies} from '../defs/missions.ts';
import {
  FARMER_PADDY_BONUS,
  FARMER_PADDY_BONUS_CAP,
  FARMER_PADDY_REACH,
  STIPEND_SHARES,
} from '../defs/policies.ts';
import {
  PADDY_LOAD,
  PADDY_LOADS,
  seasonAt,
  YEAR_TICKS,
} from '../defs/seasons.ts';
import {minutes} from '../defs/time.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {PolicyId, UnitTypeId} from '../ids/types.ts';
import {stipendRate} from '../policies.ts';
import {distributionOf} from '../systems/logisticsPriorities.ts';
import {paddyYieldOf} from '../systems/variety.ts';
import type {Building} from '../world.ts';
import {allOf, builtOf} from './census.ts';
import type {AiContext} from './context.ts';

/** Whether the seat holds a policy. */
export function holds(ctx: AiContext, policy: PolicyId): boolean {
  const player = ctx.world.players[ctx.owner]!;
  return player.economyPolicy === policy || player.warriorPolicy === policy;
}

/** Whether a step of the plan is for this seat: one marked with a policy
 * is for a seat that holds it. */
export function isPlanned(ctx: AiContext, step: AiPlanStep): boolean {
  return step.policy === undefined || holds(ctx, step.policy);
}

/** Whether a step of its plan is to be looked at now: the seat has the tier
 * and the soldiers it waits for (AiPlanStep.army). */
export function isDue(ctx: AiContext, step: AiPlanStep): boolean {
  const {census} = ctx;
  const {army = 0, classArmy = army} = step;
  return (
    isPlanned(ctx, step) &&
    census.tier >= step.from &&
    census.soldiers.length >=
      (holds(ctx, Policy.warriorClass) ? classArmy : army)
  );
}

/** Whether its plan has it build a market of its own: then the trade at it
 * is the brain's to run. */
export function tradesAtMarket(ctx: AiContext): boolean {
  return ctx.profile.buildOrder.some(
    s => s.building === B.market && isPlanned(ctx, s),
  );
}

/** A number from 0 to 1 that the match's dice give this seat for this
 * question: the brain reads the world's dice and never rolls them. */
function roll(ctx: AiContext, question: number): number {
  const mix =
    ctx.world.rngState ^
    Math.imul(ctx.owner + 1, 0x9e3779b1) ^
    Math.imul(question, 0x85ebca6b);
  return new Rng(mix | 0).next();
}

/**
 * A warrior class puts its soldiers' stipends first in its order for rice,
 * asking until the order holds: the stores then keep what the army will draw until the harvest from
 * food for heavy work, recruiting and the rest (logisticsMatch.ts). Left
 * behind food for heavy work, as the order starts out, its army went unpaid
 * some seven minutes a match and lost to warrior-farmers three times in
 * four; first, it was never unpaid.
 */
export function stipendsFirst(ctx: AiContext): SimCommand[] {
  if (!holds(ctx, Policy.warriorClass)) return [];
  const order = distributionOf(ctx.world, ctx.owner, Good.rice);
  if (order[0] === Consumer.stipends) return [];
  return [
    {
      kind: K.setDistribution,
      good: Good.rice,
      order: [Consumer.stipends, ...order.filter(c => c !== Consumer.stipends)],
    },
  ];
}

/** Both choices, as soon as they are open, until the sim has taken them. */
export function choosePolicies(ctx: AiContext): SimCommand[] {
  const {world, profile} = ctx;
  const player = world.players[ctx.owner]!;
  if (player.tier < Tier.domain || !missionAllowsPolicies(world.missionId)) {
    return [];
  }
  const out: SimCommand[] = [];
  const odds = profile.policyOdds;
  if (player.warriorPolicy === 0) {
    const policy =
      roll(ctx, 1) < odds.warriorClass
        ? Policy.warriorClass
        : Policy.warriorFarmers;
    out.push({kind: K.choosePolicy, policy});
  }
  if (player.economyPolicy === 0) {
    const policy =
      roll(ctx, 2) < odds.freeMarkets ? Policy.freeMarkets : Policy.guilds;
    out.push({kind: K.choosePolicy, policy});
  }
  if (out.length > 0) {
    ctx.note(
      `policy ${out.map(c => (c.kind === K.choosePolicy ? c.policy : 0)).join(',')}`,
    );
  }
  return out;
}

/* Warrior-farmers. */

/** Ashigaru it keeps in a stronghold by its paddies: as many as the paddy
 * bonus counts. */
export const FARM_GUARD = Math.round(
  FARMER_PADDY_BONUS_CAP / FARMER_PADDY_BONUS,
);

/** Its finished strongholds that reach one of its paddies, under the
 * warrior-farmers' policy; none under any other. */
export function farmPosts(ctx: AiContext): Building[] {
  if (!holds(ctx, Policy.warriorFarmers)) return [];
  const paddies = allOf(ctx.census, B.ricePaddy)
    .filter(b => b.state === State.built)
    .map(footprintOf);
  return ctx.census.buildings.filter(b => {
    const reach = FARMER_PADDY_REACH[b.type];
    if (reach === undefined || b.state !== State.built) return false;
    const at = footprintOf(b);
    return paddies.some(p => footprintInReach(at, p, reach));
  });
}

/** Whether it sets out on nothing new: a warrior-farmer in autumn, half of
 * whose garrisons are home at the harvest. */
export function isHarvesting(ctx: AiContext): boolean {
  return (
    holds(ctx, Policy.warriorFarmers) &&
    seasonAt(ctx.world.tick) === Season.autumn
  );
}

/* A warrior class. */

/** Whether it strikes a warrior-farmer in autumn, while half his garrisons
 * are away: the seat plays to know it (its profile), or its own warriors
 * stay all year. */
export function strikesInAutumn(ctx: AiContext): boolean {
  return ctx.profile.autumnStrike || holds(ctx, Policy.warriorClass);
}

/** Rice a minute its finished paddies grow, the year round, under the
 * match's omens. */
function riceGrown(ctx: AiContext): number {
  const paddies = builtOf(ctx.census, B.ricePaddy).length;
  return (
    (paddies *
      PADDY_LOADS *
      paddyYieldOf(ctx.world) *
      goodCount(PADDY_LOAD, Good.rice)) /
    (YEAR_TICKS / minutes(1))
  );
}

/**
 * Whether it can pay one more of a kind, with `rice` in store: it arms
 * nobody whose stipend would take its army's past the share of what its
 * paddies grow that its profile allows, nor while its store would not pay
 * the army a while. A soldier who draws no stipend it can always pay.
 */
export function canPay(
  ctx: AiContext,
  kind: UnitTypeId,
  rice: number,
): boolean {
  const policy = ctx.world.players[ctx.owner]!.warriorPolicy;
  const more = stipendRate(kind, policy);
  if (more === 0) return true;
  let shares = more;
  for (const u of ctx.census.soldiers) shares += stipendRate(u.kind, policy);
  const upkeep = (shares * minutes(1)) / STIPEND_SHARES;
  const share = ctx.profile.stipendShare;
  return (
    // Infinity times no paddies is no number at all.
    (share === Infinity || upkeep <= riceGrown(ctx) * share) &&
    rice >= upkeep * AI_STIPEND_MINUTES
  );
}
