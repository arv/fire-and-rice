import {describe, expect, test} from 'vitest';
import {SEASON_TICKS, YEAR_TICKS} from '../sim/defs/seasons.ts';
import {
  butterflyShare,
  crownSnow,
  FIRST_SPRING,
  grassTint,
  groundSnow,
  KINDS,
  Kind,
  leafAt,
  meadowBloom,
  reedTint,
  roofSnow,
  seasonTable,
  snowfall,
  SPREAD,
  springBloom,
  TABLE_ROWS,
  TABLE_WIDTH,
  treeOffset,
  winterLight,
  yearLook,
  yearPhase,
} from './seasonLook.ts';

const at = (season: number, share: number): number =>
  (season * 0.25 + share * 0.25) % 1;

describe('the year', () => {
  test('is a function of the tick alone and comes round', () => {
    expect(yearPhase(SEASON_TICKS)).toBeCloseTo(0.25);
    expect(yearPhase(YEAR_TICKS)).toBe(0);
    expect(yearPhase(YEAR_TICKS * 3 + SEASON_TICKS * 2)).toBeCloseTo(0.5);
    expect(yearLook(12345)).toEqual(yearLook(12345));
    expect(yearLook(YEAR_TICKS + 77)).toEqual(yearLook(77 + YEAR_TICKS * 2));
  });

  test('a match opens in a spring with no snow, and meets summer on time', () => {
    expect(yearPhase(0)).toBe(FIRST_SPRING);
    expect(yearLook(0).groundSnow).toBe(0);
    expect(yearLook(0).roofSnow).toBe(0);
    for (let tick = 1; tick < SEASON_TICKS; tick += 97) {
      expect(yearPhase(tick)).toBeGreaterThan(yearPhase(tick - 1));
      expect(yearLook(tick).groundSnow).toBe(0);
    }
    expect(yearPhase(SEASON_TICKS - 1)).toBeCloseTo(0.25, 3);
    // Later springs come in from winter, with the snow that lingers.
    expect(yearLook(YEAR_TICKS).groundSnow).toBeGreaterThan(0);
  });

  test('every curve ends where it began', () => {
    for (let kind = 0; kind < KINDS; kind++) {
      const a = leafAt(kind as Kind, 0);
      const b = leafAt(kind as Kind, 1 - 1e-9);
      expect(b.cover).toBeCloseTo(a.cover, 4);
      expect(b.recolour).toBeCloseTo(a.recolour, 4);
      expect(b.colour[0]).toBeCloseTo(a.colour[0], 4);
    }
    for (const f of [grassTint, reedTint]) {
      expect(f(1 - 1e-9).amount).toBeCloseTo(f(0).amount, 4);
    }
    expect(meadowBloom(1 - 1e-9)).toBeCloseTo(meadowBloom(0), 4);
    expect(crownSnow(1 - 1e-9)).toBeCloseTo(crownSnow(0), 4);
  });

  test('changes gently: no step in a second of play', () => {
    const second = 1 / 480;
    for (let kind = 0; kind < KINDS; kind++) {
      for (let p = 0; p < 1; p += second) {
        const a = leafAt(kind as Kind, p);
        const b = leafAt(kind as Kind, p + second);
        expect(Math.abs(b.cover - a.cover)).toBeLessThan(0.12);
        expect(Math.abs(b.recolour - a.recolour)).toBeLessThan(0.12);
      }
    }
  });
});

