/** A watchtower's bows: the workers who run to it, its arrows, the all-clear
 * and a fall (Erik, 2026-12-10). */
import {describe, expect, it} from 'vitest';
import {
  TOWER_ALARM_RADIUS,
  TOWER_ARROW_DAMAGE,
  TOWER_ARROW_TICKS,
  TOWER_BOW_RANGE,
} from '../defs/combat.ts';
import {SEASON_TICKS} from '../defs/seasons.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import type {BuildingTypeId, UnitTypeId as Kind} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  isDead,
  killUnit,
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {fleeingSlice, isAtTheBows} from './bowmen.ts';
import {isWalking} from './movement.ts';
import {takeUpPost, workerOf} from './staffing.ts';
import {getSlice} from './system.ts';
import {weatherSlice} from './weather.ts';

const O = playMin(blankMap(64));
const SECOND = 20;

function put(
  world: World,
  type: BuildingTypeId,
  x: number,
  y: number,
  owner = 0,
): Building {
  return placeBuilding(world, type, owner, O + x, O + y, {
    built: true,
  });
}

/** A woodcutter's hut at (x, y) and its worker at the door. */
function worker(world: World, x: number, y: number): {u: Unit; hut: Building} {
  const hut = put(world, B.woodcutter, x, y);
  const u = spawnUnit(world, U.settler, 0, O + x + 0.5, O + y + 1.5);
  takeUpPost(world, u, hut);
  return {u, hut};
}

/** An enemy that stands where it is put, `d` tiles east of the tower's
 * middle. */
function foe(
  world: World,
  tower: Building,
  d: number,
  kind: Kind = U.samurai,
): Unit {
  const c = footprintCentre(footprintOf(tower));
  const e = spawnUnit(world, kind, 1, c.x + d, c.y);
  e.hp = e.maxHp = 1e6;
  tickWorld(world, [
    {playerId: 1, cmd: {kind: K.holdPosition, unitIds: [e.id]}},
  ]);
  return e;
}

function soldiersIn(world: World, tower: Building, kinds: Kind[]): Unit[] {
  const units = kinds.map((k, i) =>
    spawnUnit(world, k, 0, O + 19.5 + i, O + 14.5),
  );
  tickWorld(world, [
    {
      playerId: 0,
      cmd: {
        kind: K.garrison,
        unitIds: units.map(u => u.id),
        buildingId: tower.id,
      },
    },
  ]);
  run(world, 8 * SECOND);
  expect(units.every(u => u.inside)).toBe(true);
  return units;
}

/** A town: headquarters to run to, a tower, and three workers west of it at
 * increasing distances, all inside the alarm's circle. */
function town() {
  const world = bareWorld(2);
  put(world, B.headquarters, 2, 30);
  const tower = put(world, B.watchtower, 20, 10);
  const near = worker(world, 16, 9);
  const mid = worker(world, 13, 9);
  const far = worker(world, 11, 13);
  run(world, 3 * SECOND);
  return {world, tower, near, mid, far};
}

describe('the alarm', () => {
  it('sends the two nearest workers, and the rest keep working', () => {
    const {world, tower, near, mid, far} = town();
    foe(world, tower, 10);
    run(world, 10 * SECOND);
    expect([near.u.inside, mid.u.inside, far.u.inside]).toEqual([
      true,
      true,
      false,
    ]);
    expect(workerOf(world, far.hut)).toBe(far.u);
    expect(isAtTheBows(world, far.u.id)).toBe(false);
  });

  it('rings for an enemy within the circle and not one just outside it', () => {
    for (const [d, runs] of [
      [TOWER_ALARM_RADIUS - 0.5, true],
      [TOWER_ALARM_RADIUS + 0.5, false],
    ] as const) {
      const {world, tower, near} = town();
      foe(world, tower, d);
      run(world, 10 * SECOND);
      expect(near.u.inside).toBe(runs);
    }
  });

  it('is not rung by its own seat', () => {
    const {world, tower, near} = town();
    const c = footprintCentre(footprintOf(tower));
    spawnUnit(world, U.samurai, 0, c.x + 5, c.y);
    run(world, 10 * SECOND);
    expect(near.u.inside).toBe(false);
  });

  it('counts the soldiers inside against the two places', () => {
    for (const [kinds, runIn] of [
      [[U.ashigaru], 1],
      [[U.ashigaru, U.ashigaru], 0],
    ] as const) {
      const {world, tower, near, mid, far} = town();
      soldiersIn(world, tower, [...kinds]);
      foe(world, tower, 10);
      run(world, 10 * SECOND);
      expect([near, mid, far].filter(w => w.u.inside).length).toBe(runIn);
    }
  });

  it('keeps a worker at the bows on its post, which stands idle', () => {
    const {world, tower, near} = town();
    foe(world, tower, 10);
    run(world, 10 * SECOND);
    expect(near.hut.workerId).toBe(near.u.id);
    expect(workerOf(world, near.hut)).toBeUndefined();
  });

  // The enemy stands east of the tower, the soldier west, too far apart
  // for either to go for the other.
  it('leaves no place to a soldier while workers hold them', () => {
    const {world, tower} = town();
    foe(world, tower, 11.5);
    run(world, 10 * SECOND);
    const idle = spawnUnit(world, U.ashigaru, 0, O + 12.5, O + 17.5);
    const from = {x: idle.x, y: idle.y};
    run(world, 10 * SECOND);
    expect(idle.inside).toBe(false);
    expect(Math.hypot(idle.x - from.x, idle.y - from.y)).toBeLessThan(0.5);
  });

  it('turns away a soldier sent in while workers hold the places', () => {
    const {world, tower} = town();
    foe(world, tower, 11.5);
    run(world, 10 * SECOND);
    const sent = spawnUnit(world, U.ashigaru, 0, O + 12.5, O + 17.5);
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {kind: K.garrison, unitIds: [sent.id], buildingId: tower.id},
      },
    ]);
    run(world, 15 * SECOND);
    expect(sent.inside).toBe(false);
  });
});

