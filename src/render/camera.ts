/**
 * The camera: top-down at an angle over a point on the ground, looking north
 * until it is turned. The wheel zooms toward the pointer, and over the last
 * of the way in it brings the camera down to look along the ground; the
 * arrow keys, a middle drag and, in full screen, the screen's edges pan, up
 * the screen always being away from the camera. A finger drags the ground
 * with it, and two pinch it nearer or further and twist it round.
 *
 * It turns about the ground it looks at: the wheel with Alt (Option) held,
 * an Alt middle drag, a
 * twist of two fingers, and steps of an eighth (`turn`, which the order keys'
 * owner calls: input/controls.ts). The heading is the view's alone: nothing
 * in the world or its saves knows it.
 */
import * as THREE from 'three';
import {MAX_HEIGHT, WATER_BED_MIN} from '../sim/defs/terrain.ts';
import type {PlayArea} from '../sim/map.ts';
import {playMax, playMin} from '../sim/map.ts';
import {watchEdges} from './edgeScroll.ts';
import {heightAt, rayGround, WATER_SURFACE, type HeightMap} from './heights.ts';
import type {BackdropEye} from './viewApi.ts';

/** How far down the camera looks: 0 is level, 90 straight down. Erik chose
 * 45 of four (2026-12-02), from 55, to see the buildings' walls and fronts.
 * The art preview's is GAME_PITCH in tools/art/lib/stage.ts. */
export const PITCH = (45 * Math.PI) / 180;
export const FOV = 35;
export const MIN_DISTANCE = 5;
/** How far down it looks from as near as it comes, as Warcraft III's does at
 * the end of its zoom (Erik, 2026-12-07). Half the view's height more than
 * level, and a little: the horizon stays out of sight. */
export const LOW_PITCH = (20 * Math.PI) / 180;
/** The distance it begins to come down from, a little with each notch of the
 * wheel: "gradually over the last couple of zoom levels" (Erik, 2026-12-07),
 * which is three notches. */
export const LOWER_FROM = 7;
/** The least the camera keeps above the ground under it, in tiles: what it
 * does not draw before it (its near plane), and a slope's rise. */
const CLEARANCE = 1;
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
/** How far a key turns the camera, in radians: an eighth of a turn. */
export const TURN_STEP = Math.PI / 4;
/** How fast a step's turn is made: the share of it left after a second is
 * e to the minus this. */
const TURN_EASE = 12;
/** Radians a pixel of an Alt middle drag turns the camera: a turn for about
 * a thousand pixels. */
export const DRAG_TURN = 0.006;
/** Radians a pixel of the wheel turns the camera with Alt (Option) held: an
 * eighth of an eighth of a turn, a little under six degrees, for a mouse's
 * notch of about a hundred. */
export const WHEEL_TURN = Math.PI / 32 / 100;
/** How far two fingers twist on the screen before the ground turns with
 * them, in radians: less is the wobble of a pinch. */
export const TWIST_FROM = (10 * Math.PI) / 180;
/** As low and as high as the land lies (sim/defs/terrain.ts). */
const LAND = {low: WATER_BED_MIN, high: MAX_HEIGHT};
/** How far past the play square's edge the middle of the view may go. */
const PAN_SLACK = 4;

/** The camera distance at which the whole play square is in view with the
 * camera over its middle, for a view `aspect` times as wide as it is high.
 * The map editor's limit. */
