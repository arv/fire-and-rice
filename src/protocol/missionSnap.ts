/** The mission block of a structural frame. */
import {missionDef} from '../sim/defs/missions';
import {progressOf} from '../sim/systems/objectives';
import type {World} from '../sim/world';
import type {MissionSnap} from './messages';

export function missionSnap(world: World): MissionSnap | undefined {
  const def = missionDef(world.missionId);
  if (!def) return undefined;
  return {
    id: world.missionId,
    done: [...world.objectivesDone],
    progress: def.objectives.map(o => progressOf(world, o.goal)),
  };
}
