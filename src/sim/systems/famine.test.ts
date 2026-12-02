/**
 * The famine warning means people will really go hungry: no rice anywhere
 * in the seat that settlers could still be fed with. The effects (no new
 * settlers at the headquarters, stipends owed) are population.ts's and
 * policies.ts's and start only when carriers have found no rice to bring,
 * which is the same moment.
 */
import {describe, expect, it} from 'vitest';
import {spawnSettlers} from '../debug/scenario.ts';
import {minutes, TICKS_PER_SECOND} from '../defs/time.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {playMin} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {placeBuilding, type Building, type World} from '../world.ts';

const famines = (world: World): number =>
  world.pendingEvents
    .splice(0)
    .filter(e => e.kind === Event.famine && e.playerId === 0).length;

function village(settlers = 5): {
  world: World;
  hq: Building;
  granary: Building;
  m: number;
} {
  const world = bareWorld(1, 64, 5);
  const m = playMin(world.map) + 20;
  const hq = placeBuilding(world, B.headquarters, 0, m, m, {built: true});
  hq.stock = {};
  const granary = placeBuilding(world, B.granary, 0, m + 10, m, {built: true});
  granary.stock = {};
  spawnSettlers(world, 0, m + 1, m + 6, settlers);
  return {world, hq, granary, m};
}

describe('the famine warning', () => {
  it('is not told while a granary has rice and carriers are bringing it', () => {
    const {world, granary} = village();
    granary.stock = {[Good.rice]: 10};
    run(world, TICKS_PER_SECOND * 20);
    expect(famines(world)).toBe(0);
  });

  it('is not told while the last rice is booked or in a carrier’s hands', () => {
    const {world, granary} = village();
    granary.stock = {[Good.rice]: 3};
    // Run until a carrier has lifted some and is walking with it: at no
    // tick in between is the seat out of rice.
    let walking = 0;
    for (let t = 0; t < TICKS_PER_SECOND * 30; t++) {
      run(world, 1);
      if ([...world.units.values()].some(u => u.carryGood === Good.rice)) {
        walking++;
      }
    }
    expect(walking).toBeGreaterThan(0);
    expect(famines(world)).toBe(0);
  });

  it('is told once when every store is empty, not again each tick', () => {
    const {world} = village();
    run(world, TICKS_PER_SECOND * 60);
    expect(famines(world)).toBe(1);
  });

  it('clears when rice comes back, and can come again in a later famine', () => {
    const {world, hq, granary} = village();
    run(world, TICKS_PER_SECOND * 5);
    expect(famines(world)).toBe(1);
    granary.stock = {[Good.rice]: 6};
    run(world, TICKS_PER_SECOND * 30);
    expect(famines(world)).toBe(0);
    // Eaten or sold, all of it, and a while later: news again.
    granary.stock = {};
    hq.stock = {};
    for (const u of world.units.values()) u.carryCount = 0;
    run(world, minutes(2) + TICKS_PER_SECOND * 5);
    expect(famines(world)).toBe(1);
  });

  it('is told when the only rice is in a granary nobody can carry from', () => {
    const {world, granary, m} = village();
    // A wall right across the map: no walking path joins them.
    const {size} = world.map;
    for (let y = 0; y < size; y++) {
      const idx = y * size + (m + 6);
      world.map.blocked[idx] = 1;
    }
    granary.stock = {[Good.rice]: 10};
    run(world, TICKS_PER_SECOND * 20);
    expect(famines(world)).toBe(1);
  });
});