export function wholeMapDistance(
  play: number,
  aspect: number,
  heading = 0,
): number {
  const half = Math.tan((FOV * Math.PI) / 360);
  // Half the side of the square that holds the play square as turned, with
  // a little margin.
  const h =
    play * 0.52 * (Math.abs(Math.cos(heading)) + Math.abs(Math.sin(heading)));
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

/** A move on the screen, `x` to the right and `z` down it, as a move over the
 * ground seen from `heading`: down the screen is toward the camera. */
export function screenToGround(
  x: number,
  z: number,
  heading: number,
): {x: number; z: number} {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  return {x: x * cos - z * sin, z: x * sin + z * cos};
}

/** An angle brought into -pi..pi. */
function wrap(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

interface Point {
  x: number;
  y: number;
}

/** Something that has hold of the ground: where it was last seen, and for an
 * Alt middle drag, that it turns the camera rather than pans it. */
interface Grip extends Point {
  turns: boolean;
}

export class Camera {
  readonly three = new THREE.PerspectiveCamera(FOV, 1, 0.5, 900);
  /** The point on the ground in the middle of the view. */
  readonly target = new THREE.Vector3();
  distance = START_DISTANCE;
  #held = new Set<string>();
  /** What has hold of the ground, by pointer: the middle button and every
   * finger on the map. */
  #grips = new Map<number, Grip>();
  /** Which way it looks, in radians clockwise from north as seen from above:
   * not kept to one turn, so that easing to a step never goes the long way.
   * Read it through `heading`. */
  #heading = 0;
  /** The heading a key's step is easing toward, or null. */
  #goal: number | null = null;
  /** How far two fingers have twisted since they came down, on the screen
   * and on the ground, and whether that was far enough to turn the ground. */
  #twist = {screen: 0, ground: 0, on: false};
  /** The shell has a drag of its own: the grips move nothing. */
  #still = false;
  #canvas: HTMLCanvasElement;
  #area: PlayArea & HeightMap;
  #wholeMap: boolean;
  #off = new AbortController();
  #edge: ReturnType<typeof watchEdges> = () => null;
  #eye: BackdropEye | undefined;
  #lean = {x: 0, y: 0};

  /** With an `eye` it stands there, and hears no keys or pointer. */
  constructor(
    canvas: HTMLCanvasElement,
    area: PlayArea & HeightMap,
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
        const lines = e.deltaMode === 1 ? 40 : 1;
        if (e.altKey) {
          // Down (toward the player) turns right, as E does. A mouse that
          // sends a held modifier's turn sideways is heard all the same.
          const along = e.deltaY !== 0 ? e.deltaY : e.deltaX;
          this.#ease(along * lines * WHEEL_TURN);
          return;
        }
        this.zoom(Math.exp(e.deltaY * lines * 0.0012), e.clientX, e.clientY);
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
        this.#grips.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          turns: !finger && e.altKey,
        });
        this.#twist = {screen: 0, ground: 0, on: false};
      },
      {signal},
    );
    canvas.addEventListener(
      'pointermove',
      e => {
        const grip = this.#grips.get(e.pointerId);
        if (!grip) return;
        if (grip.turns) {
          const dx = e.clientX - grip.x;
          grip.x = e.clientX;
          grip.y = e.clientY;
          // A turntable: the near ground goes the way the pointer does, so
          // a drag to the right turns the view to the right, as E does.
          if (!this.#still) this.#turnBy(dx * DRAG_TURN);
          return;
        }
        const was = this.#grasp();
        grip.x = e.clientX;
        grip.y = e.clientY;
        // Followed all the same, so that nothing lurches when it is let go.
        if (this.#still) return;
        const is = this.#grasp();
        if (was.spread > 0 && is.spread > 0) {
          this.zoom(was.spread / is.spread, was.x, was.y);
        }
        const held = this.#groundAt(was.x, was.y);
        const twist = this.#twisted(was.pair, is.pair);
        // Turned about what it looks at, then carried until the ground
        // between the fingers is under them again: turned about that.
        if (twist !== 0) this.#turnBy(twist);
        if (held) this.#bring(held, is.x, is.y);
      },
      {signal},
    );
    const letGo = (e: PointerEvent): void => {
      if (this.#grips.delete(e.pointerId))
        this.#twist = {screen: 0, ground: 0, on: false};
    };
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

  /** Which way it looks, in radians from 0 to a whole turn, clockwise from
   * north as seen from above: 0 looks north, a quarter turn east. */
  get heading(): number {
    const turn = 2 * Math.PI;
    return ((this.#heading % turn) + turn) % turn;
  }

  /** Look this way at once: radians clockwise from north. */
  setHeading(heading: number): void {
    this.#goal = null;
    this.#heading = heading;
    this.apply();
  }

  /** Turn by whole steps (TURN_STEP), to the right for more than nothing:
   * the view swings round what it looks at over a moment. From between two
   * steps, the first is to the next one along. */
  turn(steps: number): void {
    if (steps === 0) return;
    const from = (this.#goal ?? this.#heading) / TURN_STEP;
    // A hair's breadth either side of a step counts as on it.
    const at = steps > 0 ? Math.floor(from + 1e-6) : Math.ceil(from - 1e-6);
    this.#goal = (at + steps) * TURN_STEP;
  }

  /** Swing back round to look north, the short way. */
  faceNorth(): void {
    const turn = 2 * Math.PI;
    this.#goal = Math.round(this.#heading / turn) * turn;
  }

  /** How far down it looks, in radians: PITCH, less as it comes down. */
  get pitch(): number {
    return this.#eye?.pitch ?? PITCH - (PITCH - LOW_PITCH) * this.#lowered;
  }

  /** How far it has come down: 0 as far off as LOWER_FROM, 1 as near as it
   * comes, and as much with each notch between. An `eye` is where it says. */
  get #lowered(): number {
    if (this.#eye) return 0;
    const down =
      Math.log(LOWER_FROM / this.distance) /
      Math.log(LOWER_FROM / MIN_DISTANCE);
    return THREE.MathUtils.clamp(down, 0, 1);
  }

  /** Where the ground in view begins and ends, in tiles beyond the target
   * (short of it is less than nothing), for a view that shows nothing
   * further than `far` from the camera. */
  groundInView(far: number): {from: number; to: number} {
    const half = (FOV * Math.PI) / 360;
    // From where the camera is, which over a hill is higher than it asked.
    const eye = this.three.position;
    const high = eye.y - this.target.y;
    const back = Math.hypot(eye.x - this.target.x, eye.z - this.target.z);
    const pitch = Math.atan2(high, back);
    const out = Math.sqrt(Math.max(0, far * far - high * high));
    // The view's top edge looks at the sky from a camera this low.
    const top = pitch - half;
    return {
      from: high / Math.tan(pitch + half) - back,
      to: (top > 0 ? Math.min(out, high / Math.tan(top)) : out) - back,
    };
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

  /** Move by the held keys and the screen's edges, and turn on toward a
   * step. */
  step(dtSeconds: number): void {
    if (this.#goal !== null) {
      const left = this.#goal - this.#heading;
      const next =
        Math.abs(left) < 1e-4
          ? this.#goal
          : this.#heading + left * (1 - Math.exp(-TURN_EASE * dtSeconds));
      if (next === this.#goal) this.#goal = null;
      this.#heading = next;
      this.apply();
    }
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
      const ground = screenToGround(x * speed, z * speed, this.#heading);
      this.#pan(ground.x, ground.z);
    }
  }

  /** Multiply the distance, toward the ground under the given client point
   * (the middle of the view if none is given). */
  zoom(factor: number, clientX?: number, clientY?: number): void {
    const held =
      clientX === undefined ? null : this.#groundAt(clientX, clientY!);
    const eye = this.three.position.clone();
    const looked = this.target.clone();
    const before = this.distance;
    this.setDistance(before * factor);
    if (!held) return;
    // Looking down as it did, the camera closes on the held ground by as
    // much as it comes nearer, which keeps that ground under the pointer.
    // Where it also comes down, it turns about the middle of the view and
    // the pointer's ground goes by: far-off ground kept under a pointer near
    // the top of the view would throw the camera ten tiles back at a notch.
    const nearer = this.distance / before;
    const share = 1 - ((eye.y - looked.y) * (1 - nearer)) / (eye.y - held.y);
    this.target.x =
      held.x + (eye.x - held.x) * share - (eye.x - looked.x) * nearer;
    this.target.z =
      held.z + (eye.z - held.z) * share - (eye.z - looked.z) * nearer;
    this.apply();
  }

  setDistance(distance: number): void {
    const furthest = this.#wholeMap
      ? wholeMapDistance(this.#area.play, this.three.aspect, this.#heading)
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

  /** The middle of the grips, how far from it they are on average (zero for
   * one alone), and the first two where they are now (null for one alone). */
  #grasp(): {
    x: number;
    y: number;
    spread: number;
    pair: readonly [Point, Point] | null;
  } {
    const grips = [...this.#grips.values()];
    const mean = (of: (grip: Grip) => number): number =>
      grips.reduce((sum, grip) => sum + of(grip), 0) / grips.length;
    const x = mean(grip => grip.x);
    const y = mean(grip => grip.y);
    const [a, b] = grips;
    return {
      x,
      y,
      spread: mean(grip => Math.hypot(grip.x - x, grip.y - y)),
      pair:
        a && b
          ? [
              {x: a.x, y: a.y},
              {x: b.x, y: b.y},
            ]
          : null,
    };
  }

  /** Which way the ground under the second of two client points lies from
   * the ground under the first, clockwise from east as seen from above; null
   * if either is off the ground. On the ground, not the screen: a slanted
   * view squashes a twist on the screen, and the ground has to keep up with
   * the fingers. */
  #bearing(pair: readonly [Point, Point]): number | null {
    const a = this.#groundAt(pair[0].x, pair[0].y);
    const b = this.#groundAt(pair[1].x, pair[1].y);
    return a && b ? Math.atan2(b.z - a.z, b.x - a.x) : null;
  }

  /** How far to turn for fingers that went from `was` to `is`: nothing
   * until they have twisted TWIST_FROM on the screen since they came down,
   * then all they have twisted on the ground at once, and as much as they go
   * after. The ground turns with them: clockwise is to the left. */
  #twisted(
    was: readonly [Point, Point] | null,
    is: readonly [Point, Point] | null,
  ): number {
    if (!was || !is) return 0;
    const from = this.#bearing(was);
    const to = this.#bearing(is);
    const ground = from === null || to === null ? 0 : wrap(to - from);
    const twist = this.#twist;
    if (twist.on) return -ground;
    const screen = (pair: readonly [Point, Point]): number =>
      Math.atan2(pair[1].y - pair[0].y, pair[1].x - pair[0].x);
    twist.screen += wrap(screen(is) - screen(was));
    twist.ground += ground;
    if (Math.abs(twist.screen) < TWIST_FROM) return 0;
    twist.on = true;
    return -twist.ground;
  }

  /** Turn by radians over a moment, on from where a turn under way is going:
   * the wheel's, whose notches come faster than the turn is made. */
  #ease(radians: number): void {
    this.#goal = (this.#goal ?? this.#heading) + radians;
  }

  /** Turn at once, by radians: a drag or a twist, which takes over from a
   * key's step. */
  #turnBy(radians: number): void {
    this.#goal = null;
    this.#heading += radians;
    this.apply();
  }

  #ray(clientX: number, clientY: number): THREE.Ray {
    const rect = this.#canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      this.three,
    );
    return ray.ray;
  }

  /** Where a client point's ray comes to the height `high`. */
  #onLevel(
    clientX: number,
    clientY: number,
    high: number,
  ): THREE.Vector3 | null {
    return this.#ray(clientX, clientY).intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -high),
      new THREE.Vector3(),
    );
  }

  /** The ground under a client point: where its ray comes to the height of
   * the land or the water it meets; past the map's edge, to the height of
   * what the camera looks at. */
  #groundAt(clientX: number, clientY: number): THREE.Vector3 | null {
    const {origin, direction} = this.#ray(clientX, clientY);
    const hit = rayGround(this.#area, origin, direction, LAND);
    const high = hit
      ? Math.max(WATER_SURFACE, heightAt(this.#area, hit.x, hit.y))
      : this.target.y;
    return this.#onLevel(clientX, clientY, high);
  }

  /** Pan until `held`, a point of the ground, is under a client point. */
  #bring(held: THREE.Vector3, clientX: number, clientY: number): void {
    const now = this.#onLevel(clientX, clientY, held.y);
    if (now) this.#pan(held.x - now.x, held.z - now.z);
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
    // From above, every height is seen from the sea's. As the camera comes
    // down it comes to stand on the ground it looks at: a hill's top is as
    // far off as a valley's floor.
    this.target.y =
      this.#lowered *
      Math.max(0, heightAt(this.#area, this.target.x, this.target.z));
    const pitch = this.pitch + this.#lean.y * LEAN_UP;
    // Behind what it looks at, as seen from the heading: south of it when it
    // looks north. A backdrop leans to the side, the other way.
    const behind = this.#heading - this.#lean.x * LEAN_SIDE;
    const back = Math.cos(pitch) * this.distance;
    const eye = this.three.position.set(
      this.target.x - Math.sin(behind) * back,
      this.target.y + Math.sin(pitch) * this.distance,
      this.target.z + Math.cos(behind) * back,
    );
    // And it goes over a hill that stands under it, not through it. An `eye`
    // stands where it says, and looks down as far as it says.
    if (!this.#eye) {
      eye.y = Math.max(eye.y, heightAt(this.#area, eye.x, eye.z) + CLEARANCE);
    }
    this.three.lookAt(this.target);
    this.three.updateMatrixWorld();
  }
}
