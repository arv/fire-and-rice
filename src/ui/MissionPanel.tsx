/**
 * A mission on the screen: the checklist that stands at the top left, and the
 * briefing, which a new mission opens on with its clock stopped.
 */
import {For, Show, createMemo, onMount, type JSX} from 'solid-js';
import {MISSION_DEFS, missionDef, type MissionDef} from '../sim/defs/missions';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import './mission.css';
import {
  adviceForNextOnly,
  objectiveRows,
  type ObjectiveRow,
} from './missionView';
import {briefing, mission, setBriefing, speed} from './store';
import {TipButton} from './Tooltip';
import {
  BEGIN_WORDS,
  BRIEFING_WORDS,
  CLOSE_BRIEFING_WORDS,
  TO_MENU_WORDS,
} from './tooltipText';

function useMission(): () => MissionDef | undefined {
  return createMemo(() => {
    const snap = mission();
    return snap ? missionDef(snap.id) : undefined;
  });
}

function Objectives(props: {rows: ObjectiveRow[]}): JSX.Element {
  return (
    <ul class="objectives">
      <For each={props.rows}>
        {row => (
          <li classList={{done: row.done}}>
            <Glyph name={row.done ? 'check' : 'unchecked'} />
            <span>
              {row.label}
              <Show when={row.count}>
                {count => <span class="faint"> {count()}</span>}
              </Show>
              <span class="sr-only">{row.done ? ', done' : ', not yet'}</span>
              <Show when={row.advice}>
                {advice => <small class="faint">{advice()}</small>}
              </Show>
            </span>
          </li>
        )}
      </For>
    </ul>
  );
}

export function MissionPanel(): JSX.Element {
  const def = useMission();
  return (
    <Show when={def()}>
      {d => (
        // Folds away on a click, as the browser does it.
        <details class="mission panel" open aria-live="off">
          <summary>{d().name}</summary>
          <Objectives rows={adviceForNextOnly(objectiveRows(d(), mission()))} />
          <TipButton tip={BRIEFING_WORDS} onClick={() => setBriefing('again')}>
            Read the briefing
          </TipButton>
        </details>
      )}
    </Show>
  );
}

function Briefing(props: {def: MissionDef; hooks: HudHooks}): JSX.Element {
  let dialog!: HTMLDialogElement;
  onMount(() => queueMicrotask(() => dialog.isConnected && dialog.showModal()));
  const first = (): boolean => briefing() === 'start';
  /** However it is closed, the first reading starts the clock. */
  const closed = (): void => {
    const start = first() && speed() === 0;
    setBriefing(null);
    if (start) props.hooks.onSpeed?.(1);
  };
  return (
    <dialog
      ref={dialog}
      class="briefing panel"
      aria-labelledby="briefing-title"
      onClose={closed}
    >
      <p class="faint">
        Mission {(mission()?.id ?? 0) + 1} of {MISSION_DEFS.length}
      </p>
      <h1 id="briefing-title">{props.def.name}</h1>
      <For each={props.def.briefing.split('\n')}>{line => <p>{line}</p>}</For>
      <Objectives rows={objectiveRows(props.def, mission())} />
      <form method="dialog">
        <TipButton
          class="primary"
          type="submit"
          autofocus
          tip={first() ? BEGIN_WORDS : CLOSE_BRIEFING_WORDS}
        >
          {first() ? 'Begin' : 'Back to the map'}
        </TipButton>
        <TipButton tip={TO_MENU_WORDS} onClick={() => props.hooks.onMenu()}>
          Back to the menu
        </TipButton>
      </form>
    </dialog>
  );
}

export function MissionBriefing(props: {hooks: HudHooks}): JSX.Element {
  const def = useMission();
  return (
    <Show when={briefing() && def()}>
      <Briefing def={def()!} hooks={props.hooks} />
    </Show>
  );
}
