/**
 * Finds where a mission's opening buildings can stand on its map: for each
 * wish, the spot nearest the one asked for that the game's own placement
 * rules take, with the ones before it standing.
 *
 *   node tools/campaign/layout.ts kurose 0 "fort:-2:-4,granary:4:-2"
 *
 * The second word is the map's start the spots are counted from. It prints
 * the lines a MissionSetup's `buildings` takes.
 */
import {readFileSync} from 'node:fs';
import {emptyWorld} from '../../src/sim/create.ts';
import {BUILDING_DEFS} from '../../src/sim/defs/buildings.ts';
import {placementProblem} from '../../src/sim/footprint.ts';
import * as B from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {parseMapData} from '../../src/sim/mapFile.ts';
import {placeBuilding} from '../../src/sim/world.ts';

const [file, seat, wishes] = process.argv.slice(2);
const authored = parseMapData(
  JSON.parse(
    readFileSync(
      new URL(`../../src/sim/defs/maps/${file}.map.json`, import.meta.url),
      'utf8',
    ),
  ),
);
const world = emptyWorld(
  {seed: 1, players: authored.starts.map(() => ({kind: PlayerKind.human}))},
  authored.map,
  authored.starts,
);
const home = authored.starts[Number(seat)]!;
console.log(`starts: ${JSON.stringify(authored.starts)}`);
authored.starts.forEach(s =>
  placeBuilding(world, B.headquarters, 0, s.x, s.y, {built: true}),
);

for (const wish of (wishes ?? '').split(',').filter(Boolean)) {
  const [key, dx, dy] = wish.split(':');
  const def = BUILDING_DEFS.find(d => d.key === key);
  if (!def) throw new Error(`no building ${key}`);
  let found: {x: number; y: number; facing: 0 | 1 | 2 | 3} | undefined;
  for (let ring = 0; ring <= 14 && !found; ring++) {
    for (let oy = -ring; oy <= ring && !found; oy++) {
      for (let ox = -ring; ox <= ring && !found; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
        const x = home.x + Number(dx) + ox;
        const y = home.y + Number(dy) + oy;
        for (const facing of [0, 2, 1, 3] as const) {
          const view = {map: world.map, buildings: world.buildings.values()};
          if (!placementProblem(view, 0, def.id, x, y, facing)) {
            found = {x, y, facing};
            break;
          }
        }
      }
    }
  }
  if (!found) {
    console.log(`// nowhere for ${key} near ${dx},${dy}`);
    continue;
  }
  placeBuilding(world, def.id, 0, found.x, found.y, {
    built: true,
    facing: found.facing,
  });
  const facing = found.facing === 0 ? '' : `, facing: ${found.facing}`;
  console.log(
    `{type: B.${key}, dx: ${found.x - home.x}, dy: ${found.y - home.y}${facing}},`,
  );
}
