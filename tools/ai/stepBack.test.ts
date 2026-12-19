import {describe, expect, it} from 'vitest';
import * as K from '../../src/sim/ids/commandKindEnum.ts';
import * as U from '../../src/sim/ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../../src/sim/map.ts';
import {bareWorld} from '../../src/sim/testUtils.ts';
import {tickWorld} from '../../src/sim/tick.ts';
import {isDead, spawnUnit, type Unit} from '../../src/sim/world.ts';
import {stepBack} from './stepBack.ts';

const O = playMin(blankMap(64));

/** Ten loaded musketeers stand where ten spearmen come for them. */
function fight(seed: number, steps: boolean): {guns: number; spears: number} {
  const world = bareWorld(2, 64, seed);
  const line = (kind: typeof U.musketeer | typeof U.ashigaru, x: number) =>
    Array.from({length: 10}, (_, i) =>
      spawnUnit(
        world,
        kind,
        kind === U.musketeer ? 0 : 1,
        O + x + 0.5,
        O + 20.5 + i,
      ),
    );
  const guns = line(U.musketeer, 20);
  for (const g of guns) g.ammo = 3;
  const spears = line(U.ashigaru, 34);
  const left = (units: Unit[]): number => units.filter(u => !isDead(u)).length;
  for (let t = 0; t < 20 * 120 && left(guns) > 0 && left(spears) > 0; t++) {
    const orders = (steps ? stepBack(world, 0) : []).map(cmd => ({
      playerId: 0,
      cmd,
    }));
    // The spearmen keep coming, wherever the musketeers have got to.
    const at = guns.find(u => !isDead(u))!;
    const chase = {
      playerId: 1,
      cmd: {
        kind: K.attackMove,
        unitIds: spears.filter(u => !isDead(u)).map(u => u.id),
        x: Math.floor(at.x),
        y: Math.floor(at.y),
        queue: false,
        half: false,
      },
    };
    tickWorld(world, t % 40 === 0 ? [...orders, chase] : orders);
  }
  return {guns: left(guns), spears: left(spears)};
}

describe('stepping back between shots', () => {
  it('wins every time, and loses fewer musketeers', () => {
    const fights = Array.from({length: 20}, (_, i) => ({
      stood: fight(i + 1, false),
      stepped: fight(i + 1, true),
    }));
    const left = (how: 'stood' | 'stepped'): number =>
      fights.reduce((sum, f) => sum + f[how].guns, 0);
    expect(fights.filter(f => f.stepped.spears === 0).length).toBe(20);
    // Of 200 musketeers.
    expect(left('stepped')).toBeGreaterThan(left('stood') + 30);
  });

  it('moves nobody who has no enemy near, no shot left, or a loaded gun', () => {
    const world = bareWorld(2, 64, 1);
    const gun = spawnUnit(world, U.musketeer, 0, O + 20.5, O + 20.5);
    gun.ammo = 2;
    gun.abilityCooldown = 100;
    expect(stepBack(world, 0)).toEqual([]);
    const foe = spawnUnit(world, U.ashigaru, 1, O + 23.5, O + 20.5);
    expect(stepBack(world, 0)).toEqual([
      expect.objectContaining({
        kind: K.moveUnits,
        unitIds: [gun.id],
        x: O + 16,
      }),
    ]);
    gun.ammo = 0;
    expect(stepBack(world, 0)).toEqual([]);
    gun.ammo = 2;
    gun.abilityCooldown = 0;
    expect(stepBack(world, 0)).toEqual([]);
    gun.abilityCooldown = 100;
    foe.x = O + 40.5;
    expect(stepBack(world, 0)).toEqual([]);
  });
});
