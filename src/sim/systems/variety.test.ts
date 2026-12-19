import {describe, expect, it} from 'vitest';
import {createWorld, type WorldConfig} from '../create.ts';
import {village} from '../debug/scenario.ts';
import {START_STOCK} from '../defs/economy.ts';
import {
  PADDY_LOADS,
  PADDY_PLANT_TICKS,
  SEASON_TICKS,
  TYPHOONS_PER_SUMMER,
} from '../defs/seasons.ts';
import {HOME_LAYOUTS, OMENS, omensAgree} from '../defs/variety.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Crop from '../ids/cropStageEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {run} from '../testUtils.ts';
import {placeBuilding, spawnUnit, type World} from '../world.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';
import {
  resolveVariety,
  screenVariety,
  typhoonsPerSummer,
  varietyOf,
  varietySlice,
} from './variety.ts';
import {weatherSlice} from './weather.ts';

const SEEDS = Array.from({length: 40}, (_, i) => i + 1);

function world(extra: Partial<WorldConfig> = {}, seed = 3): World {
  return createWorld({
    seed,
    players: [{kind: PlayerKind.ai}, {kind: PlayerKind.ai}],
    ...extra,
  });
}

function hqRice(w: World, owner: number): number | undefined {
  for (const b of w.buildings.values()) {
    if (b.owner === owner && b.type === B.headquarters) {
      return b.stock[Good.rice];
    }
  }
  return undefined;
}

describe('a match that names no layout and no omen', () => {
  it('is the classic valley under no omen', () => {
    expect(resolveVariety(9, {})).toEqual({home: 0, omens: []});
    expect(varietyOf(world())).toEqual({home: 0, omens: []});
    expect(typhoonsPerSummer(world())).toEqual(TYPHOONS_PER_SUMMER);
  });

  it('is laid out as the valley named outright', () => {
    expect(world({home: 'valley'}).map).toEqual(world().map);
  });
});

describe('resolving a request', () => {
  it('draws the same for the same seed, and every layout over seeds', () => {
    const req = {home: 'random', omens: 'random'} as const;
    const homes = new Set<number>();
    const omens = new Set<number>();
    for (const seed of SEEDS) {
      const drawn = resolveVariety(seed, req);
      expect(resolveVariety(seed, req)).toEqual(drawn);
      homes.add(drawn.home);
      for (const id of drawn.omens) omens.add(id);
    }
    expect(homes.size).toBe(HOME_LAYOUTS.length);
    expect(omens.size).toBe(OMENS.length);
  });

  it('draws one or two omens that agree', () => {
    for (const seed of SEEDS) {
      const {omens} = resolveVariety(seed, {omens: 'random'});
      expect(omens.length).toBeGreaterThanOrEqual(1);
      expect(omens.length).toBeLessThanOrEqual(2);
      expect(omensAgree(omens)).toBe(true);
    }
  });

  it('drops unknown keys, repeats, and an omen that disagrees', () => {
    expect(
      resolveVariety(1, {
        home: 'atlantis',
        omens: ['plenty', 'comet', 'plenty', 'lean', 'storms'],
      }),
    ).toEqual({home: 0, omens: [1, 0]});
  });

  it('screens what a URL or a replay file holds', () => {
    expect(screenVariety('marsh', ['storms', 7, 'nope', 'random'])).toEqual({
      home: 'marsh',
      omens: ['storms'],
    });
    expect(screenVariety('random', 'random')).toEqual({
      home: 'random',
      omens: 'random',
    });
    expect(screenVariety({}, 'storms')).toEqual({});
  });
});

describe('the omens', () => {
  it('open every headquarters with less rice under an empty granary', () => {
    const w = world({omens: ['granary']});
    const rice = Math.round(START_STOCK[Good.rice]! * 0.4);
    expect([hqRice(w, 0), hqRice(w, 1)]).toEqual([rice, rice]);
    expect(hqRice(world(), 0)).toBe(START_STOCK[Good.rice]);
  });

  it('lay more iron sand by every home under a rich vein', () => {
    const iron = (w: World): number =>
      w.map.node.filter(n => n === Node.ironSand).length;
    expect(iron(world({omens: ['vein']}))).toBe(iron(world()) + 2 * 4);
  });

  it('send two or three typhoons each summer in a year of storms', () => {
    const counts = new Set<number>();
    for (const seed of SEEDS.slice(0, 12)) {
      const w = world({omens: ['storms']}, seed);
      w.tick = SEASON_TICKS;
      run(w, 1);
      const n = getSlice(w, weatherSlice).typhoons.length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(3);
      counts.add(n);
    }
    expect(counts).toEqual(new Set([2, 3]));
  });

  it.each([
    ['plenty', 15],
    ['lean', 9],
    [undefined, PADDY_LOADS],
  ] as const)('sow a paddy under %s for %i loads', (omen, loads) => {
    const v = village(0);
    if (omen) {
      getSlice(v.world, varietySlice).omens = resolveVariety(1, {
        omens: [omen],
      }).omens;
    }
    const paddy = placeBuilding(
      v.world,
      B.ricePaddy,
      0,
      v.at.x + 8,
      v.at.y + 6,
      {built: true},
    );
    const door = doorTile(footprintOf(paddy), paddy.facing);
    const farmer = spawnUnit(
      v.world,
      UnitTypeId.settler,
      0,
      door.x + 0.5,
      door.y + 0.5,
    );
    takeUpPost(v.world, farmer, paddy);
    run(v.world, PADDY_PLANT_TICKS + 2);
    expect(paddy.crop).toBe(Crop.growing);
    expect(paddy.cropLoads).toBe(loads);
  });
});

describe('a save', () => {
  it('keeps the layout and the omens', () => {
    const w = world({home: 'upland', omens: ['storms', 'lean']});
    expect(varietyOf(deserializeWorld(serializeWorld(w)))).toEqual({
      home: 2,
      omens: [0, 2],
    });
  });
});
