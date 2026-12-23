/**
 * A computer seat fits its plan to the match: to its home layout and to the
 * omens of the years (defs/variety.ts). It reads the layout as declared, the
 * way a player reads it in the menu, not by counting tiles: a count is
 * different round every start, so it would split the seats of one match
 * and stray over any line drawn between the layouts.
 *
 * In the classic valley under no omen the plan is the profile's own.
 */
import {
  AI_FAT_YEARS_ARMY,
  AI_FAT_YEARS_FORT_SOONER,
  type AiPlanStep,
  type AiProfile,
} from '../defs/ai.ts';
import {homeLayout, type HomeLayout, type OmenDef} from '../defs/variety.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import {omensOf, varietyOf} from '../systems/variety.ts';
import type {World} from '../world.ts';

/** A plan fitted to the match, and why, a line a change. */
export interface Fitted {
  profile: AiProfile;
  why: string[];
}

/** The plan every computer seat plays this match by. */
export function fitToMatch(base: AiProfile, world: World): Fitted {
  return adaptProfile(base, homeLayout(varietyOf(world).home), omensOf(world));
}

export function adaptProfile(
  base: AiProfile,
  home: HomeLayout,
  omens: readonly OmenDef[],
): Fitted {
  const why: string[] = [];
  let order = base.buildOrder;
  let profile = base;
  const has = (pick: (o: OmenDef) => unknown): boolean => omens.some(pick);

  // Food: paddies where the land and the years reward them, fishing where
  // they do not. Fish feeds people as rice does, and no storm takes it. Every
  // worker takes a place a soldier would have under the population cap, so
  // where the years are poor it trades a paddy for a fishery rather than
  // adding one: a paddy and a fishery more in storms cost a Normal seat 23
  // of the 25 matches decided against a seat that kept its plan
  // (tools/ai/variety.ts --versus, 2026-12-18).
  let paddies = 0;
  let fisheries = 0;
  if (home.lie.farmland === 'wet') {
    paddies++;
    why.push('wet ground: a paddy more');
  } else if (home.lie.farmland === 'dry') {
    paddies--;
    fisheries++;
    why.push('dry ground: a paddy fewer, a fishery more');
  }
  if (has(o => (o.paddyYield ?? 1) < 1)) {
    paddies--;
    fisheries++;
    why.push('lean years: a paddy fewer, a fishery more');
  }
  if (has(o => (o.paddyYield ?? 1) > 1)) {
    paddies--;
    profile = {
      ...profile,
      fortFromTick: Math.max(
        0,
        profile.fortFromTick - AI_FAT_YEARS_FORT_SOONER,
      ),
      armyMax: profile.armyMax + AI_FAT_YEARS_ARMY,
    };
    why.push('fat years: a paddy fewer, the fort sooner, a larger army');
  }
  if (has(o => o.typhoons)) {
    paddies--;
    fisheries++;
    why.push('storms: a paddy fewer, a fishery more');
  }
  order = more(order, B.ricePaddy, paddies);
  order = more(order, B.fishery, fisheries);

  // A lean store at the start: food before timber.
  if (has(o => (o.startRice ?? 1) < 1)) {
    order = first(order, s => isFirst(s, B.ricePaddy) || isFirst(s, B.fishery));
    why.push('an empty granary: the first paddy and fishery first');
  }

  // Wood: a second forester as soon as the smithy can forge its shovel
  // where the woods are thin (the shovels a town starts with are the
  // forester's and the iron-sand digger's, and without the digger there is
  // no smithy), and none until the iron is going where they are deep.
  if (home.lie.woods === 'thin') {
    const second = (s: AiPlanStep): boolean =>
      s.building === B.forester && s.count === 2;
    // It waits for the smithy only, not for an army.
    order = after(
      order.map(s => (second(s) ? {...s, army: 0} : s)),
      second,
      s => s.building === B.smithy,
    );
    why.push('thin woods: a second forester once the smithy stands');
  } else if (home.lie.woods === 'deep') {
    order = after(
      order,
      s => s.building === B.forester && s.count === 1,
      s => s.building === B.smithy,
    );
    why.push('deep woods: the forester after the smithy');
  }

  // Iron at the door: the pit first. (A second pit too lost more matches
  // than it won: its digger is a soldier fewer.)
  if (has(o => (o.homeIron ?? 0) > 0)) {
    order = before(
      order,
      s => isFirst(s, B.ironSandPit),
      s => s.from === Tier.domain,
    );
    why.push('a rich vein: the iron-sand pit first');
  }

  if (has(o => (o.paddyYield ?? 1) < 1) && profile.policyOdds.warriorClass) {
    // Stipends are rice: in lean years a warrior class is a worse bet.
    profile = {
      ...profile,
      policyOdds: {
        ...profile.policyOdds,
        warriorClass: profile.policyOdds.warriorClass / 2,
      },
    };
    why.push('lean years: a warrior class half as often');
  }

  return {profile: {...profile, buildOrder: order}, why};
}

