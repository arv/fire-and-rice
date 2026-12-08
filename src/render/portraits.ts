/**
 * A picture of each building, for the build menu (src/ui/float.css): its
 * model, alone, in the day's light, on nothing (on
 * level ground at 0, for what is laid on the ground). Drawn
 * once per match from the art the match already has, on a small canvas of
 * its own, so that no picture of the art is ever stored or shipped
 * (docs/rebuild/asset-licence.md).
 */
import * as THREE from 'three';
import {SEAT_COLOURS} from '../shared/seatColours.ts';
import {BUILDING_DEFS} from '../sim/defs/buildings.ts';
import type {BuildingTypeId, Owner} from '../sim/ids/types.ts';
import type {GameArt} from './art/gameArt.ts';
import {Fog} from './fog.ts';
import {onFlatGround} from './groundHeights.ts';
import {
  GROUND_BOUNCE,
  SKY_LIGHT,
  SKY_STRENGTH,
  SUN_LIGHT,
  SUN_STRENGTH,
} from './palette.ts';

/** The side of each picture, in pixels: twice the largest it is shown. */
const SIDE = 224;
/** The camera's field of view, and how it looks down and across. */
const FOV = 26;
const PITCH = THREE.MathUtils.degToRad(32);
const YAW = THREE.MathUtils.degToRad(-35);
/** How far down the picture every building stands, as a share of its
 * height: the foremost corner of its ground, the cards' common ground
 * line. Tall buildings grow up from it. */
const GROUND_LINE = 0.92;
/** How near its top and sides a building may come, in clip space. */
const EDGE = 0.94;

/**
 * Every buildable building's picture, as an image address, by type. The
 * seat's colours fly on the banners, as it sees its own buildings.
 */
export function drawPortraits(
  art: GameArt,
  seat: Owner,
): Map<BuildingTypeId, string> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.34;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  // A fog that is never switched on: everything shows.
  const layer = art.buildingLayer(new Fog(8, 0));
  scene.add(layer.group);
  const sun = new THREE.DirectionalLight(SUN_LIGHT, SUN_STRENGTH);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  scene.add(
    sun,
    sun.target,
    new THREE.HemisphereLight(SKY_LIGHT, GROUND_BOUNCE, SKY_STRENGTH),
  );
  // The model's own shadow on the ground, and no ground.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({opacity: 0.35}),
  );
  floor.receiveShadow = true;
  scene.add(floor);

  const camera = portraitCamera();
  const tint = new THREE.Color(SEAT_COLOURS[seat]);
  const at = layer.placing(0, 0, 0, 0);
  const box = new THREE.Box3();
  const out = new Map<BuildingTypeId, string>();
  for (const def of BUILDING_DEFS) {
    if (!def.buildable) continue;
    const model = layer.kit.model(def.id);
    model.geometry.computeBoundingBox();
    box.copy(model.geometry.boundingBox!).applyMatrix4(at);
    const radius = framePortrait(camera, box);
    sun.position.set(-4, 7.5, 2.75).multiplyScalar(radius);
    const reach = sun.shadow.camera;
    reach.left = reach.bottom = -2 * radius;
    reach.right = reach.top = 2 * radius;
    reach.far = 30 * radius;
    reach.updateProjectionMatrix();

    layer.begin();
    layer.add(model, at, tint);
    layer.end();
    onFlatGround(() => renderer.render(scene, camera));
    out.set(def.id, canvas.toDataURL('image/png'));
  }
  // Only this canvas's copies go: the models and the atlas are the match's.
  floor.geometry.dispose();
  (floor.material as THREE.Material).dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

/** A camera for one picture, which framePortrait aims. */
export function portraitCamera(): THREE.PerspectiveCamera {
  return new THREE.PerspectiveCamera(FOV, 1, 0.01, 200);
}

const towards = new THREE.Vector3(
  Math.sin(YAW) * Math.cos(PITCH),
  Math.sin(PITCH),
  Math.cos(YAW) * Math.cos(PITCH),
);
/** The ground line in clip space, where -1 is the picture's bottom. */
export const PORTRAIT_LINE = 1 - 2 * GROUND_LINE;
export const PORTRAIT_EDGE = EDGE;
const stands = new THREE.Box3();
const ground = new THREE.Vector3();
const corners = Array.from({length: 8}, () => new THREE.Vector3());
const seen = new THREE.Vector3();
const flat = new THREE.Vector2();
const drawn = new THREE.Box2();
const sphere = new THREE.Sphere();

/**
 * Aims a square camera at a building whose model fills `box` in the world:
 * from above and to the side, as the map's camera sees a building, as near
 * as leaves room for all of it between the ground line and the picture's
 * top and sides. Its foremost ground is on the ground line and it is in the
 * middle across. Each building fills its picture, so they are not drawn to
 * one scale; they stand on one line. Gives the radius of what stands on the
 * ground, for the light.
 */
export function framePortrait(
  camera: THREE.PerspectiveCamera,
  box: THREE.Box3,
): number {
  // What stands on the ground: not the skirt a model hangs below it for a
  // slope.
  stands.copy(box);
  stands.min.y = Math.max(stands.min.y, 0);
  stands.getBoundingSphere(sphere);
  stands.getCenter(ground).setY(0);
  corners.forEach((c, i) =>
    c.set(
      i & 1 ? stands.max.x : stands.min.x,
      i & 2 ? stands.max.y : stands.min.y,
      i & 4 ? stands.max.z : stands.min.z,
    ),
  );
  /** Where the corners are drawn from this far off, in clip space,
   * looking at the ground under them. */
  const extent = (distance: number): THREE.Box2 => {
    camera.position.copy(ground).addScaledVector(towards, distance);
    camera.lookAt(ground);
    camera.updateMatrixWorld();
    drawn.makeEmpty();
    for (const c of corners) {
      seen.copy(c).project(camera);
      drawn.expandByPoint(flat.set(seen.x, seen.y));
    }
    return drawn;
  };
  camera.clearViewOffset();
  const fits = (distance: number): boolean => {
    const {min, max} = extent(distance);
    return max.y - min.y <= EDGE - PORTRAIT_LINE && max.x - min.x <= 2 * EDGE;
  };
  let near = sphere.radius;
  let far = (4 * sphere.radius) / Math.sin(THREE.MathUtils.degToRad(FOV / 2));
  for (let i = 0; i < 24; i++) {
    const mid = (near + far) / 2;
    if (fits(mid)) far = mid;
    else near = mid;
  }
  // Then the picture is slid along, as the view's offset.
  const {min, max} = extent(far);
  camera.setViewOffset(
    SIDE,
    SIDE,
    ((min.x + max.x) / 2) * (SIDE / 2),
    (PORTRAIT_LINE - min.y) * (SIDE / 2),
    SIDE,
    SIDE,
  );
  return sphere.radius;
}
