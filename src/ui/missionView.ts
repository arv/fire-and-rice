/** What the mission panel and the briefing list. Pure, so that it can be
 * tested without a page. */
import type {MissionSnap} from '../protocol/messages';
import type {MissionDef, MissionObjective} from '../sim/defs/missions';

export interface ObjectiveRow {
  label: string;
  done: boolean;
  /** How far along, as '3 / 8', where there is anything to count. */
  count: string | null;
  /** Shown while the objective is unmet. */
  advice: string | null;
}

/** A tier is a rank, not an amount, and one of one says nothing. An amount
 * that is there but waits for its time would read as done, so it says so. */
function counted(
  objective: MissionObjective,
  progress: {have: number; want: number} | undefined,
): string | null {
  if (!progress || progress.want <= 1 || objective.goal.kind === 'tier') {
    return null;
  }
  // Time to hold out is counted in seconds, and read as what is left.
  if (objective.goal.kind === 'survive') {
    const left = Math.max(0, progress.want - progress.have);
    return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
  }
  const waits =
    objective.goal.notBefore !== undefined && progress.have >= progress.want;
  return waits ? 'enough so far' : `${progress.have} / ${progress.want}`;
}

/** The panel beside the map has room for little, so it keeps the advice for
 * the first objective still unmet. The briefing gives it all. */
export function adviceForNextOnly(rows: ObjectiveRow[]): ObjectiveRow[] {
  const next = rows.findIndex(r => !r.done);
  return rows.map((row, i) => (i === next ? row : {...row, advice: null}));
}

export function objectiveRows(
  def: MissionDef,
  snap: MissionSnap | null,
): ObjectiveRow[] {
  return def.objectives.map((objective, i) => {
    const done = snap?.done[i] === true;
    return {
      label: objective.label,
      done,
      count: done ? null : counted(objective, snap?.progress[i]),
      advice: done ? null : (objective.advice ?? null),
    };
  });
}
