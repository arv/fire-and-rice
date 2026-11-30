/**
 * The camera: top-down at an angle, square to the grid, over a point on the
 * ground. Wheel zooms; middle-drag and the arrow keys pan.
 */
import * as THREE from 'three';
import type {PlayArea} from '../sim/map.ts';
import {playMax, playMin} from '../sim/map.ts';

const PITCH = (55 * Math.PI) / 180;
const MIN_DISTANCE = 8;
const MAX_DISTANCE = 110;
/** Tiles per second per unit of camera distance, for key panning. */
const KEY_PAN = 0.9;

/** Arrow keys only: the letters are the orders' hotkeys. */
const PAN_KEYS: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export class Camera {
  readonly three = new THREE.PerspectiveCamera(35, 1, 0.5, 600);
  #target = new THREE.Vector3();
  #distance = 34;
  #held = new Set<string>();
  #drag: {x: number; y: number} | null = null;
  #canvas: HTMLCanvasElement;
  #area: PlayArea;
  #off = new AbortController();

  constructor(canvas: HTMLCanvasElement, area: PlayArea) {
    this.#canvas = canvas;
    this.#area = area;
    this.#target.set(area.size / 2, 0, area.size / 2);
    const signal = this.#off.signal;
    canvas.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        // Firefox reports lines, not pixels.
        const pixels = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
        this.#distance = THREE.MathUtils.clamp(
          this.#distance * Math.exp(pixels * 0.0012),
          MIN_DISTANCE,
          MAX_DISTANCE,
        );
        this.apply();
      },
      {passive: false, signal},
    );
    canvas.addEventListener(
      'pointerdown',
      e => {
        if (e.button !== 1) return;
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        this.#drag = {x: e.clientX, y: e.clientY};
      },
      {signal},
    );
    canvas.addEventListener(
      'pointermove',
      e => {
        if (!this.#drag) return;
        const perPixel = this.#distance / canvas.clientHeight;
        this.#pan(
          -(e.clientX - this.#drag.x) * perPixel * 0.65,
          -(e.clientY - this.#drag.y) * perPixel * 0.8,
        );
        this.#drag = {x: e.clientX, y: e.clientY};
      },
      {signal},
    );
    canvas.addEventListener('pointerup', () => (this.#drag = null), {signal});
    window.addEventListener(
      'keydown',
      e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target instanceof HTMLInputElement) return;
        if (PAN_KEYS[e.code]) this.#held.add(e.code);
      },
      {signal},
    );
    window.addEventListener('keyup', e => this.#held.delete(e.code), {signal});
    window.addEventListener('blur', () => this.#held.clear(), {signal});
    this.apply();
  }

  /** Move by the held keys. */
  step(dtSeconds: number): void {
    let x = 0;
    let z = 0;
    for (const code of this.#held) {
      const [dx, dz] = PAN_KEYS[code]!;
      x += dx;
      z += dz;
    }
    if (x !== 0 || z !== 0) {
      const speed = this.#distance * KEY_PAN * dtSeconds;
      this.#pan(x * speed, z * speed);
    }
  }

  focusOn(x: number, y: number): void {
    this.#target.set(x, 0, y);
    this.apply();
  }

  resize(): void {
    this.three.aspect =
      this.#canvas.clientWidth / Math.max(1, this.#canvas.clientHeight);
    this.three.updateProjectionMatrix();
  }

  dispose(): void {
    this.#off.abort();
  }

  #pan(dx: number, dz: number): void {
    this.#target.x += dx;
    this.#target.z += dz;
    this.apply();
  }

  apply(): void {
    const lo = playMin(this.#area);
    const hi = playMax(this.#area);
    this.#target.x = THREE.MathUtils.clamp(this.#target.x, lo, hi);
    this.#target.z = THREE.MathUtils.clamp(this.#target.z, lo, hi);
    this.three.position.set(
      this.#target.x,
      Math.sin(PITCH) * this.#distance,
      this.#target.z + Math.cos(PITCH) * this.#distance,
    );
    this.three.lookAt(this.#target);
    this.three.updateMatrixWorld();
  }
}
