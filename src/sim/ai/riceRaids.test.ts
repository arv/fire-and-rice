/**
 * The computer player's raids for rice: in autumn, from the first, a seat at
 * Normal or Hard sends a few soldiers to take up a rival's harvest. Easy
 * never does.
 */
import {describe, expect, it} from 'vitest';
import type {AiBrain} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {AI_BEAT_TICKS, aiProfile} from '../defs/ai.ts';
import {minutes} from '../defs/time.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import type {BuildingTypeId, DifficultyId, EntityId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {enterGarrison} from '../systems/garrisons.ts';
import {orderState} from '../systems/ordersState.ts';
import {bareWorld} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building, type World} from '../world.ts';
import {computerBrain} from './brain.ts';
import {createMatch} from './match.ts';

/** The first autumn's first minute. */
const AUTUMN = minutes(4) + 30;

/** Two seats on flat open ground, their headquarters in opposite corners. */
function field(tick = AUTUMN, difficulty: DifficultyId = D.normal): World {
  const world = bareWorld(2, 96);
  world.players[0]!.kind = PlayerKind.ai;
  world.players[0]!.difficulty = difficulty;
  world.starts = [
    {x: 30, y: 30},
    {x: 96, y: 96},
  ];
  put(world, B.headquarters, 0, 30, 30);
  put(world, B.headquarters, 1, 96, 96);
  world.tick = tick;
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

/** `n` ashigaru of a seat in a row from (x, y). */
function muster(
  world: World,
  owner: number,
  x: number,
  y: number,
  n: number,
): EntityId[] {
  return Array.from(
    {length: n},
    (_, i) => spawnUnit(world, U.ashigaru, owner, x + i + 0.5, y + 0.5).id,
  );
}

/** What seat 0's brain orders over two beats of its thinking, the world
 * standing still. */
function orders(world: World, brain: AiBrain): SimCommand[] {
  const from = world.tick;
  const out: SimCommand[] = [];
  for (let i = 0; i < AI_BEAT_TICKS * 2; i++) {
    world.tick = from + i;
    out.push(...brain.decide(world));
  }
  world.tick = from;
  return out;
}

/** The soldiers sent to take from `b`, or to walk to its door. (The world
 * stands still, so an order not yet walked may be given again.) */
function raiders(commands: readonly SimCommand[], b: Building): EntityId[] {
  const door = doorTile(footprintOf(b), b.facing);
  const ids = commands.flatMap(c => {
    if (c.kind === K.plunder && c.buildingId === b.id) return c.unitIds;
    if (
      c.kind === K.moveUnits &&
      Math.abs(c.x - door.x) <= 1 &&
      Math.abs(c.y - door.y) <= 1
    ) {
      return c.unitIds;
    }
    return [];
  });
  return [...new Set(ids)];
}

function rivalHq(world: World): Building {
  return [...world.buildings.values()].find(
    b => b.owner === 1 && b.type === B.headquarters,
  )!;
}

describe('raids for rice', () => {
  it('sends Normal’s two in the first autumn, to the rival store it knows of, and keeps one home', () => {
    const world = field();
    const home = muster(world, 0, 34, 36, 3);
    const sent = raiders(
      orders(world, computerBrain(world.players[0]!)),
      rivalHq(world),
    );
    expect(sent).toHaveLength(aiProfile(D.normal).riceRaiders);
    expect(sent.every(id => home.includes(id))).toBe(true);
  });

  it('sends nobody out of autumn, nor at Easy', () => {
    for (const tick of [minutes(3.9), minutes(6) + 10, minutes(9)]) {
      const world = field(tick);
      muster(world, 0, 34, 36, 3);
      const brain = computerBrain(world.players[0]!);
      expect(raiders(orders(world, brain), rivalHq(world))).toEqual([]);
    }
    const easy = field(AUTUMN, D.easy);
    muster(easy, 0, 34, 36, 6);
    const brain = computerBrain(easy.players[0]!);
    expect(raiders(orders(easy, brain), rivalHq(easy))).toEqual([]);
  });

  it('sends Hard’s three, and nobody when only one is at home', () => {
    const hard = field(AUTUMN, D.hard);
    muster(hard, 0, 34, 36, 5);
    const sent = raiders(
      orders(hard, computerBrain(hard.players[0]!)),
      rivalHq(hard),
    );
    expect(sent).toHaveLength(aiProfile(D.hard).riceRaiders);
    const alone = field();
    muster(alone, 0, 34, 36, 1);
    const brain = computerBrain(alone.players[0]!);
    expect(raiders(orders(alone, brain), rivalHq(alone))).toEqual([]);
  });

  it('takes from the fattest stack of rice it sees at a paddy', () => {
    const world = field();
    const lean = put(world, B.ricePaddy, 1, 60, 50);
    const fat = put(world, B.ricePaddy, 1, 66, 50);
    lean.outputs[Good.rice] = 3;
    fat.outputs[Good.rice] = 6;
    // A watchtower of seat 0's that sees the paddies, and three at home.
    put(world, B.watchtower, 0, 63, 44);
    muster(world, 0, 34, 36, 3);
    const commands = orders(world, computerBrain(world.players[0]!));
    const plunder = commands.filter(c => c.kind === K.plunder);
    expect(plunder.length).toBeGreaterThan(0);
    for (const c of plunder) expect(c).toMatchObject({buildingId: fat.id});
    expect(raiders(commands, fat)).toHaveLength(2);
    expect(raiders(commands, rivalHq(world))).toEqual([]);
  });

  it('sends one raid an autumn, and another the next year', () => {
    const world = field(minutes(3.5));
    rivalHq(world).stock[Good.rice] = 20;
    muster(world, 0, 34, 36, 3);
    const setOut: number[] = [];
    const brain = computerBrain(world.players[0]!, {
      note: (tick, text) => {
        if (text.startsWith('raid for rice')) setOut.push(tick);
      },
    });
    while (world.tick < minutes(13)) {
      const cmds = brain.decide(world).map(cmd => ({playerId: 0, cmd}));
      tickWorld(world, cmds);
    }
    expect(setOut).toHaveLength(2);
    expect(setOut[0]).toBeGreaterThanOrEqual(minutes(4));
    expect(setOut[0]).toBeLessThan(minutes(6));
    expect(setOut[1]).toBeGreaterThanOrEqual(minutes(12));
  });

  it('turns soldiers out of their posts to raid, when none are about', () => {
    const world = field(minutes(3.9));
    const fort = put(world, B.fort, 0, 36, 36);
    const posted = muster(world, 0, 34, 40, 3);
    for (const id of posted) enterGarrison(world, world.units.get(id)!, fort);
    const setOut: number[] = [];
    const brain = computerBrain(world.players[0]!, {
      note: (tick, text) => {
        if (text.startsWith('raid for rice')) setOut.push(tick);
      },
    });
    while (world.tick < minutes(5)) {
      const cmds = brain.decide(world).map(cmd => ({playerId: 0, cmd}));
      tickWorld(world, cmds);
    }
    expect(setOut).toHaveLength(1);
    const raiding = posted.filter(id => {
      const u = world.units.get(id)!;
      return !u.inside && orderState(world, u).raidId === rivalHq(world).id;
    });
    expect(raiding).toHaveLength(aiProfile(D.normal).riceRaiders);
  });

  it('runs a raider with its rice down past the leash, and nobody else', () => {
    for (const laden of [true, false]) {
      const world = field(minutes(9));
      muster(world, 0, 34, 36, 2);
      // A rival making off, and a soldier of seat 0's after it, sent to
      // fight at home and now well away.
      const raider = spawnUnit(world, U.ashigaru, 1, 60.5, 60.5);
      if (laden) {
        raider.carryGood = Good.rice;
        raider.carryCount = 2;
      }
      const chaser = spawnUnit(world, U.ashigaru, 0, 58.5, 58.5);
      const state = orderState(world, chaser);
      state.destX = 34;
      state.destY = 34;
      chaser.order = Order.attackMove;
      chaser.targetId = raider.id;
      const recalled = orders(world, computerBrain(world.players[0]!)).some(
        c => c.kind === K.moveUnits && c.unitIds.includes(chaser.id),
      );
      expect(recalled).toBe(!laden);
    }
  });

  it('keeps after a raider it saw with rice, when it draws out of sight but not out of reach', () => {
    const world = field(minutes(9));
    muster(world, 0, 34, 36, 2);
    const raider = spawnUnit(world, U.ashigaru, 1, 60.5, 60.5);
    raider.carryGood = Good.rice;
    raider.carryCount = 2;
    const chaser = spawnUnit(world, U.ashigaru, 0, 58.5, 58.5);
    const state = orderState(world, chaser);
    state.destX = 34;
    state.destY = 34;
    chaser.order = Order.attackMove;
    chaser.targetId = raider.id;
    const brain = computerBrain(world.players[0]!);
    const recalled = (): boolean =>
      orders(world, brain).some(
        c => c.kind === K.moveUnits && c.unitIds.includes(chaser.id),
      );
    expect(recalled()).toBe(false);
    // Past the chaser's sight (7), short of where the sim lets go (9.6).
    raider.x = raider.y = 58.5 + 8.5 / Math.SQRT2;
    expect(recalled()).toBe(false);
  });

  it('brings a rival’s rice home in a match, every bag counted', () => {
    // Seat 1 gives no orders at all.
    const match = createMatch({
      seed: 3,
      seats: 2,
      mapSize: 80,
      difficulty: D.normal,
      brainFor: p =>
        p.id === 0 ? computerBrain(p) : {playerId: p.id, decide: () => []},
    });
    match.run(minutes(6.5));
    const [raider, victim] = match.seats;
    expect(raider!.riceTaken).toBeGreaterThan(0);
    expect(raider!.riceHome + raider!.riceDropped).toBe(raider!.riceTaken);
    expect(victim!.riceTaken).toBe(0);
  });
});
