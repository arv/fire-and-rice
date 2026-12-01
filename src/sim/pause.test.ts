/** Pausing and resuming a building. */
import {describe, expect, test} from 'vitest';
import {village} from './debug/scenario.ts';
import {BUILDING_DEFS} from './defs/buildings.ts';
import * as Status from './ids/buildingStatusEnum.ts';
import * as K from './ids/commandKindEnum.ts';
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
