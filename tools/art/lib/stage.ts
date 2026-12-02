/** The preview's scene: light, ground, camera, and labels over things. */
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

/** The game's camera (src/render/camera.ts): square to the grid. */
export const GAME_PITCH = 45;
export const GAME_FOV = 35;

export interface Framing {
  target: THREE.Vector3;
  /** Tiles from the target. */
  distance: number;
  /** Degrees down from level, and round from straight on. */
  pitch: number;
  yaw: number;
}

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(GAME_FOV, 1, 0.1, 900);
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  #sun: THREE.DirectionalLight;
  #canvas: HTMLCanvasElement;
  #sunFrom: THREE.Vector3;
  #labels: {at: THREE.Vector3; element: HTMLElement}[] = [];

  /**
   * `painted` is the light the `japan` branch's landscape was approved in:
   * warm and strong, from higher up.
   */
  constructor(canvas: HTMLCanvasElement, light: 'plain' | 'painted' = 'plain') {
    const warm = light === 'painted';
    this.#canvas = canvas;
    this.#sun = new THREE.DirectionalLight(
      warm ? 0xffe6bd : 0xfff0d4,
      warm ? 2.95 : 2.4,
    );
    this.#sunFrom = warm
      ? new THREE.Vector3(-28, 40, 22).normalize()
      : new THREE.Vector3(-0.55, 1, 0.45).normalize();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = warm ? 1.34 : 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x9db4bd);
    this.scene.add(
      warm
        ? new THREE.HemisphereLight(0xbfcdea, 0x75704a, 1.25)
        : new THREE.HemisphereLight(0xd4e4ff, 0x6a5a3c, 1.7),
    );
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(4096, 4096);
    this.#sun.shadow.normalBias = 0.02;
    this.scene.add(this.#sun, this.#sun.target);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.addEventListener('change', () => this.draw());
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Flat grass with the tile grid on it. */
  ground(size: number): void {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({color: 0x768f4a}),
    );
    plane.position.y = -0.002;
    plane.receiveShadow = true;
    const grid = new THREE.GridHelper(size, size, 0x4c5f30, 0x4c5f30);
    (grid.material as THREE.Material).opacity = 0.28;
    (grid.material as THREE.Material).transparent = true;
    this.scene.add(plane, grid);
  }

  frame({target, distance, pitch, yaw}: Framing): void {
    const p = (pitch * Math.PI) / 180;
    const y = (yaw * Math.PI) / 180;
    this.camera.position
      .set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p))
      .multiplyScalar(distance)
      .add(target);
    this.controls.target.copy(target);
    const reach = Math.max(8, distance * 0.75);
    const shadow = this.#sun.shadow.camera;
    shadow.left = shadow.bottom = -reach;
    shadow.right = shadow.top = reach;
    shadow.far = reach * 6;
    shadow.updateProjectionMatrix();
    this.#sun.target.position.copy(target);
    this.#sun.position
      .copy(this.#sunFrom)
      .multiplyScalar(reach * 2)
      .add(target);
    this.controls.update();
    this.draw();
  }

  label(text: string, at: THREE.Vector3): void {
    const element = document.createElement('div');
    element.className = 'label';
    element.textContent = text;
    document.body.append(element);
    this.#labels.push({at, element});
  }

  resize(): void {
    const {clientWidth, clientHeight} = this.#canvas;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / Math.max(1, clientHeight);
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  /** Nothing moves, so a frame is drawn only when something changed. */
  draw(): void {
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    for (const {at, element} of this.#labels) {
      const p = at.clone().project(this.camera);
      element.hidden = p.z > 1;
      element.style.left = `${((p.x + 1) / 2) * window.innerWidth}px`;
      element.style.top = `${((1 - p.y) / 2) * window.innerHeight}px`;
    }
  }
}
