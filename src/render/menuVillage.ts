/**
 * The village behind the menu: a few workshops at the edge of a wood on an
 * autumn evening, their fires lit, with people carrying goods between them.
 * It is drawn by the match's own view, so it looks as the game does.
 */
import type {Cargo} from '../protocol/messages.ts';
import type {UnitRow} from '../protocol/sabLayout.ts';
import {SEASON_TICKS} from '../sim/defs/seasons.ts';
import {facingOfAngle} from '../sim/footprint.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import {
  makeTown,
  stepTown,
  TOWN_TICK,
  townCargo,
  UNHURRIED,
  type TownPlan,
} from './town.ts';
import type {BackdropEye, ViewWorld} from './viewApi.ts';

/** The kiln's mouth looks south-west, far enough round for its door to be on
 * the west: whoever tends it, or stops at its door, is then beside its fire
 * as the menu sees it, not in front. */
const KILN_ANGLE = 220;
const working = {status: Status.ok, progress01: 0.5, staffed: true};

/** From the map's first start, in tiles. */
const PLANS: readonly TownPlan[] = [
  {
    type: B.tatara,
    dx: 3,
    dy: -20,
    with: {
      ...working,
      // What is brought to it lies here already, and one load more of
      // charcoal, two to a column, starts no column: a column more in the
      // pile moves over everything laid beside it (piles.ts), under whoever
      // is bending to it.
      inputs: {
        [Good.ironSand]: 6,
        [Good.charcoal]: 5,
        [Good.log]: 1,
        [Good.rice]: 1,
      },
      outputs: {[Good.pigIron]: 4},
    },
  },
  {
    type: B.charcoalKiln,
    dx: 1,
    dy: -14,
    with: {
      ...working,
      facing: facingOfAngle(KILN_ANGLE),
      angle: KILN_ANGLE,
      inputs: {[Good.log]: 4},
      outputs: {[Good.charcoal]: 4, [Good.ash]: 2},
    },
    good: Good.charcoal,
    // Its charcoal comes of a burn, as in the game, which its burner brings
    // out to the pile and feeds with logs he fetches from the other.
    burn: 30,
  },
  {
    type: B.smithy,
    dx: -3,
    dy: -19,
    with: {
      ...working,
      inputs: {[Good.pigIron]: 2},
      outputs: {[Good.spear]: 3},
    },
    good: Good.pigIron,
    brought: true,
  },
  {
    type: B.woodcutter,
    dx: -9,
    dy: -16,
    with: {...working, outputs: {[Good.log]: 6}},
    good: Good.log,
    // To the kiln, which burns them.
    other: 1,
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
  /** How its loads change hands, for the view (`MatchViewInit.unhurried`),
   * and the tick its rows are published as. */
  unhurried: number;
  tick: number;
  /** Its people, `dt` seconds on. */
  step(dt: number): UnitRow[];
  /** Whether a pile has changed since this was last asked: the view is to
   * be told its buildings have. */
  restocked(): boolean;
  /** What its pack horses carry now, and who leads them. */
  cargo(): Cargo[];
}

export function menuVillage(): MenuVillage {
  const town = makeTown(PLANS, WALKERS, PLAY, undefined, {
    pace: PACE,
    sensible: true,
    level: true,
  });
  const {x, y} = town.start;
  town.units = town.units.filter(
    u => u.route || u.ledBy || u.role === 'worker',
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
    unhurried: UNHURRIED,
    tick: TOWN_TICK,
    step: dt => stepTown(town, dt),
    restocked: () => {
      const {changed} = town;
      town.changed = false;
      return changed;
    },
    cargo: () => townCargo(town),
  };
}
