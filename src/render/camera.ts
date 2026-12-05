/**
 * The camera: top-down at an angle, square to the grid, over a point on the
 * ground. The wheel zooms toward the pointer; the arrow keys, a middle drag
 * and, in full screen, the screen's edges pan. A finger drags the ground
 * with it, and two pinch it nearer or further.
 */
import * as THREE from 'three';
import type {PlayArea} from '../sim/map.ts';
import {playMax, playMin} from '../sim/map.ts';
import {watchEdges} from './edgeScroll.ts';
import type {BackdropEye} from './viewApi.ts';

/** How far down the camera looks: 0 is level, 90 straight down. Erik chose
 * 45 of four (2026-12-02), from 55, to see the buildings' walls and fronts.
 * The art preview's is GAME_PITCH in tools/art/lib/stage.ts. */
export const PITCH = (45 * Math.PI) / 180;
export const FOV = 35;
export const MIN_DISTANCE = 5;
/**
 * The furthest the camera pulls back. People and goods are drawn at true
 * scale at every zoom, so this is where they are still easy to see. Seeing
 * the whole map is the minimap's job, not the camera's (Erik, 2026-11-30).
 * Pulled in from 55 on 2026-12-01:
 * "we shouldn't be able to zoom out so far".
 */
export const MAX_DISTANCE = 36;
/** Where a match opens: from 34 (Erik: "zoom in a little bit more"), and from
 * 20 on 2026-12-03 ("they look really small"). */
const START_DISTANCE = 13;
/** Tiles per second per unit of camera distance, for key and edge panning. */
const KEY_PAN = 0.9;
/** How far a backdrop's camera swings round what it looks at, to each side
 * and up and down, in radians. */
const LEAN_SIDE = (3 * Math.PI) / 180;
const LEAN_UP = (1.2 * Math.PI) / 180;
/** How far past the play square's edge the middle of the view may go. */
const PAN_SLACK = 4;

/** The camera distance at which the whole play square is in view with the
 * camera over its middle, for a view `aspect` times as wide as it is high.
 * The map editor's limit. */
export function wholeMapDistance(play: number, aspect: number): number {
  const half = Math.tan((FOV * Math.PI) / 360);
  // Half the square's side, with a little margin.
  const h = play * 0.52;
  // A point z toward the camera lies d - z·cos(pitch) deep, sits z·sin(pitch)
  // off the middle up the screen and its x across. The near corners are the
  // ones that bind, being the closest.
  const near = h * Math.cos(PITCH);
  const deep = near + (h * Math.sin(PITCH)) / half;
  const wide = near + h / (half * Math.max(0.2, aspect));
  return Math.max(MAX_DISTANCE, deep, wide);
}

