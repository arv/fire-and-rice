/**
 * A building's reach laid on the ground: its outline with a faint wash
 * inside, and a bright plate under each building it helps. Each is a patch
 * of the ground's own grid, a little above it, whose shader draws a rounded
 * rectangle.
 */
import * as THREE from 'three';
import type {MapView} from '../sim/map.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {REACH, REACH_HELPED} from './palette.ts';
import type {ReachArea} from './viewApi.ts';

/** How far above the ground the paint lies: enough not to fight with it. */
const LIFT = 0.06;
/** How far past the footprint of a helped building its plate runs. */
const HELPED_PAD = 0.22;
const HELPED_CORNER = 0.4;

const VERTEX = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** The distance to a rounded rectangle's edge, negative inside; an edge of
 * uLine tiles, never thinner than two pixels, a glow inward from it and a
 * wash over the rest. A dark rim outside keeps it clear on pale ground. */
const FRAGMENT = /* glsl */ `
uniform vec2 uMiddle;
uniform vec2 uHalf;
uniform float uCorner;
uniform float uLine;
uniform float uWash;
uniform float uGlow;
uniform vec3 uColour;
varying vec2 vAt;
void main() {
  vec2 q = abs(vAt - uMiddle) - uHalf + uCorner;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uCorner;
  float px = max(fwidth(d), 1e-4);
  float line = max(uLine, 2.0 * px);
  float inside = 1.0 - smoothstep(-px, 0.0, d);
  float edge = inside * smoothstep(-line - px, -line, d);
  float glow = inside * smoothstep(-uGlow, 0.0, d);
  float rim = (1.0 - inside) * (1.0 - smoothstep(line * 0.6, line * 0.6 + px, d));
  float fill = inside * (uWash + 0.2 * glow);
  float alpha = max(max(edge * 0.95, fill), rim * 0.45);
  if (alpha < 0.005) discard;
  vec3 colour = mix(uColour, vec3(0.03, 0.06, 0.1), rim);
  gl_FragColor = vec4(colour, alpha);
  #include <colorspace_fragment>
}
`;

interface Style {
  colour: number;
  line: number;
  wash: number;
  glow: number;
}

const REACH_STYLE: Style = {colour: REACH, line: 0.12, wash: 0.07, glow: 0.9};
const HELPED_STYLE: Style = {
  colour: REACH_HELPED,
  line: 0.14,
  wash: 0.3,
  glow: 0.45,
};

function patch(map: MapView, area: ReachArea, style: Style): THREE.Mesh {
  // The ground's own corners and triangles, so that the two lie parallel,
  // with a tile to spare round the edge for the rim.
  const x0 = Math.max(0, Math.floor(area.x0) - 1);
  const y0 = Math.max(0, Math.floor(area.y0) - 1);
  const x1 = Math.min(map.size, Math.ceil(area.x1) + 1);
  const y1 = Math.min(map.size, Math.ceil(area.y1) + 1);
  const across = x1 - x0 + 1;
  const points: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      points.push(x, Math.max(heightAt(map, x, y), WATER_SURFACE) + LIFT, y);
    }
  }
  const faces: number[] = [];
  for (let y = 0; y < y1 - y0; y++) {
    for (let x = 0; x < x1 - x0; x++) {
      const at = y * across + x;
      faces.push(at, at + across, at + 1);
      faces.push(at + 1, at + across, at + across + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(points, 3),
  );
  geometry.setIndex(faces);
  const half = new THREE.Vector2(
    (area.x1 - area.x0) / 2,
    (area.y1 - area.y0) / 2,
  );
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMiddle: {
        value: new THREE.Vector2(area.x0 + half.x, area.y0 + half.y),
      },
      uHalf: {value: half},
      uCorner: {value: area.corner},
      uLine: {value: style.line},
      uWash: {value: style.wash},
      uGlow: {value: style.glow},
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
    helped: readonly {x: number; y: number; side: number}[],
  ): void {
    const key = area ? JSON.stringify([area, helped]) : '';
    if (key === this.#key) return;
    this.#key = key;
    this.#clear();
    if (!area) return;
    this.#add(patch(this.#map, area, REACH_STYLE), 1);
    for (const f of helped) {
      const plate = {
        x0: f.x - HELPED_PAD,
        y0: f.y - HELPED_PAD,
        x1: f.x + f.side + HELPED_PAD,
        y1: f.y + f.side + HELPED_PAD,
        corner: HELPED_CORNER,
      };
      this.#add(patch(this.#map, plate, HELPED_STYLE), 2);
    }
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
