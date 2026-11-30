import {render} from 'solid-js/web';
import {Hud, type HudHooks} from './Hud';

/** Put the HUD up; returns what takes it down. */
export function mountHud(root: HTMLElement, hooks: HudHooks): () => void {
  return render(() => <Hud hooks={hooks} />, root);
}
