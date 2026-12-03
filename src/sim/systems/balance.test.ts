/**
 * The matchup Erik settled on 2026-11-30: about 3 ashigaru trade evenly with
 * a samurai. A change to the numbers or to fighting that undoes it should be
 * a decision, not an accident. On 2026-12-03 samurai began to charge by
 * themselves, which tips 3 marching spearmen just short; 3 braced still win.
 */
import {describe, expect, it} from 'vitest';
import * as Ability from '../ids/abilityIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {bareWorld} from '../testUtils.ts';
import {tickWorld, type PlayerCommand} from '../tick.ts';
import {isDead, spawnUnit} from '../world.ts';

const O = playMin(blankMap(64));

/** One samurai attack-moves into spearmen, who march at him or stand braced,
 * all at rank 0. */
function fight(
  spearmen: number,
  braced = false,
): {samuraiFell: boolean; lost: number} {
  const world = bareWorld(2);
  const foot = Array.from({length: spearmen}, (_, i) =>
    spawnUnit(
      world,
      UnitTypeId.ashigaru,
      0,
      O + 20.5,
      O + 20.5 + i - spearmen / 2,
    ),
  );
  const rider = spawnUnit(world, UnitTypeId.samurai, 1, O + 28.5, O + 20.5);
  const march = (playerId: number, unitIds: number[], x: number) => ({
    playerId,
    cmd: {
      kind: K.attackMove,
      unitIds,
      x: O + x,
      y: O + 20,
      queue: false,
      half: false,
    },
  });
  const ids = foot.map(u => u.id);
  const wall = {
    playerId: 0,
    cmd: {
      kind: K.useAbility,
      unitIds: ids,
      ability: Ability.spearWall,
      x: 0,
      y: 0,
    },
  };
  let orders: PlayerCommand[] = [
    braced ? wall : march(0, ids, 28),
    march(1, [rider.id], 19),
  ];
  for (let t = 0; t < 20 * 120; t++) {
    if (isDead(rider) || foot.every(isDead)) break;
    tickWorld(world, orders);
    orders = [];
  }
  return {samuraiFell: isDead(rider), lost: foot.filter(isDead).length};
}

describe('spearmen against a samurai', () => {
  it('two are not enough', () => {
    expect(fight(2)).toEqual({samuraiFell: false, lost: 2});
  });

  it('three braced bring it down, and pay two for it', () => {
    expect(fight(3, true)).toEqual({samuraiFell: true, lost: 2});
  });

  it('three marching at its charge fall just short', () => {
    expect(fight(3)).toEqual({samuraiFell: false, lost: 3});
  });

  it('four marching bring it down', () => {
    expect(fight(4)).toEqual({samuraiFell: true, lost: 1});
  });
});
