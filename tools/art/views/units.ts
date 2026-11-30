/**
 * The workers in rows, then the soldiers with the pack horse and the boat,
 * at life size.
 */
import * as THREE from 'three';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import {countTriangles} from '../lib/assemble.ts';
import type {Stage} from '../lib/stage.ts';
import {buildUnit} from '../lib/unit.ts';
import {SOLDIER_RECIPES, WORKER_RECIPES} from '../recipes/units.ts';
import type {UnitRecipe} from '../recipes/unitTypes.ts';
import {TEAM_BLUE} from './buildings.ts';
import {buildBoat, buildPackHorse} from './fleet.ts';

/** Anything that stands in the view, and the room it needs along its row. */
interface Entry {
  key: string;
  name: string;
  room: number;
  build: () => Promise<THREE.Group>;
}

const PER_ROW = 8;

export async function showUnits(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const only = query.get('focus')?.split(',');
  const turn = (Number(query.get('turn') ?? 20) * Math.PI) / 180;
  const lines: string[] = [];
  const clip = query.get('clip');
  const moment = clip
    ? {clip, time: Number(query.get('time') ?? 0)}
    : undefined;
  const person =
    (room: number) =>
    (recipe: UnitRecipe): Entry => ({
      key: recipe.key,
      name: recipe.name,
      room,
      build: () =>
        buildUnit(library, recipe, TEAM_BLUE, {...(moment && {moment})}),
    });
  const wanted = (list: Entry[]): Entry[] =>
    list.filter(e => !only || only.includes(e.key));
  const workers = wanted(WORKER_RECIPES.map(person(1.9)));
  const others = wanted([
    ...SOLDIER_RECIPES.map(person(2.8)),
    {
      key: 'packHorse',
      name: 'Pack horse',
      room: 3.2,
      build: () => buildPackHorse(library, moment),
    },
    {
      key: 'boat',
      name: 'Boat',
      room: 4.8,
      build: () => buildBoat(library, TEAM_BLUE),
    },
  ]);
  const rows: Entry[][] = [];
  for (let i = 0; i < workers.length; i += PER_ROW) {
    rows.push(workers.slice(i, i + PER_ROW));
  }
  if (others.length > 0) rows.push(others);
  const widthOf = (row: Entry[]): number =>
    row.reduce((sum, e) => sum + e.room, 0);
  // Here a unit of the scene is a metre, so people are seen up close.
  for (const [r, row] of rows.entries()) {
    let left = -widthOf(row) / 2;
    const z = (r - (rows.length - 1) / 2) * 5;
    for (const [i, entry] of row.entries()) {
      const x = left + entry.room / 2;
      left += entry.room;
      const unit = await entry.build();
      unit.position.set(x, 0, z);
      unit.rotation.y = turn;
      stage.scene.add(unit);
      // Every other name a line lower, so that neighbours do not collide.
      const below = z + (i % 2 ? 1.15 : 0.6);
      stage.label(entry.name, new THREE.Vector3(x, -0.1, below));
      const {triangles, meshes, materials} = countTriangles(unit);
      lines.push(
        `${entry.name}: ${Math.round(triangles)} triangles, ` +
          `${meshes} meshes, ${materials} materials`,
      );
    }
  }
  stage.ground(60);
  const width = Math.max(...rows.map(widthOf));
  const several = rows.length > 1;
  stage.frame({
    target: new THREE.Vector3(
      0,
      Number(query.get('height') ?? (several ? 0.5 : 0.9)),
      several ? 1.6 : 0,
    ),
    distance: Number(
      query.get('distance') ?? width * (several ? 1.25 : 0.95) + 3,
    ),
    pitch: Number(query.get('pitch') ?? (several ? 42 : 18)),
    yaw: Number(query.get('yaw') ?? 0),
  });
  // A long list would cover the units themselves.
  return several ? `${lines.length} shown.` : lines.join('\n');
}
