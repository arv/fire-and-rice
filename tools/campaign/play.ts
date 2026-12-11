/**
 * Every lesson played headless by the stand-in (sim/ai/missionPlayer.ts):
 * when each objective is met and how the mission ends. The story's chapters
 * have their own stand-in and tool (story.ts).
 *
 *   node tools/campaign/play.ts [--only road] [--minutes 90] [--every 10]
 *     [--check]
 *
 * `--every` prints the town that often (minutes), and `--check` runs the
 * sim's invariants once a minute.
 */
import {playMission} from '../../src/sim/ai/missionPlayer.ts';
import {checkInvariants} from '../../src/sim/debug/invariants.ts';
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {goodDef, goodEntries} from '../../src/sim/defs/goods.ts';
import {LESSON_DEFS} from '../../src/sim/defs/missions.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import {progressOf} from '../../src/sim/systems/objectives.ts';
import {populationOf} from '../../src/sim/systems/population.ts';
import {isDead, type World} from '../../src/sim/world.ts';

const MINUTE = TICKS_PER_SECOND * 60;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}

const only = flag('only');
const limit = Number(flag('minutes') ?? 90) * MINUTE;
const every = Number(flag('every') ?? 0) * MINUTE;
const check = process.argv.includes('--check');

function clock(tick: number | undefined): string {
  if (tick === undefined) return 'never';
  const seconds = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function town(world: World, seat: number): string {
  const buildings = new Map<string, number>();
  const stock = new Map<string, number>();
  for (const b of world.buildings.values()) {
    if (b.owner !== seat || b.dead) continue;
    const key =
      buildingDef(b.type).key + (b.state === State.site ? ' (site)' : '');
    buildings.set(key, (buildings.get(key) ?? 0) + 1);
    for (const [good, n] of goodEntries(b.stock)) {
      const name = goodDef(good).key;
      stock.set(name, (stock.get(name) ?? 0) + n);
    }
  }
  let soldiers = 0;
  for (const u of world.units.values()) {
    if (u.owner === seat && !isDead(u) && unitDef(u.kind).soldier) soldiers++;
  }
  const list = (m: Map<string, number>): string =>
    [...m].map(([k, n]) => `${k} ${n}`).join(', ');
  const player = world.players[seat]!;
  return (
    `  seat ${seat}: pop ${populationOf(world, seat)}, soldiers ${soldiers}, ` +
    `tier ${player.tier}, prestige ${Math.floor(player.prestige)}` +
    `${player.alive ? '' : ', OUT'}\n    ${list(buildings)}\n` +
    `    store: ${list(stock)}`
  );
}

// The lessons come first in the missions, so their place is their id.
for (const [id, def] of LESSON_DEFS.entries()) {
  if (only && def.key !== only) continue;
  const run = await playMission(id);
  const {world} = run;
  let broken = '';
  while (world.outcome.state !== Match.over && world.tick < limit) {
    run.step();
    if (check && world.tick % MINUTE === 0 && !broken) {
      const report = checkInvariants(world);
      if (report.violations.length > 0) {
        broken = `${clock(world.tick)} ${report.violations.join('; ')}`;
      }
    }
    if (every && world.tick % every === 0) {
      console.log(clock(world.tick));
      for (const p of world.players) console.log(town(world, p.id));
    }
  }
  const {state, winner} = world.outcome;
  const end =
    state !== Match.over
      ? 'still going'
      : winner === 0
        ? 'WON'
        : `LOST to ${winner}`;
  console.log(`${def.key}: ${end} at ${clock(world.tick)}`);
  def.objectives.forEach((o, i) => {
    const {have, want} = progressOf(world, o.goal);
    console.log(
      `  ${clock(run.metAt[i]).padStart(6)}  ${o.label} (${have}/${want})`,
    );
  });
  if (broken) console.log(`  INVARIANTS: ${broken}`);
  if (state !== Match.over || winner !== 0) {
    for (const p of world.players) console.log(town(world, p.id));
  }
}
