import * as THREE from 'three';
/**
 * The camera's held keys and middle drag: whatever takes the page away from
 * the player, the camera must not keep going on its own. And a finger's
 * drag and two fingers' pinch, which keep the ground under them. And the
 * last of the way in, which brings the camera down onto the land. And the
 * camera turned: up the screen is still away, and the pointer still on the
 * ground drawn under it.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {blankMap, type GameMap} from '../sim/map.ts';
import {
  Camera,
  LOW_PITCH,
  LOWER_FROM,
  MAX_DISTANCE,
  MIN_DISTANCE,
  PITCH,
  TURN_STEP,
  WHEEL_TURN,
} from './camera.ts';
import {heightAt, heightRange, rayGround} from './heights.ts';
import {START_HEADING} from './viewApi.ts';

const W = 1600;
const H = 900;

let win: EventTarget;
let doc: EventTarget & {hidden: boolean; fullscreenElement: object | null};
let canvas: HTMLCanvasElement & EventTarget;
let map: GameMap;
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

/** Where a point of the screen's ray meets the level `high`, in tiles; null
 * if it looks over it. */
function groundAt(
  x: number,
  y: number,
  high = 0,
): {x: number; z: number} | null {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(
    new THREE.Vector2((x / W) * 2 - 1, -(y / H) * 2 + 1),
    camera.three,
  );
  const hit = ray.ray.intersectPlane(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -high),
    new THREE.Vector3(),
  );
  return hit && {x: hit.x, z: hit.z};
}
function expectGround(
  at: {x: number; z: number} | null,
  x: number,
  y: number,
  high = 0,
): void {
  const now = groundAt(x, y, high)!;
  expect(now.x).toBeCloseTo(at!.x, 6);
  expect(now.z).toBeCloseTo(at!.z, 6);
}
/** That a point of the world is seen at a point of the screen, to a quarter
 * of a pixel. */
function expectSeen(point: THREE.Vector3, x: number, y: number): void {
  const seen = point.clone().project(camera.three);
  expect(seen.x).toBeCloseTo((x / W) * 2 - 1, 3);
  expect(seen.y).toBeCloseTo(-(y / H) * 2 + 1, 3);
}
const wheel = (deltaY: number, x = W / 2, y = H / 2): void =>
  fire(canvas, 'wheel', {deltaY, deltaMode: 0, clientX: x, clientY: y});
