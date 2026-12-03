/** Every animal at its size, with a worker beside them to judge it by. */
import * as THREE from 'three';
import {ANIMAL_SIZE, ANIMALS, loadAnimal, STANDING} from '../lib/animals.ts';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import {countTriangles} from '../lib/assemble.ts';
import type {Stage} from '../lib/stage.ts';
import {SADDLE_HEIGHT} from '../lib/tack.ts';
import {buildUnit} from '../lib/unit.ts';
import {UNIT_RECIPES} from '../recipes/units.ts';
import {TEAM_BLUE} from './buildings.ts';

/** The scale at which the pack's horse has its back where a rider would
 * sit, which the others are judged by (ANIMAL_SIZE). */
async function horseScale(): Promise<number> {
  const {model, pose} = await loadAnimal('Horse');
  pose(STANDING);
  model.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse(object => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    object.skeleton.update();
    object.computeBoundingSphere();
    object.computeBoundingBox();
    meshes.push(object);
  });
  const down = new THREE.Vector3(0, -1, 0);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 20, 0), down);
  const back = ray.intersectObjects(meshes, false)[0]!.point.y;
  const ground = new THREE.Box3().setFromObject(model, true).min.y;
  return (SADDLE_HEIGHT - 0.07) / (back - ground);
}

export async function showAnimals(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const scale = await horseScale();
  const clip = query.get('clip');
  const moment = clip ? {clip, time: Number(query.get('time') ?? 0)} : STANDING;
  const perRow = 4;
  const lines: string[] = [];
  for (const [i, name] of ANIMALS.entries()) {
    const animal = await loadAnimal(name);
    animal.pose(moment);
    animal.model.scale.setScalar(scale * ANIMAL_SIZE[name]);
    const x = ((i % perRow) - (perRow - 1) / 2) * 3.1;
    const z = (Math.floor(i / perRow) - 1) * 4.4;
    const holder = new THREE.Group();
    holder.add(animal.model);
    holder.position.set(x, 0, z);
    // Side on, a little toward the camera.
    holder.rotation.y = Math.PI * 0.34;
    stage.scene.add(holder);
    const label = name.replace('_', ' ').replace('ShibaInu', 'Shiba Inu');
    stage.label(label, new THREE.Vector3(x, -0.1, z + 1.15));
    lines.push(
      `${label}: ${Math.round(countTriangles(animal.model).triangles)} triangles`,
    );
  }
  const worker = await buildUnit(
    library,
    UNIT_RECIPES.find(r => r.key === 'farmer')!,
    TEAM_BLUE,
  );
  worker.position.set(-6.4, 0, 0);
  stage.scene.add(worker);
  stage.ground(40);
  stage.frame({
    target: new THREE.Vector3(-0.5, 0.2, 0.4),
    distance: Number(query.get('distance') ?? 21),
    pitch: Number(query.get('pitch') ?? 34),
    yaw: Number(query.get('yaw') ?? 0),
  });
  return lines.join('\n');
}
