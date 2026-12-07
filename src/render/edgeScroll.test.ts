import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {blankMap} from '../sim/map.ts';
import {Camera} from './camera.ts';
import {
  EdgeScroll,
  edgePush,
  EDGE_BAND_PX,
  EDGE_CLAIM_PX,
  EDGE_FULL_PX,
  EDGE_LATCH_S,
  watchEdges,
} from './edgeScroll.ts';

/** A comfortable desktop window: both axes wide enough to have edges. */
const W = 1600;
const H = 900;

describe('edgePush', () => {
  it('says nothing about a pointer in the middle', () => {
    expect(edgePush(W / 2, H / 2, W, H)).toBeNull();
  });

  it('pushes toward the edge the pointer is nearing', () => {
    expect(edgePush(2, H / 2, W, H)).toEqual({x: -1, z: 0});
    expect(edgePush(W - 3, H / 2, W, H)).toEqual({x: 1, z: 0});
    expect(edgePush(W / 2, 2, W, H)).toEqual({x: 0, z: -1});
    expect(edgePush(W / 2, H - 3, W, H)).toEqual({x: 0, z: 1});
  });

  it('runs at full speed well before the screen edge', () => {
    // The whole point: nothing is gained by going the last few pixels, so
    // nobody does, so the macOS menu bar stays up where it belongs.
    expect(edgePush(EDGE_FULL_PX, H / 2, W, H)?.x).toBe(-1);
    expect(edgePush(0, H / 2, W, H)?.x).toBe(-1);
  });

  it('ramps in between, and is silent outside the band', () => {
    const mid = (EDGE_FULL_PX + EDGE_BAND_PX) / 2;
    expect(edgePush(mid, H / 2, W, H)?.x).toBeCloseTo(-0.5, 5);
    expect(edgePush(EDGE_BAND_PX, H / 2, W, H)).toBeNull();
    expect(edgePush(EDGE_BAND_PX + 1, H / 2, W, H)).toBeNull();
  });

  it('pushes both ways at once in a corner', () => {
    expect(edgePush(1, 1, W, H)).toEqual({x: -1, z: -1});
  });

  it('goes quiet on an axis with no room for two bands and a middle', () => {
    // Otherwise every position sits in both bands and the camera creeps on
    // whatever the two sides fail to cancel.
    const narrow = 2 * EDGE_BAND_PX;
    expect(edgePush(narrow / 2, H / 2, narrow, H)).toBeNull();
    expect(edgePush(1, H / 2, narrow, H)).toBeNull();
    // The other axis still works: only the cramped one goes quiet.
    expect(edgePush(narrow / 2, 1, narrow, H)).toEqual({x: 0, z: -1});
  });
});

describe('EdgeScroll', () => {
  it('keeps pushing while the pointer rests in the band', () => {
    const edge = new EdgeScroll();
    edge.moved(1, H / 2, W, H);
    // A parked cursor sends no further moves. Several seconds of frames —
    // far past the latch — must not quietly stop scrolling under a player
    // who is still asking for it.
    for (let t = 0; t < 5; t += 0.1)
      expect(edge.tick(0.1)).toEqual({x: -1, z: 0});
  });

  it('drops the push as soon as the pointer moves off the band', () => {
    const edge = new EdgeScroll();
    edge.moved(1, H / 2, W, H);
    edge.moved(W / 2, H / 2, W, H);
    expect(edge.tick(0.016)).toBeNull();
  });

  it('carries a push past the pointer that left through it', () => {
    const edge = new EdgeScroll();
    edge.moved(1, H / 2, W, H);
    edge.left(); // the menu bar slid down and took the cursor with it
    expect(edge.tick(EDGE_LATCH_S / 2)).toEqual({x: -1, z: 0});
    expect(edge.tick(EDGE_LATCH_S / 2)).toBeNull();
  });

  it('lets a returning pointer cancel the latch', () => {
    const edge = new EdgeScroll();
    edge.moved(1, H / 2, W, H);
    edge.left();
    edge.tick(EDGE_LATCH_S * 0.9);
    edge.moved(1, H / 2, W, H); // back on the page, still in the band
    // The clock is off again, not merely reset: the pointer is present.
    for (let t = 0; t < 3; t += 0.5)
      expect(edge.tick(0.5)).toEqual({x: -1, z: 0});
  });

  it('does not invent a direction for a pointer that was not pushing', () => {
    const edge = new EdgeScroll();
    edge.moved(W / 2, H / 2, W, H);
    edge.left();
    expect(edge.tick(0.016)).toBeNull();
  });

  it('stops dead when something else takes the camera', () => {
    const edge = new EdgeScroll();
    edge.moved(1, H / 2, W, H);
    edge.clear(); // focus lost, tab hidden, the switch turned off
    expect(edge.tick(0.016)).toBeNull();
  });

  it('stays out of the way while blocked', () => {
    const edge = new EdgeScroll();
    edge.moved(1, H / 2, W, H, true);
    expect(edge.tick(0.016)).toBeNull();
    // And a blocked pointer at the edge has no push to latch on the way out.
    edge.left();
    expect(edge.tick(0.016)).toBeNull();
  });
});

