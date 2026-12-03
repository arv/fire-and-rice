/**
 * The village behind the menu: a few workshops at the edge of a wood on an
 * autumn evening, their fires lit, with people carrying goods between them.
 * It is drawn by the match's own view, so it looks as the game does.
 */
import type {UnitRow} from '../protocol/sabLayout.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {SEASON_TICKS} from '../sim/defs/seasons.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import {makeTown, stepTown, type TownPlan} from './town.ts';
import type {BackdropEye, ViewWorld} from './viewApi.ts';

const working = {status: Status.ok, progress01: 0.5, staffed: true};

/** From the map's first start, in tiles. */
const PLANS: readonly TownPlan[] = [
  {
    type: B.tatara,
    dx: 3,
    dy: -20,
    with: {...working, inputs: {[Good.ironSand]: 6, [Good.charcoal]: 4}},
  },
  {
    type: B.charcoalKiln,
    dx: 1,
    dy: -14,
    with: {...working, inputs: {[Good.log]: 4}, outputs: {[Good.charcoal]: 4}},
    good: Good.charcoal,
  },
  {
    type: B.smithy,
    dx: -3,
    dy: -19,
    with: {...working, outputs: {[Good.spear]: 3}},
    good: Good.pigIron,
    brought: true,
  },
  {
    type: B.woodcutter,
    dx: -9,
    dy: -16,
    with: {...working, outputs: {[Good.log]: 6}},
    good: Good.log,
  },
  {
    type: B.granary,
    dx: 8,
    dy: -13,
    with: {stock: {[Good.rice]: 30}},
    good: Good.rice,
  },
];

/** Few enough to see what each is about. */
const WALKERS = 13;
/** Tiles a second: they walk, and do not run. */
const PACE = 0.4;
const PLAY = 112;
/** When the maples are at their reddest. */
export const VILLAGE_TICK = SEASON_TICKS * 2.6;

export interface MenuVillage {
  world: ViewWorld;
  eye: BackdropEye;
  /** Its people, `dt` seconds on. */
  step(dt: number): UnitRow[];
}

export function menuVillage(): MenuVillage {
  const town = makeTown(PLANS, WALKERS, PLAY, undefined, {
    pace: PACE,
    sensible: true,
    level: true,
  });
  const {x, y} = town.start;
  // The kiln's own man would stand in front of its fire.
  const burner = buildingDef(B.charcoalKiln).worker;
  town.units = town.units.filter(
    u => (u.route || u.role === 'worker') && u.profession !== burner,
  );
  return {
    world: town,
    eye: {
      x: x + 2.5,
      y: y - 16,
      distance: 9.5,
      pitch: (12 * Math.PI) / 180,
      aside: 0.42,
    },
    step: dt => stepTown(town, dt),
  };
}
