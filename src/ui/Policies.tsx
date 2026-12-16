/**
 * The two permanent policy choices (hand-off section 8): the top bar's
 * button, and the sheet it opens. The sheet is a native popover, so the
 * browser opens, closes and layers it. A choice takes two presses, as nothing
 * undoes it. Every player's choices are public and listed under them.
 */
import {For, Index, Show, createMemo, createSignal, type JSX} from 'solid-js';
import {missionAllowsPolicies} from '../sim/defs/missions';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {PolicyId} from '../sim/ids/types';
import {POLICY_NAMES} from './buildLock';
import {Crest} from './Crest';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import './policies.css';
import {
  choicesWaiting,
  chosenPolicies,
  policiesOpen,
  POLICY_CHOICES,
  type PolicyChoice,
} from './policyView';
import {Seal} from './Seal';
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
  const names = (): string[] => chosen().map(p => POLICY_NAMES[p]);
  const choose = (): string | null =>
    waiting() > 0
      ? waiting() > 1
        ? 'Choose policies'
        : 'Choose a policy'
      : null;
  /** Its name. The top bar shows its icon and "Policies", and keeps these
   * words for a screen reader; Menu's list on a small screen shows them. */
  const words = (): string => {
    // The choice first, where the button cannot cut it off.
    const all = [choose(), ...names()].filter(Boolean);
    return all.length > 0 ? all.join(' · ') : 'Policies';
  };
  return (
    <TipButton
      class="policy"
      classList={{waiting: waiting() > 0, absent: absent()}}
      popovertarget={POLICY_SHEET_ID}
      tip={{
        title: 'Policies',
        text:
          names().length > 0
            ? `Chosen: ${names().join(', ')}. ${POLICIES_WORDS}`
            : POLICIES_WORDS,
        note: choose(),
      }}
    >
      <Glyph name="policy" />
      {/* Seen beside the icon on the top bar, where there is room; the
          words are its name. */}
      <span class="name" aria-hidden="true">
        Policies
      </span>
      <span class="words">{words()}</span>
    </TipButton>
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
          Your choice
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
                  <Crest seat={player().id} />{' '}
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
        <h2>
          Policies
          <Seal word="法度" />
        </h2>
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
