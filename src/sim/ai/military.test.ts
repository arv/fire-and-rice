import {describe, expect, it} from 'vitest';
import type {AiBrain} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {
  AI_BEAT_TICKS,
  AI_HOME_SCOUT_RADIUS,
  AI_LOOK_AROUND,
  AI_LOSS_MEMORY_TICKS,
  aiProfile,
} from '../defs/ai.ts';
import {minutes, seconds} from '../defs/time.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import type {BuildingTypeId, DifficultyId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {bowmenSlice} from '../systems/bowmen.ts';
import {enterGarrison} from '../systems/garrisons.ts';
import {getSlice} from '../systems/system.ts';
import {bareWorld, lookOver} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  killUnit,
  placeBuilding,
  spawnUnit,
  type Building,
  type World,
} from '../world.ts';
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

/** Whether it sets out against a building out of its sight: a fighting
 * march to near it. */
function marchesOn(commands: readonly SimCommand[], target: Building): boolean {
  const at = centreOf(target);
  return commands.some(
    c => c.kind === K.attackMove && Math.hypot(c.x - at.x, c.y - at.y) <= 6,
  );
}

describe('the computer soldiers', () => {
  it('counts no loss it did not see', () => {
    const world = field();
    const castle = put(world, B.castle, 1, 56, 40);
    muster(world, 0, 34, 36, 14);
    const brain = lookedOver(world, [centreOf(castle)]);
    // Watched, then gone out of sight before they fell.
    const fallen = muster(world, 1, 40, 36, 10);
    orders(world, brain);
    for (const id of fallen) {
      const u = world.units.get(id)!;
      u.x = 90.5;
      u.y = 90.5;
    }
    orders(world, brain);
    for (const id of fallen) killUnit(world, world.units.get(id)!);
    expect(marchesOn(orders(world, brain), castle)).toBe(false);
    // Their bodies come upon later, back in sight, are no death it saw.
    for (const id of fallen) {
      const u = world.units.get(id)!;
      u.x = 40.5;
      u.y = 36.5;
    }
    expect(marchesOn(orders(world, brain), castle)).toBe(false);
  });

  it('counts no loss inside a building', () => {
    const world = field();
    const castle = put(world, B.castle, 1, 56, 40);
    muster(world, 0, 34, 36, 14);
    const brain = lookedOver(world, [centreOf(castle)]);
    const fallen = muster(world, 1, 40, 36, 10);
    orders(world, brain);
    // Gone in, and dead in there, where nobody outside sees.
    for (const id of fallen) {
      const u = world.units.get(id)!;
      u.inside = true;
      killUnit(world, u);
    }
    expect(marchesOn(orders(world, brain), castle)).toBe(false);
  });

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

  // Early on its few would run out to the first of a file and meet the rest
  // one by one: they hold the headquarters, and only that.
  it('holds its headquarters alone until it has its first guard', () => {
    const marches = (
      count: number,
      x: number,
      tick: number,
      policy: World['players'][number]['warriorPolicy'] = Policy.warriorFarmers,
    ): boolean => {
      const world = field();
      world.tick = tick;
      world.players[0]!.warriorPolicy = policy;
      put(world, B.watchtower, 0, 56, 30);
      muster(world, 0, 34, 36, count);
      muster(world, 1, x, 33, 1);
      return orders(world).some(c => c.kind === K.attackMove);
    };
    expect(marches(3, 58, minutes(8))).toBe(false);
    expect(marches(3, 38, minutes(8))).toBe(true);
    // With the guard, or later on, it meets him out there.
    expect(marches(8, 58, minutes(8))).toBe(true);
    expect(marches(3, 58, minutes(20))).toBe(true);
    // A warrior class waits for no such guard.
    expect(marches(3, 58, minutes(8), Policy.warriorClass)).toBe(true);
  });

  it('reckons with a whole band when only one of it is still in sight', () => {
    const world = field();
    put(world, B.watchtower, 0, 60, 30);
    muster(world, 0, 30, 36, 4);
    const band = muster(world, 1, 63, 33, 8);
    const brain = computerBrain(world.players[0]!);
    const marches = (): boolean =>
      orders(world, brain).some(c => c.kind === K.attackMove);
    expect(marches()).toBe(false);
    for (const id of band.slice(1)) world.units.get(id)!.x = 90;
    world.tick += seconds(5);
    expect(marches()).toBe(false);
    world.tick += seconds(40);
    expect(marches()).toBe(true);
  });

  // Autumn is two minutes long: called off for three, the year's raid is gone.
  it('still raids for rice after one of them came to look, not after a band', () => {
    const raids = (count: number): boolean => {
      const world = field();
      muster(world, 0, 34, 36, 8);
      const said: string[] = [];
      const brain = computerBrain(world.players[0]!, {
        note: (_, text) => said.push(text),
      });
      const seen = muster(world, 1, 40, 36, count);
      orders(world, brain);
      for (const id of seen) world.units.get(id)!.x = 90;
      world.tick += minutes(1);
      orders(world, brain);
      return said.some(text => text.startsWith('raid for rice'));
    };
    expect(raids(1)).toBe(true);
    expect(raids(3)).toBe(false);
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

  it('sends nobody to shelter in a watchtower whose bows are manned', () => {
    const sheltered = (manned: boolean): boolean => {
      const world = field();
      const b = put(world, B.watchtower, 0, 34, 30);
      const [hurt] = muster(world, 0, 33, 34, 1);
      const u = world.units.get(hurt!)!;
      u.hp = u.maxHp * 0.3;
      if (manned) {
        for (const x of [36, 37]) {
          const w = spawnUnit(world, U.worker, 0, x + 0.5, 33.5);
          getSlice(world, bowmenSlice).set(w.id, b.id);
        }
      }
      return orders(world).some(
        c => c.kind === K.garrison && c.buildingId === b.id,
      );
    };
    // With its places free it goes in; with workers at both bows it is
    // turned away at the door (hasRoom), so it is not sent.
    expect(sheltered(false)).toBe(true);
    expect(sheltered(true)).toBe(false);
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

/** Seat 0, playing at a difficulty, with `n` soldiers at home and a rival
 * castle it has looked round; `fall` of his soldiers are then cut down in
 * its sight. Whether it sets out against the castle, just after and
 * `later` ticks on. */
function afterRout(
  difficulty: DifficultyId,
  n: number,
  fall: number,
  later: number,
): {before: boolean; after: boolean; later: boolean} {
  const world = field();
  world.players[0]!.difficulty = difficulty;
  world.tick = minutes(31);
  const castle = put(world, B.castle, 1, 56, 40);
  muster(world, 0, 34, 36, n);
  const brain = lookedOver(world, [centreOf(castle)]);
  const before = marchesOn(orders(world, brain), castle);
  const fallen = muster(world, 1, 40, 36, fall);
  orders(world, brain);
  for (const id of fallen) killUnit(world, world.units.get(id)!);
  const after = marchesOn(orders(world, brain), castle);
  world.tick += later;
  return {before, after, later: marchesOn(orders(world, brain), castle)};
}

describe('pressing on after a rout', () => {
  // The castle looked round: a garrison of 10 assumed and 2 out of sight,
  // 12. Hard wants twice that, 24, and has 11 beyond the 3 it keeps home.
  // Ten of his seen to fall, it takes the castle for empty: it wants only
  // the 10 it never assaults with less than, and goes, storming rather than
  // camping before walls it thinks bare. Three minutes on he could have
  // armed as many again, and it waits once more.
  it('Hard counts all it saw fall, for three minutes', () => {
    expect(afterRout(Difficulty.hard, 14, 10, minutes(3) + 20)).toEqual({
      before: false,
      after: true,
      later: false,
    });
  });

  // Normal wants 1.5 times 12, 18. It counts half of the ten, so the
  // castle holds 5 and 2 out of sight, and it wants 10.5 of its 11. For
  // two minutes.
  it('Normal counts half of a rout, for two minutes', () => {
    expect(afterRout(Difficulty.normal, 14, 10, minutes(2) + 20)).toEqual({
      before: false,
      after: true,
      later: false,
    });
  });

  // A castle and a watchtower nearer by, both looked round, and enough at
  // home for either. Until his army is broken Hard takes the tower, as Normal
  // does after it too; then it goes for what keeps him in the match.
  it.each([
    {difficulty: Difficulty.hard, after: 'castle'},
    {difficulty: Difficulty.normal, after: 'tower'},
  ])('goes for the $after, difficulty $difficulty', ({difficulty, after}) => {
    const aim = (fall: number): string => {
      const world = field();
      world.players[0]!.difficulty = difficulty;
      world.tick = minutes(31);
      const castle = put(world, B.castle, 1, 60, 40);
      const nearer = put(world, B.watchtower, 1, 30, 58);
      muster(world, 0, 34, 36, 30);
      const brain = lookedOver(world, [centreOf(castle), centreOf(nearer)]);
      const fallen = muster(world, 1, 40, 36, fall);
      // Only a look: the soldiers it sees are cut down before it sets out.
      brain.decide(world);
      for (const id of fallen) killUnit(world, world.units.get(id)!);
      const out = orders(world, brain);
      if (marchesOn(out, castle)) return 'castle';
      return marchesOn(out, nearer) ? 'tower' : 'neither';
    };
    expect(aim(0)).toBe('tower');
    expect(aim(20)).toBe(after);
  });

  // Four fallen are two to Normal: it would want 15, and waits.
  it('Normal waits after an even trade', () => {
    expect(afterRout(Difficulty.normal, 14, 4, 0).after).toBe(false);
  });

  // Easy keeps 4 home and would have 11 to send: enough for the castle had
  // it counted the ten gone. It never does.
  it('Easy never counts on the fallen', () => {
    expect(afterRout(Difficulty.easy, 15, 10, 0).after).toBe(false);
  });
});

describe('difficulty', () => {
  it('plays Normal where none is named', () => {
    expect(aiProfile(0)).toEqual(aiProfile(Difficulty.normal));
  });

  it('remembers the fallen for as long as any profile counts them', () => {
    for (const d of [Difficulty.easy, Difficulty.normal, Difficulty.hard]) {
      expect(aiProfile(d).lossTicks).toBeLessThanOrEqual(AI_LOSS_MEMORY_TICKS);
    }
  });

  it('keeps Easy from attacking before minute 30', () => {
    expect(aiProfile(Difficulty.easy).earliestAttackTick).toBe(minutes(30));
  });
});
