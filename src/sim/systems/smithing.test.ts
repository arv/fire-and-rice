import {describe, expect, it} from 'vitest';
import {village, type Village} from '../debug/scenario.ts';
import {buildingDef} from '../defs/buildings.ts';
import {goodEntries} from '../defs/goods.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Reason from '../ids/forgeReasonEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  GoodId as Good,
} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {run} from '../testUtils.ts';
import {placeBuilding, type Building, type World} from '../world.ts';
import {forgePlan, nextToForge} from './smithing.ts';

const MINUTE = 60 * TICKS_PER_SECOND;

function built(v: Village, type: BuildingType, dy = 0): Building {
  return placeBuilding(v.world, type, 0, v.at.x - 8, v.at.y + dy, {
    built: true,
  });
}

function recipeOf(good: Good): number {
  return buildingDef(BuildingTypeId.smithy).recipes.findIndex(r =>
    goodEntries(r.outputs).some(([g]) => g === good),
  );
}

function runUntil(world: World, ticks: number, done: () => boolean): void {
  for (let t = 0; t < ticks && !done(); t++) run(world, 1);
  expect(done()).toBe(true);
}

/** A smithy with nothing on its list, and no shovel in the village. */
function smithy() {
  const v = village();
  v.world.players[0]!.smithy = [];
  delete v.hq.stock[GoodId.shovel];
  const forge = built(v, BuildingTypeId.smithy, -6);
  return {...v, forge};
}

describe("a smithy's plan", () => {
  it('rests with nothing wanted', () => {
    const {world, forge} = smithy();
    run(world, 20);
    expect(forgePlan(world, forge)).toEqual({
      recipe: -1,
      inHand: false,
      why: Reason.none,
      whom: 0,
    });
  });

  it('names the empty post a tool is for, next and then in hand', () => {
    const v = smithy();
    const {world, forge} = v;
    const pit = built(v, BuildingTypeId.ironSandPit);
    runUntil(world, MINUTE, () => nextToForge(world, forge) >= 0);
    expect(forgePlan(world, forge)).toEqual({
      recipe: recipeOf(GoodId.shovel),
      inHand: false,
      why: Reason.post,
      whom: BuildingTypeId.ironSandPit,
    });

    forge.inputs = {[GoodId.pigIron]: 2, [GoodId.charcoal]: 2};
    runUntil(world, MINUTE, () => forge.progress > 0);
    expect(forgePlan(world, forge)).toEqual({
      recipe: recipeOf(GoodId.shovel),
      inHand: true,
      why: Reason.post,
      whom: BuildingTypeId.ironSandPit,
    });
    expect(pit.workerId).toBe(-1);
  });

  it('names the soldier the gear is for', () => {
    const {world, forge, hq} = smithy();
    delete hq.stock[GoodId.spear];
    hq.training = [UnitTypeId.ashigaru];
    expect(forgePlan(world, forge)).toMatchObject({
      recipe: recipeOf(GoodId.spear),
      why: Reason.soldier,
      whom: UnitTypeId.ashigaru,
    });
  });

  it('says the list asks for it, and nothing when paused', () => {
    const {world, forge, hq} = smithy();
    delete hq.stock[GoodId.sickle];
    world.players[0]!.smithy = [{good: GoodId.sickle, keep: 2}];
    expect(forgePlan(world, forge)).toEqual({
      recipe: recipeOf(GoodId.sickle),
      inHand: false,
      why: Reason.list,
      whom: 0,
    });
    forge.paused = true;
    expect(forgePlan(world, forge).recipe).toBe(-1);
  });

  it('is what the smith then starts', () => {
    const {world, forge, hq} = smithy();
    hq.stock[GoodId.pigIron] = 20;
    hq.stock[GoodId.charcoal] = 20;
    delete hq.stock[GoodId.spear];
    delete hq.stock[GoodId.axe];
    world.players[0]!.smithy = [
      {good: GoodId.spear, keep: 1},
      {good: GoodId.axe, keep: 2},
    ];
    let starts = 0;
    for (let t = 0; t < 6 * MINUTE; t++) {
      const before = forgePlan(world, forge);
      const idle = forge.progress === 0;
      run(world, 1);
      if (idle && forge.progress > 0) {
        starts++;
        expect(forge.recipe).toBe(before.recipe);
      }
    }
    expect(starts).toBeGreaterThanOrEqual(2);
  });
});
