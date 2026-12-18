import {describe, expect, it} from 'vitest';
import {createWorld} from '../create.ts';
import {
  AI_DEEP_WOODS,
  AI_DRY_GROUND,
  AI_FAT_YEARS_ARMY,
  AI_FAT_YEARS_FORT_SOONER,
  AI_THIN_WOODS,
  AI_WET_GROUND,
  aiProfile,
  type AiPlanStep,
  type AiProfile,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {START_STOCK} from '../defs/economy.ts';
import {NO_GOOD} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import {minutes} from '../defs/time.ts';
import {HOME_LAYOUTS, OMENS, type OmenDef} from '../defs/variety.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, GoodId} from '../ids/types.ts';
import {adaptProfile, surveyHome, type HomeGround} from './adapt.ts';
import {createMatch} from './match.ts';

/** Ground that is neither wet nor dry, thin nor deep. */
const PLAIN: HomeGround = {wet: 80, forest: 150};
const NORMAL = aiProfile(D.normal);

function omen(key: string): OmenDef {
  return OMENS.find(o => o.key === key)!;
}

function fit(
  ground: Partial<HomeGround> = {},
  omens: readonly string[] = [],
  base: AiProfile = NORMAL,
) {
  return adaptProfile(base, {...PLAIN, ...ground}, omens.map(omen));
}

/** The counts the plan asks of a building, in its order. */
function counts(order: readonly AiPlanStep[], b: BuildingTypeId): number[] {
  return order.filter(s => s.building === b).map(s => s.count);
}

/** `n` more of `b` than `base` plans: the same up to the smithy, the
 * first extra straight after it, and every later step `n` more. */
function expectMore(
  order: readonly AiPlanStep[],
  base: readonly AiPlanStep[],
  b: BuildingTypeId,
  n: number,
): void {
  const smithy = indexOf(base, B.smithy, 1);
  const before = Math.max(
    0,
    ...base
      .slice(0, smithy + 1)
      .filter(s => s.building === b)
      .map(s => s.count),
  );
  expect(order.slice(0, smithy + 1)).toEqual(base.slice(0, smithy + 1));
  expect(order[smithy + 1]).toEqual({
    building: b,
    count: before + n,
    from: Tier.domain,
  });
  expect(counts(order.slice(smithy + 2), b)).toEqual(
    counts(base.slice(smithy + 1), b).map(c => c + n),
  );
}

/** One fewer of each, and a step left asking for none gone. */
function fewer(ns: number[]): number[] {
  return ns.map(n => n - 1).filter(n => n > 0);
}

function indexOf(
  order: readonly AiPlanStep[],
  b: BuildingTypeId,
  count: number,
): number {
  return order.findIndex(s => s.building === b && s.count === count);
}

describe('fitting a plan', () => {
  it.each([D.easy, D.normal, D.hard])(
    'keeps difficulty %i as it is on plain ground under no omen',
    d => {
      const base = aiProfile(d);
      expect(fit({}, [], base)).toEqual({profile: base, why: []});
    },
  );

  it('farms one paddy more on wet ground', () => {
    const {profile} = fit({wet: AI_WET_GROUND});
    expectMore(profile.buildOrder, NORMAL.buildOrder, B.ricePaddy, 1);
    expect(fit({wet: AI_WET_GROUND - 1}).why).toEqual([]);
  });

  it('farms one paddy fewer and fishes one more on dry ground', () => {
    const {profile} = fit({wet: AI_DRY_GROUND});
    expect(counts(profile.buildOrder, B.ricePaddy)).toEqual(
      fewer(counts(NORMAL.buildOrder, B.ricePaddy)),
    );
    // A third after the smithy, and the warrior class's third a fourth.
    expect(counts(profile.buildOrder, B.fishery)).toEqual([1, 2, 3, 4]);
    expect(fit({wet: AI_DRY_GROUND + 1}).why).toEqual([]);
  });

  it.each(['lean', 'storms'])('trades a paddy for a fishery under %s', key => {
    const order = fit({}, [key]).profile.buildOrder;
    expect(counts(order, B.ricePaddy)).toEqual(
      fewer(counts(NORMAL.buildOrder, B.ricePaddy)),
    );
    // Its third after the smithy; the warrior class's third a fourth.
    expect(counts(order, B.fishery)).toEqual([1, 2, 3, 4]);
    expect(order[indexOf(order, B.smithy, 1) + 1]).toEqual({
      building: B.fishery,
      count: 3,
      from: Tier.domain,
    });
  });

  it('takes a warrior class half as often in lean years', () => {
    const hard = aiProfile(D.hard);
    expect(fit({}, ['lean'], hard).profile.policyOdds.warriorClass).toBe(
      hard.policyOdds.warriorClass / 2,
    );
  });

  it('in fat years farms less, raises its fort sooner and arms more', () => {
    const {profile} = fit({}, ['plenty']);
    expect(profile.fortFromTick).toBe(
      NORMAL.fortFromTick - AI_FAT_YEARS_FORT_SOONER,
    );
    expect(profile.armyMax).toBe(NORMAL.armyMax + AI_FAT_YEARS_ARMY);
    expect(counts(profile.buildOrder, B.ricePaddy)).toEqual(
      fewer(counts(NORMAL.buildOrder, B.ricePaddy)),
    );
  });

  it('puts food first with an empty granary', () => {
    const {profile} = fit({}, ['granary']);
    expect(profile.buildOrder.slice(0, 2)).toEqual([
      {building: B.ricePaddy, count: 1, from: Tier.village},
      {building: B.fishery, count: 1, from: Tier.village},
    ]);
    expect(profile.buildOrder.length).toBe(NORMAL.buildOrder.length);
  });

  it('raises a second forester once the smithy stands where the woods are thin', () => {
    const order = fit({forest: AI_THIN_WOODS}).profile.buildOrder;
    expect(indexOf(order, B.forester, 2)).toBe(indexOf(order, B.smithy, 1) + 1);
    expect(indexOf(order, B.forester, 2)).toBeLessThan(
      indexOf(NORMAL.buildOrder, B.forester, 2),
    );
  });

  it('waits with the forester where the woods are deep', () => {
    const order = fit({forest: AI_DEEP_WOODS}).profile.buildOrder;
    expect(indexOf(order, B.forester, 1)).toBe(indexOf(order, B.smithy, 1) + 1);
  });

  it('digs for iron first on a rich vein, and no more pits', () => {
    const order = fit({}, ['vein']).profile.buildOrder;
    expect(order.find(s => s.from === Tier.domain)).toEqual({
      building: B.ironSandPit,
      count: 1,
      from: Tier.domain,
    });
    expect(counts(order, B.ironSandPit)).toEqual(
      counts(NORMAL.buildOrder, B.ironSandPit),
    );
  });

  it('never drops a building the plan had, only a count', () => {
    // Every omen at once, though fat and lean years never meet: the most
    // the cuts could ever come to.
    for (const d of [D.easy, D.normal, D.hard]) {
      const base = aiProfile(d);
      const kinds = new Set(base.buildOrder.map(s => s.building));
      for (const ground of [
        {wet: 0, forest: 0},
        {wet: 999, forest: 999},
      ]) {
        const order = adaptProfile(base, ground, OMENS).profile.buildOrder;
        expect(new Set(order.map(s => s.building))).toEqual(kinds);
      }
    }
  });
});

describe('a fitted plan', () => {
  // Tier I makes no tools: until the smithy works, a town has only the tools
  // it started with. A building planned before it, past what they equip,
  // stands idle, its materials and its builder's time spent for nothing; and
  // the shovels it starts with are the iron-sand digger's, without whom there
  // is never a smithy.
  it('asks for no more workers before the smithy than its tools equip', () => {
    const grounds: HomeGround[] = [
      {wet: 0, forest: 0},
      {wet: 999, forest: 999},
      PLAIN,
    ];
    const omenSets = [[], ...OMENS.map(o => [o]), OMENS];
    for (const d of [D.easy, D.normal, D.hard]) {
      for (const ground of grounds) {
        for (const omens of omenSets) {
          const order = adaptProfile(aiProfile(d), ground, omens).profile
            .buildOrder;
          const smithy = indexOf(order, B.smithy, 1);
          const most = new Map<BuildingTypeId, number>();
          for (const s of order.slice(0, smithy)) {
            most.set(s.building, Math.max(most.get(s.building) ?? 0, s.count));
          }
          const wanted = new Map<number, number>();
          for (const [type, n] of most) {
            const def = buildingDef(type);
            const tool = professionDef(def.worker).tool;
            if (tool === NO_GOOD) continue;
            wanted.set(tool, (wanted.get(tool) ?? 0) + n * def.workers);
          }
          for (const [tool, n] of wanted) {
            expect(
              n,
              `${String(d)} ${JSON.stringify(ground)} ` +
                `${omens.map(o => o.key).join(',')}: tool ${tool}`,
            ).toBeLessThanOrEqual(START_STOCK[tool as GoodId] ?? 0);
          }
        }
      }
    }
  });
});

describe('the survey', () => {
  // Maps for two and four seats are the same turned (mapGen.test.ts); three
  // seats get the same resources, not the same ground, and may read it
  // differently.
  it.each(HOME_LAYOUTS.map(h => h.key))(
    'reads the same ground for every seat in the %s, for 2 and 4 seats',
    home => {
      for (const seats of [2, 4]) {
        for (const seed of [1, 2, 3, 5, 8]) {
          const world = createWorld({
            seed,
            home,
            players: Array.from({length: seats}, () => ({
              kind: PlayerKind.ai,
            })),
          });
          const [first, ...rest] = world.starts.map(s =>
            surveyHome(world.map, s),
          );
          for (const other of rest) expect(other).toEqual(first);
        }
      }
    },
  );

  it('reads the same ground late in a match as on its first tick', () => {
    const match = createMatch({seed: 3, seats: 2, home: 'forest'});
    const before = match.world.starts.map(s => surveyHome(match.world.map, s));
    match.run(minutes(12));
    expect(match.world.starts.map(s => surveyHome(match.world.map, s))).toEqual(
      before,
    );
  });
});
