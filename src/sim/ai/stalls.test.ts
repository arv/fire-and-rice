/**
 * A computer seat is never stuck. Whole matches with nobody watching, and a
 * watchdog (debug/stalls.ts) that fails when a seat that has not lost goes
 * too long without placing, training, hauling or making anything, keeps a
 * building waiting where nobody will come, or leaves carriers idle while
 * goods wait at the doors.
 *
 * Easy and Hard are in stallsDifficulty.test.ts: a file is the least a CI
 * shard can take, and the two halves are about as long as each other.
 *
 * Short by default. VITE_AI_LONG=1 (vitest only passes VITE_ variables on) plays an hour on every seed.
 */
import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {StallWatch} from '../debug/stalls.ts';
import {minutes} from '../defs/time.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {destroyBuilding, isDead, killUnit} from '../world.ts';
import {createMatch, type AiMatch} from './match.ts';
import {LIMITS, SEEDS, SIZES, playTicks, playWatched} from './stallPlay.ts';

const PLAY = playTicks(import.meta.env.VITE_AI_LONG === '1');

function count(match: AiMatch, seat: number, type: BuildingTypeId): number {
  let n = 0;
  for (const b of match.world.buildings.values()) {
    if (!b.dead && b.owner === seat && b.type === type) n++;
  }
  return n;
}

describe('a computer seat is never stuck', () => {
  for (const {seats, size} of SIZES) {
    for (const seed of SEEDS) {
      it(`${seats} seats on ${size}, seed ${seed}`, () => {
        const match = createMatch({seed, seats, mapSize: size});
        const stalls = playWatched(match, PLAY, new StallWatch(LIMITS));
        expect(stalls).toEqual([]);
        expect(checkInvariants(match.world).violations).toEqual([]);
      }, 600_000);
    }
  }

  it('recovers when it is raided: key buildings and hands lost mid-game', () => {
    // On some seeds, about one in ten, the other seat overruns it while it is
    // down. That is the raid working, not a stall: this is a seed it survives.
    const match = createMatch({seed: 1, seats: 2});
    const watch = new StallWatch(LIMITS);
    const stalls = playWatched(match, minutes(10), watch);
    const {world} = match;
    const lost: BuildingTypeId[] = [
      B.woodcutter,
      B.ricePaddy,
      B.quarry,
      B.fishery,
      B.smithy,
    ];
    const before = new Map(lost.map(t => [t, count(match, 0, t)]));
    // A raid: one of each, and a third of the settlers.
    for (const type of lost) {
      const b = [...world.buildings.values()].find(
        x => !x.dead && x.owner === 0 && x.type === type,
      );
      if (b) destroyBuilding(world, b);
    }
    let n = 0;
    for (const u of world.units.values()) {
      if (u.owner === 0 && u.kind === U.settler && !isDead(u) && n++ % 3 === 0)
        killUnit(world, u);
    }
    stalls.push(...playWatched(match, minutes(12), watch));
    expect(world.players[0]!.alive).toBe(true);
    expect(stalls).toEqual([]);
    const after = new Map(lost.map(t => [t, count(match, 0, t)]));
    // Everything it lost it has again.
    for (const type of lost) {
      expect(after.get(type)).toBeGreaterThanOrEqual(before.get(type)!);
    }
    expect(checkInvariants(match.world).violations).toEqual([]);
  }, 600_000);
});
