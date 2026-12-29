import {describe, expect, it} from 'vitest';
import {
  collapseSeconds,
  collapsePose,
  collapseStyle,
  demolishedAt,
  showsCollapse,
  showsFinish,
  type CollapsePose,
} from './collapse.ts';

const pose = (): CollapsePose => ({
  sink: 0,
  tiltX: 0,
  tiltZ: 0,
  squash: 1,
  shakeX: 0,
  shakeZ: 0,
  done: false,
});

describe('which end a building gets', () => {
  it('is orderly when its owner pulled it down', () => {
    expect(collapseStyle(true)).toBe('orderly');
  });
  it('is rough when it fell in a fight, and when nobody said', () => {
    expect(collapseStyle(false)).toBe('rough');
    expect(collapseStyle(undefined)).toBe('rough');
  });
  it('takes a little longer, but not much, when rough', () => {
    expect(collapseSeconds.orderly).toBeGreaterThanOrEqual(1);
    expect(collapseSeconds.rough).toBeLessThanOrEqual(1.6);
    expect(collapseSeconds.rough).toBeGreaterThan(collapseSeconds.orderly);
  });
});

describe('hearing how a building ended', () => {
  const ends = [
    {x: 10.5, y: 4.5, demolished: true},
    {x: 30, y: 8, demolished: false},
  ];
  it('finds the event at the building’s middle', () => {
    expect(demolishedAt(ends, 10.5, 4.5)).toBe(true);
    expect(demolishedAt(ends, 30, 8)).toBe(false);
  });
  it('answers nothing for a building no event named', () => {
    expect(demolishedAt(ends, 12, 4.5)).toBeUndefined();
    expect(demolishedAt([], 10.5, 4.5)).toBeUndefined();
  });
});

describe('whether a collapse is drawn', () => {
  const base = {built: true, field: false, seen: true};
  it('is for a built building the viewer can see', () => {
    expect(showsCollapse(base)).toBe(true);
  });
  it('is not for what the viewer could not see', () => {
    expect(showsCollapse({...base, seen: false})).toBe(false);
  });
  it('is not for a site, whose scaffolding has nothing to settle', () => {
    expect(showsCollapse({...base, built: false})).toBe(false);
  });
  it('is not for a field, which is dug into the ground already', () => {
    expect(showsCollapse({...base, field: true})).toBe(false);
  });
});

describe('which finished buildings shake out their dust', () => {
  const base = {
    site: true,
    build01: 0.98,
    built: true,
    field: false,
    seen: true,
  };
  it('is one whose last work is done in view', () => {
    expect(showsFinish(base)).toBe(true);
  });
  it('is not one remembered as a site and finished out of sight', () => {
    expect(showsFinish({...base, build01: 0.2})).toBe(false);
    expect(showsFinish({...base, seen: false})).toBe(false);
  });
  it('is not one that is still a site, or stood already, or a field', () => {
    expect(showsFinish({...base, built: false})).toBe(false);
    expect(showsFinish({...base, site: false})).toBe(false);
    expect(showsFinish({...base, field: true})).toBe(false);
  });
});

describe('the fall', () => {
  for (const style of ['orderly', 'rough'] as const) {
    const total = collapseSeconds[style];
    describe(style, () => {
      it('starts where the building stands', () => {
        const p = collapsePose(style, 0, 7, pose());
        expect(p.sink).toBe(0);
        expect(p.tiltX).toBe(0);
        expect(p.tiltZ).toBe(0);
        expect(p.squash).toBe(1);
        expect(p.shakeX).toBe(0);
        expect(p.shakeZ).toBe(0);
        expect(p.done).toBe(false);
      });

      it('sinks and never comes back up', () => {
        let last = 0;
        for (let i = 0; i <= 120; i++) {
          const p = collapsePose(style, (total * i) / 120, 3, pose());
          expect(p.sink).toBeGreaterThanOrEqual(last);
          last = p.sink;
        }
        expect(last).toBe(1);
      });

      it('is done at its end and not before', () => {
        expect(collapsePose(style, total * 0.99, 1, pose()).done).toBe(false);
        expect(collapsePose(style, total, 1, pose()).done).toBe(true);
        expect(collapsePose(style, total * 3, 1, pose()).sink).toBe(1);
      });

      it('shudders before it drops: the shake comes while it is still up', () => {
        let most = 0;
        for (let i = 1; i < 40; i++) {
          const p = collapsePose(style, (total * 0.2 * i) / 40, 5, pose());
          expect(p.sink).toBeLessThan(0.1);
          most = Math.max(most, Math.hypot(p.shakeX, p.shakeZ));
        }
        expect(most).toBeGreaterThan(0.005);
        // Not a quake: a few centimetres.
        expect(most).toBeLessThan(0.06);
      });

      it('has stopped shaking by the time it is gone', () => {
        const p = collapsePose(style, total, 5, pose());
        expect(p.shakeX).toBe(0);
        expect(p.shakeZ).toBe(0);
      });

      it('settles lower and leans as it goes', () => {
        const p = collapsePose(style, total, 9, pose());
        expect(p.squash).toBeLessThan(0.9);
        expect(p.squash).toBeGreaterThan(0.4);
        expect(Math.hypot(p.tiltX, p.tiltZ)).toBeGreaterThan(0.02);
        expect(Math.hypot(p.tiltX, p.tiltZ)).toBeLessThan(0.3);
      });

      it('is the same for the same seed and the same moment', () => {
        const a = collapsePose(style, total * 0.4, 12, pose());
        const b = collapsePose(style, total * 0.4, 12, pose());
        expect(a).toEqual(b);
      });
    });
  }

  it('leans the buildings different ways', () => {
    const ways = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const p = collapsePose('orderly', 1.2, seed, pose());
      ways.add(`${Math.sign(p.tiltX)}${Math.sign(p.tiltZ)}`);
    }
    expect(ways.size).toBeGreaterThan(2);
  });

  it('leans harder, and drops lower, when rough', () => {
    const a = collapsePose('orderly', collapseSeconds.orderly, 4, pose());
    const b = collapsePose('rough', collapseSeconds.rough, 4, pose());
    expect(Math.hypot(b.tiltX, b.tiltZ)).toBeGreaterThan(
      Math.hypot(a.tiltX, a.tiltZ),
    );
    expect(b.squash).toBeLessThan(a.squash);
  });

  it('writes into the pose it is given, which it returns', () => {
    const out = pose();
    expect(collapsePose('rough', 0.5, 1, out)).toBe(out);
  });
});
