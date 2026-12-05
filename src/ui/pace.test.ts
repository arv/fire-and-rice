import {expect, it} from 'vitest';
import {nextPace, PACES} from './pace';

it('goes from a pause to normal, then round the paces', () => {
  expect(nextPace(0)).toBe(1);
  expect(nextPace(1)).toBe(2);
  expect(nextPace(2)).toBe(4);
  expect(nextPace(4)).toBe(1);
});

it('never pauses: that is the other button', () => {
  for (const speed of [0, ...PACES, 3])
    expect(nextPace(speed)).toBeGreaterThan(0);
});
