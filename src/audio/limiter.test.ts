import {describe, expect, it} from 'vitest';
import {GROUP_VOICES, VoiceLimiter} from './limiter.ts';
import {SOUNDS} from './sounds.ts';

const knock = {
  id: 'knock',
  group: 'work',
  seconds: 1,
  atOnce: 2,
  gap: 0.1,
} as const;

describe('VoiceLimiter', () => {
  it('keeps a gap between two starts of one sound', () => {
    const limit = new VoiceLimiter();
    expect(limit.take(knock, 0)).toBe(true);
    expect(limit.take(knock, 0.05)).toBe(false);
    expect(limit.take(knock, 0.2)).toBe(true);
  });

  it('holds one sound to its own number until a voice frees', () => {
    const limit = new VoiceLimiter();
    limit.take(knock, 0);
    limit.take(knock, 0.2);
    expect(limit.take(knock, 0.4)).toBe(false);
    expect(limit.take(knock, 1.05)).toBe(true);
  });

  it('holds a group to its voices and leaves other groups theirs', () => {
    const limit = new VoiceLimiter();
    let played = 0;
    for (let n = 0; n < 20; n++) {
      if (limit.take({...knock, id: `k${n}`}, 0)) played++;
    }
    expect(played).toBe(GROUP_VOICES.work);
    expect(limit.take({...knock, id: 'alarm', group: 'notice'}, 0)).toBe(true);
  });

  it('forgets everything when cleared', () => {
    const limit = new VoiceLimiter();
    limit.take(knock, 0);
    limit.clear();
    expect(limit.count(0)).toBe(0);
    expect(limit.take(knock, 0)).toBe(true);
  });
});

describe('the sounds', () => {
  it('each have their own id and sane limits', () => {
    expect(new Set(SOUNDS.map(s => s.id)).size).toBe(SOUNDS.length);
    for (const s of SOUNDS) {
      expect(s.level, s.id).toBeGreaterThan(0);
      expect(s.level, s.id).toBeLessThanOrEqual(1);
      expect(s.atOnce, s.id).toBeGreaterThanOrEqual(1);
      expect(s.atOnce, s.id).toBeLessThanOrEqual(GROUP_VOICES[s.group]);
    }
  });
});
