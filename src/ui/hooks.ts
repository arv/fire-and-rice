import type {SimCommand} from '../sim/commands';
import type {MinimapSource} from './Minimap';

/** What the HUD asks of the match screen. */
export interface HudHooks {
  onSpeed(speed: number): void;
  /** Absent where there is nothing local to save. */
  onSave?: () => void;
  onSaveReplay?: () => void;
  onMenu(): void;
  minimap: MinimapSource;
  /** An order for the watching seat. Absent in playback, where the panels
   * only show. */
  onCommand?: (command: SimCommand) => void;
  /** Select a control group; twice in quick succession also goes there. */
  onGroup(digit: number): void;
}
