/**
 * What a page's picture shows: a small made-up place (render/town.ts) with
 * the building at work, or the unit standing where it is armed. Nothing here
 * is the game's rules; the defs say only what stands where.
 */
import {
  makeTown,
  standAt,
  type Town,
  type TownPlan,
} from '../../render/town.ts';
import type {BackdropEye} from '../../render/viewApi.ts';
import {buildingDef} from '../../sim/defs/buildings.ts';
import {goodEntries, type GoodAmounts} from '../../sim/defs/goods.ts';
import * as Status from '../../sim/ids/buildingStatusEnum.ts';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import type {BuildingTypeId, UnitTypeId} from '../../sim/ids/types.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';

export type Subject =
  | {kind: 'building'; id: BuildingTypeId}
  | {kind: 'unit'; id: UnitTypeId};

export interface Scene {
  town: Town;
  eye: BackdropEye;
}

/** Tiles across the made-up map: room enough for one place and its wood. */
const PLAY = 48;
/** Where the place stands, from the map's start: clear of its edge. */
const AT = {dx: 0, dy: -6};
const PITCH = (24 * Math.PI) / 180;

/** Each good of a pile, so many of it. */
function times(amounts: GoodAmounts, n: number): GoodAmounts {
  return Object.fromEntries(goodEntries(amounts).map(([good]) => [good, n]));
}

/** A building working, its goods lying in its piles as they would. */
function working(type: BuildingTypeId): TownPlan {
  const def = buildingDef(type);
  const recipe = def.recipes[0];
  const stock: GoodAmounts =
    def.store === 'all'
      ? {[Good.log]: 6, [Good.stone]: 4, [Good.rice]: 4}
      : def.store === 'food'
        ? {[Good.rice]: 8, [Good.fish]: 3}
        : {};
  return {
    type,
    ...AT,
    with: {
      status: Status.ok,
      progress01: 0.5,
      staffed: def.worker !== Job.none,
      inputs: recipe ? times(recipe.inputs, 2) : {},
      outputs: recipe ? times(recipe.outputs, 3) : {},
      stock,
    },
  };
}

/** Where each unit is shown: where it is armed or kept, or a workshop. */
const HOME: Readonly<Record<UnitTypeId, BuildingTypeId | null>> = {
  [U.settler]: B.headquarters,
  [U.worker]: B.smithy,
  [U.packHorse]: B.stable,
  [U.boat]: null,
  [U.ashigaru]: B.castle,
  [U.musketeer]: B.castle,
  [U.samurai]: B.castle,
};

/** A rank of so many before the door. */
const RANK: Readonly<Record<UnitTypeId, number>> = {
  [U.settler]: 3,
  [U.worker]: 0,
  [U.packHorse]: 1,
  [U.boat]: 0,
  [U.ashigaru]: 3,
  [U.musketeer]: 3,
  [U.samurai]: 2,
};

/** Whether the page has a picture. */
export function pictured(subject: Subject): boolean {
  return subject.kind === 'building' || HOME[subject.id] !== null;
}

/** The picture for a page, or null where there is none (a boat, which
 * wants open water the made-up map may not have). */
export function sceneOf(subject: Subject): Scene | null {
  if (!pictured(subject)) return null;
  const type = subject.kind === 'building' ? subject.id : HOME[subject.id]!;
  const town = makeTown([working(type)], 1, PLAY, 7, {
    sensible: true,
    level: true,
  });
  const b = town.buildings.values().next().value;
  if (!b) return null;
  const def = buildingDef(type);
  // The town stands somebody at every door; only a trade's works there.
  if (def.workers === 0) {
    town.units = town.units.filter(u => u.role !== 'worker');
  }
  const side = def.size;
  const middle = {x: b.x + side / 2, y: b.y + side / 2};
  const rank = subject.kind === 'unit' ? RANK[subject.id] : 0;
  for (let n = 0; n < rank; n++) {
    standAt(
      town,
      subject.id as UnitTypeId,
      middle.x + (n - (rank - 1) / 2) * 0.9,
      b.y + side + 0.75,
    );
  }
  // A unit is seen closer than its building: the rank, with the door
  // behind it.
  const near = rank > 0;
  return {
    town,
    eye: {
      x: middle.x,
      y: near ? b.y + side : middle.y,
      distance: near ? 1.8 + side * 0.8 : 2.4 + side * 1.9,
      pitch: near ? PITCH * 0.85 : PITCH,
      aside: 0,
    },
  };
}