interface FakePage {
  window: EventTarget;
  document: EventTarget & {
    fullscreenElement: object | null;
    webkitFullscreenElement?: object | null;
    hidden: boolean;
    focused: boolean;
    hasFocus(): boolean;
  };
  finePointer: boolean;
}

/** As much of a page as the edge watcher asks of it, in full screen and in
 * focus. */
function fakePage(): FakePage {
  const document = Object.assign(new EventTarget(), {
    fullscreenElement: {} as object | null,
    hidden: false,
    focused: true,
    hasFocus: (): boolean => document.focused,
  });
  const page: FakePage = {
    window: Object.assign(new EventTarget(), {
      innerWidth: W,
      innerHeight: H,
      matchMedia: () => ({matches: page.finePointer}),
    }),
    document,
    finePointer: true,
  };
  vi.stubGlobal('window', page.window);
  vi.stubGlobal('document', page.document);
  return page;
}

/** An event with these fields on it, `target` among them. */
function fire(on: EventTarget, type: string, fields: object = {}): void {
  const event = new Event(type);
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(event, name, {value});
  }
  on.dispatchEvent(event);
}

/** Something on the page, inside the interface or not: a panel, or the top
 * bar, which lies against the screen's edge. */
const element = (inInterface: boolean, topBar = false): object => ({
  closest: (selector: string) =>
    (inInterface && selector === '#ui, #menu') ||
    (topBar && selector === '.topbar')
      ? {}
      : null,
});

function moveTo(
  page: FakePage,
  x: number,
  y: number,
  fields: object = {},
): void {
  fire(page.window, 'pointermove', {
    pointerType: 'mouse',
    clientX: x,
    clientY: y,
    target: element(false),
    ...fields,
  });
}

