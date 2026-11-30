/**
 * Every design side by side, for comparing them.
 *
 *   ?view=lineup                    all buildings, a row for each tier
 *   ?view=lineup&tier=2             one tier, up close
 *   ?view=lineup&show=units         every unit and job, at true scale
 *   ?view=lineup&show=harbour       the harbour with the boat in its berth
 *
 * All of them are seen through the game's camera. `zoom` is its distance in
 * tiles (the game is judged at 34 to 45) and `labels=0` hides the names.
 */
import * as THREE from 'three';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import type {Stage} from '../lib/stage.ts';
import {GAME_PITCH} from '../lib/stage.ts';
import {buildUnit} from '../lib/unit.ts';
import {METRES_PER_TILE} from '../recipes/types.ts';
import {SOLDIER_RECIPES, WORKER_RECIPES} from '../recipes/units.ts';
import {footprint, placed, TEAM_BLUE} from './buildings.ts';
import {buildBoat, buildPackHorse, mooredBoat, recipeFor} from './fleet.ts';

/** The hand-off's tiers (docs/rebuild/handoff.md, section 6). */
const TIERS: readonly {name: string; keys: readonly string[]}[] = [
  {
    name: 'Tier I',
    keys: [
      'headquarters',
      'woodcutter',
      'charcoalKiln',
      'quarry',
      'ricePaddy',
      'fishery',
      'market',
      'shrine',
      'watchtower',
      'fort',
    ],
  },
  {
    name: 'Tier II',
    keys: [
      'forester',
      'ironSandPit',
      'tatara',
      'smithy',
      'granary',
      'sakeBrewery',
      'stable',
      'scribeHouse',
      'temple',
      'castle',
    ],
  },
  {
    name: 'Tier III',
    keys: [
      'swordsmith',
      'powderMill',
      'harbour',
      'teaPlantation',
      'teaHouse',
      'castleTown',
    ],
  },
];

type Say = (text: string, x: number, z: number) => void;

/** One row of buildings, centred on x = 0. */
async function row(
  stage: Stage,
  library: ArtLibrary,
  say: Say,
  keys: readonly string[],
  z: number,
  gap: number,
): Promise<number> {
  const recipes = keys.map(recipeFor);
  const width =
    recipes.reduce((sum, r) => sum + r.size, 0) + gap * (recipes.length - 1);
  let x = -width / 2;
  for (const [i, recipe] of recipes.entries()) {
    const middle = x + recipe.size / 2;
    const group = await placed(library, recipe);
    const outline = footprint(recipe.size);
    group.position.set(middle, 0, z);
    outline.position.set(middle, 0, z);
    stage.scene.add(group, outline);
    // Every other name a line lower, so that neighbours do not collide.
    say(recipe.name, middle, z + recipe.size / 2 + (i % 2 ? 0.9 : 0.35));
    x += recipe.size + gap;
  }
  return width;
}

async function buildings(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
  say: Say,
): Promise<{distance: number; z: number; text: string}> {
  const only = Number(query.get('tier') ?? 0);
  const tier = TIERS[only - 1];
  if (tier) {
    // Two rows, so that the buildings can be seen close.
    const half = Math.ceil(tier.keys.length / 2);
    const widths = [
      await row(stage, library, say, tier.keys.slice(0, half), -2.2, 1),
      await row(stage, library, say, tier.keys.slice(half), 2.6, 1),
    ];
    return {
      // Never so near that a large building runs off the view.
      distance: Math.max(15.5, Math.max(...widths) * 1.12 + 2),
      z: 0.5,
      text: `${tier.name} buildings.`,
    };
  }
  for (const [i, {name, keys}] of TIERS.entries()) {
    const z = (i - 1) * 5.6;
    const width = await row(stage, library, say, keys, z, 1.3);
    say(name, -width / 2 - 1.7, z);
  }
  return {
    distance: 34,
    z: 0.6,
    text: 'All buildings: tier I at the back, III in front.',
  };
}

async function units(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
  say: Say,
): Promise<{distance: number; z: number; text: string}> {
  const turn = (Number(query.get('turn') ?? 20) * Math.PI) / 180;
  const stand = (unit: THREE.Group, name: string, x: number, z: number) => {
    unit.position.set(x, 0, z);
    unit.rotation.y = turn;
    stage.scene.add(unit);
    say(name, x, z + 0.55);
  };
  const person = async (
    recipe: (typeof WORKER_RECIPES)[number],
  ): Promise<THREE.Group> => {
    const unit = await buildUnit(library, recipe, TEAM_BLUE);
    unit.scale.setScalar(1 / METRES_PER_TILE);
    return unit;
  };
  const perRow = 8;
  const rows = Math.ceil(WORKER_RECIPES.length / perRow);
  for (const [i, recipe] of WORKER_RECIPES.entries()) {
    stand(
      await person(recipe),
      recipe.name,
      ((i % perRow) - (perRow - 1) / 2) * 3.4,
      (Math.floor(i / perRow) - rows / 2) * 2.8,
    );
  }
  const z = (rows / 2) * 2.8 + 0.8;
  for (const [i, recipe] of SOLDIER_RECIPES.entries()) {
    stand(await person(recipe), recipe.name, (i - 2) * 4.2, z);
  }
  const horse = await buildPackHorse(library);
  horse.scale.setScalar(1 / METRES_PER_TILE);
  stand(horse, 'Pack horse', 4.2, z);
  const boat = await buildBoat(library, TEAM_BLUE);
  boat.scale.setScalar(1 / METRES_PER_TILE);
  boat.position.set(8.4, 0, z);
  stage.scene.add(boat);
  say('Boat', 8.4, z + 0.55);
  return {
    distance: 34,
    z: 0.6,
    text: 'Every job, then soldiers, pack horse and boat, at true scale.',
  };
}

async function harbour(
  stage: Stage,
  library: ArtLibrary,
  say: Say,
): Promise<{distance: number; z: number; text: string}> {
  const group = await placed(library, recipeFor('harbour'));
  stage.scene.add(group, footprint(3));
  const {boat, past, length} = await mooredBoat(library, TEAM_BLUE);
  stage.scene.add(boat);
  say('Harbour with the boat in its berth', 0, 1.9);
  return {
    distance: 8,
    z: 0.15,
    text:
      `Boat ${length.toFixed(2)} m long; it sticks ${past.toFixed(2)} m ` +
      'past the open end of the berth.',
  };
}

export async function showLineup(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const labels = query.get('labels') !== '0';
  const say: Say = (text, x, z) => {
    if (labels) stage.label(text, new THREE.Vector3(x, 0, z));
  };
  const show = query.get('show');
  const made =
    show === 'units'
      ? await units(stage, library, query, say)
      : show === 'harbour'
        ? await harbour(stage, library, say)
        : await buildings(stage, library, query, say);
  stage.ground(80);
  const distance = Number(query.get('zoom') ?? made.distance);
  const pitch = Number(query.get('pitch') ?? GAME_PITCH);
  stage.frame({
    target: new THREE.Vector3(
      Number(query.get('x') ?? 0),
      0,
      Number(query.get('z') ?? made.z),
    ),
    distance,
    pitch,
    yaw: Number(query.get('yaw') ?? 0),
  });
  return `${made.text} Camera ${+distance.toFixed(1)} tiles at ${pitch}°.`;
}
