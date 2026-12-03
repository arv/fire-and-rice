/**
 * The two permanent policy choices (hand-off section 8): the top bar's
 * button, and the sheet it opens. The sheet is a native popover, so the
 * browser opens, closes and layers it. A choice takes two presses, as nothing
 * undoes it. Every player's choices are public and listed under them.
 */
import {For, Index, Show, createMemo, createSignal, type JSX} from 'solid-js';
import {SEAT_COLOURS} from '../shared/seatColours';
import {missionAllowsPolicies} from '../sim/defs/missions';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {PolicyId} from '../sim/ids/types';
import {POLICY_NAMES} from './buildLock';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import './policies.css';
import './stack.css';
import {
  choicesWaiting,
  chosenPolicies,
  policiesOpen,
  POLICY_CHOICES,
  type PolicyChoice,
} from './policyView';
import {useMe} from './standing';
import {mission, myPlayerId, players, speed, standstill} from './store';
import {TipButton} from './Tooltip';
import {
  CHOOSE_POLICY_WORDS,
  POLICIES_LOCKED_WORDS,
  POLICIES_WORDS,
  POLICY_EFFECTS,
  POLICY_FOR_GOOD,
  POLICY_TERMS,
  STIPEND_WORDS,
} from './tooltipText';
import {seatLabel} from './vassalView';

/** The sheet's id: whatever else would open it names this in
 * `popovertarget`. */
export const POLICY_SHEET_ID = 'policy-sheet';

export function PolicyButton(): JSX.Element {
  const me = useMe();
  /** A mission without policies keeps the button's place, unseen. */
  const absent = (): boolean => {
    const id = mission()?.id;
    return id !== undefined && !missionAllowsPolicies(id);
  };
  // Its words stay as they are then, and so does the room it takes.
  const waiting = createMemo(() => (absent() ? 0 : choicesWaiting(me())));
  const chosen = createMemo(() => chosenPolicies(me()));
  const words = (): string => {
    const names = chosen().map(p => POLICY_NAMES[p]);
    if (waiting() > 0) {
      return [
        ...names,
        waiting() > 1 ? 'Choose policies' : 'Choose a policy',
      ].join(' · ');
    }
    return names.length > 0 ? names.join(' · ') : 'Policies';
  };
  /** The words at their longest with the policies chosen so far: a choice
   * falling due takes room kept for it, and moves nothing after it. */
  const longest = (): string =>
    absent()
      ? words()
      : [...chosen().map(p => POLICY_NAMES[p]), 'Choose policies'].join(' · ');
  return (
    <span class="stack policy-slot">
      <TipButton
        class="policy"
        classList={{waiting: waiting() > 0, absent: absent()}}
        popovertarget={POLICY_SHEET_ID}
        tip={POLICIES_WORDS}
      >
        <Glyph name="policy" />
        {words()}
      </TipButton>
      <button
        type="button"
        class="policy sizer"
        tabindex="-1"
        aria-hidden="true"
      >
        <Glyph name="policy" />
        {longest()}
      </button>
    </span>
  );
}

