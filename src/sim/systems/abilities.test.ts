/** Spear wall, charge and volley (hand-off section 10). */
import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {
  CHARGE_COOLDOWN_TICKS,
  CHARGE_TICKS,
  VOLLEY_DAMAGE,
  VOLLEY_RELOAD_DRILLED_TICKS,
  VOLLEY_RELOAD_TICKS,
  VOLLEY_STAND_TICKS,
} from '../defs/combat.ts';
import {SEASON_TICKS} from '../defs/seasons.ts';
import {unitDef} from '../defs/units.ts';
import * as Ability from '../ids/abilityIdEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import type {AbilityId, UnitTypeId as Kind} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as UpgradeId from '../ids/upgradeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  isDead,
  placeBuilding,
  spawnUnit,
  type Unit,
  type World,
} from '../world.ts';
import {volleyReload} from './abilities.ts';
import {getSlice} from './system.ts';
import {weatherSlice} from './weather.ts';

const {ashigaru, samurai, musketeer, settler} = UnitTypeId;
const O = playMin(blankMap(64));

function man(
  world: World,
  x: number,
  y: number,
  kind: Kind = ashigaru,
  owner = 0,
): Unit {
  const u = spawnUnit(world, kind, owner, O + x + 0.5, O + y + 0.5);
  if (kind === musketeer) u.ammo = 3;
  return u;
}

function order(world: World, playerId: number, cmd: SimCommand): void {
  tickWorld(world, [{playerId, cmd}]);
}

function use(
  world: World,
  ability: AbilityId,
  units: Unit[],
  x = 0,
  y = 0,
  playerId = 0,
): void {
  order(world, playerId, {
    kind: K.useAbility,
    ability,
    unitIds: units.map(u => u.id),
    x: O + x,
    y: O + y,
  });
}

describe('spear wall', () => {
  it('plants the spearmen, and a second use stands them down', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10);
    const foe = man(world, 14, 10, settler, 1);
    use(world, Ability.spearWall, [u]);
    expect(u.abilityOn).toBe(true);
    expect(u.order).toBe(Order.hold);
    run(world, 60);
    expect(Math.floor(u.x)).toBe(O + 10);
    expect(foe.hp).toBe(foe.maxHp);
    use(world, Ability.spearWall, [u]);
    expect(u.abilityOn).toBe(false);
    expect(u.order).not.toBe(Order.hold);
  });

  it('ends with an order to move', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    use(world, Ability.spearWall, [u]);
    order(world, 0, {
      kind: K.moveUnits,
      unitIds: [u.id],
      x: O + 20,
      y: O + 10,
      queue: false,
    });
    expect(u.abilityOn).toBe(false);
    expect(u.order).toBe(Order.move);
  });

  it('takes two thirds of a blow', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10);
    use(world, Ability.spearWall, [u]);
    man(world, 11, 10, ashigaru, 1);
    tickWorld(world, []);
    expect(u.maxHp - u.hp).toBeCloseTo(10 / 1.5, 5);
  });

  it('trebles its first blow on a charging horseman, once', () => {
    const world = bareWorld(2);
    const spear = man(world, 10, 10);
    use(world, Ability.spearWall, [spear]);
    const rider = man(world, 13, 10, samurai, 1);
    use(world, Ability.charge, [rider], 0, 0, 1);
    order(world, 1, {
      kind: K.attackTarget,
      unitIds: [rider.id],
      targetId: spear.id,
    });
    const dealt: number[] = [];
    let last = rider.hp;
    for (let t = 0; t < CHARGE_TICKS; t++) {
      tickWorld(world, []);
      if (rider.hp < last) dealt.push(last - rider.hp);
      last = rider.hp;
    }
    // Spear twice on a horse, three times on a charge.
    expect(dealt[0]).toBe(60);
    expect(dealt.slice(1).every(d => d === 20)).toBe(true);
  });
});

