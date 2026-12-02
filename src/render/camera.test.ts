/**
 * The camera's held keys and middle drag: whatever takes the page away from
 * the player, the camera must not keep going on its own.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {blankMap} from '../sim/map.ts';
import {Camera} from './camera.ts';

const W = 1600;
const H = 900;

let win: EventTarget;
let doc: EventTarget & {hidden: boolean};
let canvas: HTMLCanvasElement & EventTarget;
let camera: Camera;

function fire(on: EventTarget, type: string, fields: object = {}): void {
  const event = new Event(type, {cancelable: true});
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(event, name, {value});
  }
  on.dispatchEvent(event);
}
const down = (code: string): void =>
  fire(win, 'keydown', {code, target: null, ctrlKey: false});
const up = (code: string): void => fire(win, 'keyup', {code});

/** How far the camera moves in one second-long step from here. */
function drift(): {x: number; z: number} {
  const x = camera.target.x;
  const z = camera.target.z;
  camera.step(1);
  return {x: camera.target.x - x, z: camera.target.z - z};
}

beforeEach(() => {
  win = Object.assign(new EventTarget(), {
    innerWidth: W,
    innerHeight: H,
    matchMedia: () => ({matches: true}),
  });
  doc = Object.assign(new EventTarget(), {
    hidden: false,
    fullscreenElement: null,
    hasFocus: () => true,
  });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLInputElement', class {});
  canvas = Object.assign(new EventTarget(), {
    clientWidth: W,
    clientHeight: H,
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({left: 0, top: 0, width: W, height: H}),
  }) as unknown as HTMLCanvasElement & EventTarget;
  camera = new Camera(canvas, blankMap(112), false);
});
afterEach(() => {
  camera.dispose();
  vi.unstubAllGlobals();
});

describe('held keys', () => {
  it('pan while held and stop on release', () => {
    down('ArrowLeft');
    expect(drift().x).toBeLessThan(0);
    up('ArrowLeft');
    expect(drift()).toEqual({x: 0, z: 0});
  });

  it('stop when the window loses focus', () => {
    down('ArrowLeft');
    down('ArrowUp');
    fire(win, 'blur');
    expect(drift()).toEqual({x: 0, z: 0});
  });

  it('stop when the page is hidden', () => {
    down('ArrowRight');
    doc.hidden = true;
    fire(doc, 'visibilitychange');
    expect(drift()).toEqual({x: 0, z: 0});
  });

  it('a key released while away does not leave the camera creeping', () => {
    down('ArrowDown');
    fire(win, 'blur');
    up('ArrowDown');
    expect(drift()).toEqual({x: 0, z: 0});
  });

  it('cancel out when opposite keys are held, and the one left takes over', () => {
    down('ArrowLeft');
    down('ArrowRight');
    expect(drift()).toEqual({x: 0, z: 0});
    up('ArrowLeft');
    expect(drift().x).toBeGreaterThan(0);
    up('ArrowRight');
    expect(drift()).toEqual({x: 0, z: 0});
  });

  it('leave nothing held after a press and release inside one frame', () => {
    down('ArrowUp');
    up('ArrowUp');
    expect(drift()).toEqual({x: 0, z: 0});
    // And a repeat of the same key is one key, not two.
    down('ArrowUp');
    down('ArrowUp');
    up('ArrowUp');
    expect(drift()).toEqual({x: 0, z: 0});
  });

  it('are the browser’s with Ctrl, Meta or Alt', () => {
    fire(win, 'keydown', {code: 'ArrowLeft', target: null, metaKey: true});
    expect(drift()).toEqual({x: 0, z: 0});
  });
});

describe('the middle drag', () => {
  const start = (): void =>
    fire(canvas, 'pointerdown', {
      button: 1,
      pointerId: 1,
      clientX: W / 2,
      clientY: H / 2,
    });
  const move = (x: number): void =>
    fire(canvas, 'pointermove', {clientX: x, clientY: H / 2});

  it('pans with the pointer', () => {
    start();
    const before = camera.target.x;
    move(W / 2 + 100);
    expect(camera.target.x).not.toBe(before);
  });

  for (const [why, end] of [
    ['pointerup', () => fire(canvas, 'pointerup', {button: 1})],
    ['pointercancel', () => fire(canvas, 'pointercancel')],
    ['lostpointercapture', () => fire(canvas, 'lostpointercapture')],
    ['a window that loses focus', () => fire(win, 'blur')],
    [
      'a hidden page',
      () => {
        doc.hidden = true;
        fire(doc, 'visibilitychange');
      },
    ],
  ] as const) {
    it(`lets go on ${why}`, () => {
      start();
      move(W / 2 + 50);
      end();
      const before = camera.target.x;
      move(W / 2 + 300);
      expect(camera.target.x).toBe(before);
    });
  }
});
