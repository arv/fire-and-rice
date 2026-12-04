import {describe, expect, it} from 'vitest';
import {BUILDING_RECIPES} from './buildings.ts';
import {pegged} from './earthwork.ts';
import type {FieldPart, Part} from './types.ts';

const fieldOf = (parts: readonly Part[]): FieldPart['field'] | undefined =>
  parts.find((p): p is FieldPart => 'field' in p)?.field;

const fields = BUILDING_RECIPES.filter(r => fieldOf(r.parts));

describe('a field being dug', () => {
  it('has stages for every design that is a field, and for no other', () => {
    expect(fields.map(r => r.key).sort()).toEqual([
      'ricePaddy',
      'teaPlantation',
    ]);
    for (const recipe of BUILDING_RECIPES) {
      expect(Boolean(recipe.dug?.length), recipe.key).toBe(
        fields.includes(recipe),
      );
    }
  });

  it('shows no crop and no water at any stage', () => {
    for (const recipe of fields) {
      const whole = fieldOf(recipe.parts)!;
      for (const stage of recipe.dug!) {
        const field = fieldOf(stage)!;
        expect(field.rows).toEqual([]);
        expect(field.tufts).toBe(0);
        // Young tea may be set, never the full hedges.
        if (field.hedges) {
          expect(field.hedges.height).toBeLessThan(whole.hedges!.height / 2);
        }
        for (const part of stage) {
          expect('block' in part && part.surface === 'water').toBe(false);
        }
      }
    }
  });

  it('digs the paddy plot by plot, and marks out what is still to dig', () => {
    const paddy = fields.find(r => r.key === 'ricePaddy')!;
    const whole = fieldOf(paddy.parts)!.ground.plots.length;
    const dug = paddy.dug!.map(stage => fieldOf(stage)!.ground.plots.length);
    expect(dug[0]).toBe(0);
    expect(dug.at(-1)).toBe(whole);
    expect(dug).toEqual([...dug].sort((a, b) => a - b));
    const strings = (stage: readonly Part[]): number =>
      stage.filter(p => 'block' in p && p.surface === 'cloth').length;
    expect(strings(paddy.dug![0]!)).toBeGreaterThan(8);
    expect(strings(paddy.dug!.at(-1)!)).toBe(0);
  });

  it('pegs a line about as often as asked', () => {
    const square = [
      [0, 0],
      [3, 0],
      [3, 3],
      [0, 3],
    ] as const;
    const parts = pegged(square, 3);
    // Four pegs and four strings.
    expect(parts).toHaveLength(8);
    expect(pegged(square.slice(0, 2), 1.5, false)).toHaveLength(3);
  });
});
