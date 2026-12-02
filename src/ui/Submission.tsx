/**
 * Submission in the HUD (hand-off section 11): the offers waiting for an
 * answer, and who is whose vassal.
 *
 * An offer is not a passing notice: it stays until it is answered or taken
 * back, and takes no focus. Only its one line is announced (offerNews).
 */
import {For, Index, Show, createMemo, type JSX} from 'solid-js';
import {SEAT_COLOURS} from '../shared/seatColours';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {Owner} from '../sim/ids/types';
import type {HudHooks} from './hooks';
import {myPlayerId, players, speed, standstill} from './store';
import './submission.css';
import {Info, TipButton} from './Tooltip';
import {ACCEPT_WORDS, REFUSE_WORDS, VASSAL_WORDS} from './tooltipText';
import {offersTo, seatLabel, TRIBUTE_PERCENT, ties} from './vassalView';

/** The seat's colour, as its roofs and its marks on the minimap have it. */
function Swatch(props: {seat: Owner}): JSX.Element {
  const colour = (): string =>
    `#${(SEAT_COLOURS[props.seat] ?? 0).toString(16).padStart(6, '0')}`;
  return <span class="swatch" style={{background: colour()}} />;
}

function Offer(props: {from: Owner; hooks: HudHooks}): JSX.Element {
  const answer = (accept: boolean): void =>
    props.hooks.onCommand?.({
      kind: CommandKind.answerSubmission,
      from: props.from,
      accept,
    });
  const title = (): string => `offer-${props.from}`;
  return (
    <section class="panel offer" aria-labelledby={title()}>
      <h2 id={title()}>
        <Swatch seat={props.from} />
        {seatLabel(props.from, myPlayerId())} offers to become your vassal
      </h2>
      <p>
        For two seasons its army and its year’s rice have been under a third of
        yours. As your vassal it stops fighting, except to defend its town from
        other players. It sends you {TRIBUTE_PERCENT}% of its rice harvest and
        counts as defeated. Neither of you can attack the other.
      </p>
      <Show when={props.hooks.onCommand && !standstill()}>
        <div class="answers">
          <TipButton
            class="accept"
            tip={ACCEPT_WORDS}
            onClick={() => answer(true)}
          >
            Accept
          </TipButton>
          <TipButton tip={REFUSE_WORDS} onClick={() => answer(false)}>
            Refuse
          </TipButton>
        </div>
        <p class="faint">
          <Show
            when={speed() === 0}
            fallback="Refused, it may offer again after two more such seasons."
          >
            Paused: your answer takes effect when the game runs again.
          </Show>
        </p>
      </Show>
    </section>
  );
}

export function Offers(props: {hooks: HudHooks}): JSX.Element {
  // By seat, so that a card in place is left alone by the next frame.
  const waiting = createMemo(() => offersTo(players(), myPlayerId()));
  return (
    <For each={waiting()}>
      {from => <Offer from={from} hooks={props.hooks} />}
    </For>
  );
}

/** Who is whose vassal, for the top bar. */
export function Vassals(): JSX.Element {
  const all = createMemo(() => ties(players(), myPlayerId()));
  return (
    <Show when={all().length > 0}>
      <ul class="vassals" aria-label="Vassals">
        {/* By position: each frame's players make new ties, and an open
            tooltip needs its button to stay. */}
        <Index each={all()}>
          {tie => (
            <li>
              <Info tip={VASSAL_WORDS}>
                <Swatch seat={tie().vassal} />
                <Show
                  when={tie().lord === myPlayerId()}
                  fallback={
                    <>
                      {seatLabel(tie().vassal, myPlayerId())} serves{' '}
                      <Swatch seat={tie().lord} />
                      {seatLabel(tie().lord, myPlayerId())}
                    </>
                  }
                >
                  {seatLabel(tie().vassal, myPlayerId())} is your vassal
                </Show>
              </Info>
            </li>
          )}
        </Index>
      </ul>
    </Show>
  );
}
