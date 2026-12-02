/**
 * What a smithy forges (task 2B). First whatever somebody is waiting for: a
 * post its tool, a soldier's order its equipment. After that, the player's
 * list, most wanted first: the first good there is less of in store than is
 * to be kept. With everything kept, the smith rests.
 */
import type {CommandOf} from '../commands.ts';
import {buildingDef} from '../defs/buildings.ts';
import {MAX_SMITHY_KEEP, SMITHY_DEFAULTS} from '../defs/economy.ts';
import {goodCount, goodEntries, NO_GOOD} from '../defs/goods.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import type * as K from '../ids/commandKindEnum.ts';
import * as Reason from '../ids/forgeReasonEnum.ts';
import type {ForgeReason, GoodId, Owner} from '../ids/types.ts';
import {isDead, type Building, type World} from '../world.ts';
import {isStore} from './logisticsJobs.ts';
import {aboard} from './shippingState.ts';
import {wantedTools} from './staffing.ts';
import {gearOf} from './trainees.ts';

/** The goods a smithy can make, as indices into its recipes. */
function recipeFor(good: GoodId): number {
  return buildingDef(BuildingTypeId.smithy).recipes.findIndex(r =>
    goodEntries(r.outputs).some(([g]) => g === good),
  );
}

export function isSmithed(good: GoodId): boolean {
  return recipeFor(good) >= 0;
}

/** The good a recipe of the smithy makes. */
function madeBy(recipe: number): GoodId | undefined {
  const r = buildingDef(BuildingTypeId.smithy).recipes[recipe];
  return r ? goodEntries(r.outputs)[0]?.[0] : undefined;
}

export function applySetSmithyPriorities(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setSmithyPriorities>,
): void {
  const seen = new Set<GoodId>();
  const list: {good: GoodId; keep: number}[] = [];
  // Whatever the order leaves out goes to the end, with nothing to keep.
  const rest = SMITHY_DEFAULTS.map(t => ({good: t.good, keep: 0}));
  for (const {good, keep} of [...cmd.targets, ...rest]) {
    if (seen.has(good) || !isSmithed(good)) continue;
    seen.add(good);
    list.push({good, keep: Math.min(keep, MAX_SMITHY_KEEP)});
  }
  world.players[playerId]!.smithy = list;
}

/**
 * What a seat's buildings are waiting to find in a store: a tool for each
 * empty post that has none to be had, and the equipment for each soldier
 * ordered that no store has. Building sites take turns with one builder's
 * hammer, so between them they count as one.
 */
export function awaitedGoods(world: World, owner: Owner): Map<GoodId, number> {
  const out = new Map<GoodId, number>();
  const add = (good: GoodId, n: number): void => {
    if (n > 0) out.set(good, (out.get(good) ?? 0) + n);
  };
  for (const post of wantedTools(world, owner)) {
    if (post.missing !== NO_GOOD) add(post.missing, 1);
  }

  const gear = new Map<GoodId, number>();
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead || b.paused) continue;
    for (const unit of b.training) {
      for (const [good, n] of gearOf(unit)) {
        gear.set(good, (gear.get(good) ?? 0) + n);
      }
    }
  }
  for (const [good, n] of gear) add(good, n - inStores(world, owner, good));
  return out;
}

function inStores(world: World, owner: Owner, good: GoodId): number {
  let n = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    if (b.state === State.built && isStore(b)) n += goodCount(b.stock, good);
  }
  return n;
}

/** What is on its way to a store: being forged, waiting at a smithy's door,
 * or in somebody's hands. */
function onTheWay(
  world: World,
  owner: Owner,
  good: GoodId,
  except: Building,
): number {
  let n = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead || b.type !== BuildingTypeId.smithy) {
      continue;
    }
    n += goodCount(b.outputs, good);
    if (b.id !== except.id && b.progress > 0 && madeBy(b.recipe) === good) n++;
  }
  for (const u of world.units.values()) {
    if (u.owner === owner && !isDead(u) && u.carryGood === good) {
      n += u.carryCount;
    }
  }
  // Waiting on a quay, or at sea.
  for (const b of world.buildings.values()) {
    if (b.owner === owner && !b.dead) n += goodCount(b.quay, good);
  }
  return n + aboard(world, owner, good);
}