function isFirst(s: AiPlanStep, building: BuildingTypeId): boolean {
  return s.building === building && s.count === 1;
}

/**
 * `n` more of `building` (or fewer). Fewer: every step asks for that many
 * fewer, and a step left asking for none goes, though the plan keeps at
 * least one. More: the steps after the
 * smithy ask for that many more, and the first of the extra is asked for
 * straight after it. Tier I makes no tools, so before the smithy works an
 * extra building would stand idle for want of its worker's tool.
 */
function more(
  order: readonly AiPlanStep[],
  building: BuildingTypeId,
  n: number,
): readonly AiPlanStep[] {
  if (n === 0) return order;
  if (n < 0) {
    // Fewer, but never none: the plan's largest count stays at least one.
    const most = Math.max(
      0,
      ...order.filter(s => s.building === building).map(s => s.count),
    );
    n = Math.max(n, 1 - most);
    return order.flatMap(s =>
      s.building !== building
        ? [s]
        : s.count + n <= 0
          ? []
          : [{...s, count: s.count + n}],
    );
  }
  const smithy = order.findIndex(s => s.building === B.smithy);
  if (smithy < 0) return order;
  const before = order
    .slice(0, smithy + 1)
    .filter(s => s.building === building)
    .reduce((most, s) => Math.max(most, s.count), 0);
  const later = order
    .slice(smithy + 1)
    .map(s => (s.building === building ? {...s, count: s.count + n} : s));
  return [
    ...order.slice(0, smithy + 1),
    {building, count: before + n, from: Tier.domain},
    ...later,
  ];
}

/** The steps `move` picks, in their order, at the head of the plan. */
function first(
  order: readonly AiPlanStep[],
  move: (s: AiPlanStep) => boolean,
): readonly AiPlanStep[] {
  return [...order.filter(move), ...order.filter(s => !move(s))];
}

/** The steps `move` picks, just before the first step `anchor` picks (and
 * where they were if none does). */
function before(
  order: readonly AiPlanStep[],
  move: (s: AiPlanStep) => boolean,
  anchor: (s: AiPlanStep) => boolean,
): readonly AiPlanStep[] {
  const moved = order.filter(move);
  const rest = order.filter(s => !move(s));
  const at = rest.findIndex(anchor);
  if (moved.length === 0 || at < 0) return order;
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

/** The steps `move` picks, just after the first step `anchor` picks (and
 * where they were if none does). */
function after(
  order: readonly AiPlanStep[],
  move: (s: AiPlanStep) => boolean,
  anchor: (s: AiPlanStep) => boolean,
): readonly AiPlanStep[] {
  const moved = order.filter(move);
  const rest = order.filter(s => !move(s));
  const at = rest.findIndex(anchor);
  if (moved.length === 0 || at < 0) return order;
  return [...rest.slice(0, at + 1), ...moved, ...rest.slice(at + 1)];
}
