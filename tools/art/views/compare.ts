/**
 * One building two ways, side by side through the same camera: the pack as
 * it comes, and the painted style after Battle Realms.
 */
import * as THREE from 'three';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import {buildRecipe, countTriangles} from '../lib/assemble.ts';
import {paintedGround} from '../lib/paintedGround.ts';
import {paintOver} from '../lib/paintOver.ts';
import {GAME_PITCH, Stage} from '../lib/stage.ts';
import {buildUnit} from '../lib/unit.ts';
import {COMPARED} from '../recipes/styled.ts';
import {METRES_PER_TILE} from '../recipes/types.ts';
import {UNIT_RECIPES} from '../recipes/units.ts';
import {TEAM_BLUE} from './buildings.ts';

/** The painted style's team red, deep enough to sit in its light. */
const TEAM_RED = 0xa8301c;

async function fill(
  stage: Stage,
  library: ArtLibrary,
  painted: boolean,
): Promise<string> {
  const recipe = COMPARED[painted ? 1 : 0];
  const team = painted ? TEAM_RED : TEAM_BLUE;
  const group = await buildRecipe(library, recipe, {team, painted});
  group.scale.setScalar(1 / METRES_PER_TILE);
  stage.scene.add(group);
  const woodcutter = UNIT_RECIPES.find(r => r.key === 'woodcutter')!;
  const person = await buildUnit(library, woodcutter, team);
  person.scale.setScalar(1 / METRES_PER_TILE);
  person.position.set(0.12, 0, 0.62);
  person.rotation.y = 0.5;
  if (painted) paintOver(person);
  stage.scene.add(person);
  if (painted) {
    stage.scene.add(
      paintedGround(70, [
        [0.05, 0.18, 0.55],
        [-0.15, -0.15, 0.5],
        [0.2, 0.75, 0.38],
        [0.32, -0.22, 0.4],
      ]),
    );
  } else {
    stage.ground(70);
  }
  return `${Math.round(countTriangles(group).triangles)} triangles`;
}

export async function showCompare(
  canvas: HTMLCanvasElement,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<{summary: string; stages: Stage[]}> {
  const second = canvas.cloneNode() as HTMLCanvasElement;
  canvas.after(second);
  document.body.classList.add('split');
  const stages = [new Stage(canvas), new Stage(second, 'painted')];
  const lines: string[] = [];
  for (const [i, stage] of stages.entries()) {
    lines.push(
      `${i ? 'Right: painted style' : 'Left: pack untouched'}, ` +
        (await fill(stage, library, i === 1)),
    );
  }
  const framing = {
    target: new THREE.Vector3(0, 0.2, 0.05),
    distance: Number(query.get('distance') ?? 4.6),
    pitch: Number(query.get('pitch') ?? GAME_PITCH),
    yaw: Number(query.get('yaw') ?? 0),
  };
  for (const stage of stages) stage.frame(framing);
  // Orbiting either side moves both.
  let following = false;
  for (const [i, stage] of stages.entries()) {
    const other = stages[1 - i]!;
    stage.controls.addEventListener('change', () => {
      if (following) return;
      following = true;
      other.camera.position.copy(stage.camera.position);
      other.controls.target.copy(stage.controls.target);
      other.controls.update();
      other.draw();
      following = false;
    });
  }
  return {summary: lines.join('\n'), stages};
}
