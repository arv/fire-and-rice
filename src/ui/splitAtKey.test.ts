import {describe, expect, it} from 'vitest';
import {splitAtKey} from './splitAtKey';

describe('splitAtKey', () => {
  it('cuts around the first place the letter is, in either case', () => {
    expect(splitAtKey('Tea plantation', 'P')).toEqual([
      'Tea ',
      'p',
      'lantation',
    ]);
    expect(splitAtKey('Temple', 'T')).toEqual(['', 'T', 'emple']);
  });

  it('marks nothing without the letter, or without a key', () => {
    expect(splitAtKey('Fort', 'Z')).toBeNull();
    expect(splitAtKey('Headquarters', '')).toBeNull();
  });
});