describe('the trees', () => {
  test('cherries bloom early in spring and are green by summer', () => {
    const early = leafAt(Kind.cherry, at(0, 0.6));
    expect(early.recolour).toBe(1);
    expect(early.cover).toBeGreaterThan(0.9);
    // Pink: red over blue over green.
    expect(early.colour[0]).toBeGreaterThan(early.colour[1]);
    const summer = leafAt(Kind.cherry, at(1, 0.5));
    expect(summer.recolour).toBe(0);
    expect(summer.cover).toBe(1);
  });

  test('broadleaves are bare while the snow lingers, and come out once it is gone', () => {
    // Even the earliest tree of a wood, by its own offset.
    const earliest = treeOffset(1);
    for (const kind of [Kind.cherry, Kind.maple, Kind.ginkgo, Kind.other]) {
      for (let p = 0; p < 0.055; p += 0.005) {
        expect(leafAt(kind, p + earliest).cover).toBe(0);
      }
      for (let p = 0.83; p < 1; p += 0.005) {
        expect(leafAt(kind, p + earliest).cover).toBe(0);
      }
    }
    expect(groundSnow(0.09)).toBe(0);
    expect(leafAt(Kind.cherry, 0.14).cover).toBeGreaterThan(0.9);
  });

  test('maples are reddest in mid-autumn, ginkgos gold, both bare in winter', () => {
    const maple = leafAt(Kind.maple, at(2, 0.5));
    expect(maple.recolour).toBeGreaterThan(0.9);
    expect(maple.colour[0]).toBeGreaterThan(maple.colour[1] * 5);
    const ginkgo = leafAt(Kind.ginkgo, at(2, 0.5));
    expect(ginkgo.colour[0]).toBeGreaterThan(ginkgo.colour[2] * 8);
    expect(ginkgo.colour[1]).toBeGreaterThan(0.4);
    for (const kind of [Kind.maple, Kind.ginkgo, Kind.cherry]) {
      expect(leafAt(kind, at(3, 0.5)).cover).toBe(0);
    }
  });

  test('evergreens keep their leaves, the others are bare in winter', () => {
    for (let p = 0; p < 1; p += 0.01) {
      expect(leafAt(Kind.evergreen, p).cover).toBe(1);
    }
    // The rest are wholly bare in the middle of winter.
    expect(leafAt(Kind.other, at(3, 0.5)).cover).toBe(0);
    // And they are in leaf by three quarters of the way into spring's first
    // part.
    for (const kind of [Kind.maple, Kind.ginkgo, Kind.other]) {
      expect(leafAt(kind, at(0, 0.75)).cover).toBeGreaterThan(0.9);
    }
  });

  test('summer is the painted green, untouched', () => {
    for (const kind of [Kind.maple, Kind.ginkgo, Kind.other, Kind.fern]) {
      expect(leafAt(kind, at(1, 0.5)).recolour).toBe(0);
    }
  });

  test('a tree turns within a third of a season of its neighbour', () => {
    expect(treeOffset(0.5)).toBe(0);
    expect(treeOffset(1) - treeOffset(0)).toBeCloseTo(SPREAD);
    expect(SPREAD).toBeLessThan(0.1);
  });
});