describe('the bows', () => {
  /** Damage done to an enemy `d` tiles off in 20 seconds. */
  function volley(
    d: number,
    setUp?: (world: World, tower: Building) => void,
  ): number {
    const {world, tower} = town();
    setUp?.(world, tower);
    const e = foe(world, tower, d);
    run(world, 10 * SECOND);
    const before = e.hp;
    run(world, 10 * TOWER_ARROW_TICKS);
    return before - e.hp;
  }

  it('each inside shoots 12 every two seconds at an enemy within range', () => {
    expect(volley(TOWER_BOW_RANGE - 0.5)).toBe(2 * 10 * TOWER_ARROW_DAMAGE);
  });

  it('do not reach past their range', () => {
    expect(volley(TOWER_BOW_RANGE + 0.5)).toBe(0);
  });

  it('shoot as well in the rain', () => {
    const wet = volley(TOWER_BOW_RANGE - 0.5, world => {
      // Into summer, partway through a day, which keeps the day's weather.
      world.tick = SEASON_TICKS + 1;
      getSlice(world, weatherSlice).rain = true;
    });
    expect(wet).toBe(2 * 10 * TOWER_ARROW_DAMAGE);
  });

  it('are taken up by soldiers inside, but not by a musketeer', () => {
    const ashigaru = volley(TOWER_BOW_RANGE - 0.5, (world, tower) => {
      soldiersIn(world, tower, [U.ashigaru, U.ashigaru]);
    });
    expect(ashigaru).toBe(2 * 10 * TOWER_ARROW_DAMAGE);
    const musket = volley(TOWER_BOW_RANGE - 0.5, (world, tower) => {
      const [m] = soldiersIn(world, tower, [U.musketeer]);
      m!.ammo = 0;
    });
    // The musketeer's place leaves room for one worker's bow.
    expect(musket).toBe(1 * 10 * TOWER_ARROW_DAMAGE);
  });
  it('keep their eyes on whom they would shoot, between the beats too', () => {
    // So that the view draws each arrow flying at the enemy it strikes.
    const {world, tower} = town();
    const e = foe(world, tower, TOWER_BOW_RANGE - 0.5);
    run(world, 10 * SECOND);
    const archers = [...world.units.values()].filter(
      u => u.inside && isAtTheBows(world, u.id),
    );
    expect(archers).toHaveLength(2);
    e.x -= 3;
    e.y += 1;
    run(world, 1);
    for (const u of archers) {
      expect([u.lookX, u.lookY]).toEqual([e.x, e.y]);
    }
  });
});

describe('the all-clear', () => {
  it('sends the workers out and back to work', () => {
    const {world, tower, near, mid} = town();
    const e = foe(world, tower, 10);
    run(world, 10 * SECOND);
    killUnit(world, e);
    run(world, 1);
    expect([near.u.inside, mid.u.inside]).toEqual([false, false]);
    expect(isAtTheBows(world, near.u.id)).toBe(false);
    expect(workerOf(world, near.hut)).toBe(near.u);
  });
});

describe('a workplace that burns', () => {
  it('leaves its worker at the bows, who gives up the trade on coming down', () => {
    const {world, tower, near} = town();
    const e = foe(world, tower, 10);
    run(world, 10 * SECOND);
    destroyBuilding(world, near.hut);
    run(world, 5 * SECOND);
    expect(near.u.inside).toBe(true);
    expect(isAtTheBows(world, near.u.id)).toBe(true);
    expect(near.u.kind).toBe(U.worker);
    killUnit(world, e);
    run(world, 1);
    expect(near.u.inside).toBe(false);
    expect(isAtTheBows(world, near.u.id)).toBe(false);
    expect(near.u.kind).toBe(U.settler);
  });
});

describe('a falling tower', () => {
  it('kills nobody: its workers run to the headquarters and its soldiers come out', () => {
    const {world, tower, near} = town();
    const [s] = soldiersIn(world, tower, [U.ashigaru]);
    foe(world, tower, 10);
    run(world, 10 * SECOND);
    expect(near.u.inside).toBe(true);
    destroyBuilding(world, tower);
    run(world, 1);
    expect(isDead(near.u) || near.u.inside).toBe(false);
    expect(isDead(s!) || s!.inside).toBe(false);
    expect(getSlice(world, fleeingSlice).has(near.u.id)).toBe(true);
    expect(isWalking(near.u)).toBe(true);
    // Not back at work until it gets there.
    expect(workerOf(world, near.hut)).toBeUndefined();
  });
});