describe('watchEdges', () => {
  let page: FakePage;
  let off: AbortController;
  let panning: boolean;
  let push: ReturnType<typeof watchEdges>;

  beforeEach(() => {
    page = fakePage();
    off = new AbortController();
    panning = false;
    push = watchEdges(off.signal, () => panning);
  });
  afterEach(() => {
    off.abort();
    vi.unstubAllGlobals();
  });

  it('pushes in full screen, and says nothing in a window', () => {
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toEqual({x: -1, z: 0});
    page.document.fullscreenElement = null;
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toBeNull();
  });

  it('knows Safari’s older name for full screen', () => {
    page.document.fullscreenElement = null;
    page.document.webkitFullscreenElement = {};
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toEqual({x: -1, z: 0});
  });

  it('stops on leaving full screen under a resting pointer', () => {
    moveTo(page, 1, H / 2);
    page.document.fullscreenElement = null;
    expect(push(0.016)).toBeNull();
    // And does not start again by itself on the way back.
    page.document.fullscreenElement = {};
    expect(push(0.016)).toBeNull();
  });

  it('leaves touch and pen alone, and a screen with no mouse', () => {
    for (const pointerType of ['touch', 'pen']) {
      moveTo(page, 1, H / 2, {pointerType});
      expect(push(0.016)).toBeNull();
    }
    page.finePointer = false;
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toBeNull();
  });

  it('stops over a panel or a menu, and starts again off it', () => {
    moveTo(page, 1, H / 2);
    moveTo(page, 20, H / 2, {target: element(true)});
    expect(push(0.016)).toBeNull();
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toEqual({x: -1, z: 0});
  });

  it('pushes through the top bar at the very edge it lies against', () => {
    const bar = element(true, true);
    // Hard against the top, and against the bar's two ends.
    moveTo(page, W / 2, 0, {target: bar});
    expect(push(0.016)).toEqual({x: 0, z: -1});
    moveTo(page, W / 2, EDGE_CLAIM_PX - 1, {target: bar});
    expect(push(0.016)).toEqual({x: 0, z: -1});
    moveTo(page, 0, EDGE_BAND_PX, {target: bar});
    expect(push(0.016)).toEqual({x: -1, z: 0});
    moveTo(page, W - 1, EDGE_BAND_PX, {target: bar});
    expect(push(0.016)).toEqual({x: 1, z: 0});
    // Where its figures and buttons begin, the bar is being reached for.
    moveTo(page, W / 2, EDGE_CLAIM_PX, {target: bar});
    expect(push(0.016)).toBeNull();
  });

  it('leaves the edge under any other panel to that panel', () => {
    // A dialog's backdrop reaches the edge too, and is no place to scroll.
    moveTo(page, W / 2, 0, {target: element(true)});
    expect(push(0.016)).toBeNull();
    moveTo(page, 0, H / 2, {target: element(true)});
    expect(push(0.016)).toBeNull();
  });

  it('stays out of a middle drag', () => {
    panning = true;
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toBeNull();
  });

  it('stops when the window loses focus, and ignores a hover after', () => {
    moveTo(page, 1, H / 2);
    page.document.focused = false;
    fire(page.window, 'blur');
    expect(push(0.016)).toBeNull();
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toBeNull();
  });

  it('stops when the page is hidden', () => {
    moveTo(page, 1, H / 2);
    page.document.hidden = true;
    fire(page.document, 'visibilitychange');
    expect(push(0.016)).toBeNull();
  });

  it('latches only for a pointer that leaves the window', () => {
    moveTo(page, 1, H / 2);
    // From one element of ours to another: no clock starts.
    fire(page.window, 'pointerout', {relatedTarget: element(false)});
    expect(push(EDGE_LATCH_S * 2)).toEqual({x: -1, z: 0});
    fire(page.window, 'pointerout', {relatedTarget: null});
    expect(push(EDGE_LATCH_S / 2)).toEqual({x: -1, z: 0});
    expect(push(EDGE_LATCH_S / 2)).toBeNull();
  });

  it('lets go of its listeners', () => {
    off.abort();
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toBeNull();
  });

  it('moves the camera as fast as a held arrow key', () => {
    vi.stubGlobal('HTMLInputElement', class {});
    const canvas = Object.assign(new EventTarget(), {
      clientWidth: W,
      clientHeight: H,
    }) as unknown as HTMLCanvasElement;
    const byKey = new Camera(canvas, blankMap(112), false);
    fire(page.window, 'keydown', {code: 'ArrowLeft', target: null});
    byKey.step(0.1);
    fire(page.window, 'keyup', {code: 'ArrowLeft'});
    byKey.dispose();

    const byEdge = new Camera(canvas, blankMap(112), false);
    const start = byEdge.target.clone();
    moveTo(page, 1, H / 2);
    byEdge.step(0.1);
    expect(byEdge.target.x).toBeLessThan(start.x);
    expect(byEdge.target.x).toBeCloseTo(byKey.target.x, 10);
    expect(byEdge.target.z).toBeCloseTo(byKey.target.z, 10);
    byEdge.dispose();
  });

  it('leaves the camera to its own middle drag', () => {
    const canvas = Object.assign(new EventTarget(), {
      clientWidth: W,
      clientHeight: H,
      setPointerCapture: () => {},
    }) as unknown as HTMLCanvasElement;
    const camera = new Camera(canvas, blankMap(112), false);
    const start = camera.target.x;
    fire(canvas, 'pointerdown', {button: 1, clientX: 1, clientY: H / 2});
    moveTo(page, 1, H / 2);
    camera.step(0.1);
    expect(camera.target.x).toBe(start);
    fire(canvas, 'pointerup', {button: 1});
    moveTo(page, 1, H / 2);
    camera.step(0.1);
    expect(camera.target.x).toBeLessThan(start);
    camera.dispose();
  });
});

describe('?edge=window', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('pushes in a window, for trying it on a dev server', async () => {
    const page = fakePage();
    page.document.fullscreenElement = null;
    vi.stubGlobal('location', {search: '?seed=7&edge=window'});
    vi.resetModules();
    const fresh = await import('./edgeScroll.ts');
    const off = new AbortController();
    const push = fresh.watchEdges(off.signal, () => false);
    moveTo(page, 1, H / 2);
    expect(push(0.016)).toEqual({x: -1, z: 0});
    off.abort();
  });
});
