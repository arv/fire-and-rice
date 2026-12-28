/**
 * The one tooltip: an HTML popover (`popover="hint"`) that its button names
 * in `interestfor`, placed by CSS anchor positioning. The browser does all
 * of it: when it opens and closes (hover, keyboard focus, long press,
 * Escape) and where it goes (tooltip.css). Nothing here listens, measures or
 * moves anything; these components only write the markup.
 *
 *     <TipButton tip="Select every soldier." onClick={all}>Army</TipButton>
 *     <TipButton tip={{title: 'Stop', shortcut: 'S', text: STOP_WORDS}}>
 *
 * `shortcut` is the key, written as on a PC ('Mod+Z' for Ctrl or ⌘); keys.ts
 * spells it as the player's keyboard is marked. `note` is a last line in the
 * warning colour that says why something cannot be used. '\n' in the text
 * starts a new line. Words about things in the game belong in
 * tooltipText.ts. Never use the native `title` attribute:
 * nativeTitle.lint.test.ts fails on one.
 *
 * A tooltip says what its button does not: a figure, a rule, a key, a reason.
 * A button whose words already say it all has none: a plain <button>, or a
 * TipButton without `tip` where it can be `inactive`.
 *
 * - Only a button or a link can have one: the browser ignores `interestfor`
 *   on anything else. For words or a figure with nothing to press, use
 *   <Info>, a button that looks like what it holds.
 * - It shows none on a `disabled` button either. Use `inactive` instead.
 * - The popover is the button's next sibling, so CSS that counts children
 *   must count by type (:last-of-type), and `> *` must leave popovers out.
 * - The browser keeps a tooltip open only while its button lives. In a list
 *   that the game redraws, use <Index>, which keeps the buttons.
 * - `interestfor` is new: Chrome and Edge have it. A browser without it
 *   shows no tooltips.
 */
import {createMemo, createUniqueId, Show, splitProps, type JSX} from 'solid-js';
import {keys} from './keys';
import './theme.css';
import './tooltip.css';

declare module 'solid-js' {
  namespace JSX {
    /** Newer than Solid's own list of attributes. */
    interface ExplicitAttributes {
      popover: 'hint' | 'auto';
      interestfor: string;
      command:
        | 'show-modal'
        | 'toggle-popover'
        | 'show-popover'
        | 'hide-popover';
      commandfor: string;
    }
  }
}

export interface TipContent {
  /** Left out where the title or the button says it all. */
  text?: string;
  /** A heading above the words. */
  title?: string;
  /** The keyboard shortcut as on a PC: 'A', 'Space', 'Alt+Enter', 'Mod+S'. */
  shortcut?: string;
  /** Why it cannot be used, or another warning. */
  note?: string | null;
}

/** Plain words, or words with a heading, a key or a note. */
export type TipValue = string | TipContent;

function Popover(props: {id: string; tip: TipValue}): JSX.Element {
  const content = createMemo<TipContent>(() =>
    typeof props.tip === 'string' ? {text: props.tip} : props.tip,
  );
  const keycap = (): JSX.Element => (
    <Show when={content().shortcut}>{key => <kbd>{keys(key())}</kbd>}</Show>
  );
  // Spans, so that it is valid wherever its button is, in a heading too.
  return (
    <span id={props.id} class="tip" role="tooltip" attr:popover="hint">
      <Show when={content().title}>
        {title => (
          <span class="tip-head">
            <strong>{title()}</strong>
            {keycap()}
          </span>
        )}
      </Show>
      <Show when={content().text}>
        <span class="tip-body">
          {content().text}
          <Show when={!content().title && content().shortcut}> {keycap()}</Show>
        </span>
      </Show>
      <Show when={content().note}>
        {note => <span class="tip-note">{note()}</span>}
      </Show>
    </span>
  );
}

type ButtonProps = Omit<
  JSX.ButtonHTMLAttributes<HTMLButtonElement>,
  'onClick' | 'disabled' | 'aria-disabled'
> & {
  tip?: TipValue;
  /** Looks and says disabled and does nothing, but still has its tooltip. */
  inactive?: boolean;
  onClick?: (
    event: MouseEvent & {currentTarget: HTMLButtonElement; target: Element},
  ) => void;
};

/** A button that can have a tooltip, and be inactive. */
export function TipButton(props: ButtonProps): JSX.Element {
  const id = createUniqueId();
  const [own, rest] = splitProps(props, [
    'tip',
    'inactive',
    'onClick',
    'children',
  ]);
  return (
    <>
      <button
        type="button"
        {...rest}
        attr:interestfor={own.tip ? id : undefined}
        aria-describedby={own.tip ? id : undefined}
        aria-disabled={own.inactive}
        onClick={event => {
          // Also keeps an inactive submit button from sending its form.
          if (own.inactive) event.preventDefault();
          else own.onClick?.(event);
        }}
      >
        {own.children}
      </button>
      <Show when={own.tip}>{tip => <Popover id={id} tip={tip()} />}</Show>
    </>
  );
}

/** Words or a figure with a tooltip and nothing to press. */
export function Info(
  props: ButtonProps & {tip: TipValue | undefined},
): JSX.Element {
  const [own, rest] = splitProps(props, ['class', 'classList']);
  // One class, the classList folded in: Solid sets the class whole, so a
  // class that changes beside a classList would wipe what it turned on.
  const classes = (): string =>
    [
      'info',
      own.class,
      ...Object.entries(own.classList ?? {})
        .filter(([, on]) => on)
        .map(([name]) => name),
    ]
      .filter(Boolean)
      .join(' ');
  return <TipButton {...rest} class={classes()} />;
}

/** A link with a tooltip. */
export function TipLink(
  props: JSX.AnchorHTMLAttributes<HTMLAnchorElement> & {tip: TipValue},
): JSX.Element {
  const id = createUniqueId();
  const [own, rest] = splitProps(props, ['tip', 'children']);
  return (
    <>
      <a {...rest} attr:interestfor={id} aria-describedby={id}>
        {own.children}
      </a>
      <Popover id={id} tip={own.tip} />
    </>
  );
}
