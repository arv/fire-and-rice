/**
 * The floating badges: screen-facing, the same size on screen at every zoom
 * and drawn over everything, so that a stopped building is found from the far
 * view. Each look is drawn once into one texture.
 */
import * as THREE from 'three';
import {iconOf, PICKUP_ARROW} from './icons.ts';
import type {MarkerChoice, Tone} from './markerChoice.ts';

const CELL = 128;
const ACROSS = 8;
const CAPACITY = 512;

const RIM: Record<Tone, string> = {
  need: '#ff4d3a',
  full: '#ffb21f',
  still: '#a9b0b8',
};
const FACE: Record<Tone, string> = {
  need: '#3a1712',
  full: '#3d2c08',
  still: '#262b31',
};

const VERTEX = /* glsl */ `
attribute vec3 aAnchor;
attribute float aCell;
uniform vec2 uViewport;
uniform float uPixels;
uniform float uBob;
varying vec2 vUv;
void main() {
  gl_Position = projectionMatrix * viewMatrix * vec4(aAnchor, 1.0);
  vec2 offset = (position.xy + vec2(0.0, 0.5)) * uPixels;
  offset.y += uBob;
  gl_Position.xy += offset / uViewport * 2.0 * gl_Position.w;
  vec2 cell = vec2(mod(aCell, ${ACROSS}.0), floor(aCell / ${ACROSS}.0));
  vUv = (cell + vec2(position.x + 0.5, 0.5 - position.y)) / ${ACROSS}.0;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uAtlas, vUv);
  if (c.a < 0.02) discard;
  gl_FragColor = c;
}
`;

export class Markers {
  readonly mesh: THREE.Mesh;
  #canvas = document.createElement('canvas');
  #texture: THREE.CanvasTexture;
  #cells = new Map<string, number>();
  #geometry = new THREE.InstancedBufferGeometry();
  #anchors = new THREE.InstancedBufferAttribute(
    new Float32Array(CAPACITY * 3),
    3,
  );
  #cellIds = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
  #uniforms = {
    uAtlas: {value: null as THREE.Texture | null},
    uViewport: {value: new THREE.Vector2(1, 1)},
    uPixels: {value: 36},
    uBob: {value: 0},
  };
  #count = 0;

  constructor() {
    this.#canvas.width = this.#canvas.height = CELL * ACROSS;
    this.#texture = new THREE.CanvasTexture(this.#canvas);
    this.#texture.flipY = false;
    this.#texture.premultiplyAlpha = false;
    this.#texture.anisotropy = 4;
    this.#uniforms.uAtlas.value = this.#texture;
    const quad = new THREE.PlaneGeometry(1, 1);
    this.#geometry.index = quad.index;
    this.#geometry.setAttribute('position', quad.getAttribute('position'));
    this.#anchors.setUsage(THREE.DynamicDrawUsage);
    this.#cellIds.setUsage(THREE.DynamicDrawUsage);
    this.#geometry.setAttribute('aAnchor', this.#anchors);
    this.#geometry.setAttribute('aCell', this.#cellIds);
    this.mesh = new THREE.Mesh(
      this.#geometry,
      new THREE.ShaderMaterial({
        uniforms: this.#uniforms,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  resize(width: number, height: number): void {
    this.#uniforms.uViewport.value.set(Math.max(1, width), Math.max(1, height));
  }

  begin(pixels: number, nowMs: number): void {
    this.#count = 0;
    this.#uniforms.uPixels.value = pixels;
    this.#uniforms.uBob.value = Math.sin(nowMs / 320) * 2.5;
  }

  add(choice: MarkerChoice, x: number, y: number, z: number): void {
    if (this.#count >= CAPACITY) return;
    this.#anchors.setXYZ(this.#count, x, y, z);
    this.#cellIds.setX(this.#count, this.#cell(choice));
    this.#count++;
  }

  end(): void {
    this.#geometry.instanceCount = this.#count;
    this.mesh.visible = this.#count > 0;
    this.#anchors.needsUpdate = true;
    this.#cellIds.needsUpdate = true;
  }

  dispose(): void {
    this.#geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.#texture.dispose();
  }

  #cell(choice: MarkerChoice): number {
    const key = `${choice.tone}:${choice.icon}`;
    let cell = this.#cells.get(key);
    if (cell === undefined) {
      cell = this.#cells.size % (ACROSS * ACROSS);
      this.#cells.set(key, cell);
      this.#draw(choice, cell);
      this.#texture.needsUpdate = true;
    }
    return cell;
  }

  /** A rounded badge with a point under it, the icon inside. */
  #draw({tone, icon}: MarkerChoice, cell: number): void {
    const g = this.#canvas.getContext('2d')!;
    g.save();
    g.translate((cell % ACROSS) * CELL, Math.floor(cell / ACROSS) * CELL);
    g.clearRect(0, 0, CELL, CELL);
    const badge = new Path2D(
      'M34 8H94Q112 8 112 26V80Q112 98 94 98H78L64 122L50 98H34Q16 98 16 80V26Q16 8 34 8Z',
    );
    g.fillStyle = FACE[tone];
    g.fill(badge);
    g.lineWidth = 9;
    g.lineJoin = 'round';
    g.strokeStyle = RIM[tone];
    g.stroke(badge);
    const draw = (
      fill: string | undefined,
      line: string | undefined,
      colour: string,
    ): void => {
      if (fill) {
        g.fillStyle = colour;
        g.fill(new Path2D(fill), 'evenodd');
      }
      if (line) {
        g.strokeStyle = colour;
        g.lineWidth = 2.4;
        g.lineCap = 'round';
        g.stroke(new Path2D(line));
      }
    };
    g.save();
    g.translate(64 - 36, 53 - 36);
    g.scale(3, 3);
    const {fill, line} = iconOf(icon);
    draw(fill, line, '#ffffff');
    g.restore();
    if (tone === 'full') {
      // An amber disc with an arrow up: waiting to be picked up.
      g.beginPath();
      g.arc(102, 22, 21, 0, Math.PI * 2);
      g.fillStyle = RIM.full;
      g.fill();
      g.translate(102 - 14, 22 - 14);
      g.scale(28 / 24, 28 / 24);
      draw(PICKUP_ARROW, undefined, '#2a1d02');
    }
    g.restore();
  }
}
