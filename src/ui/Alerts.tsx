/**
 * The notice cards. A click goes to the place. Each leaves by itself: the
 * style sheet fades it, holding still while the pointer is over the cards,
 * and the end of that fade takes it off the list.
 */
import {For, type JSX} from 'solid-js';
import './alerts.css';
import {alerts, dismissAlert, type Alert} from './alertView';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import {POLICY_SHEET_ID} from './Policies';
import {TipButton} from './Tooltip';

function Card(props: {alert: Alert; hooks: HudHooks}): JSX.Element {
  return (
    <li
      class={`panel alert ${props.alert.tone}`}
      onAnimationEnd={() => dismissAlert(props.alert)}
    >
      <TipButton
        class="go"
        // This card also opens the sheet where the choice is made.
        popovertarget={
          props.alert.key === 'policy' ? POLICY_SHEET_ID : undefined
        }
        tip={props.alert.key === 'policy' ? 'Choose them.' : 'Go there.'}
        onClick={() => {
          const {at} = props.alert;
          if (at) props.hooks.onJump(at.x, at.y, at.buildingId);
        }}
      >
        <Glyph name={props.alert.glyph} />
        <span>
          <strong>{props.alert.title}</strong>
          <span class="faint">{props.alert.text}</span>
        </span>
      </TipButton>
      <TipButton
        class="dismiss"
        aria-label={`Dismiss: ${props.alert.title}`}
        tip="Put this notice away."
        onClick={() => dismissAlert(props.alert)}
      >
        <Glyph name="close" />
      </TipButton>
    </li>
  );
}

export function Alerts(props: {hooks: HudHooks}): JSX.Element {
  return (
    <ul class="alerts" aria-label="Notices">
      <For each={alerts()}>
        {alert => <Card alert={alert} hooks={props.hooks} />}
      </For>
    </ul>
  );
}
