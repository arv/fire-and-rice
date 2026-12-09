/**
 * The camera: top-down at an angle over a point on the ground, as high over a
 * hill as over the plain, looking thirty degrees east of north
 * (START_HEADING) until it is turned. The wheel zooms toward the pointer, and
 * over the last of the way in it brings the camera down to look along the
 * ground; the arrow keys, a middle drag and, in full screen, the screen's
 * edges pan, up the screen always being away from the camera. A finger drags
 * the ground with it, and two pinch it nearer or further and twist it round.
 *
 * It turns about the ground it looks at: the wheel with Alt (Option) held, a
 * twist of two fingers, and steps of TURN_STEP (`turn`, which the order keys'
 * owner calls: input/controls.ts). The heading is the view's alone: nothing
 * in the world or its saves knows it.
 */
import * as THREE from 'three';
import {capturePointer} from '../input/mouseCapture.ts';
import {MAX_HEIGHT, WATER_BED_MIN} from '../sim/defs/terrain.ts';
import type {PlayArea} from '../sim/map.ts';
import {playMax, playMin} from '../sim/map.ts';
import {watchEdges} from './edgeScroll.ts';
import {heightAt, rayGround, WATER_SURFACE, type HeightMap} from './heights.ts';
import {START_HEADING, type BackdropEye} from './viewApi.ts';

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
/** How far a key turns the camera, in radians: fifteen degrees, a nudge
 * (Erik, 2026-12-07). The start (START_HEADING) is a whole number of them. */
export const TURN_STEP = Math.PI / 12;
/** How fast a step's turn is made: the share of it left after a second is
 * e to the minus this. */
const TURN_EASE = 12;
/** Radians a pixel of the wheel turns the camera with Alt (Option) held: a
 * sixty-fourth of a turn, a little under six degrees, for a mouse's notch of
 * about a hundred. */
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