interface Choice {
  recipe: number;
  good: GoodId;
  /** Somebody waits for it, rather than the list asking for it. */
  awaited: boolean;
}

/**
 * The rule at the head of this file: the first good wanted, or null to
 * rest. Given `only`, whether that one good is wanted, and on which count:
 * the smithy's own cycle is not counted as on its way, so a good in hand
 * is still wanted for as long as it would be chosen.
 */
function choose(world: World, smithy: Building, only?: GoodId): Choice | null {
  const {owner} = smithy;
  const {recipes} = buildingDef(BuildingTypeId.smithy);
  const player = world.players[owner]!;
  const open = (good: GoodId): number => {
    const i = recipeFor(good);
    const tier = recipes[i]?.tier;
    return i >= 0 && (tier === undefined || player.tier >= tier) ? i : -1;
  };
  for (const [good, n] of awaitedGoods(world, owner)) {
    if (only !== undefined && good !== only) continue;
    const i = open(good);
    if (i >= 0 && onTheWay(world, owner, good, smithy) < n) {
      return {recipe: i, good, awaited: true};
    }
  }
  for (const {good, keep} of player.smithy) {
    if (only !== undefined && good !== only) continue;
    const i = open(good);
    if (i < 0 || keep === 0) continue;
    const have =
      inStores(world, owner, good) + onTheWay(world, owner, good, smithy);
    if (have < keep) return {recipe: i, good, awaited: false};
  }
  return null;
}

/** The recipe a smithy should start now, or -1 to rest. */
export function nextToForge(world: World, smithy: Building): number {
  return choose(world, smithy)?.recipe ?? -1;
}

/** What a smithy is forging, or would start next, and for whom: what its
 * panel says. Not world state: worked out when asked. */
export interface ForgePlan {
  /** The recipe, or -1 when it would rest. */
  recipe: number;
  /** Being forged now, rather than next. */
  inHand: boolean;
  why: ForgeReason;
  /** For a post or a site the building's type, for a soldier his unit
   * type; else 0. */
  whom: number;
}

export const NO_FORGE_PLAN: Readonly<ForgePlan> = {
  recipe: -1,
  inHand: false,
  why: Reason.none,
  whom: 0,
};

/** Who waits for a good: an empty post first, as awaitedGoods counts. */
function whoAwaits(
  world: World,
  owner: Owner,
  good: GoodId,
): Pick<ForgePlan, 'why' | 'whom'> {
  const post = wantedTools(world, owner).find(b => b.missing === good);
  if (post) {
    return {
      why: post.state === State.site ? Reason.site : Reason.post,
      whom: post.type,
    };
  }
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead || b.paused) continue;
    const unit = b.training.find(u => gearOf(u).some(([g]) => g === good));
    if (unit !== undefined) return {why: Reason.soldier, whom: unit};
  }
  return {why: Reason.none, whom: 0};
}

/** A built smithy's plan, by the rule it forges by (nextToForge). */
export function forgePlan(world: World, smithy: Building): ForgePlan {
  if (
    smithy.type !== BuildingTypeId.smithy ||
    smithy.state !== State.built ||
    smithy.dead ||
    smithy.paused
  ) {
    return {...NO_FORGE_PLAN};
  }
  const inHand = smithy.progress > 0;
  const good = inHand ? madeBy(smithy.recipe) : undefined;
  if (inHand && good === undefined) return {...NO_FORGE_PLAN};
  const choice = choose(world, smithy, good);
  const recipe = inHand ? smithy.recipe : (choice?.recipe ?? -1);
  const why = !choice
    ? {why: Reason.none, whom: 0}
    : choice.awaited
      ? whoAwaits(world, smithy.owner, choice.good)
      : {why: Reason.list, whom: 0};
  return {recipe, inHand, ...why};
}
