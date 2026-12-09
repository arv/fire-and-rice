import type {OrderMode} from '../input/orders';
import type {SimCommand} from '../sim/commands';
import type {
  BuildingTypeId,
  EntityId,
  Owner,
  UnitTypeId,
} from '../sim/ids/types';
import type {MinimapSource} from './Minimap';

/** What the HUD asks of the match screen. */
export interface HudHooks {
  /** Absent in a networked match: a shared world runs at one speed. */
  onSpeed?: (speed: number) => void;
  /** Absent where there is nothing local to save. */
  onSave?: () => void;
  onSaveReplay?: () => void;
  /** Play this match back from the start. Absent in playback. */
  onWatchReplay?: () => void;
  /** The replay is the server's, which hands it out only once the match is
   * decided. */
  replayWaits?: boolean;
  /** Watch a replay as another seat, and with the fog of war or without.
   * Only in playback. */
  watch?: {
    /** The seat that recorded it. */
    recorder: Owner;
    as(seat: Owner): void;
    fog(on: boolean): void;
  };
  onMenu(): void;
  /** Start a campaign mission from the beginning. Absent where there is no
   * campaign to go on with: playback and networked matches. */
  onPlayMission?: (id: number) => void;
  minimap: MinimapSource;
  /** An order for the watching seat. Absent in playback, where the panels
   * only show. */
  onCommand?: (command: SimCommand) => void;
  /** The command card's orders for the selected people. Absent in
   * playback. */
  orders?: {
    arm(mode: OrderMode | null): void;
    hold(): void;
    stop(): void;
    spearWall(): void;
    charge(): void;
    /** Every soldier out of every building of the seat's. */
    sendOut(): void;
  };
  /** Pick one of the selected from its portrait; Shift drops it. */
  onPickUnit(id: EntityId, shift: boolean): void;
  /** Select all your soldiers, or all of one type. */
  onSelectArmy(kind?: UnitTypeId): void;
  /** Take the camera to a spot, and select the seat's building there if one
   * is named and still stands. */
  onJump(x: number, y: number, buildingId?: EntityId): void;
  /** Go to and select a finished building of the seat's, of this type. */
  onShowOwn(type: BuildingTypeId): void;
  /** Select a control group; twice in quick succession also goes there. */
  onGroup(digit: number): void;
  /** Arm a finger's next drag to draw the selection band, or disarm. */
  onBand(on: boolean): void;
  /** One step back, as Escape: out of an armed band or order, the building
   * in hand, then the selection. */
  onBack(): void;
  /** Build the building a finger has pinned. */
  onBuildPinned(): void;
}
