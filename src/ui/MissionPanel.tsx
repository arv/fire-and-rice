/**
 * A mission on the screen: the checklist that stands at the top left, and the
 * briefing, which a new mission opens on with its clock stopped.
 */
import {For, Index, Show, createMemo, type JSX} from 'solid-js';
import {
  CAMPAIGN_DEFS,
  campaignOf,
  chapterOf,
  missionDef,
  type MissionDef,
} from '../sim/defs/missions';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import './mission.css';
import {
  adviceForNextOnly,
  objectiveRows,
  type ObjectiveRow,
} from './missionView';
import './stack.css';
import {openModalOnMount} from './openModal';
import {briefing, mission, setBriefing, speed} from './store';
import {storyOf, type ChapterStory} from './story/crow';
import {ChapterPlate} from './story/StoryArt';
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
      {d => {
        const rows = (): ObjectiveRow[] => objectiveRows(d(), mission());
        /** The list as it reads while objective `k` is the next. */
        const whileNext = (k: number): ObjectiveRow[] =>
          rows().map((row, i) => ({
            ...row,
            advice: i === k ? (d().objectives[i]?.advice ?? null) : null,
          }));
        return (
          // Folds away on a click, as the browser does it.
          <details class="mission panel" open aria-live="off">
            <summary>{d().name}</summary>
            {/* The advice goes with the next objective. The list is laid
                out unseen as it reads with each one next, so that it is
                as tall as the tallest of them, and what is below it does
                not move as an objective is met. */}
            <div class="stack">
              <Objectives rows={adviceForNextOnly(rows())} />
              <Index each={rows()}>
                {(_, k) => (
                  <div class="sizer" aria-hidden="true">
                    <Objectives rows={whileNext(k)} />
                  </div>
                )}
              </Index>
            </div>
            <TipButton
              tip={BRIEFING_WORDS}
              onClick={() => setBriefing('again')}
            >
              Read the briefing
            </TipButton>
          </details>
        );
      }}
    </Show>
  );
}

function Briefing(props: {def: MissionDef; hooks: HudHooks}): JSX.Element {
  let dialog!: HTMLDialogElement;
  openModalOnMount(() => dialog);
  const first = (): boolean => briefing() === 'start';
  /** However it is closed, the first reading starts the clock. */
  const closed = (): void => {
    const start = first() && speed() === 0;
    setBriefing(null);
    if (start) props.hooks.onSpeed?.(1);
  };
  const story = (): ChapterStory | null => storyOf(props.def.key);
  /** 'Chapter 2 of 5 · The hollow, in the snow', or 'Mission 3 of 6'. */
  const place = (): string => {
    const {chapter, of} = chapterOf(mission()?.id ?? 0);
    const told = story();
    return told
      ? `Chapter ${chapter} of ${of} · ${told.place}`
      : `Mission ${chapter} of ${of}`;
  };
  const campaign = (): string =>
    CAMPAIGN_DEFS.find(c => c.key === campaignOf(props.def))!.name;
  return (
    <dialog
      ref={dialog}
      class="briefing panel paper"
      classList={{story: !!story()}}
      aria-labelledby="briefing-title"
      onClose={closed}
    >
      <Show when={story()}>
        {told => <ChapterPlate missionKey={props.def.key} seal={told().seal} />}
      </Show>
      <p class="faint">
        <Show when={story()}>{campaign()} · </Show>
        {place()}
      </p>
      <h1 id="briefing-title">{props.def.name}</h1>
      <Show when={story()}>
        {told => (
          <div class="telling">
            <For each={told().intro}>{line => <p>{line}</p>}</For>
          </div>
        )}
      </Show>
      <For each={props.def.briefing.split('\n')}>{line => <p>{line}</p>}</For>
      <Objectives rows={objectiveRows(props.def, mission())} />
      <Show when={props.def.fails?.length}>
        <h2>It is lost if</h2>
        <ul class="fails">
          <For each={props.def.fails}>{fail => <li>{fail.label}</li>}</For>
        </ul>
      </Show>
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