describe('charge', () => {
  it('doubles the speed for three seconds, then needs to recover', () => {
    const world = bareWorld();
    const a = man(world, 10, 10, samurai);
    const b = man(world, 10, 20, samurai);
    use(world, Ability.charge, [a]);
    const move = (u: Unit, y: number): SimCommand => ({
      kind: K.moveUnits,
      unitIds: [u.id],
      x: O + 40,
      y: O + y,
      queue: false,
    });
    tickWorld(world, [
      {playerId: 0, cmd: move(a, 10)},
      {playerId: 0, cmd: move(b, 20)},
    ]);
    run(world, 40);
    expect(a.x - (O + 10.5)).toBeGreaterThan((b.x - (O + 10.5)) * 1.8);
    run(world, CHARGE_TICKS);
    expect(a.abilityOn).toBe(false);
    expect(a.abilityCooldown).toBeGreaterThan(0);
    use(world, Ability.charge, [a]);
    expect(a.abilityOn).toBe(false);
    run(world, CHARGE_COOLDOWN_TICKS);
    use(world, Ability.charge, [a]);
    expect(a.abilityOn).toBe(true);
  });

  it('doubles the first blow only', () => {
    const world = bareWorld(2);
    const rider = man(world, 10, 10, samurai);
    const target = man(world, 11, 10, samurai, 1);
    target.hp = target.maxHp = 1000;
    use(world, Ability.charge, [rider]);
    const {damage} = unitDef(samurai);
    expect(1000 - target.hp).toBe(damage * 2);
    run(world, 26);
    expect(1000 - target.hp).toBe(damage * 3);
  });
});

describe('volley', () => {
  it('spends one powder each, at once, and must reload', () => {
    const world = bareWorld(2);
    const gunners = [0, 1, 2, 3, 4, 5].map(i =>
      man(world, 10, 8 + i, musketeer),
    );
    const target = man(world, 15, 10, samurai, 1);
    target.hp = target.maxHp = 10_000;
    use(world, Ability.volley, gunners, 15, 10);
    expect(gunners.map(g => g.ammo)).toEqual([2, 2, 2, 2, 2, 2]);
    const hits = (10_000 - target.hp) / VOLLEY_DAMAGE;
    expect(Number.isInteger(hits)).toBe(true);
    expect(hits).toBeGreaterThan(0);
    use(world, Ability.volley, gunners, 15, 10);
    expect(gunners.every(g => g.ammo === 2)).toBe(true);
  });

  it('hits about seven shots in ten', () => {
    const world = bareWorld(2);
    const gunners = Array.from({length: 200}, (_, i) =>
      man(world, 10, 5 + (i % 10), musketeer),
    );
    const target = man(world, 14, 10, samurai, 1);
    target.hp = target.maxHp = 1e9;
    use(world, Ability.volley, gunners, 14, 10);
    run(world, 2);
    const fired = gunners.filter(g => g.ammo === 2).length;
    const hits = (1e9 - target.hp) / VOLLEY_DAMAGE;
    expect(hits / fired).toBeGreaterThan(0.6);
    expect(hits / fired).toBeLessThan(0.8);
  });

  it('hits about three shots in ten on a rain day', () => {
    const world = bareWorld(2);
    // Into summer, partway through a day, which keeps the day's weather.
    world.tick = SEASON_TICKS + 1;
    getSlice(world, weatherSlice).rain = true;
    const gunners = Array.from({length: 200}, (_, i) =>
      man(world, 10, 5 + (i % 10), musketeer),
    );
    const target = man(world, 14, 10, samurai, 1);
    target.hp = target.maxHp = 1e9;
    use(world, Ability.volley, gunners, 14, 10);
    run(world, 2);
    const fired = gunners.filter(g => g.ammo === 2).length;
    const hits = (1e9 - target.hp) / VOLLEY_DAMAGE;
    expect(hits / fired).toBeGreaterThan(0.2);
    expect(hits / fired).toBeLessThan(0.4);
  });

  it('reloads sooner for a seat with the volley drill', () => {
    const world = bareWorld(2);
    const gunner = man(world, 10, 10, musketeer);
    const other = man(world, 10, 20, musketeer, 1);
    const castle = placeBuilding(
      world,
      BuildingTypeId.castle,
      0,
      O + 30,
      O + 30,
      {built: true},
    );
    castle.upgrades = [UpgradeId.volleyDrill];
    expect(volleyReload(world, gunner.owner)).toBe(VOLLEY_RELOAD_DRILLED_TICKS);
    expect(volleyReload(world, other.owner)).toBe(VOLLEY_RELOAD_TICKS);
  });

  it('walks a musketeer into range before it fires', () => {
    const world = bareWorld(2);
    const gunner = man(world, 10, 10, musketeer);
    man(world, 24, 10, settler, 1);
    use(world, Ability.volley, [gunner], 24, 10);
    expect(gunner.ammo).toBe(3);
    run(world, 20 * 12);
    expect(gunner.ammo).toBe(2);
    expect(gunner.x).toBeGreaterThan(O + 17);
    expect(gunner.x).toBeLessThan(O + 20);
  });

  it('keeps the powder where there is nothing to hit', () => {
    const world = bareWorld();
    const gunner = man(world, 10, 10, musketeer);
    use(world, Ability.volley, [gunner], 14, 10);
    run(world, 5);
    expect(gunner.ammo).toBe(3);
  });

  it('does half to a building', () => {
    const world = bareWorld(2);
    const tower = placeBuilding(
      world,
      BuildingTypeId.watchtower,
      1,
      O + 14,
      O + 10,
      {built: true},
    );
    const gunners = Array.from({length: 10}, (_, i) =>
      man(world, 10, 6 + i, musketeer),
    );
    use(world, Ability.volley, gunners, 14, 10);
    const lost = tower.maxHp - tower.hp;
    expect(lost).toBeGreaterThan(0);
    expect(lost % (VOLLEY_DAMAGE / 2)).toBe(0);
  });

  it('fills up beside a building of its own that holds gunpowder', () => {
    const world = bareWorld();
    const hq = placeBuilding(
      world,
      BuildingTypeId.headquarters,
      0,
      O + 20,
      O + 10,
      {built: true},
    );
    hq.stock = {[GoodId.gunpowder]: 5};
    const gunner = man(world, 19, 11, musketeer);
    gunner.ammo = 0;
    run(world, 21);
    expect(gunner.ammo).toBe(3);
    expect(hq.stock[GoodId.gunpowder]).toBe(2);
  });
});

