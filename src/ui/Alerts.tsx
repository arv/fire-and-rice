/**
 * The notice cards. A click goes to the place. Each leaves by itself: the
 * style sheet fades it, holding still while the pointer is over the cards,
 * and the end of that fade takes it off the list. A card that leaves keeps
 * its place, unseen, while there are cards below it (alertView.ts), so that
 * none of them moves.
 */
import {For, Show, type JSX} from 'solid-js';
import './alerts.css';
import {alerts, dismissAlert, type AlertSlot} from './alertView';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import {POLICY_SHEET_ID} from './Policies';
import {TipButton} from './Tooltip';

function Card(props: {slot: AlertSlot; hooks: HudHooks}): JSX.Element {
  const alert = (): AlertSlot['card'] => props.slot.card;
  return (
    <li
      class={`panel alert ${alert().tone}`}
      onAnimationEnd={() => dismissAlert(props.slot)}
    >
      <TipButton
        class="go"
        // This card also opens the sheet where the choice is made.
        popovertarget={alert().key === 'policy' ? POLICY_SHEET_ID : undefined}
        tip={alert().key === 'policy' ? 'Choose them.' : 'Go there.'}
        onClick={() => {
          const {at} = alert();
          if (at) props.hooks.onJump(at.x, at.y, at.buildingId);
        }}
      >
        <Glyph name={alert().glyph} />
        <span>
          <strong>{alert().title}</strong>
          <span class="faint">{alert().text}</span>
        </span>
      </TipButton>
      <TipButton
        class="dismiss"
        aria-label={`Dismiss: ${alert().title}`}
        tip="Put this notice away."
        onClick={() => dismissAlert(props.slot)}
      >
        <Glyph name="close" />
      </TipButton>
    </li>
  );
}

/** The place of a card that has gone, as tall as it was. */
function Gone(props: {slot: AlertSlot}): JSX.Element {
  return (
    <li class={`panel alert gone ${props.slot.card.tone}`} aria-hidden="true">
      <span class="go">
        <Glyph name={props.slot.card.glyph} />
        <span>
          <strong>{props.slot.card.title}</strong>
          <span class="faint">{props.slot.card.text}</span>
        </span>
      </span>
      <span class="dismiss">
        <Glyph name="close" />
      </span>
    </li>
  );
}

export function Alerts(props: {hooks: HudHooks}): JSX.Element {
  return (
    <ul class="alerts" aria-label="Notices">
      <For each={alerts()}>
        {slot => (
          <Show when={!slot.gone} fallback={<Gone slot={slot} />}>
            <Card slot={slot} hooks={props.hooks} />
          </Show>
        )}
      </For>
    </ul>
  );
}
