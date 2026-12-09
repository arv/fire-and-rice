import {describe, expect, test} from 'vitest';
import {Kind} from '../seasonLook.ts';
import {broadKind} from './landscapePlan.ts';

const counts = (): Record<number, number> => {
  const out: Record<number, number> = {};
  for (let y = 0; y < 120; y++) {
    for (let x = 0; x < 120; x++) {
      const kind = broadKind(x, y, 0);
      out[kind] = (out[kind] ?? 0) + 1;
    }
  }
  return out;
};

describe('the kind of a broadleaf tree', () => {
  test('comes from its place alone', () => {
    expect(broadKind(31, 77, 0)).toBe(broadKind(31, 77, 0));
    expect(broadKind(31, 77, 1)).toBe(broadKind(31, 77, 1));
  });

  // Erik, 2026-12-09: more cherry and maple, so that spring and autumn show
  // in the woods; plain green is still the largest kind.
  test('shows the year in every wood, with plain green the largest kind', () => {
    const c = counts();
    const total = 120 * 120;
    const share = (kind: Kind): number => (c[kind] ?? 0) / total;
    expect(share(Kind.other)).toBeGreaterThan(0.3);
    for (const kind of [Kind.cherry, Kind.maple, Kind.ginkgo]) {
      expect(share(kind)).toBeLessThan(share(Kind.other));
    }
    for (const kind of [Kind.cherry, Kind.maple]) {
      expect(share(kind)).toBeGreaterThan(0.15);
    }
    expect(share(Kind.ginkgo)).toBeGreaterThan(0.04);
    expect(share(Kind.ginkgo)).toBeLessThan(0.15);
  });

  test('grows in groves, not as confetti', () => {
    // A neighbour of a cherry is far likelier to be one than a stranger is.
    let cherries = 0;
    let pairs = 0;
    let all = 0;
    for (let y = 0; y < 120; y++) {
      for (let x = 0; x < 119; x++) {
        const a = broadKind(x, y, 0) === Kind.cherry;
        all += a ? 1 : 0;
        if (!a) continue;
        cherries++;
        if (broadKind(x + 1, y, 0) === Kind.cherry) pairs++;
      }
    }
    expect(cherries).toBeGreaterThan(0);
    expect(pairs / cherries).toBeGreaterThan((all / (120 * 119)) * 2.5);
  });
});