describe('musketeers fire by themselves', () => {
  const march = (u: Unit, x: number, kind: 'move' | 'attack'): SimCommand =>
    kind === 'move'
      ? {kind: K.moveUnits, unitIds: [u.id], x: O + x, y: O + 10, queue: false}
      : {
          kind: K.attackMove,
          unitIds: [u.id],
          x: O + x,
          y: O + 10,
          queue: false,
          half: false,
        };

  it('at a soldier in range, one shot a reload', () => {
    const world = bareWorld(2);
    const gunner = man(world, 10, 10, musketeer);
    const foe = man(world, 15, 10, samurai, 1);
    foe.hp = foe.maxHp = 1000;
    use(world, Ability.spearWall, [man(world, 30, 30)]);
    expect(gunner.ammo).toBe(2);
    run(world, VOLLEY_STAND_TICKS);
    expect(gunner.ammo).toBe(2);
  });

  it('while holding, and not at one out of range', () => {
    const world = bareWorld(2);
    const gunner = man(world, 10, 10, musketeer);
    const far = man(world, 20, 10, ashigaru, 1);
    order(world, 0, {kind: K.holdPosition, unitIds: [gunner.id]});
    expect(gunner.ammo).toBe(3);
    far.x = O + 15.5;
    tickWorld(world, []);
    expect(gunner.ammo).toBe(2);
    expect(gunner.order).toBe(Order.hold);
  });

  it('not at a civilian or a building', () => {
    const world = bareWorld(2);
    const gunner = man(world, 10, 10, musketeer);
    man(world, 15, 10, settler, 1);
    placeBuilding(world, BuildingTypeId.watchtower, 1, O + 10, O + 14, {
      built: true,
    });
    run(world, 20);
    expect(gunner.ammo).toBe(3);
  });

  it('not on a plain move', () => {
    const world = bareWorld(2);
    const gunner = man(world, 10, 10, musketeer);
    man(world, 10, 15, ashigaru, 1);
    order(world, 0, march(gunner, 30, 'move'));
    run(world, 20);
    expect(gunner.ammo).toBe(3);
  });

  it('on an attack-move, standing to the shot and then going on', () => {
    const world = bareWorld(2);
    const foe = man(world, 15, 10, samurai, 1);
    foe.hp = foe.maxHp = 1000;
    order(world, 1, {kind: K.holdPosition, unitIds: [foe.id]});
    const gunner = man(world, 10, 10, musketeer);
    order(world, 0, march(gunner, 30, 'attack'));
    expect(gunner.ammo).toBe(2);
    const stood = gunner.x;
    run(world, VOLLEY_STAND_TICKS - 5);
    expect(gunner.x).toBe(stood);
    run(world, 20);
    expect(gunner.x).toBeGreaterThan(stood);
    expect(gunner.order).toBe(Order.attackMove);
  });
});

