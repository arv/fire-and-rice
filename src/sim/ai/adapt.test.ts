import {describe, expect, it} from 'vitest';
import {createWorld} from '../create.ts';
import {
  AI_FAT_YEARS_ARMY,
  AI_FAT_YEARS_FORT_SOONER,
  aiProfile,
  type AiPlanStep,
  type AiProfile,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {START_STOCK} from '../defs/economy.ts';
import {NO_GOOD} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import {minutes} from '../defs/time.ts';
import {
  HOME_LAYOUTS,
  OMENS,
  type HomeLayout,
  type OmenDef,
} from '../defs/variety.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, GoodId} from '../ids/types.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import {adaptProfile, fitToMatch} from './adapt.ts';
import {createMatch} from './match.ts';

/** The classic home: its ground neither wet nor dry, thin nor deep. */
const VALLEY = HOME_LAYOUTS[0]!;
/** Every layout, and every way a layout could be read besides. */
const GROUNDS: readonly HomeLayout[] = [
  ...HOME_LAYOUTS,
  ...(['wet', 'dry'] as const).flatMap(farmland =>
    (['thin', 'deep'] as const).map(woods => ({
      ...VALLEY,
      lie: {farmland, woods},
    })),
  ),
];
const NORMAL = aiProfile(D.normal);

function omen(key: string): OmenDef {
  return OMENS.find(o => o.key === key)!;
}

function fit(
  lie: HomeLayout['lie'] = {},
  omens: readonly string[] = [],
  base: AiProfile = NORMAL,
) {
  return adaptProfile(base, {...VALLEY, lie}, omens.map(omen));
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

/** One more fishery is a step past the last: the first extra comes straight
 * after the smithy, and any later step asks for one more. */
const normalFisheries = counts(NORMAL.buildOrder, B.fishery);
const oneMoreFishery = [...normalFisheries, Math.max(...normalFisheries) + 1];

describe('fitting a plan', () => {
  it.each([D.easy, D.normal, D.hard])(
    'keeps difficulty %i as it is in the valley under no omen',
    d => {
      const base = aiProfile(d);
      expect(fit({}, [], base)).toEqual({profile: base, why: []});
    },
  );

  it('farms one paddy more on wet ground', () => {
    const {profile} = fit({farmland: 'wet'});
    expectMore(profile.buildOrder, NORMAL.buildOrder, B.ricePaddy, 1);
  });

  it('farms one paddy fewer and fishes one more on dry ground', () => {
    const {profile} = fit({farmland: 'dry'});
    expect(counts(profile.buildOrder, B.ricePaddy)).toEqual(
      fewer(counts(NORMAL.buildOrder, B.ricePaddy)),
    );
    expect(counts(profile.buildOrder, B.fishery)).toEqual(oneMoreFishery);
  });

  // A paddy traded for a fishery lost a Normal seat 44 of 58 matches decided
  // under lean years against one that kept its plan, and gained nothing
  // under storms (tools/ai/variety.ts --versus, 2026-12-20).
  it.each(['lean', 'storms'])('keeps its build order under %s', key => {
    expect(fit({}, [key]).profile.buildOrder).toEqual(NORMAL.buildOrder);
  });

  it.each([D.easy, D.normal, D.hard])(
    'raises weirs on its paddies first under storms at difficulty %i',
    d => {
      const {profile, why} = fit({}, ['storms'], aiProfile(d));
      expect(profile.weirs).toBe('first');
      expect(why).toContain('storms: weirs on the paddies first');
    },
  );

  it('takes a warrior class half as often in lean years', () => {
    const hard = aiProfile(D.hard);
    expect(fit({}, ['lean'], hard).profile.policyOdds.warriorClass).toBe(
      hard.policyOdds.warriorClass / 2,
    );
  });

  it('in fat years farms less, raises its fort sooner and arms more', () => {
    const {profile} = fit({}, ['plenty']);
    // Normal's fort waits for nothing as it is: only Easy's can come sooner.
    expect(profile.fortFromTick).toBe(0);
    const easy = aiProfile(D.easy);
    expect(fit({}, ['plenty'], easy).profile.fortFromTick).toBe(
      easy.fortFromTick - AI_FAT_YEARS_FORT_SOONER,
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
    const order = fit({woods: 'thin'}).profile.buildOrder;
    expect(indexOf(order, B.forester, 2)).toBe(indexOf(order, B.smithy, 1) + 1);
    expect(indexOf(order, B.forester, 2)).toBeLessThan(
      indexOf(NORMAL.buildOrder, B.forester, 2),
    );
  });

  it('waits with the forester where the woods are deep', () => {
    const order = fit({woods: 'deep'}).profile.buildOrder;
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
      for (const home of GROUNDS) {
        const order = adaptProfile(base, home, OMENS).profile.buildOrder;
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
    const omenSets = [[], ...OMENS.map(o => [o]), OMENS];
    for (const d of [D.easy, D.normal, D.hard]) {
      for (const home of GROUNDS) {
        for (const omens of omenSets) {
          const order = adaptProfile(aiProfile(d), home, omens).profile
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
              `${String(d)} ${home.key} ${JSON.stringify(home.lie)} ` +
                `${omens.map(o => o.key).join(',')}: tool ${tool}`,
            ).toBeLessThanOrEqual(START_STOCK[tool as GoodId] ?? 0);
          }
        }
      }
    }
  });
});

describe('the plan a match gives its seats', () => {
  const world = (seed: number, seats: number, home?: string) =>
    createWorld({
      seed,
      ...(home ? {home} : {}),
      players: Array.from({length: seats}, () => ({kind: PlayerKind.ai})),
    });

  // The classic valley under no omen is the match as it always was, also
  // for the computer seats of a multiplayer room, whatever the ground round
  // each start happens to hold.
  it('is the profile’s own in the classic valley under no omen', () => {
    for (const seats of [2, 3, 4]) {
      for (let seed = 1; seed <= 30; seed++) {
        expect(
          fitToMatch(NORMAL, world(seed, seats)),
          `seed ${seed}, ${seats} seats`,
        ).toEqual({profile: NORMAL, why: []});
      }
    }
  });

  it.each([
    ['valley', []],
    [
      'marsh',
      [
        'wet ground: a paddy more',
        'thin woods: a second forester once the smithy stands',
      ],
    ],
    ['upland', ['dry ground: a paddy fewer, a fishery more']],
    ['forest', ['deep woods: the forester after the smithy']],
  ])('reads the %s as its layout declares', (home, why) => {
    expect(fitToMatch(NORMAL, world(1, 3, home)).why).toEqual(why);
  });

  it.each(HOME_LAYOUTS.map(h => h.key))(
    'is fitted to the %s the match was made with, and its omens',
    home => {
      const w = createWorld({
        seed: 4,
        home,
        omens: ['storms'],
        players: [{kind: PlayerKind.ai}, {kind: PlayerKind.ai}],
      });
      expect(fitToMatch(NORMAL, w)).toEqual(
        adaptProfile(
          NORMAL,
          HOME_LAYOUTS.find(h => h.key === home)!,
          [omen('storms')],
        ),
      );
    },
  );
});

describe('a computer seat under storms', () => {
  // Most of a Normal seat's paddies stood without a weir at minute 25, and
  // an Easy seat's always did, while each summer's typhoons took half of
  // every crop. Weirs ahead of new buildings put them on nearly every
  // Normal paddy by minute 20.
  it.each([
    [D.easy, 1, 25, 0.5],
    [D.easy, 2, 25, 0.5],
    [D.normal, 1, 20, 0.9],
    [D.normal, 2, 20, 0.9],
  ])(
    'difficulty %i, seed %i: by minute %i, weirs on a share %f of its paddies',
    (difficulty, seed, minute, share) => {
      const match = createMatch({
        seed,
        seats: 2,
        mapSize: 80,
        omens: ['storms'],
        difficulty,
      });
      while (match.world.tick < minutes(minute)) match.step();
      const paddies = [...match.world.buildings.values()].filter(
        b => !b.dead && b.type === B.ricePaddy && b.state === State.built,
      );
      for (const player of match.world.players) {
        const own = paddies.filter(b => b.owner === player.id);
        const weired = own.filter(b =>
          b.upgrades.includes(Upgrade.irrigationWeir),
        );
        expect(own.length).toBeGreaterThan(0);
        expect(weired.length).toBeGreaterThanOrEqual(share * own.length);
      }
    },
    300_000,
  );
});
