import {describe, expect, it} from 'vitest';
import {
  MAX_SEATS,
  defaultLobbyConfig,
  matchRelayUrl,
  relayEndpoint,
  sanitizeLobbyConfig,
} from './lobby';

/**
 * The lobby config sanitizer is the trust boundary for match settings: the
 * host's create message and every later adjustment pass through it before
 * the server builds a world from the result.
 */
describe('sanitizeLobbyConfig', () => {
  const base = defaultLobbyConfig();

  it('applies a legal patch field by field', () => {
    const out = sanitizeLobbyConfig(base, {
      ai: 2,
      seed: 123456,
      size: 128,
      cheats: true,
    });
    expect(out).toEqual({
      ai: 2,
      seed: 123456,
      size: 128,
      difficulty: 'normal',
    });
  });

  it('takes a difficulty as a word and drops anything else', () => {
    expect(sanitizeLobbyConfig(base, {difficulty: 'hard'}).difficulty).toBe(
      'hard',
    );
    // Shape only: a word no tier answers to just names nothing when the
    // world is built.
    expect(sanitizeLobbyConfig(base, {difficulty: 'nonesuch'}).difficulty).toBe(
      'nonesuch',
    );
    expect(sanitizeLobbyConfig(base, {difficulty: 3}).difficulty).toBe(
      base.difficulty,
    );
    expect(
      sanitizeLobbyConfig(base, {difficulty: 'x'.repeat(25)}).difficulty,
    ).toBe(base.difficulty);
  });

  it('goes back to sizing by the seats when the size is nulled', () => {
    const sized = sanitizeLobbyConfig(base, {size: 128});
    expect(sanitizeLobbyConfig(sized, {ai: 1}).size).toBe(128);
    expect('size' in sanitizeLobbyConfig(sized, {size: null})).toBe(false);
  });

  it('takes only an offered time limit, and null for none', () => {
    const limited = sanitizeLobbyConfig(base, {deadline: 45});
    expect(limited.deadline).toBe(45);
    for (const bad of [7, -30, 45.5, '45', true]) {
      expect(sanitizeLobbyConfig(limited, {deadline: bad}).deadline).toBe(45);
    }
    expect('deadline' in sanitizeLobbyConfig(limited, {deadline: null})).toBe(
      false,
    );
  });

  it('takes known home grounds and omens, or random, and null for none', () => {
    const chosen = sanitizeLobbyConfig(base, {
      home: 'marsh',
      omens: ['storms', 'storms', 'lean'],
    });
    expect(chosen.home).toBe('marsh');
    expect(chosen.omens).toEqual(['storms', 'lean']);
    for (const bad of ['bog', 7, ['bog'], [7], {}, 'storms']) {
      const kept = sanitizeLobbyConfig(chosen, {home: bad, omens: bad});
      expect(kept.home).toBe('marsh');
      expect(kept.omens).toEqual(['storms', 'lean']);
    }
    expect(sanitizeLobbyConfig(chosen, {omens: ['bog', 'vein']}).omens).toEqual(
      ['vein'],
    );
    const drawn = sanitizeLobbyConfig(base, {home: 'random', omens: 'random'});
    expect(drawn).toMatchObject({home: 'random', omens: 'random'});
    const cleared = sanitizeLobbyConfig(chosen, {home: null, omens: null});
    expect('home' in cleared || 'omens' in cleared).toBe(false);
  });

  it('keeps the base where the patch is silent', () => {
    expect(sanitizeLobbyConfig(base, {ai: 1})).toEqual({...base, ai: 1});
    expect(sanitizeLobbyConfig(base, {})).toEqual(base);
  });

  it('never mutates the base', () => {
    const before = {...base};
    sanitizeLobbyConfig(base, {ai: 3, seed: 9});
    expect(base).toEqual(before);
  });

  it('shrugs off non-object patches', () => {
    for (const junk of [undefined, null, 42, 'ai=3', [1, 2, 3], true]) {
      expect(sanitizeLobbyConfig(base, junk)).toEqual(base);
    }
  });

  it('ignores wrong-typed fields instead of failing the whole patch', () => {
    const out = sanitizeLobbyConfig(base, {ai: '3', size: 'big', seed: NaN});
    expect(out).toEqual(base);
  });

  it('clamps AI seats to the chairs that exist', () => {
    expect(sanitizeLobbyConfig(base, {ai: 99}).ai).toBe(MAX_SEATS - 1);
    expect(sanitizeLobbyConfig(base, {ai: -5}).ai).toBe(0);
    expect(sanitizeLobbyConfig(base, {ai: 2.9}).ai).toBe(2);
  });

  it('coerces any finite seed to a deterministic int32', () => {
    expect(sanitizeLobbyConfig(base, {seed: 1.7}).seed).toBe(1);
    expect(sanitizeLobbyConfig(base, {seed: 2 ** 40}).seed).toBe((2 ** 40) | 0);
    expect(sanitizeLobbyConfig(base, {seed: Infinity}).seed).toBe(base.seed);
  });
});

const room = 'a'.repeat(64);

describe('relayEndpoint', () => {
  it("sends an address that names only a host to the relay's path", () => {
    expect(relayEndpoint('wss://game.example')).toBe(
      'wss://game.example/relay',
    );
    expect(relayEndpoint('ws://localhost:8787/')).toBe(
      'ws://localhost:8787/relay',
    );
  });

  it('keeps a path someone wrote, and a query after it', () => {
    expect(relayEndpoint('wss://h/relay')).toBe('wss://h/relay');
    expect(relayEndpoint('wss://h/other?x=1')).toBe('wss://h/other?x=1');
    expect(relayEndpoint('wss://h?x=1')).toBe('wss://h/relay?x=1');
  });
});

describe('matchRelayUrl', () => {
  it('puts the room on the path, ahead of any query', () => {
    expect(matchRelayUrl('wss://h/relay?x=1', room)).toBe(
      `wss://h/relay/room/${room}?x=1`,
    );
  });

  it('ignores a room that is not an object id', () => {
    expect(matchRelayUrl('wss://h/relay', 'x/../../evil')).toBe(
      'wss://h/relay',
    );
    expect(matchRelayUrl('wss://h/relay', undefined)).toBe('wss://h/relay');
  });
});
