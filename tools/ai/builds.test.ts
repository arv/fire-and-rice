import {describe, expect, it} from 'vitest';
import {Rng} from '../../src/shared/rng.ts';
import * as B from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as Tier from '../../src/sim/ids/tierIdEnum.ts';
import {play} from './buildPlay.ts';
import {
  ARCHETYPES,
  crossed,
  KNOBS,
  mutated,
  profileOfBuild,
  randomBuild,
  styleOf,
  type Build,
  type Knob,
  type Played,
} from './builds.ts';

/** What every build has to keep, however often it is changed. */
function expectWhole({steps, knobs}: Build): void {
  const village = steps.slice(0, steps.indexOf('fort'));
  expect(village).toEqual(
    expect.arrayContaining(['woodcutter', 'ricePaddy', 'quarry']),
  );
  expect(steps).toEqual(
    expect.arrayContaining(['ironSandPit', 'charcoalKiln', 'tatara', 'smithy']),
  );
  for (const [knob, value] of Object.entries(knobs)) {
    const [low, high] = KNOBS[knob as Knob];
    expect(value).toBeGreaterThanOrEqual(low);
    expect(value).toBeLessThanOrEqual(high);
  }
}

describe('builds', () => {
  it('can always start a town, after any number of changes', () => {
    const rng = new Rng(7);
    for (let n = 0; n < 60; n++) {
      let build = randomBuild(rng);
      expectWhole(build);
      for (let i = 0; i < 20; i++) {
        build =
          i % 4 === 3
            ? crossed(rng, build, randomBuild(rng))
            : mutated(rng, build);
        expectWhole(build);
      }
    }
  });

  it('differ from one another, and come back from the same seed', () => {
    const openings = new Set<string>();
    for (let n = 1; n <= 50; n++) {
      const build = randomBuild(new Rng(n));
      expect(randomBuild(new Rng(n))).toEqual(build);
      openings.add(build.steps.slice(0, 6).join());
    }
    expect(openings.size).toBeGreaterThan(45);
  });

  it('become plans that count what stands and wait for their tier', () => {
    const build = randomBuild(new Rng(1));
    build.steps = [
      'woodcutter',
      'ricePaddy',
      'quarry',
      'fort',
      'woodcutter',
      'sulfurQuarry',
    ];
    const {buildOrder} = profileOfBuild(build);
    expect(buildOrder).toEqual([
      {building: B.woodcutter, count: 1, from: Tier.village},
      {building: B.ricePaddy, count: 1, from: Tier.village},
      {building: B.quarry, count: 1, from: Tier.village},
      {building: B.fort, count: 1, from: Tier.village},
      {building: B.woodcutter, count: 2, from: Tier.domain},
      {building: B.quarry, count: 1, from: Tier.province, sulfur: true},
    ]);
  });

  it('made by hand are whole, and come to play as they are named', () => {
    for (const build of Object.values(ARCHETYPES)) expectWhole(build);
    const [early] = play({
      seed: 3,
      mapSize: 64,
      minutes: 14,
      sides: [ARCHETYPES.early, 'normal'],
    });
    expect(styleOf([early])).toBe('spears early');
  });

  it('are played alike from the same seed', () => {
    const rng = new Rng(3);
    const sides = [randomBuild(rng), randomBuild(rng)] as const;
    const game = {seed: 5, mapSize: 64, minutes: 8, sides};
    const played = play(game);
    expect(play(game)).toEqual(played);
    expect(played[0].ashigaru).toBeGreaterThan(0);
    // What one side has not got of the strength, the other has.
    expect(played[0].score + played[1].score).toBeCloseTo(0.8);
  });
});

describe('styleOf', () => {
  const played: Played = {
    score: 0,
    result: 'open',
    minutes: 45,
    samurai: 0,
    musketeers: 0,
    shots: 0,
    ashigaru: 30,
    firstAttack: 9,
    honours: 0,
    teaHouse: false,
  };
  it('goes by what a side did', () => {
    expect(styleOf([played])).toBe('spears early');
    expect(styleOf([{...played, samurai: 6, firstAttack: 15}])).toBe(
      'samurai middle',
    );
    expect(styleOf([{...played, honours: 40}])).toBe('spears early');
    expect(
      styleOf([
        {...played, honours: 40, teaHouse: true, firstAttack: undefined},
      ]),
    ).toBe('tea late');
  });
});
