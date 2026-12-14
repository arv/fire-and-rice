import {describe, expect, it, vi} from 'vitest';
import {heldReload} from './heldReload.ts';

describe('heldReload', () => {
  it('reloads at once on the menu, the shelf, or between screens', () => {
    for (const screen of ['menu', 'all-replays:', null]) {
      const reload = vi.fn();
      heldReload(reload).request(screen);
      expect(reload).toHaveBeenCalledOnce();
    }
  });

  it('waits through a match until the page leaves for the menu', () => {
    const reload = vi.fn();
    const held = heldReload(reload);
    held.request('match:?mission=valley');
    expect(reload).not.toHaveBeenCalled();
    // Play again, a replay, the editor: all still hold work.
    expect(held.moving('match:?mission=valley')).toBe(false);
    expect(held.moving('match:?replay=x')).toBe(false);
    expect(held.moving('editor')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(held.moving('menu')).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('waits through a network match and the editor alike', () => {
    for (const screen of ['match:net', 'editor']) {
      const reload = vi.fn();
      const held = heldReload(reload);
      held.request(screen);
      expect(reload).not.toHaveBeenCalled();
      expect(held.moving('all-replays:')).toBe(true);
      expect(reload).toHaveBeenCalledOnce();
    }
  });

  it('never reloads on a move when none was asked for', () => {
    const reload = vi.fn();
    expect(heldReload(reload).moving('menu')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
