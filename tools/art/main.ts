/**
 * The art preview: tier I buildings and units built from the private Synty
 * folder. Run it with tools/art/vite.config.ts. The links along the top set
 * the options below; all of them can be typed too.
 *
 *   ?view=lineup     &tier=1|2|3         &show=units|harbour
 *                    &zoom=34            &labels=0
 *   ?view=buildings  &focus=fort,market  &roof=thatch|shingle|tile
 *   ?view=units      &focus=ashigaru     &turn=35
 *                    &clip=Gallop&time=0.2 (the horse)
 *   ?view=town       &zoom=34            &people=1     &pitch=90
 *   ?view=compare    &distance=34        pack untouched beside painted style
 *   ?view=animals    &clip=Walk&time=0.3
 *   ?view=pieces     &match=^SM_Bld_Roof     raw pieces, for writing recipes
 *   all views        &pitch= &yaw= &distance=
 */
import {loadArtLibrary} from './lib/artLibrary.ts';
import {Stage} from './lib/stage.ts';
import {BUILDING_RECIPES} from './recipes/buildings.ts';
import {showAnimals} from './views/animals.ts';
import {showBuildings} from './views/buildings.ts';
import {showCompare} from './views/compare.ts';
import {showLineup} from './views/lineup.ts';
import {showPieces} from './views/pieces.ts';
import {showTown} from './views/town.ts';
import {showUnits} from './views/units.ts';

const query = new URLSearchParams(location.search);
const status = document.querySelector<HTMLElement>('#status')!;

/** A row of links, one for each choice, the current one marked. */
function links(choices: readonly [label: string, search: string][]): void {
  const row = document.createElement('span');
  for (const [label, search] of choices) {
    const a = document.createElement('a');
    a.textContent = label;
    a.href = `?${search}`;
    if (search === location.search.slice(1)) a.ariaCurrent = 'page';
    row.append(a);
  }
  document.querySelector('nav')!.append(row);
}

function menu(view: string): void {
  links([
    ['Lineup', 'view=lineup'],
    ['All buildings', ''],
    ['Units', 'view=units'],
    ['Animals', 'view=animals'],
    ['Town', 'view=town'],
    ['Painted style', 'view=compare'],
  ]);
  if (view === 'lineup') {
    links([
      ['Buildings at 34', 'view=lineup&zoom=34'],
      ['At 45', 'view=lineup&zoom=45'],
      ['Tier I close', 'view=lineup&tier=1'],
      ['Tier II close', 'view=lineup&tier=2'],
      ['Tier III close', 'view=lineup&tier=3'],
    ]);
    links([
      ['Units at 34', 'view=lineup&show=units&zoom=34'],
      ['At 45', 'view=lineup&show=units&zoom=45'],
      ['Harbour with boat', 'view=lineup&show=harbour'],
    ]);
  }
  if (view === 'compare') {
    links([
      ['Close', 'view=compare'],
      ['Nearer game view', 'view=compare&distance=12'],
      ['Game view', 'view=compare&distance=34'],
      ['Farthest', 'view=compare&distance=55'],
    ]);
  }
  if (view === 'town') {
    const people = query.get('people') ?? '1';
    links(
      [14, 34, 55].map(zoom => [
        `Zoom ${zoom}`,
        `view=town&zoom=${zoom}&people=${people}`,
      ]),
    );
    const zoom = query.get('zoom') ?? '34';
    links(
      ['1', '1.6', '2.2'].map(size => [
        `People ${size}×`,
        `view=town&zoom=${zoom}&people=${size}`,
      ]),
    );
    links([
      ['Straight down', `view=town&zoom=${zoom}&people=${people}&pitch=90`],
    ]);
  } else if (view === 'buildings') {
    links(BUILDING_RECIPES.map(r => [r.name, `focus=${r.key}`]));
  }
}

async function start(): Promise<void> {
  const views: Record<string, typeof showPieces> = {
    buildings: showBuildings,
    lineup: showLineup,
    animals: showAnimals,
    pieces: showPieces,
    town: showTown,
    units: showUnits,
  };
  const name = query.get('view') ?? 'buildings';
  menu(name);
  const library = await loadArtLibrary();
  const canvas = document.querySelector('canvas')!;
  if (name === 'compare') {
    const {summary, stages} = await showCompare(canvas, library, query);
    await library.texturesReady();
    for (const stage of stages) stage.draw();
    status.textContent = summary;
    document.body.dataset['ready'] = 'true';
    return;
  }
  const stage = new Stage(canvas);
  const summary = await (views[name] ?? showBuildings)(stage, library, query);
  await library.texturesReady();
  stage.draw();
  status.textContent = summary;
  document.body.dataset['ready'] = 'true';
}

start().catch((error: unknown) => {
  status.textContent = String(error);
  console.error(error);
});
