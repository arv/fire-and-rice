/**
 * Why the officers leave a spear unused. They arm one ashigaru at a time,
 * under conditions of their own (`arm` in src/sim/ai/economy.ts) that they
 * tell nobody; this goes through the same ones and names the first that does
 * not hold. A test holds it to what they really do.
 */
import {atDoors, inStore} from '../../src/sim/ai/census.ts';
import type {AiContext} from '../../src/sim/ai/context.ts';
import {canPay} from '../../src/sim/ai/policies.ts';
import {
  AI_BEAT_TICKS,
  AI_ECONOMY_SLOT,
  AI_SEAT_OFFSET,
} from '../../src/sim/defs/ai.ts';
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {goodCount} from '../../src/sim/defs/goods.ts';
import {seasonAt} from '../../src/sim/defs/seasons.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import * as B from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../../src/sim/ids/goodIdEnum.ts';
import * as Season from '../../src/sim/ids/seasonIdEnum.ts';
import * as Tier from '../../src/sim/ids/tierIdEnum.ts';
import * as U from '../../src/sim/ids/unitTypeIdEnum.ts';
import {unreserved} from '../../src/sim/systems/logisticsJobs.ts';

/** Whether a seat's officers see to the town on this tick (brain.ts). */
export function isTownBeat(tick: number, seat: number): boolean {
  return (tick + seat * AI_SEAT_OFFSET) % AI_BEAT_TICKS === AI_ECONOMY_SLOT;
}

export function spears({census}: AiContext): number {
  return inStore(census, Good.spear) + atDoors(census, Good.spear);
}

/** What keeps the officers from arming an ashigaru now, or undefined where
 * they do it. */
export function armingBlock(ctx: AiContext): string | undefined {
  const {census, profile} = ctx;
  const {home} = census;
  if (!home || home.state !== State.built || !buildingDef(home.type).recruits) {
    return 'there is no headquarters or castle to arm them at';
  }
  if (census.training > 0) return 'another soldier was just being armed';
  const coming = census.works.filter(
    b => b.state === State.site && buildingDef(b.type).workers > 0,
  ).length;
  const season = seasonAt(ctx.world.tick);
  const harvest =
    profile.winterRice > 0 &&
    (season === Season.summer || season === Season.autumn);
  const kept =
    (census.tier >= Tier.domain
      ? profile.carriersDomain
      : profile.carriersVillage) + (harvest ? 2 : 0);
  const posts = census.vacancies + coming;
  const soldiers = census.soldiers.length;
  if (soldiers >= profile.armyMax) return 'army_max is reached';
  const room = census.cap - census.workers - posts - kept - 1;
  if (soldiers >= room) {
    return (
      `there is no housing for more: of room for ${census.cap}, ` +
      `${census.workers} places go to workers, ${posts} to posts still empty or being built ` +
      `and ${kept + 1} to carriers, which leaves ${Math.max(0, room)} for soldiers ` +
      `(build forts, or fewer workplaces)`
    );
  }
  if (census.carriers - posts - kept < 1) {
    return (
      `no hands are free: of ${census.carriers} carriers, ${posts} are meant for posts ` +
      `still empty or being built and ${kept} are kept for hauling`
    );
  }
  const onHand =
    home.type === B.headquarters
      ? unreserved(census.booked, home, Good.spear)
      : goodCount(home.inputs, Good.spear) + inStore(census, Good.spear);
  if (onHand < 1) return 'the spears had not reached the headquarters';
  const rice = inStore(census, Good.rice) + atDoors(census, Good.rice);
  if (!canPay(ctx, U.ashigaru, rice)) {
    return 'the paddies and the rice in store cannot pay another stipend';
  }
  return undefined;
}
