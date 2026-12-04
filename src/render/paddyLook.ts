/** Which way a paddy's field looks, from its crop and the time of year. */
import type {PaddyStage} from '../../tools/art/designs/buildings/ricePaddy.ts';
import type {BuildingSnap} from '../protocol/messages.ts';
import {
  PADDY_LOADS,
  seasonAt,
  SEASON_TICKS,
  seasonProgress,
} from '../sim/defs/seasons.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import * as Season from '../sim/ids/seasonIdEnum.ts';
import * as Upgrade from '../sim/ids/upgradeIdEnum.ts';

/** The green rice is redrawn taller this many times over the summer. */
const GROWTH_STEPS = 4;

/** A number that changes whenever fields are due a new look though their
 * buildings have not changed: with the season, and as the summer goes on. */
export function fieldCalendar(tick: number): number {
  return Math.floor(tick / (SEASON_TICKS / GROWTH_STEPS));
}

export function paddyLook(
  b: Pick<BuildingSnap, 'crop' | 'cropLoads'> &
    Partial<Pick<BuildingSnap, 'upgrades' | 'surveyed'>>,
  tick: number,
): PaddyStage {
  const field = fieldLook(b, tick);
  // Only what is there, so that a plain field keeps its plain key.
  const weir = b.upgrades?.includes(Upgrade.irrigationWeir);
  const ash = b.upgrades?.includes(Upgrade.fertilising);
  return {
    ...field,
    ...(weir && {weir}),
    ...(ash && {ash}),
    ...(b.surveyed && {surveyed: true}),
  };
}

function fieldLook(
  b: Pick<BuildingSnap, 'crop' | 'cropLoads'>,
  tick: number,
): PaddyStage {
  const season = seasonAt(tick);
  // A surveyed or irrigated field gives more loads than a plain full one.
  const standing = Math.min(1, b.cropLoads / PADDY_LOADS);
  if (season === Season.winter) {
    return {field: 'frozen', grown: 0, standing: 1};
  }
  if (b.crop === Crop.ripe) return {field: 'ripe', grown: 1, standing};
  if (b.crop === Crop.growing) {
    if (season === Season.spring) {
      return {field: 'seedlings', grown: 0, standing};
    }
    const step = Math.floor(seasonProgress(tick) * GROWTH_STEPS) + 1;
    return {field: 'green', grown: step / GROWTH_STEPS, standing};
  }
  const field = season === Season.autumn ? 'stubble' : 'water';
  return {field, grown: 0, standing: 1};
}
