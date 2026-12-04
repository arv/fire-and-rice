import {describe, expect, it} from 'vitest';
import {
  PADDY_PLOTS,
  PADDY_RACK,
  PADDY_STACKS,
  type FieldStage,
} from '../../tools/art/designs/buildings/ricePaddy.ts';
import {fromOutline} from '../../tools/art/lib/outline.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {FARMER_WORKS} from './art/workClipsFields.ts';
import {
  fieldAt,
  fieldSpot,
  RACK_REACH,
  REAP_REACH,
  riceEdge,
  STACK_REACH,
  type Field,
} from './fieldSpot.ts';
import {facingTurn} from './stances.ts';

const paddy = (facing: 0 | 1 | 2 | 3): Field => ({
  x: 10,
  y: 20,
  side: 2,
  facing,
  floor: 0.3,
  turn: facingTurn(facing),
});

describe('where a farmer works a paddy', () => {
  it('finds the paddy whose door the farmer is at', () => {
    // A door to the south is the tile below the footprint's middle.
    expect(fieldAt([paddy(0)], 11.5, 22.5)).not.toBeNull();
    expect(fieldAt([paddy(0)], 11.5, 24.5)).toBeNull();
  });

  it('keeps the farmer inside the footprint, in the mud, whichever way it faces', () => {
    for (const facing of [0, 1, 2, 3] as const) {
      const field = paddy(facing);
      for (let t = 0; t < 600; t += 7) {
        const spot = fieldSpot(field, 3, t);
        expect(spot.x).toBeGreaterThan(field.x + 0.1);
        expect(spot.x).toBeLessThan(field.x + field.side - 0.1);
        expect(spot.y).toBeGreaterThan(field.y + 0.1);
        expect(spot.y).toBeLessThan(field.y + field.side - 0.1);
        expect(spot.rise).toBeGreaterThan(0);
      }
    }
  });

  it('moves slowly along a row', () => {
    const a = fieldSpot(paddy(0), 3, 100);
    const b = fieldSpot(paddy(0), 3, 101);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05);
  });
});

describe('what a farmer does in a paddy', () => {
  /** The farmer in an unturned paddy that shows `field`, in the model's
   * metres, with the way faced as a step. */
  const farmer = (field: FieldStage, standing: number, seconds: number) => {
    const p = {...paddy(0), look: {field, standing}};
    const spot = fieldSpot(p, 3, seconds);
    return {
      x: (spot.x - p.x - p.side / 2) * METRES_PER_TILE,
      z: (spot.y - p.y - p.side / 2) * METRES_PER_TILE,
      to: [Math.sin(spot.heading), Math.cos(spot.heading)] as const,
      work: FARMER_WORKS[spot.work],
    };
  };
  const inPlot = (x: number, z: number, plot = 2): number =>
    -fromOutline(x, z, PADDY_PLOTS[plot]!.outline);

  it.each([
    ['water', 'transplant'],
    ['seedlings', 'transplant'],
    ['green', 'weed'],
    ['ripe', 'reap'],
    ['stubble', 'stack'],
    ['frozen', 'stack'],
  ] as const)('suits the work to a field that shows %s', (field, work) => {
    for (let t = 0; t < 120; t += 5) {
      expect(farmer(field, 0.5, t).work).toBe(work);
    }
  });

  it('plants in a flooded field if it is not told what the field shows', () => {
    expect(FARMER_WORKS[fieldSpot(paddy(0), 3, 0).work]).toBe('transplant');
  });

  it('reaps at the edge of the rice that stands, facing it', () => {
    for (const standing of [1, 0.8, 0.5, 0.2]) {
      for (let t = 0; t < 200; t += 9) {
        const {x, z, to} = farmer('ripe', standing, t);
        // In the plot, with the rice to the south, a sickle's reach away.
        expect(inPlot(x, z)).toBeGreaterThan(0.3);
        expect(to[0]).toBeCloseTo(0);
        expect(to[1]).toBeCloseTo(1);
        if (standing < 1) {
          expect(riceEdge(standing) - z).toBeCloseTo(REAP_REACH);
        }
      }
    }
    // The edge goes south as the rice is cut.
    expect(riceEdge(0.2)).toBeGreaterThan(riceEdge(0.8) + 0.5);
  });

  it('hangs the sheaves from before the rack, an arm from its bar', () => {
    for (let t = 0; t < 120; t += 7) {
      const {x, z, to} = farmer('stubble', 0, t);
      // The nearest of the bar's stretches is straight ahead.
      const [near, ahead] = PADDY_RACK.slice(1)
        .map(([bx, bz], i) => {
          const [ax, az] = PADDY_RACK[i]!;
          const mx = (ax + bx) / 2 - x;
          const mz = (az + bz) / 2 - z;
          const far = Math.hypot(mx, mz);
          return [far, (mx * to[0] + mz * to[1]) / far] as const;
        })
        .sort((a, b) => a[0] - b[0])[0]!;
      expect(ahead).toBeGreaterThan(0.99);
      expect(near).toBeCloseTo(RACK_REACH);
    }
  });

  it('puts up the straw beside a stack in winter, not in it', () => {
    for (let t = 0; t < 120; t += 7) {
      const {x, z, to} = farmer('frozen', 0, t);
      const far = PADDY_STACKS.map(s => ({
        s,
        d: Math.hypot(s.x - x, s.z - z),
      })).sort((a, b) => a.d - b.d)[0]!;
      expect(far.d).toBeCloseTo(far.s.half + STACK_REACH);
      expect(
        ((far.s.x - x) * to[0] + (far.s.z - z) * to[1]) / far.d,
      ).toBeCloseTo(1);
      expect(inPlot(x, z)).toBeGreaterThan(0.2);
      // With room behind: no other stack at the farmer's back.
      for (const other of PADDY_STACKS) {
        if (other === far.s) continue;
        expect(Math.hypot(other.x - x, other.z - z)).toBeGreaterThan(
          other.half + 0.6,
        );
      }
    }
  });
});
