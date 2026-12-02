/**
 * A computer seat is never stuck. Whole matches with nobody watching, and a
 * watchdog (debug/stalls.ts) that fails when a seat that has not lost goes
 * too long without placing, training, hauling or making anything, keeps a
 * building waiting where nobody will come, or leaves carriers idle while
 * goods wait at the doors.
 *
 * Short by default. VITE_AI_LONG=1 (vitest only passes VITE_ variables on) plays an hour on every seed.
 */
import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {StallWatch} from '../debug/stalls.ts';
import {minutes} from '../defs/time.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import type {DifficultyId} from '../ids/types.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {destroyBuilding, isDead, killUnit} from '../world.ts';
import {createMatch, type AiMatch} from './match.ts';
import {LIMITS, playWatched} from './stallPlay.ts';

const LONG = import.meta.env.VITE_AI_LONG === '1';
const PLAY = minutes(LONG ? 60 : 20);
/** Seats and the map each is given (defs/mapGen.ts). */
const SIZES: readonly {seats: number; size: number}[] = [
  {seats: 2, size: 80},
  {seats: 3, size: 92},
  {seats: 4, size: 100},
];
const SEEDS = [1, 7, 42];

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

  // Easy and Hard play by their own plans and must not stall either. Four
  // matches each in the normal run: the long run plays every seed.
  const OTHERS: readonly {name: string; id: DifficultyId}[] = [
    {name: 'Easy', id: Difficulty.easy},
    {name: 'Hard', id: Difficulty.hard},
  ];
  const FEW: readonly {seats: number; size: number; seed: number}[] = [
    {seats: 2, size: 80, seed: 1},
    {seats: 2, size: 80, seed: 7},
    {seats: 3, size: 92, seed: 42},
    {seats: 4, size: 100, seed: 1},
  ];
  for (const {name, id} of OTHERS) {
    for (const {seats, size, seed} of LONG
      ? SIZES.flatMap(s => SEEDS.map(seed => ({...s, seed})))
      : FEW) {
      it(`${name}, ${seats} seats on ${size}, seed ${seed}`, () => {
        const match = createMatch({
          seed,
          seats,
          mapSize: size,
          difficulty: id,
        });
        const stalls = playWatched(match, PLAY, new StallWatch(LIMITS));
        expect(stalls).toEqual([]);
        expect(checkInvariants(match.world).violations).toEqual([]);
      }, 600_000);
    }
  }

  it('Hard alone does not stall on the way to its muskets', () => {
    const match = createMatch({
      seed: 7,
      seats: 1,
      mapSize: 80,
      difficulty: Difficulty.hard,
    });
    const stalls = playWatched(match, minutes(45), new StallWatch(LIMITS));
    expect(stalls).toEqual([]);
    expect(checkInvariants(match.world).violations).toEqual([]);
  }, 600_000);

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