/** Arrow keys only: the letters are the orders' hotkeys. */
const PAN_KEYS: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export class Camera {
  readonly three = new THREE.PerspectiveCamera(FOV, 1, 0.5, 900);
  /** The point on the ground in the middle of the view. */
  readonly target = new THREE.Vector3();
  distance = START_DISTANCE;
  #held = new Set<string>();
  /** What has hold of the ground, by pointer: the middle button and every
   * finger on the map, each where it was last seen. */
  #grips = new Map<number, {x: number; y: number}>();
  /** The shell has a drag of its own: the grips move nothing. */
  #still = false;
  #canvas: HTMLCanvasElement;
  #area: PlayArea;
  #wholeMap: boolean;
  #off = new AbortController();
  #edge: ReturnType<typeof watchEdges> = () => null;
  #eye: BackdropEye | undefined;
  #lean = {x: 0, y: 0};

  /** With an `eye` it stands there, and hears no keys or pointer. */
  constructor(
    canvas: HTMLCanvasElement,
    area: PlayArea,
    wholeMap: boolean,
    eye?: BackdropEye,
  ) {
    this.#canvas = canvas;
    this.#area = area;
    this.#wholeMap = wholeMap;
    this.target.set(area.size / 2, 0, area.size / 2);
    this.#eye = eye;
    if (eye) {
      this.distance = eye.distance;
      this.resize();
      return;
    }
    const signal = this.#off.signal;
    canvas.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        // Firefox reports lines, not pixels.
        const pixels = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
        this.zoom(Math.exp(pixels * 0.0012), e.clientX, e.clientY);
      },
      {passive: false, signal},
    );
    canvas.addEventListener(
      'pointerdown',
      e => {
        const finger = e.pointerType === 'touch';
        if (e.button !== 1 && !finger) return;
        // A finger is the canvas's already, and its tap is the shell's.
        if (!finger) {
          e.preventDefault();
          canvas.setPointerCapture(e.pointerId);
        }
        this.#grips.set(e.pointerId, {x: e.clientX, y: e.clientY});
      },
      {signal},
    );
    canvas.addEventListener(
      'pointermove',
      e => {
        const grip = this.#grips.get(e.pointerId);
        if (!grip) return;
        const was = this.#grasp();
        grip.x = e.clientX;
        grip.y = e.clientY;
        // Followed all the same, so that nothing lurches when it is let go.
        if (this.#still) return;
        const is = this.#grasp();
        if (was.spread > 0 && is.spread > 0) {
          this.zoom(was.spread / is.spread, was.x, was.y);
        }
        const from = this.#onPlane(was.x, was.y);
        const to = this.#onPlane(is.x, is.y);
        if (from && to) this.#pan(from.x - to.x, from.z - to.z);
      },
      {signal},
    );
    const letGo = (e: PointerEvent): void =>
      void this.#grips.delete(e.pointerId);
    canvas.addEventListener('pointerup', letGo, {signal});
    canvas.addEventListener('pointercancel', letGo, {signal});
    canvas.addEventListener('lostpointercapture', letGo, {signal});
    window.addEventListener(
      'keydown',
      e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target instanceof HTMLInputElement) return;
        if (!PAN_KEYS[e.code]) return;
        e.preventDefault();
        this.#held.add(e.code);
      },
      {signal},
    );
    window.addEventListener('keyup', e => this.#held.delete(e.code), {signal});
    // Nothing is heard from a page that is not looked at: the keyup and the
    // pointerup both go elsewhere.
    const away = (): void => {
      this.#held.clear();
      this.#grips.clear();
    };
    window.addEventListener('blur', away, {signal});
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) away();
      },
      {signal},
    );
    this.#edge = watchEdges(signal, () => this.gripped);
    this.apply();
  }

  /** Whether a finger or the middle button is down on the map. */
  get gripped(): boolean {
    return this.#grips.size > 0;
  }

  /** The shell takes the drag under way for itself, or gives it back: held,
   * no drag or pinch moves the camera. The wheel and the keys still do, and
   * so does a mouse at the screen's edge: a band is dragged on past the view
   * that way (edgeScroll.ts). */
  hold(still: boolean): void {
    this.#still = still;
  }

  /** Move by the held keys and the screen's edges. */
  step(dtSeconds: number): void {
    let x = 0;
    let z = 0;
    for (const code of this.#held) {
      const [dx, dz] = PAN_KEYS[code]!;
      x += dx;
      z += dz;
    }
    // In the same units as a held key.
    const push = this.#edge(dtSeconds);
    if (push) {
      x += push.x;
      z += push.z;
    }
    if (x !== 0 || z !== 0) {
      const speed = this.distance * KEY_PAN * dtSeconds;
      this.#pan(x * speed, z * speed);
    }
  }

  /** Multiply the distance, keeping the ground under the given client point
   * where it is (the middle of the view if none is given). */
  zoom(factor: number, clientX?: number, clientY?: number): void {
    const before =
      clientX === undefined ? null : this.#onPlane(clientX, clientY!);
    this.setDistance(this.distance * factor);
    if (!before) return;
    const after = this.#onPlane(clientX!, clientY!);
    if (after) this.#pan(before.x - after.x, before.z - after.z);
  }

  setDistance(distance: number): void {
    const furthest = this.#wholeMap
      ? wholeMapDistance(this.#area.play, this.three.aspect)
      : MAX_DISTANCE;
    this.distance = THREE.MathUtils.clamp(distance, MIN_DISTANCE, furthest);
    this.apply();
  }

  /** Swing a backdrop's camera a little: -1 to 1, left to right and down to
   * up. */
  lean(x: number, y: number): void {
    this.#lean = {x, y};
    this.apply();
  }

  focusOn(x: number, y: number): void {
    this.target.set(x, 0, y);
    this.apply();
  }

  resize(): void {
    this.three.aspect =
      this.#canvas.clientWidth / Math.max(1, this.#canvas.clientHeight);
    this.three.updateProjectionMatrix();
    const eye = this.#eye;
    if (eye) {
      const half =
        eye.distance * Math.tan((FOV * Math.PI) / 360) * this.three.aspect;
      const wide = THREE.MathUtils.smoothstep(this.three.aspect, 0.8, 1.4);
      this.target.set(eye.x - eye.aside * wide * half, 0, eye.y);
    }
    this.apply();
  }

  dispose(): void {
    this.#off.abort();
  }

  /** The middle of the grips, and how far from it they are on average: zero
   * for one alone. */
  #grasp(): {x: number; y: number; spread: number} {
    const grips = [...this.#grips.values()];
    const mean = (of: (grip: {x: number; y: number}) => number): number =>
      grips.reduce((sum, grip) => sum + of(grip), 0) / grips.length;
    const x = mean(grip => grip.x);
    const y = mean(grip => grip.y);
    return {x, y, spread: mean(grip => Math.hypot(grip.x - x, grip.y - y))};
  }

  #onPlane(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.#canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      this.three,
    );
    return ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      new THREE.Vector3(),
    );
  }

  #pan(dx: number, dz: number): void {
    this.target.x += dx;
    this.target.z += dz;
    this.apply();
  }

  apply(): void {
    const lo = playMin(this.#area) - PAN_SLACK;
    const hi = playMax(this.#area) + PAN_SLACK;
    this.target.x = THREE.MathUtils.clamp(this.target.x, lo, hi);
    this.target.z = THREE.MathUtils.clamp(this.target.z, lo, hi);
    const pitch = (this.#eye?.pitch ?? PITCH) + this.#lean.y * LEAN_UP;
    const side = this.#lean.x * LEAN_SIDE;
    const back = Math.cos(pitch) * this.distance;
    this.three.position.set(
      this.target.x + Math.sin(side) * back,
      Math.sin(pitch) * this.distance,
      this.target.z + Math.cos(side) * back,
    );
    this.three.lookAt(this.target);
    this.three.updateMatrixWorld();
  }
}
