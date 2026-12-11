import {render} from 'solid-js/web';
import './theme.css';
import './hud.css';
import './float.css';
import './scroll.css';
import './lacquer.css';
import './print-tokens.css';
import './print.css';
import type {HudHooks} from './hooks';
import {Hud} from './Hud';
import {BrushIcons} from './icons';
import {viewSettings} from './viewSettings.ts';

/** Put the HUD up; returns what takes it down. */
export function mountHud(root: HTMLElement, hooks: HudHooks): () => void {
  return render(
    () => (
      // The painted scroll draws every icon with a brush (icons.tsx).
      <BrushIcons on={() => viewSettings().look === 'scroll'}>
        <Hud hooks={hooks} />
      </BrushIcons>
    ),
    root,
  );
}
