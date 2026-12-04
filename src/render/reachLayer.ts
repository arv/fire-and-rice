/**
 * A building's reach laid on the ground: its outline with a faint wash
 * inside, and a bright plate under each building it helps. Each is a patch
 * of the ground's own grid, a little above it, whose shader draws a rounded
 * rectangle. A patch carries its rectangle in its vertices, so any number in
 * one style go out as one mesh and one draw call.
 */
import * as THREE from 'three';
import type {MapView} from '../sim/map.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {REACH, REACH_HELPED} from './palette.ts';
import {LOOK_CLOCK} from './selectionLook.ts';
import type {ReachArea} from './viewApi.ts';

/** How far above the ground the paint lies: enough not to fight with it. */
const LIFT = 0.06;
/** How far past the footprint of a helped building its plate runs. */
const HELPED_PAD = 0.22;
const HELPED_CORNER = 0.4;

/** Each vertex carries its patch's shape: the same at every corner of one
 * patch, so the varyings hold it exactly. */
const VERTEX = /* glsl */ `
attribute vec4 aBox;
attribute vec3 aTurn;
attribute vec4 aArrow;
attribute float aArrowOn;
varying vec2 vAt;
varying vec2 vMiddle;
varying vec2 vHalf;
varying vec2 vTurn;
varying float vCorner;
varying vec2 vArrowAt;
varying vec2 vArrowDir;
varying float vArrowOn;
void main() {
  vAt = position.xz;
  vMiddle = aBox.xy;
  vHalf = aBox.zw;
  vTurn = aTurn.xy;
  vCorner = aTurn.z;
  vArrowAt = aArrow.xy;
  vArrowDir = aArrow.zw;
  vArrowOn = aArrowOn;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The distance to a rounded rectangle's edge, negative inside, drawn in the
 * selection rings' language (selectionLook.ts): a band of light with a solid
 * core and soft shoulders, a halo outside it, a pool of light within, all of
 * it swelling in and out on the shared beat, and a slow brightness that
 * travels round the band. The band is never thinner than two pixels. */
const FRAGMENT = /* glsl */ `
varying vec2 vMiddle;
varying vec2 vHalf;
varying vec2 vTurn;
varying float vCorner;
uniform float uLine;
uniform float uWash;
uniform float uGlow;
uniform float uHalo;
uniform float uSwell;
uniform float uPulse;
uniform float uSpin;
uniform float uTravel;
uniform float uStrength;
uniform vec3 uColour;
varying vec2 vArrowAt;
varying vec2 vArrowDir;
varying float vArrowOn;
varying vec2 vAt;
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}
void main() {
  vec2 off = vAt - vMiddle;
  off = vec2(off.x * vTurn.x - off.y * vTurn.y, off.x * vTurn.y + off.y * vTurn.x);
  vec2 q = abs(off) - vHalf + vCorner;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vCorner;
  d -= uSwell * uPulse;
  float px = max(fwidth(d), 1e-4);
  float core = max(uLine, 2.0 * px) * 0.5;
  float c = d + core + px;
  float soft = max(0.05, 1.5 * px);
  float s = max(0.0, abs(c) - core) / soft;
  float band = exp(-s * s);
  float h = c / 0.32;
  float halo = uHalo * exp(-h * h);
  float inside = 1.0 - smoothstep(-px, 0.0, d);
  float pool = inside * (uWash + 0.2 * smoothstep(-uGlow, 0.0, d));
  float around = atan(vAt.y - vMiddle.y, vAt.x - vMiddle.x);
  float travel = 1.0 - uTravel + uTravel * (0.5 + 0.5 * sin(around * 2.0 - uSpin));
  float alpha = min(1.0, band * travel + halo + pool);
  // A chevron in the same band, pointing the way a door faces.
  float arrow = 0.0;
  if (vArrowOn > 0.5) {
    vec2 p = vAt - vArrowAt;
    p = vec2(dot(p, vArrowDir), dot(p, vec2(-vArrowDir.y, vArrowDir.x)));
    float a = min(
      segment(p, vec2(-0.16, -0.26), vec2(0.12, 0.0)),
      segment(p, vec2(-0.16, 0.26), vec2(0.12, 0.0))
    );
    float apx = max(fwidth(a), 1e-4);
    float as = max(0.0, a - max(uLine * 0.75, 2.0 * apx)) / max(0.04, 1.5 * apx);
    float ah = a / 0.2;
    arrow = exp(-as * as) + uHalo * exp(-ah * ah);
    alpha = max(alpha, min(1.0, arrow));
  }
  alpha *= uStrength;
  if (alpha < 0.005) discard;
  // A dark shoulder outside keeps it clear on pale ground.
  float shoulder = smoothstep(0.0, 0.1, d) * (1.0 - min(1.0, arrow * 2.0));
  vec3 colour = mix(uColour, vec3(0.03, 0.06, 0.1), 0.55 * shoulder);
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}
`;

export interface Style {
  colour: number;
  line: number;
  wash: number;
  glow: number;
  /** Strength of the halo, a fraction of the band's. */
  halo: number;
  /** How far, in tiles, the band swells either side on the beat. */
  swell: number;
  /** How much of the band's strength the travelling brightness takes. */
  travel: number;
  /** The whole mark's strength, 1 when left out. */
  strength?: number;
}

/** The reach is the quietest mark here: a thin, partly see-through band
 * with a soft edge, so beside the selected building's gold it is plainly the
 * lesser, and still easy to follow all the way round. */
const REACH_STYLE: Style = {
  colour: REACH,
  line: 0.05,
  wash: 0.03,
  glow: 0.9,
  halo: 0.12,
  swell: 0.03,
  travel: 0.3,
  strength: 0.6,
};
const HELPED_STYLE: Style = {
  colour: REACH_HELPED,
  line: 0.08,
  wash: 0.12,
  glow: 0.4,
  halo: 0.16,
  swell: 0.02,
  travel: 0.25,
  strength: 0.75,
};

/** A chevron laid with a mark, at a point on the ground and pointing along
 * a unit direction: the way a building's door faces. */
export interface Arrow {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

/** How far round its point an arrow's paint reaches, in tiles. */
const ARROW_ROOM = 0.6;

/** One rounded rectangle to lay, and the chevron out of its door, if any. */
export interface Shape {
  area: ReachArea;
  arrow?: Arrow;
}

/** One shape on its own. */
export function patch(
  map: MapView,
  area: ReachArea,
  style: Style,
  arrow?: Arrow,
): THREE.Mesh {
  return patches(map, [arrow ? {area, arrow} : {area}], style);
}

/** Every shape in one style, as one mesh. */
export function patches(
  map: MapView,
  shapes: readonly Shape[],
  style: Style,
): THREE.Mesh {
  const points: number[] = [];
  const boxes: number[] = [];
  const turns: number[] = [];
  const arrows: number[] = [];
  const arrowOn: number[] = [];
  const faces: number[] = [];
  for (const {area, arrow} of shapes) {
    // The ground's own corners and triangles, so that the two lie parallel,
    // with a tile to spare round the edge for the rim.
    const turn = area.turn ?? 0;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    // How much further a turned one reaches along the grid.
    const spread = Math.abs(cos) + Math.abs(sin) - 1;
    const wider = (spread * (area.x1 - area.x0)) / 2;
    const deeper = (spread * (area.y1 - area.y0)) / 2;
    const halfX = (area.x1 - area.x0) / 2;
    const halfY = (area.y1 - area.y0) / 2;
    const ax = arrow?.x ?? area.x0 + halfX;
    const ay = arrow?.y ?? area.y0 + halfY;
    const left = Math.min(area.x0 - wider, ax - ARROW_ROOM);
    const top = Math.min(area.y0 - deeper, ay - ARROW_ROOM);
    const right = Math.max(area.x1 + wider, ax + ARROW_ROOM);
    const bottom = Math.max(area.y1 + deeper, ay + ARROW_ROOM);
    const x0 = Math.max(0, Math.floor(left) - 1);
    const y0 = Math.max(0, Math.floor(top) - 1);
    const x1 = Math.min(map.size, Math.ceil(right) + 1);
    const y1 = Math.min(map.size, Math.ceil(bottom) + 1);
    const across = x1 - x0 + 1;
    const first = points.length / 3;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        points.push(x, Math.max(heightAt(map, x, y), WATER_SURFACE) + LIFT, y);
        boxes.push(area.x0 + halfX, area.y0 + halfY, halfX, halfY);
        turns.push(cos, sin, area.corner);
        arrows.push(ax, ay, arrow?.dx ?? 1, arrow?.dy ?? 0);
        arrowOn.push(arrow ? 1 : 0);
      }
    }
    for (let y = 0; y < y1 - y0; y++) {
      for (let x = 0; x < x1 - x0; x++) {
        const at = first + y * across + x;
        faces.push(at, at + across, at + 1);
        faces.push(at + 1, at + across, at + across + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(points, 3),
  );
  geometry.setAttribute('aBox', new THREE.Float32BufferAttribute(boxes, 4));
  geometry.setAttribute('aTurn', new THREE.Float32BufferAttribute(turns, 3));
  geometry.setAttribute('aArrow', new THREE.Float32BufferAttribute(arrows, 4));
  geometry.setAttribute(
    'aArrowOn',
    new THREE.Float32BufferAttribute(arrowOn, 1),
  );
  geometry.setIndex(faces);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uLine: {value: style.line},
      uWash: {value: style.wash},
      uGlow: {value: style.glow},
      uHalo: {value: style.halo},
      uSwell: {value: style.swell},
      uTravel: {value: style.travel},
      uStrength: {value: style.strength ?? 1},
      uPulse: LOOK_CLOCK.pulse,
      uSpin: LOOK_CLOCK.spin,
      // A signal, not a thing in the scene: its colour is not graded.
      uColour: {value: new THREE.Color(style.colour)},
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return new THREE.Mesh(geometry, material);
}

export class ReachLayer {
  readonly group = new THREE.Group();
  #map: MapView;
  #key = '';

  constructor(map: MapView) {
    this.#map = map;
  }

  /** Draw this reach, with these footprints lit; null clears it. */
  set(
    area: ReachArea | null,
    helped: readonly {x: number; y: number; side: number; turn?: number}[],
  ): void {
    const key = area ? JSON.stringify([area, helped]) : '';
    if (key === this.#key) return;
    this.#key = key;
    this.#clear();
    if (!area) return;
    this.#add(patch(this.#map, area, REACH_STYLE), 1);
    if (helped.length === 0) return;
    const plates = helped.map(f => ({
      area: {
        x0: f.x - HELPED_PAD,
        y0: f.y - HELPED_PAD,
        x1: f.x + f.side + HELPED_PAD,
        y1: f.y + f.side + HELPED_PAD,
        corner: HELPED_CORNER,
        turn: f.turn ?? 0,
      },
    }));
    this.#add(patches(this.#map, plates, HELPED_STYLE), 2);
  }

  /** The ground changed: lay it again on the next `set`. */
  relay(): void {
    this.#key = '';
  }

  dispose(): void {
    this.#clear();
  }

  #add(mesh: THREE.Mesh, order: number): void {
    mesh.renderOrder = order;
    this.group.add(mesh);
  }

  #clear(): void {
    for (const child of this.group.children) {
      const mesh = child as THREE.Mesh;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.group.clear();
  }
}