/** The ground `d` tiles ahead of what the camera looks at, the way it looks. */
const ahead = (d: number): {x: number; z: number} => ({
  x: camera.target.x + Math.sin(camera.heading) * d,
  z: camera.target.z - Math.cos(camera.heading) * d,
});
/** Enough turns of the wheel for any distance. */
const ALL_THE_WAY = 1e4;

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
  map = blankMap(112);
  camera = new Camera(canvas, map, false);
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
    // From far enough that one finger ahead of the other brings the camera
    // no nearer than where it begins to come down.
    camera.setDistance(26);
    const middle = groundAt(800, 450);
    finger('pointerdown', 1, 700, 450);
    finger('pointerdown', 2, 900, 450);
    finger('pointermove', 1, 500, 300);
    expect(camera.distance).toBeGreaterThan(LOWER_FROM);
    finger('pointermove', 2, 700, 300);
    expect(camera.distance).toBeCloseTo(26, 6);
    expectGround(middle, 600, 300);
  });

  it('with a second pinches the camera down as it comes near', () => {
    camera.setDistance(LOWER_FROM);
    const middle = groundAt(800, 450);
    finger('pointerdown', 1, 700, 450);
    finger('pointerdown', 2, 900, 450);
    finger('pointermove', 1, 600, 450);
    finger('pointermove', 2, 1000, 450);
    expect(camera.distance).toBe(MIN_DISTANCE);
    expect(camera.pitch).toBeCloseTo(LOW_PITCH, 6);
    expectGround(middle, 800, 450);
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

describe('the last of the way in', () => {
  it('begins where it says, and lowers nothing before', () => {
    expect(camera.pitch).toBe(PITCH);
    camera.setDistance(LOWER_FROM);
    expect(camera.pitch).toBe(PITCH);
    expect(camera.three.position.y).toBeCloseTo(
      LOWER_FROM * Math.sin(PITCH),
      6,
    );
  });

  it('brings the camera down, and no nearer', () => {
    wheel(-ALL_THE_WAY);
    expect(camera.distance).toBe(MIN_DISTANCE);
    expect(camera.pitch).toBeCloseTo(LOW_PITCH, 6);
    const eye = camera.three.position;
    expect(eye.y).toBeCloseTo(MIN_DISTANCE * Math.sin(LOW_PITCH), 6);
    expect(eye.distanceTo(camera.target)).toBeCloseTo(MIN_DISTANCE, 6);
  });

  it('brings it down as much with each notch, and nearer, and up again', () => {
    camera.setDistance(LOWER_FROM);
    wheel(-100);
    const one = camera.pitch;
    expect(one).toBeLessThan(PITCH);
    expect(one).toBeGreaterThan(LOW_PITCH);
    expect(camera.distance).toBeLessThan(LOWER_FROM);
    wheel(-100);
    expect(camera.pitch).toBeGreaterThan(LOW_PITCH);
    expect(one - camera.pitch).toBeCloseTo(PITCH - one, 6);
    wheel(100);
    expect(camera.pitch).toBeCloseTo(one, 6);
    wheel(100);
    expect(camera.pitch).toBeCloseTo(PITCH, 6);
    expect(camera.distance).toBeCloseTo(LOWER_FROM, 6);
  });

  // Near the top of the view the ground is far off, and all the further the
  // lower the camera: kept under the pointer there as the camera came down,
  // it threw the camera ten tiles back at the last notch.
  for (const y of [60, 450, 800]) {
    it(`closes on the ground under a pointer ${y} down the view as it does further off`, () => {
      const closes = (from: number, notch: number): void => {
        camera.setDistance(from);
        const held = groundAt(500, y)!;
        const was = camera.target.clone();
        wheel(notch, 500, y);
        const nearer = camera.distance / from;
        expect(nearer).not.toBe(1);
        expect(camera.target.x).toBeCloseTo(
          held.x + (was.x - held.x) * nearer,
          6,
        );
        expect(camera.target.z).toBeCloseTo(
          held.z + (was.z - held.z) * nearer,
          6,
        );
      };
      // Further off, where that keeps the ground under the pointer.
      closes(13, -100);
      expectGround(groundAt(500, y), 500, y);
      const held = groundAt(500, y);
      wheel(-100, 500, y);
      expectGround(held, 500, y);
      // And coming down and going up again, where the ground goes by.
      closes(LOWER_FROM, -100);
      expect(camera.pitch).toBeLessThan(PITCH);
      closes(MIN_DISTANCE, 100);
      expect(camera.pitch).toBeGreaterThan(LOW_PITCH);
    });
  }

  it('never looks over the land at the sky', () => {
    wheel(-ALL_THE_WAY);
    expect(groundAt(0, 0)).not.toBeNull();
    expect(groundAt(W, 0)).not.toBeNull();
  });

  it('says where the ground in view begins and ends', () => {
    for (const distance of [MAX_DISTANCE, 13, LOWER_FROM, 6, MIN_DISTANCE]) {
      camera.setDistance(distance);
      const {from, to} = camera.groundInView(Infinity);
      expectGround(ahead(from), W / 2, H);
      expectGround(ahead(to), W / 2, 0);
      // Haze that hides the far end of it brings the end nearer.
      const far = camera.distance * 1.5;
      const hazed = camera.groundInView(far);
      expect(hazed.from).toBe(from);
      expect(hazed.to).toBeLessThan(to);
      const end = ahead(hazed.to);
      expect(
        camera.three.position.distanceTo(new THREE.Vector3(end.x, 0, end.z)),
      ).toBeCloseTo(far, 6);
    }
  });
});

describe('on a hill', () => {
  // A height that the map's numbers hold exactly.
  const HIGH = 1.75;
  /** Raise a round hill with a flat top `top` tiles in radius and sides
   * `skirt` tiles wide. */
  function hill(x: number, z: number, top = 2.5, skirt = 4): void {
    const reach = Math.ceil(top + skirt) + 1;
    for (let ty = z - reach; ty <= z + reach; ty++) {
      for (let tx = x - reach; tx <= x + reach; tx++) {
        const down = Math.max(0, Math.hypot(tx - x, ty - z) - top) / skirt;
        map.height[ty * map.size + tx]! += HIGH * Math.max(0, 1 - down);
      }
    }
  }
  const mid = (): number => map.size / 2;

  it('is stood on at every distance, as far from it as from the plain', () => {
    hill(mid(), mid());
    expect(heightAt(map, mid(), mid())).toBeCloseTo(HIGH, 6);
    for (const distance of [MAX_DISTANCE, 13, LOWER_FROM, MIN_DISTANCE]) {
      camera.setDistance(distance);
      expect(camera.target.y).toBeCloseTo(HIGH, 6);
      expect(camera.three.position.y).toBeCloseTo(
        HIGH + distance * Math.sin(camera.pitch),
        6,
      );
    }
    expect(camera.pitch).toBeCloseTo(LOW_PITCH, 6);
  });

  it('is climbed as the camera is panned up it', () => {
    hill(mid(), mid());
    // Ten tiles short of it, the way the camera looks: clear of its foot on
    // the diagonal too.
    const h = camera.heading;
    camera.focusOn(mid() - Math.sin(h) * 10, mid() + Math.cos(h) * 10);
    expect(camera.target.y).toBe(0);
    down('ArrowUp');
    camera.step(4 / (camera.distance * 0.9));
    expect(camera.target.x).toBeCloseTo(mid() - Math.sin(h) * 6, 6);
    expect(camera.target.z).toBeCloseTo(mid() + Math.cos(h) * 6, 6);
    expect(camera.target.y).toBeGreaterThan(0);
    expect(camera.target.y).toBeLessThan(HIGH);
    expect(camera.target.y).toBe(
      heightAt(map, camera.target.x, camera.target.z),
    );
  });

  it('is not followed under the water', () => {
    map.height.fill(-1);
    camera.apply();
    expect(camera.target.y).toBe(0);
  });

  // The camera rises and falls with the ground it is dragged over, which
  // takes the ground under the finger with it: on its near side, where the
  // way up is the way the view looks, by most.
  for (const [where, distance, skirt] of [
    ['above', 13, 4],
    ['come down', MIN_DISTANCE, 8],
  ] as const) {
    it(`keeps its side under a finger that drags the camera up it, from ${where}`, () => {
      hill(mid(), mid(), 3, skirt);
      camera.setDistance(distance);
      camera.focusOn(mid(), mid() + 3 + skirt / 2);
      // The middle of the view is what the camera looks at.
      const held = camera.target.clone();
      expect(held.y).toBeGreaterThan(0.5);
      expect(held.y).toBeLessThan(HIGH - 0.5);
      fire(canvas, 'pointerdown', {
        pointerType: 'touch',
        button: 0,
        pointerId: 1,
        clientX: W / 2,
        clientY: H / 2,
      });
      fire(canvas, 'pointermove', {
        pointerId: 1,
        clientX: W / 2 + 20,
        clientY: H / 2 + 35,
      });
      expect(camera.target.y).toBeGreaterThan(held.y + 0.02);
      expectSeen(held, W / 2 + 20, H / 2 + 35);
    });
  }

  it('keeps its top under the pointer as the wheel brings the camera up its side', () => {
    hill(mid(), mid(), 3, 4);
    camera.focusOn(mid(), mid() + 6);
    const was = camera.target.y;
    // A point of its flat top, and where on the screen that is.
    const held = new THREE.Vector3(mid() + 0.5, HIGH, mid() + 0.5);
    const seen = held.clone().project(camera.three);
    const x = ((seen.x + 1) / 2) * W;
    const y = ((1 - seen.y) / 2) * H;
    wheel(-300, x, y);
    expect(camera.distance).toBeGreaterThan(LOWER_FROM);
    expect(camera.target.y).toBeGreaterThan(was + 0.05);
    expectSeen(held, x, y);
  });

  // Its top is as high under the finger as under the middle of the view.
  for (const [where, distance] of [
    ['above', 13],
    ['come down', MIN_DISTANCE],
  ] as const) {
    it(`keeps its top under a finger that drags it, from ${where}`, () => {
      hill(mid(), mid(), 6);
      camera.setDistance(distance);
      const held = groundAt(780, 430, HIGH);
      fire(canvas, 'pointerdown', {
        pointerType: 'touch',
        button: 0,
        pointerId: 1,
        clientX: 780,
        clientY: 430,
      });
      fire(canvas, 'pointermove', {pointerId: 1, clientX: 830, clientY: 465});
      expectGround(held, 830, 465, HIGH);
    });
  }

  it('lets the plain beyond it be dragged from on top of it', () => {
    // A small steep one, with the plain in view past it.
    hill(mid(), mid(), 3, 1);
    camera.setDistance(MIN_DISTANCE);
    // The middle of its top: a tile's number is its corner's.
    camera.focusOn(mid() + 0.5, mid() + 0.5);
    expect(camera.target.y).toBe(HIGH);
    const held = groundAt(100, 150);
    expect(heightAt(map, held!.x, held!.z)).toBe(0);
    fire(canvas, 'pointerdown', {
      pointerType: 'touch',
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 150,
    });
    fire(canvas, 'pointermove', {pointerId: 1, clientX: 106, clientY: 153});
    expect(camera.target.y).toBe(HIGH);
    expectGround(held, 106, 153);
  });

  it('keeps its top under the pointer as the wheel turns, from above', () => {
    hill(mid(), mid(), 6);
    const held = groundAt(600, 300, HIGH);
    wheel(-200, 600, 300);
    expect(camera.distance).toBeGreaterThan(LOWER_FROM);
    expectGround(held, 600, 300, HIGH);
  });

  it('between the camera and what it looks at is gone over, not through', () => {
    // The camera stands behind its target, on the hill's near side: its
    // foot is short of the target.
    const behind = ahead(-8);
    hill(Math.round(behind.x), Math.round(behind.z));
    camera.setDistance(MIN_DISTANCE);
    const eye = camera.three.position;
    expect(camera.target.y).toBe(0);
    expect(heightAt(map, eye.x, eye.z)).toBeGreaterThan(1);
    expect(eye.y).toBeGreaterThan(MIN_DISTANCE * Math.sin(LOW_PITCH));
    expect(eye.y - heightAt(map, eye.x, eye.z)).toBeGreaterThanOrEqual(1);
    // And still looks at it.
    const seen = camera.target.clone().project(camera.three);
    expect(seen.x).toBeCloseTo(0, 6);
    expect(seen.y).toBeCloseTo(0, 6);
    // From up there it sees less far than it would from where it asked to
    // be: the ground in view is what the screen's edges show.
    const {from, to} = camera.groundInView(Infinity);
    expectGround(ahead(from), W / 2, H);
    expectGround(ahead(to), W / 2, 0);
  });

  it('raised under the camera lifts it when the view is told', () => {
    camera.setDistance(MIN_DISTANCE);
    hill(mid(), mid());
    camera.apply();
    expect(camera.target.y).toBeCloseTo(HIGH, 6);
  });
});

describe('a backdrop’s eye', () => {
  it('stands as near and looks as far down as it says, and no lower', () => {
    const pitch = (12 * Math.PI) / 180;
    const eye = {x: 60, y: 60, distance: 3, pitch, aside: 0};
    map.height.fill(0.5);
    const backdrop = new Camera(canvas, map, false, eye);
    expect(backdrop.distance).toBe(3);
    expect(backdrop.pitch).toBe(pitch);
    expect(backdrop.target.y).toBe(0);
    // Where it says, whatever the ground: its angle is the picture's.
    expect(backdrop.three.position.y).toBeCloseTo(3 * Math.sin(pitch), 6);
    // Looking north, as its picture was drawn to be seen.
    expect(backdrop.heading).toBe(0);
    backdrop.dispose();
  });
});

describe('looking at the start', () => {
  it('looks thirty degrees east of north', () => {
    expect(START_HEADING).toBe(Math.PI / 6);
    expect(camera.heading).toBeCloseTo(START_HEADING, 12);
    // The ground ahead lies east of what it looks at by tan 30 of how far
    // north it lies.
    const there = groundAt(W / 2, H / 4)!;
    const east = there.x - camera.target.x;
    const north = camera.target.z - there.z;
    expect(east).toBeGreaterThan(1);
    expect(east).toBeCloseTo(north * Math.tan(Math.PI / 6), 6);
  });
});

describe('turned', () => {
  const TURN = 2 * Math.PI;
  const degrees = (d: number): number => (d * Math.PI) / 180;
  /** The headings the camera is tried at: the four asked for, and west. */
  const HEADINGS = [0, 90, 135, 180, 270].map(degrees);

  /** Where a point of the ground is drawn, in pixels. */
  function toScreen(x: number, z: number, high = 0): {x: number; y: number} {
    const at = new THREE.Vector3(x, high, z).project(camera.three);
    return {x: ((at.x + 1) / 2) * W, y: ((1 - at.y) / 2) * H};
  }
  const fromMiddle = (p: {x: number; y: number}): number =>
    Math.hypot(p.x - W / 2, p.y - H / 2);
  // From north, where these were first worked out: the start is its own test.
  beforeEach(() => camera.setHeading(0));

  /** Step a second at a time until a turn under way is made. */
  function settle(): void {
    for (let i = 0; i < 20; i++) camera.step(0.1);
  }

  it('pans up the screen as away from the camera, and right as right', () => {
    for (const heading of HEADINGS) {
      camera.setHeading(heading);
      for (const [code, x, y] of [
        ['ArrowUp', 0, -1],
        ['ArrowDown', 0, 1],
        ['ArrowLeft', -1, 0],
        ['ArrowRight', 1, 0],
      ] as const) {
        // The ground that way on the screen comes toward the middle of it,
        // along the key's own line.
        const there = groundAt(W / 2 + x * 200, H / 2 + y * 200)!;
        const before = toScreen(there.x, there.z);
        down(code);
        camera.step(0.1);
        up(code);
        const after = toScreen(there.x, there.z);
        const what = `${code} at ${heading}`;
        expect(fromMiddle(after), what).toBeLessThan(fromMiddle(before) - 50);
        if (x === 0) expect(after.x, what).toBeCloseTo(W / 2, 3);
        else expect(after.y, what).toBeCloseTo(H / 2, 3);
      }
    }
  });

  it('is pushed by the screen’s edge the way that edge lies', () => {
    doc.fullscreenElement = {};
    camera.setHeading(degrees(135));
    const there = groundAt(W / 2, H / 2 - 200)!;
    const before = toScreen(there.x, there.z);
    fire(win, 'pointermove', {
      pointerType: 'mouse',
      clientX: W / 2,
      clientY: 2,
    });
    camera.step(0.2);
    const after = toScreen(there.x, there.z);
    expect(after.x).toBeCloseTo(W / 2, 3);
    expect(after.y).toBeGreaterThan(before.y + 50);
  });

  it('looks the way its heading says: clockwise from north', () => {
    for (const heading of HEADINGS) {
      camera.setHeading(heading);
      const ahead = groundAt(W / 2, H / 4)!;
      const x = ahead.x - camera.target.x;
      const z = ahead.z - camera.target.z;
      const long = Math.hypot(x, z);
      // North is less z, east more x.
      expect(x / long).toBeCloseTo(Math.sin(heading), 6);
      expect(z / long).toBeCloseTo(-Math.cos(heading), 6);
    }
  });

  it('turns about the ground it looks at, a step over a moment', () => {
    const middle = groundAt(W / 2, H / 2);
    const high = camera.three.position.y;
    camera.turn(1);
    camera.step(1 / 60);
    // Under way, not there at once.
    expect(camera.heading).toBeGreaterThan(0);
    expect(camera.heading).toBeLessThan(TURN_STEP / 2);
    expectGround(middle, W / 2, H / 2);
    settle();
    expect(camera.heading).toBeCloseTo(TURN_STEP, 12);
    expectGround(middle, W / 2, H / 2);
    expect(camera.three.position.y).toBeCloseTo(high, 9);
  });

  it('steps by fifteen degrees, from between two to the next along', () => {
    // Erik, 2026-12-07: smaller than an eighth; a press is a nudge.
    expect(TURN_STEP).toBeCloseTo(degrees(15), 12);
    camera.turn(1);
    camera.turn(1);
    settle();
    expect(camera.heading).toBeCloseTo(degrees(30), 9);
    camera.setHeading(degrees(20));
    camera.turn(1);
    settle();
    expect(camera.heading).toBeCloseTo(degrees(30), 9);
    camera.setHeading(degrees(20));
    camera.turn(-1);
    settle();
    expect(camera.heading).toBeCloseTo(degrees(15), 9);
    camera.setHeading(0);
    camera.turn(-1);
    settle();
    expect(camera.heading).toBeCloseTo(degrees(345), 9);
    // Steps from the start land on it again: it is a whole number of them.
    camera.setHeading(START_HEADING);
    camera.turn(3);
    camera.turn(-3);
    settle();
    expect(camera.heading).toBeCloseTo(START_HEADING, 9);
  });

  it('goes back to look as at the start, the short way', () => {
    /** How far round from the start, either way. */
    const fromStart = (): number => {
      const off = (camera.heading - START_HEADING + TURN) % TURN;
      return Math.min(off, TURN - off);
    };
    for (const from of [
      degrees(0),
      degrees(200),
      degrees(240),
      degrees(350),
      degrees(135),
      -TURN,
    ]) {
      camera.setHeading(from);
      const most = fromStart();
      camera.faceStart();
      for (let i = 0; i < 20; i++) {
        camera.step(0.1);
        expect(fromStart(), `from ${from}`).toBeLessThanOrEqual(most + 1e-9);
      }
      expect(camera.heading).toBeCloseTo(START_HEADING, 9);
    }
  });

  it('glides to a point given with the turn, and lets it go when moved', () => {
    camera.setHeading(degrees(120));
    camera.focusOn(60, 60);
    camera.faceStart({x: 70, y: 66});
    camera.step(0.05);
    // On its way, not there at once.
    expect(camera.target.x).toBeGreaterThan(60);
    expect(camera.target.x).toBeLessThan(70);
    for (let i = 0; i < 40; i++) camera.step(0.1);
    expect(camera.target.x).toBeCloseTo(70, 6);
    expect(camera.target.z).toBeCloseTo(66, 6);
    expect(camera.heading).toBeCloseTo(START_HEADING, 9);

    camera.focusOn(60, 60);
    camera.faceStart({x: 70, y: 66});
    camera.step(0.05);
    // A key's pan takes the view: the glide stops where it was.
    down('ArrowLeft');
    camera.step(0.05);
    up('ArrowLeft');
    const x = camera.target.x;
    const z = camera.target.z;
    for (let i = 0; i < 10; i++) camera.step(0.1);
    expect(camera.target.x).toBeCloseTo(x, 9);
    expect(camera.target.z).toBeCloseTo(z, 9);
  });

  describe('by the wheel with Alt (Option) held', () => {
    const turnWheel = (deltaY: number, more: object = {}): void =>
      fire(canvas, 'wheel', {
        deltaY,
        deltaX: 0,
        deltaMode: 0,
        altKey: true,
        clientX: 1200,
        clientY: 300,
        ...more,
      });

    it('turns over a moment about the ground it looks at, and zooms nothing', () => {
      const middle = groundAt(W / 2, H / 2);
      turnWheel(100);
      expect(camera.distance).toBe(13);
      camera.step(1 / 60);
      expect(camera.heading).toBeGreaterThan(0);
      expect(camera.heading).toBeLessThan(100 * WHEEL_TURN);
      settle();
      expect(camera.heading).toBeCloseTo(100 * WHEEL_TURN, 9);
      expectGround(middle, W / 2, H / 2);
      expect(camera.distance).toBe(13);
    });

    it('turns right for down and left for up, notch on notch', () => {
      turnWheel(100);
      turnWheel(100);
      settle();
      expect(camera.heading).toBeCloseTo(200 * WHEEL_TURN, 9);
      for (let i = 0; i < 5; i++) turnWheel(-100);
      settle();
      expect(camera.heading).toBeCloseTo(TURN - 300 * WHEEL_TURN, 9);
    });

    it('hears lines as the zoom does, and a sideways wheel', () => {
      turnWheel(3, {deltaMode: 1});
      settle();
      expect(camera.heading).toBeCloseTo(120 * WHEEL_TURN, 9);
      turnWheel(0, {deltaX: -120});
      settle();
      expect(camera.heading).toBe(0);
    });

    it('without Alt zooms and does not turn', () => {
      turnWheel(100, {altKey: false});
      settle();
      expect(camera.heading).toBe(0);
      expect(camera.distance).toBeGreaterThan(13);
    });
  });

  it('is not turned by a middle drag, with Alt or without: that pans', () => {
    const held = groundAt(W / 2, H / 2);
    fire(canvas, 'pointerdown', {
      button: 1,
      pointerId: 1,
      altKey: true,
      clientX: W / 2,
      clientY: H / 2,
    });
    fire(canvas, 'pointermove', {
      pointerId: 1,
      altKey: true,
      clientX: W / 2 + 100,
      clientY: H / 2 + 40,
    });
    expect(camera.heading).toBe(0);
    expectGround(held, W / 2 + 100, H / 2 + 40);
  });

  describe('by two fingers', () => {
    const finger = (type: string, id: number, x: number, y: number): void =>
      fire(canvas, type, {
        pointerType: 'touch',
        button: 0,
        pointerId: id,
        clientX: x,
        clientY: y,
      });
    /** Both fingers, 100 pixels from (800, 450) either side, twisted this
     * many degrees clockwise on the screen, one finger after the other. */
    const twist = (d: number): void => {
      const c = 100 * Math.cos(degrees(d));
      const s = 100 * Math.sin(degrees(d));
      finger('pointermove', 1, 800 - c, 450 - s);
      finger('pointermove', 2, 800 + c, 450 + s);
    };

    /** How far, in degrees, the line from the ground that was under the
     * first finger to the ground that was under the second is drawn turned
     * from the line between the fingers, twisted `d` degrees. */
    const lag = (
      first: {x: number; z: number},
      second: {x: number; z: number},
      d: number,
    ): number => {
      const a = toScreen(first.x, first.z);
      const b = toScreen(second.x, second.z);
      const drawn = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      return Math.abs(drawn - d);
    };

    it('turn the ground with them about their middle', () => {
      const middle = groundAt(800, 450);
      const first = groundAt(700, 450)!;
      const second = groundAt(900, 450)!;
      finger('pointerdown', 1, 700, 450);
      finger('pointerdown', 2, 900, 450);
      for (let d = 5; d <= 40; d += 5) twist(d);
      // Clockwise on the screen turns the view to the left.
      // Further on the ground than on the screen, which squashes it.
      expect(camera.heading).toBeGreaterThan(TURN - degrees(90));
      expect(camera.heading).toBeLessThan(TURN - degrees(40));
      expectGround(middle, 800, 450);
      // And the ground between them turns as far as they do. (Not quite
      // under each: the pinch keeps their spread on the screen, and turned
      // ground is drawn shorter.)
      expect(lag(first, second, 40)).toBeLessThan(0.01);
    });

    it('turn the ground with them as they pinch the camera down', () => {
      // Where a pinch also brings the camera down, and so changes how the
      // ground is drawn as well as how near.
      camera.setDistance(8);
      const first = groundAt(700, 450)!;
      const second = groundAt(900, 450)!;
      finger('pointerdown', 1, 700, 450);
      finger('pointerdown', 2, 900, 450);
      for (let i = 1; i <= 10; i++) {
        const d = i * 4;
        const spread = 100 + i * 12;
        const c = spread * Math.cos(degrees(d));
        const s = spread * Math.sin(degrees(d));
        finger('pointermove', 1, 800 - c, 450 - s);
        finger('pointermove', 2, 800 + c, 450 + s);
        // Past the twist's dead zone, the ground keeps up with them.
        if (d > 12) expect(lag(first, second, d), `at ${d}`).toBeLessThan(0.5);
      }
      expect(camera.distance).toBe(MIN_DISTANCE);
    });

    it('do not turn it for the wobble of a pinch', () => {
      finger('pointerdown', 1, 700, 450);
      finger('pointerdown', 2, 900, 450);
      twist(5);
      twist(-4);
      twist(6);
      expect(camera.heading).toBe(0);
    });

    it('turn it from where they came down, once they twist far enough', () => {
      const first = groundAt(700, 450)!;
      const second = groundAt(900, 450)!;
      finger('pointerdown', 1, 700, 450);
      finger('pointerdown', 2, 900, 450);
      twist(-5);
      expect(camera.heading).toBe(0);
      twist(-25);
      expect(camera.heading).toBeGreaterThan(degrees(15));
      expect(lag(first, second, -25)).toBeLessThan(0.01);
    });

    it('turn nothing while the shell holds the camera', () => {
      camera.hold(true);
      finger('pointerdown', 1, 700, 450);
      finger('pointerdown', 2, 900, 450);
      for (let d = 5; d <= 40; d += 5) twist(d);
      expect(camera.heading).toBe(0);
    });
  });

  it('picks the tile drawn under the pointer, whatever the heading', () => {
    // A hill in view, to be seen over and round.
    for (let y = 50; y < 60; y++) {
      for (let x = 50; x < 60; x++) map.height[y * map.size + x] = 3;
    }
    camera.focusOn(56, 56);
    const range = heightRange(map);
    const ray = new THREE.Raycaster();
    for (const heading of HEADINGS) {
      camera.setHeading(heading);
      // On the hill's top, which is in sight from every side.
      for (const [tx, ty] of [
        [52, 52],
        [57, 51],
        [51, 57],
        [56, 56],
      ] as const) {
        const high = heightAt(map, tx + 0.5, ty + 0.5);
        const drawn = toScreen(tx + 0.5, ty + 0.5, high);
        ray.setFromCamera(
          new THREE.Vector2((drawn.x / W) * 2 - 1, -(drawn.y / H) * 2 + 1),
          camera.three,
        );
        const hit = rayGround(map, ray.ray.origin, ray.ray.direction, range);
        const what = `${tx},${ty} at ${heading}`;
        expect(hit && [Math.floor(hit.x), Math.floor(hit.y)], what).toEqual([
          tx,
          ty,
        ]);
      }
    }
  });
});
