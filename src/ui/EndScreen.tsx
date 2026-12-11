/**
 * The end of the match (hand-off section 11): win or loss, how it went, and
 * the ways on. It also comes up for a seat that is out while the others
 * fight on. Closing it leaves the map, all of it now in view, and the top
 * bar's menu keeps an item that brings it back. The statistics open over it, as a
 * second modal dialog: Escape and Back close that one and leave this.
 *
 * Also the question asked before a surrender.
 */
import {For, Show, createMemo, createSignal, type JSX} from 'solid-js';
import {missionDef, nextMissionId} from '../sim/defs/missions';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import {NO_ID, type Owner} from '../sim/ids/types';
import {Crest} from './Crest';
import './endScreen.css';
import {endView, lostByRule, type EndView} from './endView';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import {openModalOnMount} from './openModal';
import {Seal} from './Seal';
import {StatisticsPages} from './Statistics';
import {finalFigures, matchTotals, short, type MatchTotals} from './statsView';
import {
  endClosed,
  mission,
  myPlayerId,
  outcome,
  players,
  setEndClosed,
  simTick,
  speed,
  stats,
} from './store';
import {storyOf, type ChapterStory} from './story/crow';
import {Info, TipButton} from './Tooltip';
import {
  KEEP_PLAYING_WORDS,
  LOOK_WORDS,
  NEXT_MISSION_WORDS,
  REPLAY_WAITS,
  RESULT_BACK_WORDS,
  RETRY_MISSION_WORDS,
  STATISTICS_END_WORDS,
  SURRENDER_CONFIRM_WORDS,
  TO_MENU_WORDS,
  TOTAL_ARMY_WORDS,
  TOTAL_GOODS_WORDS,
  TOTAL_KILLED_WORDS,
  TOTAL_LOST_WORDS,
  TOTAL_PEOPLE_WORDS,
  TOTAL_RICE_WORDS,
  WATCH_REPLAY_WORDS,
} from './tooltipText';

/** The seal by the end screen's title: victory (shō) and defeat (hai). A
 * match with no winner has none. */
const END_SEALS: Readonly<Record<string, string>> = {
  Victory: '勝',
  Defeat: '敗',
};

/** What the end screen has to say, if anything. */
export function useEnd(): () => EndView | null {
  return createMemo(() => {
    const def = missionDef(mission()?.id ?? NO_ID);
    return endView(
      outcome(),
      players(),
      myPlayerId(),
      simTick(),
      !!def?.objectives.length,
      {
        since: def?.startTick,
        names: def?.players.map(p => p.name),
        lostBy: lostByRule(def?.fails, players()),
      },
    );
  });
}

/** A seat's army and rice from the match's history, which shows every
 * seat's once the match is over or the watcher is out of it. */
function Figures(props: {seat: Owner}): JSX.Element {
  const figures = createMemo(() => finalFigures(stats(), props.seat));
  const shown = (of: 'army' | 'riceYear'): string => {
    const f = figures();
    return f ? short(f[of]) : '–';
  };
  return (
    <>
      <td class="number">{shown('army')}</td>
      <td class="number">{shown('riceYear')}</td>
    </>
  );
}

/** The watching seat's match in six figures. It holds their places with
 * dashes until the history has them. */
function Totals(): JSX.Element {
  const totals = createMemo(() => matchTotals(stats(), myPlayerId()));
  const figure = (
    name: string,
    of: keyof MatchTotals,
    tip: string,
  ): JSX.Element => (
    <div>
      <dt>
        <Info tip={tip}>{name}</Info>
      </dt>
      <dd>{totals() ? short(totals()![of]) : '–'}</dd>
    </div>
  );
  return (
    <dl class="totals">
      {figure('Goods made', 'goods', TOTAL_GOODS_WORDS)}
      {figure('Rice harvested', 'rice', TOTAL_RICE_WORDS)}
      {figure('Peak population', 'peakPopulation', TOTAL_PEOPLE_WORDS)}
      {figure('Largest army', 'peakArmy', TOTAL_ARMY_WORDS)}
      {figure('Soldiers killed', 'killed', TOTAL_KILLED_WORDS)}
      {figure('Soldiers lost', 'lost', TOTAL_LOST_WORDS)}
    </dl>
  );
}

/** The statistics window's pages over the end screen, for the whole match:
 * the history stays with the screen after the sim stops or the room goes. */
function Report(props: {hooks: HudHooks; onClose: () => void}): JSX.Element {
  let dialog!: HTMLDialogElement;
  openModalOnMount(() => dialog);
  return (
    <dialog
      ref={dialog}
      class="report panel"
      aria-labelledby="report-title"
      onClose={() => props.onClose()}
    >
      <header>
        <h1 id="report-title">
          Statistics
          <Seal word="帳" />
        </h1>
        <form method="dialog">
          <TipButton
            class="primary"
            type="submit"
            autofocus
            tip={{title: 'Back', shortcut: 'Esc', text: RESULT_BACK_WORDS}}
          >
            Back
          </TipButton>
          <TipButton
            type="button"
            tip={TO_MENU_WORDS}
            onClick={() => props.hooks.onMenu()}
          >
            Back to the menu
          </TipButton>
        </form>
      </header>
      <div class="window-body">
        <StatisticsPages first="Towns" />
      </div>
    </dialog>
  );
}

