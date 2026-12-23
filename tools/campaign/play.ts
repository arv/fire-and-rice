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
import {LESSON_DEFS} from '../../src/sim/defs/missions.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import {progressOf} from '../../src/sim/systems/objectives.ts';
import {populationOf} from '../../src/sim/systems/population.ts';
import {isDead, type World} from '../../src/sim/world.ts';
import {clock, flag, MINUTE, holdings} from '../sim/report.ts';

const only = flag('only');
const limit = Number(flag('minutes') ?? 90) * MINUTE;
const every = Number(flag('every') ?? 0) * MINUTE;
const check = process.argv.includes('--check');

function town(world: World, seat: number): string {
  const {buildings, stock} = holdings(world, seat);
  let soldiers = 0;
  for (const u of world.units.values()) {
    if (u.owner === seat && !isDead(u) && unitDef(u.kind).soldier) soldiers++;
  }
  const player = world.players[seat]!;
  return (
    `  seat ${seat}: pop ${populationOf(world, seat)}, soldiers ${soldiers}, ` +
    `tier ${player.tier}, prestige ${Math.floor(player.prestige)}` +
    `${player.alive ? '' : ', OUT'}\n    ${buildings}\n` +
    `    store: ${stock}`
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
