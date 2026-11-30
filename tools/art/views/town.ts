/**
 * A small town seen through the game's camera: can people and buildings be
 * told apart zoomed out? `zoom` is the camera's distance in tiles (the game
 * stops near 55) and `people` scales people above life size.
 */
import * as THREE from 'three';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import type {Stage} from '../lib/stage.ts';
import {GAME_PITCH} from '../lib/stage.ts';
import {buildUnit} from '../lib/unit.ts';
import {BUILDING_RECIPES} from '../recipes/buildings.ts';
import {METRES_PER_TILE} from '../recipes/types.ts';
import {SOLDIER_RECIPES, WORKER_RECIPES} from '../recipes/units.ts';
import {footprint, placed, TEAM_BLUE} from './buildings.ts';
import {buildPackHorse, mooredBoat} from './fleet.ts';

/** Building key and the middle of its footprint, in tiles. */
const TOWN: readonly [string, number, number][] = [
  ['headquarters', 0, 0],
  ['woodcutter', -9, -6],
  ['woodcutter', -11, -3.5],
  ['charcoalKiln', -6.5, -4],
  ['quarry', 8.5, -7],
  ['ricePaddy', -9, 4],
  ['ricePaddy', -9, 7],
  ['ricePaddy', -6, 7],
  ['ricePaddy', -6, 4],
  ['fishery', 10.5, 5.5],
  ['market', 5, 1],
  ['shrine', 0.5, -5.5],
  ['watchtower', 11.5, -1.5],
  ['fort', 6, 7.5],
  ['watchtower', -13, 1.5],
  // Tier II.
  ['forester', -13.2, -8],
  ['ironSandPit', 14, -9.5],
  ['tatara', 4.5, -9],
  ['smithy', 3, -4.2],
  ['granary', -4, -9.2],
  ['sakeBrewery', -3.8, -0.6],
  ['stable', -12.8, 6],
  ['scribeHouse', -4.8, 1.6],
  ['temple', -0.8, -9.6],
  ['castle', 8.4, -3.6],
  // Tier III.
  ['swordsmith', 5.6, -5.6],
  ['powderMill', 15, -2],
  ['harbour', 11.5, 10.2],
  ['teaPlantation', -8.4, -0.6],
  ['teaHouse', -6, -1.4],
  ['castleTown', 12.2, -5.4],
];

/** Pack horses on the paths: [x, z, turn]. */
const HORSES: readonly [number, number, number][] = [
  [-2.6, -3.4, -2.4],
  [2.9, 3.1, 0.9],
  [-6.6, 2.1, -1.2],
];

/** The same scatter every time. */
function scatter(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

export async function showTown(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const people = Number(query.get('people') ?? 1);
  const zoom = Number(query.get('zoom') ?? 34);
  const pitch = Number(query.get('pitch') ?? GAME_PITCH);
  for (const [key, x, z] of TOWN) {
    const recipe = BUILDING_RECIPES.find(r => r.key === key)!;
    const group = await placed(library, recipe);
    const outline = footprint(recipe.size);
    group.position.set(x, 0, z);
    outline.position.set(x, 0, z);
    stage.scene.add(group, outline);
  }
  const random = scatter(5);
  const stand = async (
    list: typeof WORKER_RECIPES,
    index: number,
    x: number,
    z: number,
    turn: number,
  ): Promise<void> => {
    const unit = await buildUnit(library, list[index]!, TEAM_BLUE);
    unit.scale.setScalar(people / METRES_PER_TILE);
    unit.position.set(x, 0, z);
    unit.rotation.y = turn;
    stage.scene.add(unit);
  };
  // Workers strung out along the paths from the headquarters.
  const ends = TOWN.slice(1);
  for (let i = 0; i < 48; i++) {
    const [, ex, ez] = ends[i % ends.length]!;
    const t = 0.25 + random() * 0.55;
    await stand(
      WORKER_RECIPES,
      i % WORKER_RECIPES.length,
      ex * t + random() - 0.5,
      ez * t + 1.6 * (1 - t) + random() - 0.5,
      Math.atan2(ex, ez),
    );
  }
  // A squad of each soldier below the headquarters.
  for (let kind = 0; kind < SOLDIER_RECIPES.length; kind++) {
    for (let i = 0; i < 8; i++) {
      await stand(
        SOLDIER_RECIPES,
        kind,
        -4 + kind * 3.4 + (i % 4) * (kind === 2 ? 0.75 : 0.55),
        3.7 + Math.floor(i / 4) * (kind === 2 ? 0.9 : 0.65),
        0.35,
      );
    }
  }
  for (const [x, z, turn] of HORSES) {
    const horse = await buildPackHorse(library);
    horse.scale.setScalar(people / METRES_PER_TILE);
    horse.position.set(x, 0, z);
    horse.rotation.y = turn;
    stage.scene.add(horse);
  }
  const [, harbourX, harbourZ] = TOWN.find(([key]) => key === 'harbour')!;
  const {boat} = await mooredBoat(library, TEAM_BLUE);
  boat.position.x += harbourX;
  boat.position.z += harbourZ;
  stage.scene.add(boat);
  stage.ground(70);
  stage.frame({
    target: new THREE.Vector3(
      Number(query.get('x') ?? 0),
      0,
      Number(query.get('z') ?? 1),
    ),
    distance: zoom,
    pitch,
    yaw: Number(query.get('yaw') ?? 0),
  });
  const pixels =
    ((1.75 * people) / METRES_PER_TILE) *
    (window.innerHeight /
      (2 * zoom * Math.tan((stage.camera.fov * Math.PI) / 360)));
  const {render} = stage.renderer.info;
  return (
    `Camera ${zoom} tiles away at ${pitch}°. People ${people}× life size, ` +
    `about ${Math.round(pixels)} px tall.\n` +
    `Last frame: ${render.triangles} triangles, ${render.calls} draw calls ` +
    '(unmerged, shadows included).'
  );
}
