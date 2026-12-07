import {describe, expect, it} from 'vitest';
import {
  TEA_HEDGE,
  TEA_ROUND,
} from '../../../tools/art/designs/buildings/teaPlantation.ts';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {SHORT_OF_TIP} from '../jettyWalk.ts';
import {workStyles} from './clips.ts';
import {vec} from './poseHelpers.ts';
import {
  CAST,
  CAST_OUT,
  CAST_SPREAD,
  CAST_WATER,
  castFor,
  fieldsSeconds,
  FISHER_WORKS,
  netAt,
  PLUCK,
} from './workClipsFields.ts';

/** The hand that holds the net, where it is lifted out to: before the
 * chest, over the end of the planks. */
const fist = () => vec(-0.1, 1.13, 0.58);

/** The net's top, the rim of its mouth, and the nearest the rim comes to the
 * fisher, in metres. */
function net(t: number, water: number) {
  const {middle, mouth, radius, length} = netAt(t, water, fist());
  const down = mouth.clone().normalize();
  return {
    top: middle.y,
    rim: middle.y + down.y * length,
    near: middle.z + down.z * length - radius,
    radius,
  };
}

describe('the cast net', () => {
  it('is in the hand until it is thrown, and again once gathered', () => {
    for (const t of [0, CAST.thrown - 0.01, CAST.gathered, 0.99]) {
      expect(netAt(t, CAST_WATER.cast, fist()).middle).toEqual(fist());
    }
  });

  it.each(Object.entries(CAST_WATER))(
    'opens, lands on the water and sinks under it (%s)',
    (_, water) => {
      const landed = net(CAST.lands, water);
      expect(landed.radius).toBeCloseTo(CAST_SPREAD);
      expect(landed.rim).toBeCloseTo(water, 1);
      // All of it is under before the hauling starts.
      expect(net(CAST.hauled, water).top).toBeLessThan(water - 0.2);
    },
  );

  it('lands past the end of the jetty, not on its planks', () => {
    // The fisher stands this far short of the tip, in metres.
    const tip = SHORT_OF_TIP * METRES_PER_TILE;
    expect(CAST_OUT - CAST_SPREAD).toBeGreaterThan(tip + 0.3);
    // Whenever any of it is down at the planks' height it is out past their
    // end, or under the water they stand over: a low jetty's and a high
    // one's.
    for (const water of [CAST_WATER.cast, CAST_WATER.castHigh]) {
      for (let t = CAST.thrown; t < CAST.gathered; t += 0.002) {
        const {top, rim, near} = net(t, water);
        const atPlanks = rim < 0.03 && top > water;
        if (atPlanks) expect(near, `at ${t}`).toBeGreaterThan(tip);
      }
    }
  });

  it('is cast as for the nearest water a cast is made for', () => {
    for (const [i, work] of FISHER_WORKS.entries()) {
      for (const off of [-0.2, 0, 0.2]) {
        expect(castFor(CAST_WATER[work] + off), `${work} ${off}`).toBe(i);
      }
    }
    // Past them all, the last that way.
    expect(FISHER_WORKS[castFor(-5)]).toBe('castHigh');
    expect(FISHER_WORKS[castFor(5)]).toBe('castWading');
  });
});

describe('picking tea', () => {
  it('nips the leaves at the top of the hedge', () => {
    // The picker stands on the tilled soil, the hedge on the ground.
    const up = TEA_ROUND[1]!.up ?? 0;
    expect(PLUCK.height + up).toBeGreaterThan(TEA_HEDGE.height);
    expect(PLUCK.height + up).toBeLessThan(TEA_HEDGE.height + 0.15);
  });
});

describe('the motions of the fields', () => {
  it('names one for every way each trade works, and gives each a length', () => {
    for (const trade of ['farmer', 'teaFarmer', 'fisher', 'harbourMaster']) {
      const styles = workStyles(trade);
      expect(styles.length).toBeGreaterThan(0);
      expect(styles.length).toBeLessThanOrEqual(4);
      for (const style of styles) {
        expect(fieldsSeconds(style as never)).toBeGreaterThan(1);
      }
    }
  });
});
