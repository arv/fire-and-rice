/**
 * Whose eyes a replay is watched through: any seat's, the computers'
 * included, with the fog of war that seat had or with none. It stands where
 * a live match has its build menu.
 */
import {For, type JSX} from 'solid-js';
import {SEAT_COLOURS} from '../shared/seatColours';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import type {HudHooks} from './hooks';
import {myPlayerId, players, replayFog} from './store';
import {TipButton} from './Tooltip';
import {REPLAY_FOG_WORDS, WATCH_AS_WORDS} from './tooltipText';
import './watchPanel.css';

const colour = (seat: number): string =>
  `#${(SEAT_COLOURS[seat] ?? 0).toString(16).padStart(6, '0')}`;

export function WatchPanel(props: {
  watch: NonNullable<HudHooks['watch']>;
}): JSX.Element {
  /** Not "You" for whoever is watched, as the panels have it: the buttons
   * must keep their names as the watcher goes from one to the next. */
  const who = (seat: number, ai: boolean): string =>
    seat === props.watch.recorder
      ? 'You'
      : `Player ${seat + 1}${ai ? ' (computer)' : ''}`;
  return (
    <section class="watch panel" aria-label="Watching">
      <span class="faint">Watch as</span>
      <div class="segmented" role="group" aria-label="Watch as">
        <For each={players().map(p => p.id)}>
          {seat => (
            <TipButton
              aria-pressed={myPlayerId() === seat}
              tip={WATCH_AS_WORDS}
              onClick={() => props.watch.as(seat)}
            >
              <i class="swatch" style={{background: colour(seat)}} />
              {who(seat, players()[seat]?.kind === PlayerKind.ai)}
            </TipButton>
          )}
        </For>
      </div>
      <TipButton
        aria-pressed={replayFog()}
        tip={REPLAY_FOG_WORDS}
        onClick={() => props.watch.fog(!replayFog())}
      >
        Fog of war
      </TipButton>
    </section>
  );
}
