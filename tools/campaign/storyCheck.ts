/**
 * What stands idle when a chapter of the story opens: every building a
 * chapter sets down should have its worker and a door that can be reached.
 *
 *   node tools/campaign/storyCheck.ts
 */
import {AiSeats} from '../../src/sim/aiSeats.ts';
import {createWorldAsync} from '../../src/sim/create.ts';
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {campaignMissions} from '../../src/sim/defs/missions.ts';
import {seconds} from '../../src/sim/defs/time.ts';
import * as Status from '../../src/sim/ids/buildingStatusEnum.ts';
import {NO_ID} from '../../src/sim/ids/types.ts';
import {tickWorld} from '../../src/sim/tick.ts';

for (const {id, def} of campaignMissions('crow')) {
  const world = await createWorldAsync({
    seed: def.seed,
    players: def.players.map(p => ({...p})),
    mission: id,
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
    adminEnabled: false,
  });
  const rivals = new AiSeats(world);
  const until = world.tick + seconds(100);
  while (world.tick < until) {
    tickWorld(world, rivals.decide(world));
    world.pendingEvents.length = 0;
    world.pendingDeltas.length = 0;
  }
  const idle: string[] = [];
  for (const b of world.buildings.values()) {
    const d = buildingDef(b.type);
    const home = world.starts[b.owner]!;
    const at = `${d.key} of seat ${b.owner} at ${b.x - home.x},${b.y - home.y}`;
    if (b.status === Status.unreachable) idle.push(`${at}: unreachable`);
    else if (d.workers > 0 && b.workerId === NO_ID && !b.paused) {
      idle.push(`${at}: no worker (status ${b.status})`);
    }
  }
  console.log(`${def.key}: ${idle.length === 0 ? 'all manned' : ''}`);
  for (const line of idle) console.log(`  ${line}`);
}
