import {describe, expect, it} from 'vitest';
import {ControlGroups, keyDigit} from './groups';

const units = (...ids: number[]) => ({unitIds: ids, buildingId: -1});
const building = (id: number) => ({unitIds: [], buildingId: id});

describe('keyDigit', () => {
  it('reads the number row and the pad whatever Shift makes of key', () => {
    expect(keyDigit({code: 'Digit1', key: '!'})).toBe(1);
    expect(keyDigit({code: 'Numpad0', key: '0'})).toBe(0);
    expect(keyDigit({code: '', key: '7'})).toBe(7);
    expect(keyDigit({code: 'KeyA', key: 'a'})).toBeNull();
  });
});

describe('ControlGroups', () => {
  it('assigns, replaces and leaves alone on an empty selection', () => {
    const groups = new ControlGroups();
    expect(groups.assign(1, units(1, 2))).toBe(true);
    expect(groups.assign(1, units())).toBe(false);
    expect(groups.get(1)).toEqual({units: [1, 2]});
    groups.assign(1, building(9));
    expect(groups.get(1)).toEqual({building: 9});
  });

  it('adds without overwriting', () => {
    const groups = new ControlGroups();
    expect(groups.add(2, units(1))).toBe(true);
    expect(groups.add(2, units(1, 3))).toBe(true);
    expect(groups.get(2)).toEqual({units: [1, 3]});
    expect(groups.add(2, building(9))).toBe(false);
    groups.assign(3, building(9));
    expect(groups.add(3, units(1))).toBe(false);
  });

  it('forgets the dead and lists in number-row order', () => {
    const groups = new ControlGroups();
    groups.assign(0, units(1));
    groups.assign(5, units(2, 3));
    groups.assign(2, building(7));
    expect(groups.list().map(g => g.digit)).toEqual([2, 5, 0]);
    expect(
      groups.prune(
        id => id === 2,
        () => false,
      ),
    ).toBe(true);
    expect(groups.list()).toEqual([{digit: 5, group: {units: [2]}}]);
    expect(
      groups.prune(
        () => true,
        () => true,
      ),
    ).toBe(false);
  });
});
