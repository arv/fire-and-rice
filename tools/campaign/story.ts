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
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {goodDef, goodEntries} from '../../src/sim/defs/goods.ts';
import {campaignMissions} from '../../src/sim/defs/missions.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import * as Event from '../../src/sim/ids/eventKindEnum.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import {progressOf} from '../../src/sim/systems/objectives.ts';
import {populationOf} from '../../src/sim/systems/population.ts';
import {tickWorld, type PlayerCommand} from '../../src/sim/tick.ts';
import {isDead, type World} from '../../src/sim/world.ts';

const MINUTE = TICKS_PER_SECOND * 60;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}

const only = flag('only');
const limit = Number(flag('minutes') ?? 40) * MINUTE;
const every = Number(flag('every') ?? 0) * MINUTE;
const play = process.argv.includes('--play');

function clock(tick: number): string {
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
  const soldiers = new Map<string, number>();
  for (const u of world.units.values()) {
    if (u.owner !== seat || isDead(u) || !unitDef(u.kind).soldier) continue;
    const key = unitDef(u.kind).key;
    soldiers.set(key, (soldiers.get(key) ?? 0) + 1);
  }
  const list = (m: Map<string, number>): string =>
    [...m].map(([k, n]) => `${k} ${n}`).join(', ');
  const player = world.players[seat]!;
  return (
    `  seat ${seat}: pop ${populationOf(world, seat)}, soldiers [${list(soldiers)}]` +
    `${player.alive ? '' : ', OUT'}${player.lord >= 0 ? `, vassal of ${player.lord}` : ''}\n` +
    `    ${list(buildings)}\n    store: ${list(stock)}`
  );
}

for (const {id, def} of campaignMissions('crow')) {
  if (only && def.key !== only) continue;
  const world = await createWorldAsync({
    seed: Number(flag('seed') ?? def.seed),
    players: def.players.map(p => ({...p})),
    mission: id,
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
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
