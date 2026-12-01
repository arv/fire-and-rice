/**
 * What the building panel says about a paddy's field, a tea plantation's
 * bushes and food going
 * bad at a door, worked out from the snapshot (FieldStatus.tsx draws it).
 */
import type {BuildingSnap} from '../protocol/messages';
import {
  PADDY_LOADS,
  SEASON_NAMES,
  seasonAt,
  TEA_PICK_SEASONS,
} from '../sim/defs/seasons';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import * as Season from '../sim/ids/seasonIdEnum.ts';

/** What stands in the field and what comes of it, or null for a building
 * without one. */
export function fieldLine(b: BuildingSnap, tick: number): string | null {
  if (b.state !== BuildingState.built) return null;
  if (b.type === BuildingTypeId.teaPlantation) return teaLine(b, tick);
  if (b.type !== BuildingTypeId.ricePaddy) return null;
  const n = b.cropLoads;
  if (b.crop === Crop.growing) {
    return n < PADDY_LOADS
      ? `A typhoon struck: ${n} of ${PADDY_LOADS} rice and straw left for autumn`
      : `Growing: ${n} rice and ${n} straw this autumn`;
  }
  if (b.crop === Crop.ripe) return `Harvest: ${n} rice and ${n} straw to reap`;
  if (seasonAt(tick) !== Season.spring) return 'Fallow until spring';
  if (!b.staffed) return 'Needs its farmer before spring ends';
  return b.progress01 > 0 ? 'Planting' : 'To be planted this spring';
}

/** The bushes: two picks a year, and what becomes of this one. */
function teaLine(b: BuildingSnap, tick: number): string {
  if (b.crop === Crop.ripe) return `Picking: ${b.cropLoads} tea left`;
  const season = seasonAt(tick);
  if (!TEA_PICK_SEASONS.includes(season)) return 'Next pick in spring';
  const name = SEASON_NAMES[season]!;
  if (!b.staffed) return `Needs its farmer before ${name.toLowerCase()} ends`;
  const next = season === Season.spring ? 'summer' : 'spring';
  return `${name} pick done; the next is in ${next}`;
}

export interface SpoilLine {
  text: string;
  /** Under a minute left. */
  urgent: boolean;
}

/** How long the oldest food at the door has, or null when none is there. */
export function spoilLine(b: BuildingSnap, tick: number): SpoilLine | null {
  if (b.spoilTick < 0) return null;
  const left = Math.ceil((b.spoilTick - tick) / TICKS_PER_SECOND);
  if (left <= 0) return {text: 'Food outside is spoiling', urgent: true};
  const minutes = Math.floor(left / 60);
  const seconds = String(left % 60).padStart(2, '0');
  return {
    text: `Food outside spoils in ${minutes}:${seconds}`,
    urgent: left <= 60,
  };
}
