import {describe, expect, it} from 'vitest';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {debugOverlay} from './overlay.ts';
import {firstChain, village} from './scenario.ts';

describe('the debug overlay', () => {
  it('shows jobs on the way, and a rival seat none of them', () => {
    const v = village();
    tickWorld(
      v.world,
      firstChain(v).map(cmd => ({playerId: 0, cmd})),
    );
    run(v.world, 100);
    const all = debugOverlay(v.world);
    expect(all.arrows.length).toBeGreaterThan(0);
    expect(all.lines.join('\n')).toMatch(/jobs [1-9]/);
    const rival = debugOverlay(v.world, 1);
    expect(rival.arrows).toEqual([]);
    expect(rival.heat).toEqual([]);
    expect(rival.lines.join('\n')).toContain('jobs 0');
  });
});
