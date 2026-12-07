import {describe, expect, it} from 'vitest';
import type {AiBrain} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {
  AI_BEAT_TICKS,
  AI_HOME_SCOUT_RADIUS,
  AI_LOOK_AROUND,
  aiProfile,
} from '../defs/ai.ts';
import {minutes} from '../defs/time.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {enterGarrison} from '../systems/garrisons.ts';
import {bareWorld, lookOver} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building, type World} from '../world.ts';
import {computerBrain} from './brain.ts';
import {centreOf} from './census.ts';

/** Two seats on flat open ground, their headquarters in opposite corners,
 * late enough that Normal may attack. */
function field(): World {
  const world = bareWorld(2, 96);
  world.players[0]!.kind = PlayerKind.ai;
  world.starts = [
    {x: 30, y: 30},
    {x: 96, y: 96},
  ];
  put(world, B.headquarters, 0, 30, 30);
  put(world, B.headquarters, 1, 96, 96);
  world.tick = minutes(20);
  return world;
}

function put(
  world: World,
  type: BuildingTypeId,
  owner: number,
  x: number,
  y: number,
): Building {
  return placeBuilding(world, type, owner, x, y, {built: true});
}

/** `n` ashigaru of a seat in a block with its corner at (x, y). */
function muster(
  world: World,
  owner: number,
  x: number,
  y: number,
  n: number,
): number[] {
  return Array.from(
    {length: n},
    (_, i) =>
      spawnUnit(
        world,
        U.ashigaru,
        owner,
        x + (i % 5) + 0.5,
        y + Math.floor(i / 5) + 0.5,
      ).id,
  );
}

/** What a brain for seat 0 (a new one unless given) orders over two beats
 * of its thinking, the world standing still. */
function orders(
  world: World,
  brain: AiBrain = computerBrain(world.players[0]!),
): SimCommand[] {
  const from = world.tick;
  const out: SimCommand[] = [];
  for (let i = 0; i < AI_BEAT_TICKS * 2; i++) {
    world.tick = from + i;
    out.push(...brain.decide(world));
  }
  world.tick = from;
  return out;
}

/** A new brain for seat 0 that has had the ground round each spot in
 * sight. */
function lookedOver(
  world: World,
  spots: readonly {x: number; y: number}[],
  radius?: number,
): AiBrain {
  const brain = computerBrain(world.players[0]!);
  lookOver(world, brain, spots, radius);
  return brain;
}

function attacks(commands: readonly SimCommand[], target: Building): boolean {
  return commands.some(
    c => c.kind === K.attackTarget && c.targetId === target.id,
  );
}

/** A rival watchtower that a soldier of seat 0's, standing off, can see. */
function tower(world: World): Building {
  const b = put(world, B.watchtower, 1, 52, 36);
  // A lookout: near enough to see it, too near home to count as away.
  muster(world, 0, 46, 35, 1);
  return b;
}

describe('the computer soldiers', () => {
  // Against a watchtower with nobody to be seen it expects the garrison of 2
  // and 2 more out of sight, and wants 1.5 times that, 6. It keeps 3 at
  // home, so it needs 9 soldiers: these and the lookout.
  it('raids a watchtower with 1.5 times what it expects there', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 8);
    expect(
      attacks(orders(world, lookedOver(world, [centreOf(target)])), target),
    ).toBe(true);
  });

  it('has the ground looked over on its own beat, whatever the tick', () => {
    const world = field();
    world.tick += 7;
    const target = tower(world);
    muster(world, 0, 34, 36, 8);
    expect(
      attacks(orders(world, lookedOver(world, [centreOf(target)])), target),
    ).toBe(true);
  });

  it('has the ground looked over and the world left as it was', () => {
    const world = field();
    const target = tower(world);
    const {nextId, tick} = world;
    const units = [...world.units.keys()];
    lookedOver(world, [centreOf(target)]);
    expect({nextId: world.nextId, tick: world.tick}).toEqual({nextId, tick});
    expect([...world.units.keys()]).toEqual(units);
  });

  it('waits while it is short of that', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 7);
    expect(
      attacks(orders(world, lookedOver(world, [centreOf(target)])), target),
    ).toBe(false);
  });

  // The lookout has seen three of the eight spots round the tower; for the
  // other five it assumes five eighths of a castle there, counted at half
  // its garrison of 10 like a neighbour: 3.125. It wants 1.5 times 7.125,
  // 10.7, and keeps 3 at home: 13.7 in all, the lookout one of them.
  it('assumes part of a castle for the ground round a target it has not seen', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 12);
    expect(attacks(orders(world), target)).toBe(false);
    muster(world, 0, 34, 40, 1);
    expect(attacks(orders(world), target)).toBe(true);
  });

  it('sends a soldier to look round a target before it goes', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 8);
    // The country round home seen, there is nothing left to look at there.
    const brain = lookedOver(world, [{x: 31, y: 31}], AI_HOME_SCOUT_RADIUS);
    const at = centreOf(target);
    // A scout goes to the ground round the tower, not to the tower.
    const looks = orders(world, brain).filter(
      c =>
        c.kind === K.moveUnits &&
        c.unitIds.length === 1 &&
        Math.hypot(c.x - at.x, c.y - at.y) <= AI_LOOK_AROUND + 4,
    );
    expect(looks).toHaveLength(1);
  });

  it('counts the defenders it can see', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 9);
    const brain = lookedOver(world, [centreOf(target)]);
    expect(attacks(orders(world, brain), target)).toBe(true);
    // Two more in sight beside the tower: it wants 9, and has 7 to send.
    muster(world, 1, 51, 39, 2);
    expect(
      attacks(orders(world, lookedOver(world, [centreOf(target)])), target),
    ).toBe(false);
  });

  it('cannot count who is inside, and is not told by what it decides', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 8);
    const empty = orders(world, lookedOver(world, [centreOf(target)]));
    for (const id of muster(world, 1, 70, 40, 2)) {
      enterGarrison(world, world.units.get(id)!, target);
    }
    expect(orders(world, lookedOver(world, [centreOf(target)]))).toEqual(empty);
  });

  it('holds back before its first attack is due', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 12);
    world.tick = aiProfile(Difficulty.normal).earliestAttackTick - 100;
    expect(
      attacks(orders(world, lookedOver(world, [centreOf(target)])), target),
    ).toBe(false);
  });

  it('turns on enemy soldiers at its town', () => {
    const world = field();
    const mine = muster(world, 0, 30, 36, 6);
    muster(world, 1, 38, 31, 2);
    const march = orders(world).find(c => c.kind === K.attackMove);
    expect(march).toBeDefined();
    expect(march!.kind === K.attackMove && march!.unitIds).toEqual(
      expect.arrayContaining(mine),
    );
  });

  it('sends out everyone inside to meet them', () => {
    const world = field();
    const home = put(world, B.watchtower, 0, 36, 36);
    for (const id of muster(world, 0, 34, 40, 2)) {
      enterGarrison(world, world.units.get(id)!, home);
    }
    muster(world, 1, 42, 36, 2);
    expect(orders(world)).toContainEqual({
      kind: K.ungarrison,
      buildingId: home.id,
      count: 2,
    });
  });
});

