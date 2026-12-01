/**
 * A tea plantation's year (hand-off sections 6 and 9): two picks, one in
 * spring and one in summer. The leaves are there for the whole of a pick's
 * season, so a plantation built and manned during it gives that pick. The
 * farmer picks load by load onto the stack at the door; what is still on the
 * bushes when the season ends is lost. Nothing speeds or fattens a seasonal
 * crop, and a typhoon leaves tea alone.
 *
 * As at a paddy, `crop` and `cropLoads` say what is on the bushes and the
 * load in hand is the ordinary `progress` of `cycleTicks`.
 */
import {addGoods} from '../defs/goods.ts';
import {
  seasonAt,
  SEASON_TICKS,
  TEA_PER_PICK,
  TEA_PICK_SEASONS,
  TEA_PICK_TICKS,
} from '../defs/seasons.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Crop from '../ids/cropStageEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {dict, int} from '../schema.ts';
import type {Building, Unit, World} from '../world.ts';
import {produce} from './logisticsLedger.ts';
import {defineSlice, getSlice} from './system.ts';

/** By plantation: the season, counted from the match's start, whose leaves
 * it has been given. */
export const flushSlice = defineSlice(
  'production.teaFlush',
  dict(int(0)),
  () => new Map<number, number>(),
);

function bare(b: Building): void {
  b.crop = Crop.fallow;
  b.cropLoads = 0;
  b.progress = 0;
  b.cycleTicks = 0;
}

/** As a season begins, whatever was not picked is gone. */
export function clearTea(world: World): void {
  for (const b of world.buildings.values()) {
    if (!b.dead && b.type === B.teaPlantation) bare(b);
  }
}

/** One tick of the farmer among the bushes. True while there is work. */
export function pickTea(world: World, b: Building, farmer: Unit): boolean {
  const centre = footprintCentre(footprintOf(b));
  farmer.lookX = centre.x;
  farmer.lookY = centre.y;
  const season = Math.floor(world.tick / SEASON_TICKS);
  const flushed = getSlice(world, flushSlice);
  const isPickSeason = TEA_PICK_SEASONS.includes(seasonAt(world.tick));
  if (isPickSeason && flushed.get(b.id) !== season) {
    flushed.set(b.id, season);
    bare(b);
    b.crop = Crop.ripe;
    b.cropLoads = TEA_PER_PICK;
  }
  if (b.crop !== Crop.ripe) {
    farmer.action = Action.idle;
    return false;
  }
  farmer.action = Action.work;
  b.cycleTicks = Math.round(TEA_PICK_TICKS / TEA_PER_PICK);
  b.progress++;
  if (b.progress < b.cycleTicks) return true;
  addGoods(b.outputs, Good.tea, 1);
  produce(world, b.owner, Good.tea, 1);
  b.progress = 0;
  b.cycleTicks = 0;
  b.cropLoads--;
  if (b.cropLoads === 0) bare(b);
  return true;
}
