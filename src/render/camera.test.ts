import * as THREE from 'three';
/**
 * The camera's held keys and middle drag: whatever takes the page away from
 * the player, the camera must not keep going on its own. And a finger's
 * drag and two fingers' pinch, which keep the ground under them.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {blankMap} from '../sim/map.ts';
import {Camera, MAX_DISTANCE} from './camera.ts';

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
    fire(canvas, 'pointermove', {pointerId: 1, clientX: x, clientY: H / 2});

  it('pans with the pointer', () => {
    start();
    const before = camera.target.x;
    move(W / 2 + 100);
    expect(camera.target.x).not.toBe(before);
  });

  for (const [why, end] of [
    ['pointerup', () => fire(canvas, 'pointerup', {button: 1, pointerId: 1})],
    ['pointercancel', () => fire(canvas, 'pointercancel', {pointerId: 1})],
    [
      'lostpointercapture',
      () => fire(canvas, 'lostpointercapture', {pointerId: 1}),
    ],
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

describe('a finger', () => {
  const finger = (type: string, id: number, x: number, y: number): void =>
    fire(canvas, type, {
      pointerType: 'touch',
      button: 0,
      pointerId: id,
      clientX: x,
      clientY: y,
    });
  /** The ground under a point of the screen, in tiles. */
  function groundAt(x: number, y: number): {x: number; z: number} {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2((x / W) * 2 - 1, -(y / H) * 2 + 1),
      camera.three,
    );
    const hit = ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      new THREE.Vector3(),
    )!;
    return {x: hit.x, z: hit.z};
  }
  function expectGround(
    at: {x: number; z: number},
    x: number,
    y: number,
  ): void {
    const now = groundAt(x, y);
    expect(now.x).toBeCloseTo(at.x, 6);
    expect(now.z).toBeCloseTo(at.z, 6);
  }

  it('drags the ground with it', () => {
    const held = groundAt(600, 400);
    finger('pointerdown', 1, 600, 400);
    finger('pointermove', 1, 720, 310);
    expectGround(held, 720, 310);
    finger('pointermove', 1, 300, 650);
    expectGround(held, 300, 650);
    expect(camera.distance).toBe(13);
  });

  it('is not the left button, whose drag is a selection', () => {
    const before = camera.target.clone();
    fire(canvas, 'pointerdown', {
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      clientX: 600,
      clientY: 400,
    });
    fire(canvas, 'pointermove', {pointerId: 1, clientX: 900, clientY: 500});
    expect(camera.target).toEqual(before);
  });

  it('with a second pinches the ground nearer and further, about their middle', () => {
    const middle = groundAt(800, 450);
    finger('pointerdown', 1, 700, 450);
    finger('pointerdown', 2, 900, 450);
    // Twice as far apart is twice as near.
    finger('pointermove', 1, 600, 450);
    finger('pointermove', 2, 1000, 450);
    expect(camera.distance).toBeCloseTo(6.5, 6);
    expectGround(middle, 800, 450);
    finger('pointermove', 1, 750, 450);
    finger('pointermove', 2, 850, 450);
    expect(camera.distance).toBeCloseTo(26, 6);
    expectGround(middle, 800, 450);
  });

  it('with a second carries the ground along as both move', () => {
    const middle = groundAt(800, 450);
    finger('pointerdown', 1, 700, 450);
    finger('pointerdown', 2, 900, 450);
    finger('pointermove', 1, 500, 300);
    finger('pointermove', 2, 700, 300);
    expect(camera.distance).toBeCloseTo(13, 6);
    expectGround(middle, 600, 300);
  });

  it('pinches no further out than the wheel goes', () => {
    finger('pointerdown', 1, 600, 450);
    finger('pointerdown', 2, 1000, 450);
    finger('pointermove', 1, 795, 450);
    finger('pointermove', 2, 805, 450);
    expect(camera.distance).toBe(MAX_DISTANCE);
  });

  it('goes on alone when the other lifts, without a start', () => {
    finger('pointerdown', 1, 700, 450);
    finger('pointerdown', 2, 900, 450);
    finger('pointermove', 2, 1000, 450);
    finger('pointerup', 2, 1000, 450);
    const {distance} = camera;
    const held = groundAt(700, 450);
    finger('pointermove', 1, 640, 520);
    expectGround(held, 640, 520);
    expect(camera.distance).toBe(distance);
  });

  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    it(`lets go on ${end}`, () => {
      finger('pointerdown', 1, 600, 400);
      finger('pointermove', 1, 650, 400);
      finger(end, 1, 650, 400);
      const before = camera.target.clone();
      finger('pointermove', 1, 900, 400);
      expect(camera.target).toEqual(before);
    });
  }

  it('lets go of every one when the window loses focus', () => {
    finger('pointerdown', 1, 700, 450);
    finger('pointerdown', 2, 900, 450);
    fire(win, 'blur');
    const before = camera.target.clone();
    finger('pointermove', 1, 500, 450);
    finger('pointermove', 2, 1000, 450);
    expect(camera.target).toEqual(before);
    expect(camera.distance).toBe(13);
    expect(camera.gripped).toBe(false);
  });

  it('says it has the ground while it is down', () => {
    expect(camera.gripped).toBe(false);
    finger('pointerdown', 1, 600, 400);
    expect(camera.gripped).toBe(true);
    finger('pointerup', 1, 600, 400);
    expect(camera.gripped).toBe(false);
  });

  describe('while the shell holds the camera', () => {
    it('moves nothing, with one or with two', () => {
      const before = camera.target.clone();
      camera.hold(true);
      finger('pointerdown', 1, 700, 450);
      finger('pointermove', 1, 500, 300);
      finger('pointerdown', 2, 900, 450);
      finger('pointermove', 2, 1100, 600);
      expect(camera.target).toEqual(before);
      expect(camera.distance).toBe(13);
    });

    it('takes up from where it is when let go, without a lurch', () => {
      camera.hold(true);
      finger('pointerdown', 1, 700, 450);
      finger('pointermove', 1, 300, 200);
      camera.hold(false);
      const held = groundAt(300, 200);
      finger('pointermove', 1, 340, 230);
      expectGround(held, 340, 230);
    });

    it('still hears the wheel', () => {
      camera.hold(true);
      fire(canvas, 'wheel', {
        deltaY: -200,
        deltaMode: 0,
        clientX: 800,
        clientY: 450,
      });
      expect(camera.distance).toBeLessThan(13);
    });
  });
});
