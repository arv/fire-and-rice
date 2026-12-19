import {describe, expect, test} from 'vitest';
import {homeLayoutId, omenId} from '../sim/defs/variety';
import {varietyAlert, varietyLabel, varietyLines} from './varietyView';

const omen = (key: string): number => omenId(key)!;
const home = (key: string): number => homeLayoutId(key)!;
const AT = {x: 3, y: 4};

describe('the omens on the screen', () => {
  test('the classic valley under no omen says nothing', () => {
    const v = {home: 0, omens: []};
    expect(varietyLines(v)).toEqual([]);
    expect(varietyLabel(v)).toBe('');
    expect(varietyAlert(v, AT)).toBeNull();
  });

  test('omens are named in the bar and told in the card', () => {
    const v = {home: 0, omens: [omen('storms'), omen('granary')]};
    expect(varietyLabel(v)).toBe('Year of storms · An empty granary');
    expect(varietyAlert(v, AT)).toEqual({
      key: 'omens',
      tone: 'warn',
      glyph: 'omen',
      title: 'Omens for these years',
      text:
        'Year of storms: Two or three typhoons every summer. ' +
        'An empty granary: Every headquarters opens with little rice.',
      at: AT,
    });
  });

  test('a home ground other than the valley is told after the omens', () => {
    const v = {home: home('marsh'), omens: [omen('plenty')]};
    expect(varietyLines(v).map(l => l.name)).toEqual([
      'Fat years',
      'Reed marsh',
    ]);
    // The bar names the omens; the ground is in its tooltip.
    expect(varietyLabel(v)).toBe('Fat years');
  });

  test('a home ground alone is named in the bar and the card', () => {
    const v = {home: home('forest'), omens: []};
    expect(varietyLabel(v)).toBe('Deep forest');
    expect(varietyAlert(v, undefined)?.title).toBe('Your home ground');
  });

  test('an unknown omen is passed over', () => {
    const v = {home: 0, omens: [99]};
    expect(varietyLines(v)).toEqual([]);
    expect(varietyLabel(v)).toBe('');
  });
});
