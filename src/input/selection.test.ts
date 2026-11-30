import {describe, expect, it} from 'vitest';
import {combine} from './selection';

describe('combine', () => {
  it('replaces without Shift', () => {
    expect(combine([1, 2], [3], false, true)).toEqual([3]);
  });

  it('adds with a Shift band, and toggles with a Shift click', () => {
    expect(combine([1, 2], [2, 3], true, false)).toEqual([1, 2, 3]);
    expect(combine([1, 2], [2], true, true)).toEqual([1]);
    expect(combine([1], [5], true, true)).toEqual([1, 5]);
  });
});