function End(props: {end: () => EndView; hooks: HudHooks}): JSX.Element {
  let dialog!: HTMLDialogElement;
  openModalOnMount(() => dialog);
  const [reading, setReading] = createSignal(false);
  const over = (): boolean => props.end().stage === 'over';
  const waits = (): boolean => !over() && !!props.hooks.replayWaits;
  /** What the story has to say of how its chapter ended. */
  const story = (): ChapterStory | null =>
    storyOf(missionDef(mission()?.id ?? NO_ID)?.key);
  const telling = (): readonly string[] => {
    const told = story();
    if (!told || !over()) return [];
    return props.end().title === 'Victory' ? told.won : [told.lost];
  };
  /** A mission's way on: the next one after a win, or this one again. */
  const onward = createMemo(() => {
    const id = mission()?.id;
    if (id === undefined || !props.hooks.onPlayMission) return null;
    if (props.end().title !== 'Victory') {
      return {id, name: 'Try again', tip: RETRY_MISSION_WORDS};
    }
    const next = nextMissionId(id);
    return next === undefined
      ? null
      : {
          id: next,
          name: story() ? 'Next chapter' : 'Next mission',
          tip: NEXT_MISSION_WORDS,
        };
  });
  return (
    <>
      <dialog
        ref={dialog}
        class="end panel"
        classList={{won: props.end().title === 'Victory'}}
        aria-labelledby="end-title"
        aria-describedby="end-reason"
        onClose={() => setEndClosed(props.end().stage)}
      >
        <h1 id="end-title">
          {props.end().title}
          <Seal word={END_SEALS[props.end().title]} />
        </h1>
        <p id="end-reason">{props.end().reason}</p>
        <Show when={telling().length > 0}>
          <div class="telling">
            <For each={telling()}>{line => <p>{line}</p>}</For>
          </div>
        </Show>
        <Show when={props.end().length}>
          {length => <p class="faint">The match lasted {length()}.</p>}
        </Show>
        <Totals />
        <table>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">Outcome</th>
              <th scope="col" class="number">
                Army
              </th>
              <th scope="col" class="number">
                Rice a year
              </th>
              <th scope="col" class="number">
                Prestige
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.end().rows}>
              {row => (
                <tr>
                  <th scope="row">
                    <Crest seat={row.seat} />
                    {row.name}
                  </th>
                  <td>{row.fate}</td>
                  <Figures seat={row.seat} />
                  <td class="number">{row.prestige}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
        <form method="dialog">
          <Show when={onward()}>
            {way => (
              <TipButton
                class="primary"
                type="button"
                autofocus
                tip={way().tip}
                onClick={() => props.hooks.onPlayMission?.(way().id)}
              >
                {way().name}
              </TipButton>
            )}
          </Show>
          <TipButton
            classList={{primary: !onward()}}
            type="button"
            autofocus={!onward()}
            tip={TO_MENU_WORDS}
            onClick={() => props.hooks.onMenu()}
          >
            Back to the menu
          </TipButton>
          <Show when={props.hooks.onWatchReplay}>
            <TipButton
              type="button"
              inactive={waits()}
              tip={{
                text: WATCH_REPLAY_WORDS,
                note: waits() ? REPLAY_WAITS : null,
              }}
              onClick={() => props.hooks.onWatchReplay?.()}
            >
              Watch replay
            </TipButton>
          </Show>
          <TipButton
            type="button"
            tip={STATISTICS_END_WORDS}
            onClick={() => setReading(true)}
          >
            <Glyph name="statistics" />
            Statistics
          </TipButton>
          <TipButton type="submit" tip={LOOK_WORDS}>
            {over() ? 'Look at the map' : 'Keep watching'}
          </TipButton>
        </form>
      </dialog>
      <Show when={reading()}>
        <Report hooks={props.hooks} onClose={() => setReading(false)} />
      </Show>
    </>
  );
}

export function EndScreen(props: {hooks: HudHooks}): JSX.Element {
  const end = useEnd();
  const open = createMemo(() => {
    const stage = end()?.stage;
    return stage && endClosed() !== stage ? stage : null;
  });
  // Keyed by the stage, so that the decision opens it anew for a seat that
  // had closed it while the others fought on.
  return (
    <Show when={open()} keyed>
      {_stage => <End end={() => end()!} hooks={props.hooks} />}
    </Show>
  );
}

export const SURRENDER_DIALOG = 'surrender-dialog';

/** Opened by the top bar's menu, and closed, by the browser. */
export function SurrenderDialog(props: {hooks: HudHooks}): JSX.Element {
  const surrender = (): void => {
    props.hooks.onCommand?.({kind: CommandKind.surrender});
    // A paused world would sit on the order.
    if (speed() === 0) props.hooks.onSpeed?.(1);
  };
  return (
    <dialog
      id={SURRENDER_DIALOG}
      class="confirm panel"
      aria-labelledby="surrender-title"
    >
      <h1 id="surrender-title">Surrender?</h1>
      <p>{SURRENDER_CONFIRM_WORDS}</p>
      <form method="dialog">
        <TipButton type="submit" autofocus tip={KEEP_PLAYING_WORDS}>
          Keep playing
        </TipButton>
        <TipButton
          class="danger"
          type="submit"
          tip="Give up the match now."
          onClick={surrender}
        >
          Surrender
        </TipButton>
      </form>
    </dialog>
  );
}
