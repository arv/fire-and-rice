/** The workers in one row and the soldiers in another, at life size. */
import * as THREE from 'three';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import {countTriangles} from '../lib/assemble.ts';
import type {Stage} from '../lib/stage.ts';
import {buildUnit} from '../lib/unit.ts';
import {SOLDIER_RECIPES, WORKER_RECIPES} from '../recipes/units.ts';
import {TEAM_BLUE} from './buildings.ts';

export async function showUnits(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const only = query.get('focus')?.split(',');
  const turn = (Number(query.get('turn') ?? 20) * Math.PI) / 180;
  const lines: string[] = [];
  const rows = [WORKER_RECIPES, SOLDIER_RECIPES]
    .map(row => row.filter(r => !only || only.includes(r.key)))
    .filter(row => row.length > 0);
  // Here a unit of the scene is a metre, so people are seen up close.
  for (const [r, row] of rows.entries()) {
    const gap = row === SOLDIER_RECIPES ? 3 : 1.7;
    for (const [i, recipe] of row.entries()) {
      const clip = query.get('clip');
      const unit = await buildUnit(library, recipe, TEAM_BLUE, {
        codeHorse: query.get('horse') === 'code',
        ...(clip && {moment: {clip, time: Number(query.get('time') ?? 0)}}),
      });
      const x = (i - (row.length - 1) / 2) * gap;
      const z = (r - (rows.length - 1) / 2) * 4.2;
      unit.position.set(x, 0, z);
      unit.rotation.y = turn;
      stage.scene.add(unit);
      stage.label(recipe.name, new THREE.Vector3(x, -0.1, z + 0.9));
      const {triangles, meshes, materials} = countTriangles(unit);
      lines.push(
        `${recipe.name}: ${Math.round(triangles)} triangles, ` +
          `${meshes} meshes, ${materials} materials`,
      );
    }
  }
  stage.ground(40);
  const width = Math.max(...rows.map(row => row.length));
  stage.frame({
    target: new THREE.Vector3(
      0,
      Number(query.get('height') ?? (rows[0] === SOLDIER_RECIPES ? 1.15 : 0.8)),
      0,
    ),
    distance: Number(query.get('distance') ?? width * 1.25 + 3),
    pitch: Number(query.get('pitch') ?? 18),
    yaw: Number(query.get('yaw') ?? 0),
  });
  return lines.join('\n');
}
