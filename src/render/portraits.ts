/**
 * A picture of each building, for the floating HUD's build menu (?hud=float,
 * src/ui/float.css): its model, alone, in the day's light, on nothing (on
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

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 200);
  const tint = new THREE.Color(SEAT_COLOURS[seat]);
  const at = layer.placing(0, 0, 0, 0);
  const sphere = new THREE.Sphere();
  const out = new Map<BuildingTypeId, string>();
  for (const def of BUILDING_DEFS) {
    if (!def.buildable) continue;
    const model = layer.kit.model(def.id);
    model.geometry.computeBoundingSphere();
    sphere.copy(model.geometry.boundingSphere!).applyMatrix4(at);
    // Back far enough that the whole sphere is in view, from above and to
    // the side, as the map's camera sees a building.
    const distance =
      sphere.radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2));
    camera.position.set(
      sphere.center.x + Math.sin(YAW) * Math.cos(PITCH) * distance,
      sphere.center.y + Math.sin(PITCH) * distance,
      sphere.center.z + Math.cos(YAW) * Math.cos(PITCH) * distance,
    );
    camera.lookAt(sphere.center);
    sun.position.set(-4, 7.5, 2.75).multiplyScalar(sphere.radius);
    const reach = sun.shadow.camera;
    reach.left = reach.bottom = -2 * sphere.radius;
    reach.right = reach.top = 2 * sphere.radius;
    reach.far = 30 * sphere.radius;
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
