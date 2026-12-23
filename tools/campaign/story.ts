/**
 * The story's chapters played headless, to see what happens in each: with
 * the player doing nothing, or with a stand-in's orders (--play).
 *
 *   node tools/campaign/story.ts [--only crow-raid] [--minutes 12] [--play]
 *     [--every 1] [--seed 7]
 */
import {standIn} from '../../src/sim/ai/storyPlayer.ts';
import {AiSeats} from '../../src/sim/aiSeats.ts';
import {createWorldAsync} from '../../src/sim/create.ts';
import {checkInvariants} from '../../src/sim/debug/invariants.ts';
import {campaignMissions, missionConfig} from '../../src/sim/defs/missions.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as Event from '../../src/sim/ids/eventKindEnum.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import {progressOf} from '../../src/sim/systems/objectives.ts';
import {populationOf} from '../../src/sim/systems/population.ts';
import {tickWorld, type PlayerCommand} from '../../src/sim/tick.ts';
import {isDead, type World} from '../../src/sim/world.ts';
import {clock, flag, MINUTE, holdings, listed} from '../sim/report.ts';

const only = flag('only');
const limit = Number(flag('minutes') ?? 40) * MINUTE;
const every = Number(flag('every') ?? 0) * MINUTE;
const play = process.argv.includes('--play');

function town(world: World, seat: number): string {
  const {buildings, stock} = holdings(world, seat);
  const soldiers = new Map<string, number>();
  for (const u of world.units.values()) {
    if (u.owner !== seat || isDead(u) || !unitDef(u.kind).soldier) continue;
    const key = unitDef(u.kind).key;
    soldiers.set(key, (soldiers.get(key) ?? 0) + 1);
  }
  const player = world.players[seat]!;
  return (
    `  seat ${seat}: pop ${populationOf(world, seat)}, soldiers [${listed(soldiers)}]` +
    `${player.alive ? '' : ', OUT'}${player.lord >= 0 ? `, vassal of ${player.lord}` : ''}\n` +
    `    ${buildings}\n    store: ${stock}`
  );
}

for (const {id, def} of campaignMissions('crow')) {
  if (only && def.key !== only) continue;
  const world = await createWorldAsync({
    ...missionConfig(id),
    seed: Number(flag('seed') ?? def.seed),
    adminEnabled: false,
  });
  const start = world.tick;
  const rivals = new AiSeats(world);
  const me = play ? standIn(def.key, world) : null;
  const metAt: (number | undefined)[] = def.objectives.map(() => undefined);
  let broken = '';
  console.log(`== ${def.key}${play ? ' (played)' : ' (nobody playing)'}`);
  while (world.outcome.state !== Match.over && world.tick - start < limit) {
    const commands: PlayerCommand[] = rivals.decide(world);
    for (const cmd of me?.(world) ?? []) commands.push({playerId: 0, cmd});
    tickWorld(world, commands);
    for (const e of world.pendingEvents) {
      if (e.kind === Event.story) {
        console.log(`  ${clock(world.tick - start)} story line ${e.line}`);
      }
      if (e.kind === Event.submissionOffered) {
        console.log(
          `  ${clock(world.tick - start)} seat ${e.from} offers its oath`,
        );
      }
    }
    world.objectivesDone.forEach((done, i) => {
      if (done) metAt[i] ??= world.tick - start;
    });
    world.pendingEvents.length = 0;
    world.pendingDeltas.length = 0;
    if ((world.tick - start) % MINUTE === 0 && !broken) {
      const report = checkInvariants(world);
      if (report.violations.length > 0) {
        broken = `${clock(world.tick - start)} ${report.violations.join('; ')}`;
      }
    }
    if (every && (world.tick - start) % every === 0) {
      console.log(clock(world.tick - start));
      for (const p of world.players) console.log(town(world, p.id));
    }
  }
  const {state, winner} = world.outcome;
  const end =
    state !== Match.over ? 'still going' : winner === 0 ? 'WON' : 'LOST';
  console.log(`${def.key}: ${end} at ${clock(world.tick - start)}`);
  def.objectives.forEach((o, i) => {
    const {have, want} = progressOf(world, o.goal);
    const at = metAt[i] === undefined ? 'never' : clock(metAt[i]);
    console.log(`  ${at.padStart(6)}  ${o.label} (${have}/${want})`);
  });
  if (broken) console.log(`  INVARIANTS: ${broken}`);
  for (const p of world.players) console.log(town(world, p.id));
}
