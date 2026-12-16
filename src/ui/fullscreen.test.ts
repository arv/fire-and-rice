import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  bindFullscreenKeys,
  bindFullscreenTouch,
  fillScreen,
  fingerLifted,
  guardEsc,
  isFullscreenShortcut,
} from './fullscreen';

/** A page that goes full screen when asked. */
function fakeDocument(enabled = true) {
  const request = vi.fn(async (_options?: FullscreenOptions) => {
    doc.fullscreenElement = doc.documentElement;
  });
  const exit = vi.fn(async () => {
    doc.fullscreenElement = null;
  });
  const lock = vi.fn(async (_orientation: string) => {});
  /** What the window is shown as: an installed app's is 'fullscreen'. */
  const shown = {as: 'browser'};
  /** What waits for the next animation frame. */
  let frames: (() => void)[] = [];
  const doc = Object.assign(new EventTarget(), {
    fullscreenEnabled: enabled,
    fullscreenElement: null as object | null,
    documentElement: {requestFullscreen: request},
    exitFullscreen: exit,
    defaultView: {
      screen: {orientation: {lock}},
      matchMedia: (query: string) => ({
        matches: query === `(display-mode: ${shown.as})`,
      }),
      requestAnimationFrame: (run: () => void) => frames.push(run),
    },
  });
  /** The browser draws a frame. */
  const frame = (): void => {
    const due = frames;
    frames = [];
    for (const run of due) run();
  };
  return {doc, request, exit, lock, shown, frame};
}

/** A popover on the page, open. Its toggles are heard on the document, as a
 * real one's are through the tree. */
