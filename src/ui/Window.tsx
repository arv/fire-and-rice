/**
 * A window over the map: a `popover="auto"`, so that the browser opens it
 * from its button, closes it on Escape or a click outside, and keeps one
 * open at a time. Its contents are made only while it is open, so a closed
 * one costs nothing.
 */
import {Show, createSignal, type JSX} from 'solid-js';
import {Glyph, type GlyphName} from './icons';
import {Seal} from './Seal';
import {TipButton, type TipValue} from './Tooltip';
import './windows.css';

declare module 'solid-js' {
  namespace JSX {
    interface ExplicitAttributes {
      popovertarget: string;
      popovertargetaction: 'hide' | 'show' | 'toggle';
    }
  }
}

/** The button that opens and closes one. */
export function WindowButton(props: {
  window: string;
  glyph: GlyphName;
  label: string;
  tip: TipValue;
}): JSX.Element {
  return (
    <TipButton attr:popovertarget={props.window} tip={props.tip}>
      <Glyph name={props.glyph} />
      <span class="label">{props.label}</span>
    </TipButton>
  );
}

export function Window(props: {
  id: string;
  title: string;
  /** A word in Japanese on a seal by the title: ornament only. */
  seal?: string;
  children: JSX.Element;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const heading = (): string => `${props.id}-title`;
  return (
    <section
      id={props.id}
      class="window panel"
      attr:popover="auto"
      aria-labelledby={heading()}
      on:toggle={e => setOpen((e as ToggleEvent).newState === 'open')}
    >
      <Show when={open()}>
        <header>
          <h2 id={heading()}>
            {props.title}
            <Seal word={props.seal} />
          </h2>
          <TipButton
            class="close"
            aria-label="Close"
            attr:popovertarget={props.id}
            attr:popovertargetaction="hide"
            tip={{title: 'Close', shortcut: 'Esc', text: 'Back to the map.'}}
          >
            <Glyph name="close" />
          </TipButton>
        </header>
        <div class="window-body">{props.children}</div>
      </Show>
    </section>
  );
}

/** Whether a window is open: Escape is then the browser's, to close it. */
export function windowIsOpen(): boolean {
  return document.querySelector('.window:popover-open') !== null;
}