export class Camera {
  readonly three = new THREE.PerspectiveCamera(FOV, 1, 0.5, 900);
  /** The point on the ground in the middle of the view. */
  readonly target = new THREE.Vector3();
  distance = START_DISTANCE;
  #held = new Set<string>();
  /** What has hold of the ground, by pointer: the middle button and every
   * finger on the map. */
  #grips = new Map<number, Point>();
  /** Which way it looks, in radians clockwise from north as seen from above:
   * not kept to one turn, so that easing to a step never goes the long way.
   * Read it through `heading`. */
  #heading = START_HEADING;
  /** The heading a key's step is easing toward, or null. */
  #goal: number | null = null;
  /** The ground `faceStart` is easing the middle of the view toward, with
   * the turn, or null. Any other move of the view lets it go. */
  #glide: {x: number; z: number} | null = null;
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
      // A backdrop is framed square to the grid.
      this.#heading = 0;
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
          capturePointer(canvas, e);
        }
        this.#grips.set(e.pointerId, {x: e.clientX, y: e.clientY});
        this.#twist = {screen: 0, ground: 0, on: false};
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
        // Which way the ground between the fingers ran, as the view stood
        // before the pinch moved it.
        const from = was.pair ? this.#bearing(was.pair) : null;
        if (was.spread > 0 && is.spread > 0) {
          this.zoom(was.spread / is.spread, was.x, was.y);
        }
        const held = this.#groundAt(was.x, was.y);
        const twist = this.#twisted(was.pair, is.pair, from);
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
    this.#face(heading);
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

  /** Swing back round to look as it did at the start (START_HEADING), the
   * short way; given a point on the ground, ease the middle of the view to
   * it over the same moment. */
  faceStart(at?: {x: number; y: number}): void {
    const turn = 2 * Math.PI;
    const laps = Math.round((this.#heading - START_HEADING) / turn);
    this.#goal = START_HEADING + laps * turn;
    if (!at) return;
    // Where `apply` would keep it, so that the glide can arrive.
    const lo = playMin(this.#area) - PAN_SLACK;
    const hi = playMax(this.#area) + PAN_SLACK;
    this.#glide = {
      x: THREE.MathUtils.clamp(at.x, lo, hi),
      z: THREE.MathUtils.clamp(at.y, lo, hi),
    };
  }

  /** How far down it looks, in radians: PITCH as far off as LOWER_FROM,
   * LOW_PITCH as near as it comes, and as much less with each notch between.
   * An `eye` looks as far down as it says. */
  get pitch(): number {
    if (this.#eye) return this.#eye.pitch;
    const down =
      Math.log(LOWER_FROM / this.distance) /
      Math.log(LOWER_FROM / MIN_DISTANCE);
    return PITCH - (PITCH - LOW_PITCH) * THREE.MathUtils.clamp(down, 0, 1);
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
    const glide = this.#glide;
    if (glide) {
      const share = 1 - Math.exp(-TURN_EASE * dtSeconds);
      const dx = glide.x - this.target.x;
      const dz = glide.z - this.target.z;
      const done = Math.hypot(dx, dz) < 1e-3;
      this.target.x = done ? glide.x : this.target.x + dx * share;
      this.target.z = done ? glide.z : this.target.z + dz * share;
      if (done) this.#glide = null;
      // The turn below stands it there; without one, this does.
      if (this.#goal === null) this.apply();
    }
    if (this.#goal !== null) {
      const left = this.#goal - this.#heading;
      const next =
        Math.abs(left) < 1e-4
          ? this.#goal
          : this.#heading + left * (1 - Math.exp(-TURN_EASE * dtSeconds));
      if (next === this.#goal) this.#goal = null;
      this.#face(next);
    }
    let x = 0;
    let z = 0;
    for (const code of this.#held) {
      const [dx, dz] = PAN_KEYS[code]!;
      x += dx;
      z += dz;
    }
    // In the same units as a held key.
    const push = this.#edge();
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
    const pitch = this.pitch;
    this.setDistance(this.distance * factor);
    if (!held) return;
    // Looking down as it did, the camera keeps the held ground under the
    // pointer. Where it also comes down, it then turns about the middle of
    // the view and the pointer's ground goes by: far-off ground kept under a
    // pointer near the top of the view would throw the camera ten tiles back
    // at a notch.
    this.apply(pitch);
    this.#bring(held, clientX!, clientY!, pitch);
    this.apply();
  }

  setDistance(distance: number): void {
    this.distance = THREE.MathUtils.clamp(
      distance,
      MIN_DISTANCE,
      this.#furthest(),
    );
    this.apply();
  }

  /** Swing a backdrop's camera a little: -1 to 1, left to right and down to
   * up. */
  lean(x: number, y: number): void {
    this.#lean = {x, y};
    this.apply();
  }

  focusOn(x: number, y: number): void {
    this.#glide = null;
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
    const mean = (of: (grip: Point) => number): number =>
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
   * after. The ground turns with them: clockwise is to the left. `from` is
   * the bearing of the ground under `was`, taken before a pinch moved the
   * camera: it changes how the ground is drawn as well as how near. */
  #twisted(
    was: readonly [Point, Point] | null,
    is: readonly [Point, Point] | null,
    from: number | null,
  ): number {
    if (!was || !is) return 0;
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

  /** Turn at once, by radians: a twist, which takes over from a step under
   * way. */
  #turnBy(radians: number): void {
    this.#goal = null;
    this.#face(this.#heading + radians);
  }

  /** Every turn comes here. The furthest out it may be depends on the
   * heading, for the editor's whole map: all the way out stays all the way
   * out, and no further. */
  #face(heading: number): void {
    const out = this.distance >= this.#furthest() - 1e-9;
    this.#heading = heading;
    const furthest = this.#furthest();
    this.distance = out ? furthest : Math.min(this.distance, furthest);
    this.apply();
  }

  /** The furthest out it may be, looking the way it does. */
  #furthest(): number {
    return this.#wholeMap
      ? wholeMapDistance(this.#area.play, this.three.aspect, this.#heading)
      : MAX_DISTANCE;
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

  /** Pan until `held`, a point of the ground, is under a client point, for
   * a camera that looks `pitch` down. The camera rises and falls with the
   * ground it is panned over, which leaves it short on a slope: it goes
   * again by what is left, for as long as less is left each time. On a slope
   * steeper than the pointer's line of sight more is, and it is left there;
   * on one nearly as steep little less is, and it stops short. */
  #bring(
    held: THREE.Vector3,
    clientX: number,
    clientY: number,
    pitch = this.pitch,
  ): void {
    this.#glide = null;
    let left = Infinity;
    for (let pans = 0; pans < 32; pans++) {
      const now = this.#onLevel(clientX, clientY, held.y);
      if (!now) return;
      const off = Math.hypot(held.x - now.x, held.z - now.z);
      if (off < 1e-6 || off >= left) return;
      left = off;
      this.target.x += held.x - now.x;
      this.target.z += held.z - now.z;
      this.apply(pitch);
    }
  }

  #pan(dx: number, dz: number): void {
    this.#glide = null;
    this.target.x += dx;
    this.target.z += dz;
    this.apply();
  }

  /** Stand where the target, the distance and the ground say; looking
   * `pitch` down, for a zoom on its way. */
  apply(pitch = this.pitch): void {
    const lo = playMin(this.#area) - PAN_SLACK;
    const hi = playMax(this.#area) + PAN_SLACK;
    this.target.x = THREE.MathUtils.clamp(this.target.x, lo, hi);
    this.target.z = THREE.MathUtils.clamp(this.target.z, lo, hi);
    // An `eye` stands where it says, whatever the ground: its angle is the
    // picture's.
    const follows = !this.#eye;
    // The camera stands on the ground it looks at, at every distance (Erik,
    // 2026-12-07): a hill's top is as far off as a valley's floor, and the
    // water's top as its bed.
    this.target.y = follows
      ? Math.max(0, heightAt(this.#area, this.target.x, this.target.z))
      : 0;
    const down = pitch + this.#lean.y * LEAN_UP;
    // Behind what it looks at, as seen from the heading: south of it when it
    // looks north. A backdrop leans to the side, the other way.
    const behind = this.#heading - this.#lean.x * LEAN_SIDE;
    const back = Math.cos(down) * this.distance;
    const eye = this.three.position.set(
      this.target.x - Math.sin(behind) * back,
      this.target.y + Math.sin(down) * this.distance,
      this.target.z + Math.cos(behind) * back,
    );
    // And it goes over a hill that stands under it, not through it.
    if (follows) {
      eye.y = Math.max(eye.y, heightAt(this.#area, eye.x, eye.z) + CLEARANCE);
    }
    this.three.lookAt(this.target);
    this.three.updateMatrixWorld();
  }
}