function popover(doc: EventTarget, kind: 'auto' | 'hint' = 'auto') {
  let open = true;
  const toggle = (newState: 'open' | 'closed'): void => {
    const event = Object.assign(new Event('beforetoggle'), {newState});
    Object.defineProperty(event, 'target', {value: element});
    doc.dispatchEvent(event);
    open = newState === 'open';
  };
  const element = {
    popover: kind,
    isConnected: true,
    matches: (selector: string) => selector === ':popover-open' && open,
    showPopover: vi.fn(() => toggle('open')),
  };
  return {element, isOpen: () => open, close: () => toggle('closed')};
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

describe('filling the screen', () => {
  /** A page whose browser, once asked, answers when told to, and closes
   * every popover as it does (the Fullscreen standard's "hide all popovers
   * until"). */
  function asked() {
    const page = fakeDocument();
    const add = vi.spyOn(page.doc, 'addEventListener');
    const shown: ReturnType<typeof popover>[] = [];
    let answer = (): void => {};
    let refuse = (): void => {};
    page.request.mockImplementation(
      () =>
        new Promise<void>((resolve, reject) => {
          answer = () => {
            for (const p of shown.toReversed()) if (p.isOpen()) p.close();
            page.doc.fullscreenElement = page.doc.documentElement;
            resolve();
          };
          refuse = () => reject(new Error('no'));
        }),
    );
    const open = (kind?: 'auto' | 'hint') => {
      const p = popover(page.doc, kind);
      shown.push(p);
      return p;
    };
    fillScreen(page.doc as unknown as Document);
    /** What hears the popovers' toggles. */
    const heard = () =>
      add.mock.calls.find(([type]) => type === 'beforetoggle')?.[1];
    return {
      ...page,
      open,
      heard,
      answer: () => answer(),
      refuse: () => refuse(),
    };
  }

  it('opens again what the same touch opened, which filling it closed', async () => {
    const page = asked();
    // The touch that asked lands on Menu.
    const menu = page.open();
    page.answer();
    await vi.waitFor(() => expect(page.lock).toHaveBeenCalledOnce());
    expect(menu.element.showPopover).toHaveBeenCalledOnce();
    expect(menu.isOpen()).toBe(true);
  });

  it('opens them again in the order they were opened', async () => {
    const page = asked();
    const menu = page.open();
    const inner = page.open();
    const order: string[] = [];
    menu.element.showPopover.mockImplementation(() => order.push('menu'));
    inner.element.showPopover.mockImplementation(() => order.push('inner'));
    page.answer();
    await vi.waitFor(() => expect(order).toEqual(['menu', 'inner']));
  });

  it('leaves shut what the player shut before it filled', async () => {
    const page = asked();
    const menu = page.open();
    menu.close();
    page.frame();
    page.answer();
    await vi.waitFor(() => expect(page.lock).toHaveBeenCalledOnce());
    expect(menu.element.showPopover).not.toHaveBeenCalled();
  });

  it('leaves a tooltip to its button', async () => {
    const page = asked();
    const tip = page.open('hint');
    page.answer();
    await vi.waitFor(() => expect(page.lock).toHaveBeenCalledOnce());
    expect(tip.element.showPopover).not.toHaveBeenCalled();
  });

  it.each([
    ['granted', (page: ReturnType<typeof asked>) => page.answer()],
    ['refused', (page: ReturnType<typeof asked>) => page.refuse()],
  ])('stops listening once the browser has %s', async (_, settle) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = asked();
    const remove = vi.spyOn(page.doc, 'removeEventListener');
    settle(page);
    await vi.waitFor(() =>
      expect(remove).toHaveBeenCalledWith('beforetoggle', page.heard(), true),
    );
    warn.mockRestore();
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

describe('a finger', () => {
  /** A page that is touched, by a finger unless told otherwise. */
  function touched(options: {finger?: boolean; enabled?: boolean} = {}) {
    const page = fakeDocument(options.enabled);
    const target = new EventTarget();
    const hand = {finger: options.finger ?? true};
    const unbind = bindFullscreenTouch(
      target,
      page.doc as unknown as Document,
      () => hand.finger,
    );
    const lift = (pointerType = 'touch'): boolean =>
      target.dispatchEvent(
        Object.assign(new Event('pointerup'), {pointerType}),
      );
    return {...page, hand, lift, unbind};
  }

  it('fills the screen when it is first lifted', () => {
    const page = touched();
    expect(page.request).not.toHaveBeenCalled();
    page.lift();
    expect(page.request).toHaveBeenCalledExactlyOnceWith({
      keyboardLock: 'browser',
    });
  });

  it('holds the screen sideways with it', async () => {
    const page = touched();
    page.lift();
    await vi.waitFor(() =>
      expect(page.lock).toHaveBeenCalledExactlyOnceWith('landscape'),
    );
  });

  it('leaves a full screen as it is', () => {
    const page = touched();
    page.lift();
    page.lift();
    expect(page.request).toHaveBeenCalledOnce();
    expect(page.exit).not.toHaveBeenCalled();
  });

  it('fills the screen again once it was left', async () => {
    const page = touched();
    page.lift();
    // The browser has answered before anyone can leave.
    await new Promise(resolve => setTimeout(resolve, 0));
    await page.doc.exitFullscreen();
    page.lift();
    expect(page.request).toHaveBeenCalledTimes(2);
  });

  it('leaves an installed app alone, which is full screen already', () => {
    const page = touched();
    page.shown.as = 'fullscreen';
    page.lift();
    expect(page.request).not.toHaveBeenCalled();
  });

  it('leaves a mouse its window', () => {
    const page = touched({finger: false});
    page.lift();
    expect(page.request).not.toHaveBeenCalled();
    // A mouse is unplugged from a tablet.
    page.hand.finger = true;
    page.lift();
    expect(page.request).toHaveBeenCalledOnce();
  });

  it('leaves a mouse beside a tablet its window', () => {
    const page = touched();
    page.lift('mouse');
    expect(page.request).not.toHaveBeenCalled();
    // A pen is held as a finger is.
    page.lift('pen');
    expect(page.request).toHaveBeenCalledOnce();
  });

  it('is remembered as the last to be lifted, for the tap that begins a match', () => {
    // On the start screen, which is left as it is.
    const page = touched({finger: false});
    const doc = page.doc as unknown as Document;
    expect(fingerLifted(doc)).toBe(false);
    page.lift();
    expect(fingerLifted(doc)).toBe(true);
    page.lift('mouse');
    expect(fingerLifted(doc)).toBe(false);
    expect(page.request).not.toHaveBeenCalled();
  });

  it('asks nothing of a page that cannot go full screen', () => {
    const page = touched({enabled: false});
    page.lift();
    expect(page.request).not.toHaveBeenCalled();
  });

  it('is heard before anything on the page can keep it', () => {
    const page = fakeDocument();
    const add = vi.fn();
    bindFullscreenTouch(
      {addEventListener: add} as unknown as EventTarget,
      page.doc as unknown as Document,
      () => true,
    );
    expect(add).toHaveBeenCalledExactlyOnceWith(
      'pointerup',
      expect.any(Function),
      {capture: true},
    );
  });

  it('asks once of a browser that has yet to answer', async () => {
    const page = touched();
    let answer = (): void => {};
    page.request.mockImplementation(
      () => new Promise<void>(resolve => (answer = resolve)),
    );
    // Two fingers come off the map together.
    page.lift();
    page.lift();
    expect(page.request).toHaveBeenCalledOnce();
    // It answers, and the page is a window still: the next touch asks again.
    answer();
    await vi.waitFor(() => expect(page.lock).toHaveBeenCalledOnce());
    page.lift();
    expect(page.request).toHaveBeenCalledTimes(2);
  });

  it('asks once for the tap that began a match and the touch after it', async () => {
    const page = touched();
    let answer = (): void => {};
    page.request.mockImplementation(
      () => new Promise<void>(resolve => (answer = resolve)),
    );
    fillScreen(page.doc as unknown as Document);
    page.lift();
    expect(page.request).toHaveBeenCalledOnce();
    answer();
    await vi.waitFor(() => expect(page.lock).toHaveBeenCalledOnce());
  });

  it('is let be once unbound', () => {
    const page = touched();
    page.unbind();
    page.lift();
    expect(page.request).not.toHaveBeenCalled();
  });
});