describe('the rest of the land', () => {
  test('snow lies on the crowns in winter only, and is gone as spring begins', () => {
    expect(crownSnow(0)).toBe(0);
    expect(crownSnow(at(1, 0.5))).toBe(0);
    expect(crownSnow(at(2, 0.5))).toBe(0);
    expect(crownSnow(at(3, 0.5))).toBe(1);
  });

  test('snow falls in winter, and lies from winter into the first days of spring', () => {
    for (const f of [groundSnow, roofSnow, snowfall]) {
      expect(f(1 - 1e-9)).toBeCloseTo(f(0), 4);
      expect(f(at(1, 0.5))).toBe(0);
      expect(f(at(2, 0.5))).toBe(0);
      expect(f(at(3, 0.3))).toBe(1);
      // No step in a second of play.
      for (let p = 0; p < 1; p += 1 / 480) {
        expect(Math.abs(f(p + 1 / 480) - f(p))).toBeLessThan(0.12);
      }
    }
    // Nothing on the ground or roofs before winter, or falls in spring.
    expect(groundSnow(at(2, 0.99))).toBe(0);
    expect(roofSnow(at(2, 0.99))).toBe(0);
    expect(snowfall(at(0, 0.1))).toBe(0);
    // It lingers on the ground in spring, after the roofs and crowns are bare,
    // and is gone by a third of the way in.
    expect(groundSnow(0)).toBeGreaterThan(0.3);
    expect(roofSnow(0)).toBe(0);
    expect(crownSnow(0)).toBe(0);
    expect(groundSnow(at(0, 0.34))).toBe(0);
    expect(groundSnow(at(1, 0))).toBe(0);
  });

  test('winter light comes and goes with the snow and touches no other season', () => {
    for (const season of [0, 1, 2]) {
      expect(winterLight(at(season, 0.5))).toBe(0);
    }
    expect(winterLight(0)).toBe(0);
    expect(winterLight(at(3, 0.5))).toBe(1);
    expect(winterLight(1 - 1e-9)).toBeCloseTo(0, 4);
  });

  test('grass goes from fresh to nothing to gold to muted', () => {
    expect(grassTint(at(0, 0.2)).amount).toBeGreaterThan(0.15);
    expect(grassTint(at(1, 0.5)).amount).toBe(0);
    const autumn = grassTint(at(2, 0.5));
    expect(autumn.amount).toBeGreaterThan(0.45);
    expect(autumn.colour[0]).toBeGreaterThan(autumn.colour[2] * 4);
    expect(grassTint(at(3, 0.5)).amount).toBeGreaterThan(0.4);
  });

  test('reeds are dry through the winter', () => {
    expect(reedTint(at(3, 0.5)).amount).toBeGreaterThan(0.9);
  });

  test('no flower opens and no butterfly flies while any snow lies', () => {
    for (let p = 0; p < 1; p += 1 / 960) {
      if (groundSnow(p) === 0) continue;
      expect(meadowBloom(p), `meadow at ${p}`).toBe(0);
      expect(springBloom(p), `spring at ${p}`).toBe(0);
      expect(butterflyShare(p), `butterflies at ${p}`).toBe(0);
    }
  });

  test('flowers and butterflies come and go without a jump', () => {
    for (const f of [meadowBloom, springBloom, butterflyShare]) {
      expect(f(1 - 1e-9)).toBeCloseTo(f(0), 4);
      for (let p = 0; p < 1; p += 1 / 480) {
        expect(Math.abs(f(p + 1 / 480) - f(p))).toBeLessThan(0.12);
      }
    }
  });

  test('flowers: many in spring, a few in summer, none in the snow', () => {
    // Out with the cherries, in time for a match's first spring.
    expect(meadowBloom(FIRST_SPRING)).toBeGreaterThan(0.95);
    expect(springBloom(FIRST_SPRING)).toBe(1);
    expect(meadowBloom(at(0, 0.6))).toBeGreaterThan(0.9);
    expect(springBloom(at(0, 0.6))).toBe(1);
    expect(springBloom(at(1, 0.5))).toBe(0);
    expect(meadowBloom(at(1, 0.5))).toBeGreaterThan(0.2);
    expect(meadowBloom(at(1, 0.5))).toBeLessThan(0.7);
    expect(meadowBloom(at(3, 0.5))).toBe(0);
  });

  test('butterflies: none in winter, most in summer', () => {
    expect(butterflyShare(at(3, 0.5))).toBe(0);
    expect(butterflyShare(at(1, 0.5))).toBe(1);
  });

  test('the table the shaders read', () => {
    const table = seasonTable();
    expect(table.length).toBe(TABLE_WIDTH * TABLE_ROWS * 4);
    // A maple's colour row, mid-autumn: the red of the curve.
    const x = Math.round(at(2, 0.5) * TABLE_WIDTH);
    const row = (Kind.maple * 3 * TABLE_WIDTH + x) * 4;
    const look = leafAt(Kind.maple, x / TABLE_WIDTH);
    expect(table[row]).toBeCloseTo(look.colour[0], 5);
    expect(table[row + 3]).toBeCloseTo(look.cover, 5);
    for (const v of table) expect(Number.isFinite(v)).toBe(true);
  });
});
