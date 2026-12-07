import {describe, expect, it} from 'vitest';
import {createWorld} from '../sim/create.ts';
import {
  BASE_POPULATION_CAP,
  START_ASHIGARU,
  START_SETTLERS,
  START_STOCK,
} from '../sim/defs/economy.ts';
import {unitDef} from '../sim/defs/units.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {MIRRORED_GRIDS} from '../sim/map.ts';
import {bareWorld} from '../sim/testUtils.ts';
import {killUnit, placeBuilding, spawnUnit} from '../sim/world.ts';
import {
  snapBuildings,
  snapMap,
  snapPlayers,
  unitRow,
  unitRows,
} from './snapshot.ts';

describe('unit rows from a world', () => {
  it('leave out whoever is inside a building', () => {
    const world = bareWorld();
    const a = spawnUnit(world, UnitTypeId.ashigaru, 0, 30, 30);
    const b = spawnUnit(world, UnitTypeId.ashigaru, 0, 31, 30);
    b.inside = true;
    expect(unitRows(world).map(r => r.id)).toEqual([a.id]);
  });

  it('keep health off zero while alive, and zero when dead', () => {
    const world = bareWorld();
    const u = spawnUnit(world, UnitTypeId.samurai, 0, 30, 30);
    u.hp = 0.1;
    expect(unitRow(u).hpPct).toBe(1);
    expect(unitRow(u).maxHp).toBe(unitDef(UnitTypeId.samurai).hp);
    killUnit(world, u);
    expect(unitRow(u).hpPct).toBe(0);
  });

  it('say where a fighter faces, and nothing for a walker', () => {
    const world = bareWorld();
    const u = spawnUnit(world, UnitTypeId.musketeer, 0, 30, 30);
    u.lookX = 36;
    expect(unitRow(u).targetDist).toBe(0);
    u.action = UnitAction.fight;
    expect(unitRow(u)).toMatchObject({facing: 64, targetDist: 48});
  });
});

describe('structural snapshots', () => {
  it('describe a building without sharing its piles', () => {
    const world = bareWorld();
    const site = placeBuilding(world, BuildingTypeId.woodcutter, 0, 40, 40);
    site.buildTicks = 5;
    site.buildTotal = 20;
    const [snap] = snapBuildings(world);
    expect(snap).toMatchObject({id: site.id, build01: 0.25, garrison: 0});
    snap!.needs[GoodId.log] = 99;
    expect(site.needs[GoodId.log]).toBe(2);
  });

  it('count a seat: its stores, people and cap', () => {
    const world = createWorld({seed: 2, players: [{kind: PlayerKind.human}]});
    const [me] = snapPlayers(world);
    expect(me!.stock).toEqual(START_STOCK);
    expect(me!.population).toBe(START_SETTLERS + START_ASHIGARU);
    expect(me!.populationCap).toBe(BASE_POPULATION_CAP);
    placeBuilding(world, BuildingTypeId.fort, 0, 30, 30, {built: true});
    expect(snapPlayers(world)[0]!.populationCap).toBe(BASE_POPULATION_CAP + 10);
  });

  it('copy every mirrored grid of the map', () => {
    const world = bareWorld();
    const snap = snapMap(world);
    for (const grid of MIRRORED_GRIDS) {
      expect(snap[grid]).toEqual(world.map[grid]);
      expect(snap[grid]).not.toBe(world.map[grid]);
    }
  });
});