function Option(props: {
  choice: PolicyChoice;
  policy: PolicyId;
  hooks: HudHooks;
  asked: PolicyId | null;
  ask: (policy: PolicyId | null) => void;
}): JSX.Element {
  const me = useMe();
  const held = (): PolicyId | 0 => me()?.[props.choice.field] ?? 0;
  const mine = (): boolean => held() === props.policy;
  const open = (): boolean => policiesOpen(me());
  const name = (): string => POLICY_NAMES[props.policy];
  const choose = (): void => {
    props.hooks.onCommand?.({
      kind: CommandKind.choosePolicy,
      policy: props.policy,
    });
    props.ask(null);
  };
  return (
    <li
      class="option"
      classList={{chosen: mine(), passed: held() !== 0 && !mine()}}
    >
      <h4>
        {name()} <span class="faint">{POLICY_TERMS[props.policy]}</span>
      </h4>
      <ul class="effects">
        <For each={POLICY_EFFECTS[props.policy]}>{line => <li>{line}</li>}</For>
      </ul>
      <Show when={mine()}>
        <div class="verdict">
          <Glyph name="check" />
          Your choice, for good
        </div>
      </Show>
      <Show when={held() === 0 && props.hooks.onCommand}>
        <Show
          when={props.asked === props.policy}
          fallback={
            <TipButton
              class="pick"
              inactive={!open()}
              classList={{locked: !open()}}
              tip={{
                title: name(),
                text: CHOOSE_POLICY_WORDS,
                note: open() ? null : POLICIES_LOCKED_WORDS,
              }}
              onClick={() => props.ask(props.policy)}
            >
              Choose {name().toLowerCase()}
            </TipButton>
          }
        >
          <div class="confirm" role="group" aria-label={`Confirm ${name()}`}>
            <strong>{POLICY_FOR_GOOD}</strong>
            <div class="answers">
              <TipButton
                class="yes"
                tip={`Take ${name().toLowerCase()} now.`}
                onClick={choose}
              >
                Yes, {name().toLowerCase()}
              </TipButton>
              <TipButton
                tip="Go back without choosing."
                onClick={() => props.ask(null)}
              >
                Not yet
              </TipButton>
            </div>
          </div>
        </Show>
      </Show>
    </li>
  );
}

/** Every player's choices, which all can see. */
function Everyone(): JSX.Element {
  const colour = (seat: number): string =>
    `#${(SEAT_COLOURS[seat] ?? 0).toString(16).padStart(6, '0')}`;
  return (
    <section>
      <h3>Every player’s choices</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <For each={POLICY_CHOICES}>
              {choice => <th scope="col">{choice.title}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <Index each={players()}>
            {player => (
              <tr>
                <th scope="row">
                  <span
                    class="swatch"
                    style={{background: colour(player().id)}}
                  />{' '}
                  {seatLabel(player().id, myPlayerId())}
                  {player().alive ? '' : ' (beaten)'}
                </th>
                <For each={POLICY_CHOICES}>
                  {choice => {
                    const held = (): PolicyId | 0 => player()[choice.field];
                    return (
                      <td classList={{faint: held() === 0}}>
                        {held() === 0
                          ? 'Not chosen'
                          : POLICY_NAMES[held() as PolicyId]}
                      </td>
                    );
                  }}
                </For>
              </tr>
            )}
          </Index>
        </tbody>
      </table>
    </section>
  );
}

export function PolicySheet(props: {hooks: HudHooks}): JSX.Element {
  const me = useMe();
  // One question at a time, and none left over from the last visit.
  const [asked, ask] = createSignal<PolicyId | null>(null);
  return (
    <div
      id={POLICY_SHEET_ID}
      class="panel policy-sheet"
      popover="auto"
      role="dialog"
      aria-label="Policies"
      onToggle={e => {
        if ((e as ToggleEvent).newState === 'closed') ask(null);
      }}
    >
      <header>
        <h2>Policies</h2>
        <TipButton
          tip="Close this."
          popovertarget={POLICY_SHEET_ID}
          popovertargetaction="hide"
        >
          Close
        </TipButton>
      </header>
      <p class="warning">
        <Glyph name={policiesOpen(me()) ? 'warning' : 'lock'} />
        {policiesOpen(me()) ? POLICY_FOR_GOOD : POLICIES_LOCKED_WORDS}
      </p>
      <For each={POLICY_CHOICES}>
        {choice => (
          <section>
            <h3>{choice.title}</h3>
            <ul class="options">
              <For each={choice.options}>
                {policy => (
                  <Option
                    choice={choice}
                    policy={policy}
                    hooks={props.hooks}
                    asked={asked()}
                    ask={ask}
                  />
                )}
              </For>
            </ul>
          </section>
        )}
      </For>
      <p class="faint">{STIPEND_WORDS}</p>
      {/* Its line is kept while the game runs, so that what is below it
          stays put as the game is paused. */}
      <Show when={props.hooks.onCommand}>
        <p
          class="faint"
          classList={{absent: speed() !== 0 || standstill()}}
          aria-hidden={speed() !== 0 || standstill() ? 'true' : undefined}
        >
          Paused: a choice takes effect when the game runs again.
        </p>
      </Show>
      <Everyone />
    </div>
  );
}
