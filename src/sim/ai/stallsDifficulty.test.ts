/**
 * Easy and Hard play by their own plans and must not stall either: the
 * other half of stalls.test.ts, which says what a stall is.
 */
import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {StallWatch} from '../debug/stalls.ts';
import {minutes} from '../defs/time.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import type {DifficultyId} from '../ids/types.ts';
import {createMatch} from './match.ts';
import {LIMITS, SEEDS, SIZES, playTicks, playWatched} from './stallPlay.ts';

const LONG = import.meta.env.VITE_AI_LONG === '1';
const PLAY = playTicks(LONG);

describe('a computer seat is never stuck, Easy or Hard', () => {
  // Four matches each in the normal run: the long run plays every seed.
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
      // As warrior-farmers: a warrior class seldom gets to them.
      seed: 8,
      seats: 1,
      mapSize: 80,
      difficulty: Difficulty.hard,
    });
    const stalls = playWatched(match, minutes(45), new StallWatch(LIMITS));
    expect(stalls).toEqual([]);
    expect(checkInvariants(match.world).violations).toEqual([]);
  }, 600_000);
});
