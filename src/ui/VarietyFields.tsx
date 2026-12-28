/**
 * The settings' home ground and omen, as the single-player menu and a
 * multiplayer room both ask for them: a select each, and a line on what the
 * choice does.
 */
import {For, type JSX} from 'solid-js';
import {HOME_LAYOUTS, OMENS} from '../sim/defs/variety';
import {Info} from './Tooltip';
import {choiceBlurb} from './varietyView';

export function VarietyFields(props: {
  /** A home layout's key, or "random". */
  home: string;
  /** "none", an omen's key, or "random" (varietyView.ts omenChoice). */
  omen: string;
  onHome(key: string): void;
  onOmen(choice: string): void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <>
      <div class="field">
        <Info tip="The land round every headquarters.">Home ground</Info>
        <select
          aria-label="Home ground"
          disabled={props.disabled}
          onChange={e => props.onHome(e.currentTarget.value)}
        >
          <For each={HOME_LAYOUTS}>
            {def => (
              <option value={def.key} selected={props.home === def.key}>
                {def.name}
              </option>
            )}
          </For>
          <option value="random" selected={props.home === 'random'}>
            Random
          </option>
        </select>
      </div>
      <div class="field">
        <Info tip="Conditions for the whole match, the same for every player.">
          Omens
        </Info>
        <select
          aria-label="Omens"
          disabled={props.disabled}
          onChange={e => props.onOmen(e.currentTarget.value)}
        >
          <option value="none" selected={props.omen === 'none'}>
            None
          </option>
          <For each={OMENS}>
            {def => (
              <option value={def.key} selected={props.omen === def.key}>
                {def.name}
              </option>
            )}
          </For>
          <option value="random" selected={props.omen === 'random'}>
            Random
          </option>
        </select>
      </div>
      <small class="blurb">{choiceBlurb(props.home, props.omen)}</small>
    </>
  );
}
