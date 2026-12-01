import {describe, expect, it} from 'vitest';
import {facingTurn} from './buildings.ts';
import {fieldAt, fieldSpot, type Field} from './fieldSpot.ts';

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
        expect(spot.floor).toBeGreaterThan(field.floor);
      }
    }
  });

  it('moves slowly along a row', () => {
    const a = fieldSpot(paddy(0), 3, 100);
    const b = fieldSpot(paddy(0), 3, 101);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05);
  });
});