describe('the computer keeping out of fights nobody chose', () => {
  // A watchtower 30 tiles out, and twice its few soldiers at it: the tower
  // is let go, not fed with soldiers called in from home and from away.
  it('lets an outlying watchtower go to a stronger party', () => {
    const world = field();
    put(world, B.watchtower, 0, 60, 30);
    const mine = muster(world, 0, 30, 36, 4);
    const away = muster(world, 0, 70, 60, 2);
    muster(world, 1, 63, 33, 8);
    const sent = orders(world).flatMap(c =>
      c.kind === K.attackMove ? c.unitIds : [],
    );
    expect(sent.filter(id => [...mine, ...away].includes(id))).toEqual([]);
  });

  // A castle still going up holds nobody: it is an outpost like any other.
  it('lets a castle site go to a stronger party', () => {
    const world = field();
    placeBuilding(world, B.castle, 0, 60, 30);
    const mine = muster(world, 0, 30, 36, 4);
    const away = muster(world, 0, 70, 60, 2);
    muster(world, 1, 63, 33, 8);
    const sent = orders(world).flatMap(c =>
      c.kind === K.attackMove ? c.unitIds : [],
    );
    expect(sent.filter(id => [...mine, ...away].includes(id))).toEqual([]);
  });

  // At its headquarters there is nothing to let go: it calls everyone in.
  it('calls in whoever is away when outmatched at its headquarters', () => {
    const world = field();
    const mine = muster(world, 0, 30, 36, 4);
    const away = muster(world, 0, 70, 60, 2);
    muster(world, 1, 36, 31, 8);
    const sent = orders(world).flatMap(c =>
      c.kind === K.attackMove ? c.unitIds : [],
    );
    expect(sent).toEqual(expect.arrayContaining([...mine, ...away]));
  });

  it('calls back a defender that has run after somebody', () => {
    const world = field();
    const [id] = muster(world, 0, 34, 36, 1);
    // Sent to fight by its own town, and now far across the map.
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.attackMove,
          unitIds: [id!],
          x: 36,
          y: 30,
          queue: false,
          half: false,
        },
      },
    ]);
    const unit = world.units.get(id!)!;
    unit.x = 70.5;
    unit.y = 70.5;
    const back = orders(world).find(c => c.kind === K.moveUnits);
    expect(back?.kind === K.moveUnits && back.unitIds).toContain(id);
  });

  it('leaves a rival guard by an outlying building alone', () => {
    const world = field();
    muster(world, 0, 34, 36, 4);
    // A woodcutter far out, and rival soldiers 9 tiles from it: near enough
    // to see from it, no threat to it.
    put(world, B.woodcutter, 0, 60, 30);
    muster(world, 1, 66, 34, 3);
    expect(orders(world).some(c => c.kind === K.attackMove)).toBe(false);
  });

  it('sends nobody new into an outlying building under guard', () => {
    const world = field();
    const hut = put(world, B.woodcutter, 0, 60, 30);
    muster(world, 1, 64, 31, 3);
    expect(orders(world)).toContainEqual({
      kind: K.setPaused,
      buildingId: hut.id,
      paused: true,
    });
  });
});

describe('the computer as a vassal', () => {
  it('sets out against nobody, whatever it could take', () => {
    const world = field();
    const target = tower(world);
    muster(world, 0, 34, 36, 12);
    world.players[0]!.lord = 1;
    const out = orders(world, lookedOver(world, [centreOf(target)]));
    expect(attacks(out, target)).toBe(false);
    expect(out.some(c => c.kind === K.attackMove)).toBe(false);
  });

  it('takes a lord at its town for no threat', () => {
    const world = field();
    muster(world, 0, 30, 36, 6);
    muster(world, 1, 38, 31, 2);
    world.players[0]!.lord = 1;
    expect(orders(world).some(c => c.kind === K.attackMove)).toBe(false);
  });
});

describe('difficulty', () => {
  it('plays Normal where none is named', () => {
    expect(aiProfile(0)).toEqual(aiProfile(Difficulty.normal));
  });

  it('keeps Easy from attacking before minute 30', () => {
    expect(aiProfile(Difficulty.easy).earliestAttackTick).toBe(minutes(30));
  });
});