describe('a line of musketeers against as many spears', () => {
  /** 12 musketeers in a line, holding, and 12 ashigaru sent at them. Whether
   * the guns are left standing with every spear down. */
  function holds(seed: number): boolean {
    const world = bareWorld(2, 64, seed);
    const guns: Unit[] = [];
    const spears: Unit[] = [];
    for (let i = 0; i < 12; i++) {
      guns.push(man(world, 20, 20 + i, musketeer));
      spears.push(man(world, 34, 20 + i, ashigaru, 1));
    }
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.holdPosition, unitIds: guns.map(u => u.id)}},
      {
        playerId: 1,
        cmd: {
          kind: K.attackMove,
          unitIds: spears.map(u => u.id),
          x: O + 21,
          y: O + 26,
          queue: false,
          half: false,
        },
      },
    ]);
    for (let t = 0; t < 20 * 180; t++) {
      tickWorld(world, []);
      if (guns.every(isDead) || spears.every(isDead)) break;
    }
    return spears.every(isDead) && !guns.every(isDead);
  }

  // Erik (2026-12-09): the volley hits hard enough that such a line holds
  // about half the time. At 60 damage it held a quarter of the time.
  it('holds about half the time', () => {
    const seeds = Array.from({length: 60}, (_, i) => i + 1);
    const held = seeds.filter(holds).length / seeds.length;
    expect(held).toBeGreaterThan(0.4);
    expect(held).toBeLessThan(0.7);
  });
});

describe('samurai charge by themselves', () => {
  const rider = (world: World): Unit => man(world, 10, 10, samurai);

  it('at an enemy soldier they go after', () => {
    const world = bareWorld(2);
    const u = rider(world);
    man(world, 15, 10, ashigaru, 1);
    tickWorld(world, []);
    expect(u.abilityOn).toBe(true);
    expect(u.abilityCooldown).toBeGreaterThan(0);
  });

  it('not with an enemy spear wall near', () => {
    const world = bareWorld(2);
    const u = rider(world);
    const spear = man(world, 15, 10, ashigaru, 1);
    use(world, Ability.spearWall, [spear], 0, 0, 1);
    man(world, 14, 12, musketeer, 1).ammo = 0;
    run(world, 5);
    expect(u.abilityOn).toBe(false);
    expect(u.abilityCooldown).toBe(0);
  });

  it('not while holding, and not after a civilian', () => {
    const world = bareWorld(2);
    const held = rider(world);
    order(world, 0, {kind: K.holdPosition, unitIds: [held.id]});
    man(world, 15, 10, ashigaru, 1);
    const free = man(world, 40, 40, samurai);
    man(world, 44, 40, settler, 1);
    run(world, 5);
    expect(held.abilityOn).toBe(false);
    expect(free.abilityOn).toBe(false);
  });
});
