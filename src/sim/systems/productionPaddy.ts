/**
 * A rice paddy's year (hand-off sections 6 and 9). The farmer plants it in
 * spring, the rice stands through summer, and in autumn the farmer reaps it
 * load by load onto the stack at the door, however high that grows: the
 * harvest has no output cap. A typhoon takes part of a standing crop, and
 * winter whatever has not been reaped.
 *
 * A fertilised paddy has carriers keep a year's ash among its inputs. When
 * the crop ripens, all of it is spread for a bigger harvest; with less than
 * that there, none is used and the year goes without.
 *
 * `crop` and `cropLoads` on the building say what is in the field. The
 * planting or the load in hand is the ordinary `progress` of `cycleTicks`.
 */
import {addGoods, goodCount, goodEntries} from '../defs/goods.ts';
import {
  PADDY_LOAD,
  PADDY_LOADS,
  PADDY_PLANT_TICKS,
  PADDY_REAP_TICKS,
  seasonAt,
  TYPHOON_LOSS,
  TYPHOON_LOSS_IRRIGATED,
} from '../defs/seasons.ts';
import {
  FERTILISING_ASH_PER_YEAR,
  FERTILISING_YIELD,
  IRRIGATION_YIELD,
  SURVEY_YIELD,
} from '../defs/upgrades.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Crop from '../ids/cropStageEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import type {CropStage, GoodId, Owner, SeasonId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import {farmerBonus, type Post} from '../policies.ts';
import type {Building, Unit, World} from '../world.ts';
import {garrisonOf, isMilitary} from './garrisons.ts';
import {noteReaped} from './harvestTally.ts';
import {consume, produce} from './logisticsLedger.ts';
import {reapedRice} from './submission.ts';
import {paddyYieldOf} from './variety.ts';

function paddies(world: World): Building[] {
  return [...world.buildings.values()].filter(
    b => !b.dead && b.type === B.ricePaddy && b.state === State.built,
  );
}

function sow(b: Building, stage: CropStage, loads: number): void {
  b.crop = loads > 0 ? stage : Crop.fallow;
  b.cropLoads = loads;
  b.progress = 0;
  b.cycleTicks = 0;
}

/** The fields as a season begins: the standing crop ripens in autumn, and
 * winter clears every field. A job half done is dropped. */
export function turnFields(world: World, season: SeasonId): void {
  for (const b of paddies(world)) {
    if (season === Season.winter) sow(b, Crop.fallow, 0);
    else if (season === Season.autumn && b.crop === Crop.growing) {
      sow(b, Crop.ripe, fertilise(world, b));
    } else sow(b, b.crop, b.cropLoads);
  }
}

function irrigated(b: Building): boolean {
  return b.upgrades.some(u => u === Upgrade.irrigationWeir);
}

function fertilised(b: Building): boolean {
  return b.upgrades.some(u => u === Upgrade.fertilising);
}

/** What a field asks carriers to keep among its inputs, as goods and how
 * many to hold. Logistics asks this beside a recipe's inputs. */
export function paddySupplies(b: Building): [GoodId, number][] {
  return b.type === B.ricePaddy && fertilised(b)
    ? [[Good.ash, FERTILISING_ASH_PER_YEAR]]
    : [];
}

/** The loads a standing crop ripens to: more on a fertilised field that has
 * its year's ash, which this uses up. */
function fertilise(world: World, b: Building): number {
  if (!fertilised(b)) return b.cropLoads;
  if (goodCount(b.inputs, Good.ash) < FERTILISING_ASH_PER_YEAR) {
    return b.cropLoads;
  }
  addGoods(b.inputs, Good.ash, -FERTILISING_ASH_PER_YEAR);
  consume(world, b.owner, Good.ash, FERTILISING_ASH_PER_YEAR);
  return Math.round(b.cropLoads * FERTILISING_YIELD);
}

/** The seat's garrisons, as the warrior-farmers' paddy bonus counts them. */
function posts(world: World, owner: Owner): Post[] {
  const out: Post[] = [];
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || !isMilitary(b)) continue;
    const ashigaru = garrisonOf(world, b).filter(
      u => u.kind === UnitTypeId.ashigaru,
    ).length;
    if (ashigaru === 0) continue;
    out.push({type: b.type, owner, x: b.x, y: b.y, ashigaru});
  }
  return out;
}

/** What a field sown now will give: the scribe's survey, an irrigation weir
 * and warrior-farmers garrisoned nearby each add to it, and their bonuses
 * multiply. Fertilising multiplies it again as the crop ripens. */
function loadsSown(world: World, b: Building): number {
  const survey = b.surveyed ? SURVEY_YIELD : 1;
  const weir = irrigated(b) ? IRRIGATION_YIELD : 1;
  const {warriorPolicy} = world.players[b.owner]!;
  const farmers =
    warriorPolicy === PolicyId.warriorFarmers
      ? 1 + farmerBonus(b, posts(world, b.owner), warriorPolicy)
      : 1;
  return Math.round(
    PADDY_LOADS * survey * weir * farmers * paddyYieldOf(world),
  );
}

/** A typhoon arrives over (x, y). What stands under it loses a share, less
 * of it where a weir holds the water. */
export function strikeFields(
  world: World,
  x: number,
  y: number,
  radius: number,
): void {
  for (const b of paddies(world)) {
    if (b.crop !== Crop.growing) continue;
    const c = footprintCentre(footprintOf(b));
    if ((c.x - x) ** 2 + (c.y - y) ** 2 > radius ** 2) continue;
    const loss = irrigated(b) ? TYPHOON_LOSS_IRRIGATED : TYPHOON_LOSS;
    const loads = Math.round(b.cropLoads * (1 - loss));
    b.cropLoads = loads;
    if (loads === 0) b.crop = Crop.fallow;
  }
}

/** One tick of the farmer at the field. True while there is work in it. */
export function farm(world: World, b: Building, farmer: Unit): boolean {
  const centre = footprintCentre(footprintOf(b));
  farmer.lookX = centre.x;
  farmer.lookY = centre.y;
  const season = seasonAt(world.tick);
  const planting = season === Season.spring && b.crop === Crop.fallow;
  const reaping = season === Season.autumn && b.crop === Crop.ripe;
  if (!planting && !reaping) {
    farmer.action = Action.idle;
    return false;
  }
  farmer.action = Action.work;
  if (b.cycleTicks === 0) {
    b.cycleTicks = planting
      ? PADDY_PLANT_TICKS
      : Math.round(PADDY_REAP_TICKS / PADDY_LOADS);
  }
  b.progress++;
  if (b.progress < b.cycleTicks) return true;
  if (planting) {
    sow(b, Crop.growing, loadsSown(world, b));
    return true;
  }
  for (const [good, n] of goodEntries(PADDY_LOAD)) {
    // A vassal's lord takes its share of the rice from the field.
    const stays = good === Good.rice ? reapedRice(world, b.owner, n) : n;
    if (good === Good.rice) noteReaped(world, b.owner, n);
    addGoods(b.outputs, good, stays);
    produce(world, b.owner, good, n);
  }
  sow(b, Crop.ripe, b.cropLoads - 1);
  return true;
}
