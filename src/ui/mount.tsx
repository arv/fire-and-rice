import {render} from 'solid-js/web';
import './theme.css';
import './hud.css';
import './float.css';
import './print-tokens.css';
import './print.css';
import type {HudHooks} from './hooks';
import {Hud} from './Hud';

/** Put the HUD up; returns what takes it down. */
export function mountHud(root: HTMLElement, hooks: HudHooks): () => void {
  return render(() => <Hud hooks={hooks} />, root);
}
