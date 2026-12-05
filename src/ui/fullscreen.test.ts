import {afterEach, describe, expect, it, vi} from 'vitest';
import {bindFullscreenKeys, guardEsc, isFullscreenShortcut} from './fullscreen';

/** A page that goes full screen when asked. */
function fakeDocument(enabled = true) {
  const request = vi.fn(async (_options?: FullscreenOptions) => {
    doc.fullscreenElement = doc.documentElement;
  });
  const exit = vi.fn(async () => {
    doc.fullscreenElement = null;
  });
  const lock = vi.fn(async (_orientation: string) => {});
  const doc = {
    fullscreenEnabled: enabled,
    fullscreenElement: null as object | null,
    documentElement: {requestFullscreen: request},
    exitFullscreen: exit,
    defaultView: {screen: {orientation: {lock}}},
  };
  return {doc, request, exit, lock};
}

/** The shortcut and Esc bound to a page. With a tag name, the keys come from
 * that element. */
function setup(options: {tagName?: string; enabled?: boolean} = {}) {
  const page = fakeDocument(options.enabled);
  const target = Object.assign(new EventTarget(), {
    tagName: options.tagName,
  });
  const unbind = bindFullscreenKeys(target, page.doc as unknown as Document);
  /** True if the page kept the key from the browser. */
  const press = (key: string, props: object = {}): boolean => {
    const event = Object.assign(new Event('keydown', {cancelable: true}), {
      key,
      code: key,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      repeat: false,
      isComposing: false,
      ...props,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return {
    ...page,
    press,
    unbind,
    chord: (props: object = {}) => press('Enter', {altKey: true, ...props}),
  };
}

const releases: (() => void)[] = [];
function hold(nav: object = {}): () => void {
  const release = guardEsc(nav as Navigator);
  releases.push(release);
  return release;
}
afterEach(() => {
  for (const release of releases.splice(0)) release();
});

describe('the shortcut', () => {
  const chord = (props: object): boolean =>
    isFullscreenShortcut({
      key: 'Enter',
      code: 'Enter',
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      ...props,
    } as KeyboardEvent);

  it('is Alt+Enter, from either Enter key', () => {
    expect(chord({})).toBe(true);
    expect(chord({code: 'NumpadEnter'})).toBe(true);
    // Some input paths leave `code` empty.
    expect(chord({code: ''})).toBe(true);
  });

  it('is nothing else', () => {
    expect(chord({altKey: false})).toBe(false);
    expect(chord({ctrlKey: true})).toBe(false); // AltGr
    expect(chord({metaKey: true})).toBe(false);
    expect(chord({shiftKey: true})).toBe(false);
    expect(chord({key: 'f', code: 'KeyF'})).toBe(false);
  });

  it('enters, asking to have Esc, and leaves again', () => {
    const page = setup();
    expect(page.chord()).toBe(true);
    expect(page.request).toHaveBeenCalledExactlyOnceWith({
      keyboardLock: 'browser',
    });
    expect(page.chord()).toBe(true);
    expect(page.exit).toHaveBeenCalledOnce();
  });

  it('toggles once however long it is held', () => {
    const page = setup();
    page.chord();
    expect(page.chord({repeat: true})).toBe(true);
    expect(page.request).toHaveBeenCalledOnce();
    expect(page.exit).not.toHaveBeenCalled();
  });

  it.each(['INPUT', 'TEXTAREA', 'SELECT'])('leaves a typed %s alone', tag => {
    const page = setup({tagName: tag});
    expect(page.chord()).toBe(false);
    expect(page.request).not.toHaveBeenCalled();
  });

  it('works from a focused button, without pressing it', () => {
    const page = setup({tagName: 'BUTTON'});
    expect(page.chord()).toBe(true);
    expect(page.request).toHaveBeenCalledOnce();
  });

  it('keeps nothing where the page cannot go full screen', () => {
    const page = setup({enabled: false});
    expect(page.chord()).toBe(false);
    expect(page.request).not.toHaveBeenCalled();
  });

  it('only warns when the browser refuses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = setup();
    page.request.mockRejectedValue(new Error('no'));
    page.chord();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    warn.mockRestore();
  });

  it('holds a phone sideways once it is full screen', async () => {
    const page = setup();
    page.chord();
    expect(page.lock).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(page.lock).toHaveBeenCalledExactlyOnceWith('landscape'),
    );
  });

  it('says nothing where the screen cannot be held', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = setup();
    page.lock.mockRejectedValue(new Error('not a phone'));
    page.chord();
    await vi.waitFor(() => expect(page.lock).toHaveBeenCalled());
    await Promise.resolve();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('holds nothing where full screen was refused', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = setup();
    page.request.mockRejectedValue(new Error('no'));
    page.chord();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(page.lock).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('is gone once unbound', () => {
    const page = setup();
    page.unbind();
    expect(page.chord()).toBe(false);
    expect(page.request).not.toHaveBeenCalled();
  });
});

describe('Esc', () => {
  it('is left alone outside full screen', () => {
    const page = setup();
    expect(page.press('Escape')).toBe(false);
    expect(page.exit).not.toHaveBeenCalled();
    expect(page.request).not.toHaveBeenCalled();
  });

  it('leaves full screen where no match holds it', () => {
    const page = setup();
    page.chord();
    expect(page.press('Escape')).toBe(true);
    expect(page.exit).toHaveBeenCalledOnce();
  });

  it('stays for the game while a match holds it', () => {
    const page = setup();
    page.chord();
    const release = hold();
    expect(page.press('Escape')).toBe(true);
    expect(page.exit).not.toHaveBeenCalled();
    release();
    page.press('Escape');
    expect(page.exit).toHaveBeenCalledOnce();
  });

  it('borrows the key where the browser lends it, and gives it back', () => {
    const keyboard = {lock: vi.fn(async () => {}), unlock: vi.fn()};
    const first = hold({keyboard});
    const second = hold({keyboard});
    expect(keyboard.lock).toHaveBeenCalledWith(['Escape']);
    first();
    first(); // a second call counts for nothing
    expect(keyboard.unlock).not.toHaveBeenCalled();
    second();
    expect(keyboard.unlock).toHaveBeenCalledOnce();
  });

  it('shrugs off a browser that refuses the lock', async () => {
    const lock = vi.fn(() => Promise.reject(new Error('no')));
    hold({keyboard: {lock, unlock: vi.fn()}});
    // An unhandled rejection would fail the run.
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(lock).toHaveBeenCalled();
  });
});
