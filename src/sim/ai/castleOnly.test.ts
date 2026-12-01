/**
 * A seat beaten down to its castle: no headquarters to run a town from and
 * no hands to carry rice to the castle. See also stalls.test.ts.
 */
import {describe, expect, it} from 'vitest';
import {StallWatch} from '../debug/stalls.ts';
import {minutes} from '../defs/time.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {destroyBuilding, isDead, killUnit} from '../world.ts';
import {createMatch} from './match.ts';
import {LIMITS, playWatched} from './stallPlay.ts';

describe('a seat down to its castle', () => {
  it('with only a castle left it gives up a trade for hands', () => {
    // Seat 2 of 3 on 92, seed 7, was beaten down to a castle with no
    // settlers: no store to run a town from, nobody to haul rice to the
    // castle, so nobody was ever born, and the seat sat for ever.
    const match = createMatch({seed: 7, seats: 1});
    const {world} = match;
    const castleStands = (): boolean =>
      [...world.buildings.values()].some(
        b => !b.dead && b.type === B.castle && b.state === State.built,
      );
    while (world.tick < minutes(30) && !castleStands()) match.step();
    expect(castleStands()).toBe(true);
    for (const b of world.buildings.values()) {
      if (b.dead) continue;
      if (b.type === B.headquarters) destroyBuilding(world, b);
      // The rice the castle had on hand went with the hands.
      if (b.type === B.castle) b.inputs = {};
      // The harvest, lying at the paddy's door.
      if (b.type === B.ricePaddy) b.outputs = {[Good.rice]: 5};
    }
    for (const u of world.units.values()) {
      if (u.kind === U.settler || u.kind === U.packHorse) killUnit(world, u);
    }
    const orders = [];
    for (let t = 0; t < 400; t++) orders.push(...match.step());
    expect(orders.some(o => o.cmd.kind === K.demolish)).toBe(true);
    const stalls = playWatched(match, minutes(8), new StallWatch(LIMITS));
    const settlers = [...world.units.values()].filter(
      u => u.kind === U.settler && !isDead(u),
    );
    expect(settlers.length).toBeGreaterThanOrEqual(2);
    expect(stalls).toEqual([]);
  }, 600_000);
});
