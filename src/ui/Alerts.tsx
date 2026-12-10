/**
 * The notice cards. A click goes to the place. Each leaves by itself: the
 * style sheet fades it, holding still while the pointer is over the cards,
 * and the end of that fade takes it off the list. While the pointer or the
 * keyboard is on the column, a card that leaves keeps its place, unseen, so
 * that nothing moves under the hand; once the column is let go, that place
 * folds away and the cards below slide up (alertView.ts).
 */
import {For, createMemo, onCleanup, type JSX} from 'solid-js';
import './alerts.css';
import {
  alerts,
  dismissAlert,
  foldedAway,
  holdAlerts,
  type AlertSlot,
} from './alertView';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import {POLICY_SHEET_ID} from './Policies';
import {TipButton} from './Tooltip';

/**
 * One card, for as long as it is up and then while its place is kept and
 * folds away: the same element throughout, so that the fold slides.
 */
function Card(props: {posted: number; hooks: HudHooks}): JSX.Element {
  // The slot as it stands, or as it last stood while the list lets go of it.
  const slot = createMemo<AlertSlot | undefined>(
    last => alerts().find(s => s.posted === props.posted) ?? last,
  );
  const alert = (): AlertSlot['card'] => slot()!.card;
  const gone = (): boolean => slot()?.gone ?? true;
  return (
    <li
      class={`panel alert ${alert().tone}`}
      classList={{gone: gone(), folding: slot()?.folding}}
      aria-hidden={gone() ? 'true' : undefined}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) {
          dismissAlert(props.posted);
        }
      }}
      onTransitionEnd={event => {
        if (
          event.target === event.currentTarget &&
          event.propertyName === 'grid-template-rows'
        ) {
          foldedAway(props.posted);
        }
      }}
    >
      {/* Gone, it is still under the pointer, so that the column stays held,
          but nothing in it can be pressed, reached or read. */}
      <span class="fold" inert={gone() || undefined}>
        <TipButton
          class="go"
          // This card also opens the sheet where the choice is made.
          popovertarget={alert().key === 'policy' ? POLICY_SHEET_ID : undefined}
          tip={
            alert().key === 'policy'
              ? 'Choose them.'
              : alert().at
                ? 'Go there.'
                : alert().title
          }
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
          onClick={() => dismissAlert(props.posted)}
        >
          <Glyph name="close" />
        </TipButton>
      </span>
    </li>
  );
}

export function Alerts(props: {hooks: HudHooks}): JSX.Element {
  let pointer = false;
  let focus = false;
  const hold = (): void => holdAlerts(pointer || focus);
  onCleanup(() => holdAlerts(false));
  return (
    <ul
      class="alerts"
      aria-label="Notices"
      onPointerEnter={() => {
        pointer = true;
        hold();
      }}
      onPointerLeave={() => {
        pointer = false;
        hold();
      }}
      onFocusIn={() => {
        focus = true;
        hold();
      }}
      onFocusOut={event => {
        focus = event.currentTarget.contains(
          event.relatedTarget as Node | null,
        );
        hold();
      }}
    >
      <For each={alerts().map(s => s.posted)}>
        {posted => <Card posted={posted} hooks={props.hooks} />}
      </For>
    </ul>
  );
}
