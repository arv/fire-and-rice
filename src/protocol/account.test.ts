import {describe, expect, it} from 'vitest';
import {checkName, NAME_MAX, nameKey, nameVariant} from './account';

describe('nameKey', () => {
  it('folds width and case, so these are one name', () => {
    expect(nameKey('Kenji')).toBe('kenji');
    expect(nameKey('kenji')).toBe('kenji');
    expect(nameKey('ＫＥＮＪＩ')).toBe('kenji');
    expect(nameKey('KENJI')).toBe('kenji');
  });

  it('folds case fully, not only to lower case', () => {
    expect(nameKey('Straße')).toBe(nameKey('STRASSE'));
    // A final sigma and a middle one are the same letter.
    expect(nameKey('ΟΔΟΣ')).toBe(nameKey('οδοσ'));
  });

  it('makes half-width kana the full-width ones', () => {
    expect(nameKey('ｹﾝｼﾞ')).toBe(nameKey('ケンジ'));
  });

  it('makes runs of any spaces one, and none at the ends', () => {
    expect(nameKey('  Ken 　  ji ')).toBe('ken ji');
    expect(nameKey('Ken ji')).not.toBe(nameKey('Kenji'));
  });
});

describe('checkName', () => {
  it('takes letters of any script, digits and a little punctuation', () => {
    for (const name of [
      'Kenji',
      '健二',
      'ケンジ・タナカ',
      'Zoë',
      'नमस्ते',
      "O'Brien-2",
      'Ronin 4821',
      'a_b.c',
    ])
      expect(checkName(name)).toMatchObject({ok: true});
  });

  it('keeps the name as typed, trimmed, and keys it folded', () => {
    expect(checkName('  ＫＥＮＪＩ  ')).toEqual({
      ok: true,
      name: 'ＫＥＮＪＩ',
      key: 'kenji',
    });
    expect(checkName('Ken    ji')).toMatchObject({name: 'Ken ji'});
  });

  it('wants 2 to 20 characters after trimming, a letter with its accents counting one', () => {
    expect(checkName(' k ')).toMatchObject({ok: false});
    expect(checkName('ab')).toMatchObject({ok: true});
    expect(checkName('a'.repeat(NAME_MAX))).toMatchObject({ok: true});
    expect(checkName('a'.repeat(NAME_MAX + 1))).toMatchObject({ok: false});
    // Six code points, three characters.
    expect(checkName('नमस्ते'.repeat(6))).toMatchObject({ok: true});
  });

  it('refuses invisible and control characters', () => {
    for (const name of [
      'Ken​ji', // zero-width space
      'Ken‍ji', // zero-width joiner
      'Ken­ji', // soft hyphen
      'Kenji‮', // right-to-left override
      'Ken\u0000ji',
      // Whitespace that is not a space is refused, not made one.
      'Ken\nji',
      'Ken\tji',
      '\uFEFFKenji', // a byte-order mark
      'ㅤㅤ', // Hangul fillers: letters that draw nothing
      'Ken️ji', // variation selector
    ])
      expect(checkName(name)).toEqual({
        ok: false,
        reason: 'No invisible characters.',
      });
  });

  it('makes any space one plain space', () => {
    expect(checkName('  Ken\u00A0\u3000 ji ')).toMatchObject({
      ok: true,
      name: 'Ken ji',
    });
  });

  it('refuses a paste far past the limit before reading it', () => {
    expect(checkName('a'.repeat(100_000))).toEqual({
      ok: false,
      reason: `At most ${NAME_MAX} characters.`,
    });
  });

  it('refuses symbols, emoji and other punctuation', () => {
    for (const name of ['Kenji!', 'Ken<b>', 'Ken🔥', 'a@b', 'a/b'])
      expect(checkName(name)).toMatchObject({ok: false});
  });

  it('wants a letter or a digit, and accents on letters', () => {
    expect(checkName('--')).toMatchObject({ok: false});
    expect(checkName('́ab')).toMatchObject({ok: false});
    expect(checkName('a ́b')).toMatchObject({ok: false});
    expect(checkName(`a${'́'.repeat(8)}b`)).toMatchObject({ok: false});
  });
});

describe('nameVariant', () => {
  it('adds a number and still fits', () => {
    expect(nameVariant('Kenji', 7)).toBe('Kenji 7');
    const long = nameVariant('a'.repeat(NAME_MAX), 4321);
    expect(long).toBe(`${'a'.repeat(NAME_MAX - 5)} 4321`);
    expect(checkName(long)).toMatchObject({ok: true});
  });
});
