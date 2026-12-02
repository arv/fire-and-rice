/** Pausing and resuming a building. */
import {describe, expect, test} from 'vitest';
import {checkInvariants} from './debug/invariants.ts';
import {plantGrove, village} from './debug/scenario.ts';
import {BUILDING_DEFS} from './defs/buildings.ts';
import * as Status from './ids/buildingStatusEnum.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as Good from './ids/goodIdEnum.ts';
import * as Profession from './ids/professionIdEnum.ts';
import {NO_ID} from './ids/types.ts';
import {checkLedger, markLedger} from './systems/logisticsLedger.ts';
import {run} from './testUtils.ts';
import {placeBuilding} from './world.ts';

describe('resuming a building', () => {
  // A storehouse or a garrison has no worker to say how it is doing, and
  // once kept saying it was paused: badge, panel and all.
  test.each(BUILDING_DEFS.map(d => [d.key, d.id] as const))(
    'a %s no longer says it is paused',
    (_key, type) => {
      const {world, at} = village();
      const b = placeBuilding(world, type, 0, at.x - 8, at.y + 8, {
        built: true,
      });
      const setPaused = (paused: boolean) => ({
        playerId: 0 as const,
        cmd: {kind: K.setPaused, buildingId: b.id, paused},
      });
      run(world, 20, [setPaused(true)]);
      expect(b.status).toBe(Status.paused);
      run(world, 20, [setPaused(false)]);
      expect(b.paused).toBe(false);
      expect(b.status).not.toBe(Status.paused);
    },
  );
});

describe('pausing a building', () => {
  /** A woodcutter's hut by a grove, its man out at a tree. */
  function atWork() {
    const v = village(6);
    const {world, at} = v;
    plantGrove(world, at.x - 18, at.y + 4, 7, 1);
    const hut = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      0,
      at.x - 10,
      at.y + 8,
      {built: true},
    );
    v.hq.stock[Good.axe] = 1;
    const mark = markLedger(world);
    let ticks = 0;
    const until = (done: () => boolean): void => {
      while (!done()) {
        if (ticks++ > 5000) throw new Error('never happened');
        run(world, 1);
      }
    };
    const pause = (paused: boolean): void =>
      run(world, 1, [
        {playerId: 0, cmd: {kind: K.setPaused, buildingId: hut.id, paused}},
      ]);
    const man = () => world.units.get(hut.workerId);
    const check = (): void => {
      expect(checkInvariants(world).violations).toEqual([]);
      expect(checkLedger(world, mark)).toEqual([]);
    };
    return {...v, hut, until, pause, man, check};
  }

  test('sends its worker off, and the tool goes back to a store', () => {
    const v = atWork();
    v.until(() => v.hut.progress > 0);
    const man = v.man()!;
    expect(v.hq.stock[Good.axe] ?? 0).toBe(0);
    v.pause(true);
    expect(v.hut.workerId).toBe(NO_ID);
    expect(man.profession).toBe(Profession.none);
    expect(man.carryGood).toBe(Good.axe);
    v.until(() => v.hq.stock[Good.axe] === 1);
    run(v.world, 400);
    expect(v.hut.workerId).toBe(NO_ID);
    expect(v.hut.status).toBe(Status.paused);
    v.pause(false);
    v.until(() => v.man() !== undefined);
    expect(v.hq.stock[Good.axe] ?? 0).toBe(0);
    v.check();
  });

  test('lets a load on its way home be put down first', () => {
    const v = atWork();
    v.until(() => v.man()?.carryGood === Good.log);
    const man = v.man()!;
    v.pause(true);
    expect(man.carryGood).toBe(Good.log);
    v.until(() => v.hut.workerId === NO_ID);
    expect(v.hut.outputs[Good.log]).toBe(1);
    expect(man.carryGood).toBe(Good.axe);
    v.check();
  });
});
