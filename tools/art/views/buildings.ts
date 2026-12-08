/** Every building on its footprint, or one of them up close. */
import * as THREE from 'three';
import {
  paddyAt,
  PADDY_WORK,
  type PaddyStage,
} from '../designs/buildings/ricePaddy.ts';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import {buildRecipe, countTriangles} from '../lib/assemble.ts';
import type {Stage} from '../lib/stage.ts';
import {GAME_PITCH} from '../lib/stage.ts';
import {BUILDING_RECIPES} from '../recipes/buildings.ts';
import type {BuildingRecipe, RoofKind} from '../recipes/types.ts';
import {METRES_PER_TILE} from '../recipes/types.ts';

export const TEAM_BLUE = 0x2f5fc4;

/** The outline of a building's square of tiles. */
export function footprint(size: number): THREE.LineLoop {
  const h = size / 2;
  const geometry = new THREE.BufferGeometry().setFromPoints(
    [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ].map(([x, z]) => new THREE.Vector3(x, 0.012, z)),
  );
  return new THREE.LineLoop(
    geometry,
    new THREE.LineBasicMaterial({color: 0xfff1b8}),
  );
}

/** A recipe scaled to the game's units, one to a tile. */
export async function placed(
  library: ArtLibrary,
  recipe: BuildingRecipe,
  roof?: RoofKind,
): Promise<THREE.Group> {
  const group = await buildRecipe(library, recipe, {
    team: TEAM_BLUE,
    ...(roof && {roof}),
  });
  group.scale.setScalar(1 / METRES_PER_TILE);
  return group;
}

/** Where each building stands in the catalogue: [x, z] in tiles. */
function layout(recipes: readonly BuildingRecipe[]): [number, number][] {
  const perRow = 5;
  return recipes.map((_, i) => [
    ((i % perRow) - (perRow - 1) / 2) * 4.2,
    (Math.floor(i / perRow) - 0.5) * 5,
  ]);
}

/** `paddy=weir,ash,surveyed` shows the paddy full grown with those, as the
 * game draws it; `work=weir` adds what stands on it while that goes in. */
function paddyAsAsked(
  recipe: BuildingRecipe,
  query: URLSearchParams,
): BuildingRecipe {
  const extras = query.get('paddy')?.split(',') ?? [];
  const work = query.get('work');
  if (extras.length === 0 && !work) return recipe;
  const look: PaddyStage = {field: 'green', grown: 1, standing: 1};
  for (const extra of extras) {
    if (extra === 'weir' || extra === 'ash' || extra === 'surveyed') {
      look[extra] = true;
    }
  }
  const parts = [
    ...paddyAt(look, true),
    ...(work === 'weir' ? PADDY_WORK.weir() : []),
  ];
  return {...recipe, parts};
}

export async function showBuildings(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const focus = query.get('focus');
  const roof = (query.get('roof') as RoofKind | null) ?? undefined;
  const recipes = (
    focus
      ? BUILDING_RECIPES.filter(r => focus.split(',').includes(r.key))
      : BUILDING_RECIPES
  ).map(r => (r.key === 'ricePaddy' ? paddyAsAsked(r, query) : r));
  const spots: [number, number][] = focus
    ? recipes.map((_, i) => [(i - (recipes.length - 1) / 2) * 3.8, 0])
    : layout(recipes);
  const lines: string[] = [];
  for (const [i, recipe] of recipes.entries()) {
    const [x, z] = spots[i]!;
    const group = await placed(library, recipe, roof);
    const outline = footprint(recipe.size);
    group.position.set(x, 0, z);
    outline.position.set(x, 0, z);
    stage.scene.add(group, outline);
    const letter = 'SML'[recipe.size - 1];
    stage.label(
      `${recipe.name} (${letter})`,
      new THREE.Vector3(x, 0, z + recipe.size / 2 + 0.35),
    );
    const {triangles, meshes, materials} = countTriangles(group);
    lines.push(
      `${recipe.name}: ${Math.round(triangles)} triangles, ${meshes} meshes, ` +
        `${materials} materials`,
    );
  }
  stage.ground(60);
  const width = focus
    ? Math.max(...recipes.map(r => r.size)) + (recipes.length - 1) * 3.8
    : 22;
  stage.frame({
    // `target=x,z` looks at that place, in tiles from the middle.
    target: new THREE.Vector3(
      ...((): [number, number, number] => {
        const [x = 0, z = 0] = (query.get('target') ?? '')
          .split(',')
          .map(Number);
        return [x, focus ? 0.4 : 0, z];
      })(),
    ),
    distance: Number(
      query.get('distance') ?? (focus ? width * 0.95 + 1.6 : 29),
    ),
    pitch: Number(query.get('pitch') ?? (focus ? 32 : GAME_PITCH)),
    yaw: Number(query.get('yaw') ?? (focus ? 28 : 0)),
  });
  return lines.join('\n');
}
