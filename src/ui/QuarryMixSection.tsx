/**
 * The building panel's part for a quarry: how its trips are shared between
 * the rock and the sulfur vent, as a plus and a minus on each side of the
 * two numbers. Zero on a side is never that one.
 */
import {Show, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {QUARRY_MIX_MAX} from '../sim/defs/production';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {HudHooks} from './hooks';
import {myPlayerId} from './store';
import {TipButton} from './Tooltip';

export function QuarryMixSection(props: {
  building: BuildingSnap;
  hooks: HudHooks;
}): JSX.Element {
  const set = (stone: number, sulfur: number): void => {
    props.hooks.onCommand?.({
      kind: CommandKind.setQuarryMix,
      buildingId: props.building.id,
      stone,
      sulfur,
    });
  };
  const stone = (): number => props.building.mixStone;
  const sulfur = (): number => props.building.mixSulfur;
  const words = (): string => {
    if (stone() === 0) return 'Only the vent.';
    if (sulfur() === 0) return 'Only the rock.';
    return `${stone()} to the rock for every ${sulfur()} to the vent.`;
  };
  return (
    <Show
      when={
        props.building.type === BuildingTypeId.quarry &&
        props.building.owner === myPlayerId() &&
        props.hooks.onCommand
      }
    >
      <section class="quarry-mix">
        <h3>Trips</h3>
        <div class="shares">
          <span>Stone</span>
          <TipButton
            aria-label="Stone share: one less"
            inactive={stone() === 0 || (stone() === 1 && sulfur() === 0)}
            onClick={() => set(stone() - 1, sulfur())}
          >
            −
          </TipButton>
          <b>{stone()}</b>
          <TipButton
            aria-label="Stone share: one more"
            inactive={stone() === QUARRY_MIX_MAX}
            onClick={() => set(stone() + 1, sulfur())}
          >
            +
          </TipButton>
          <span class="sep">:</span>
          <span>Sulfur</span>
          <TipButton
            aria-label="Sulfur share: one less"
            inactive={sulfur() === 0 || (sulfur() === 1 && stone() === 0)}
            onClick={() => set(stone(), sulfur() - 1)}
          >
            −
          </TipButton>
          <b>{sulfur()}</b>
          <TipButton
            aria-label="Sulfur share: one more"
            inactive={sulfur() === QUARRY_MIX_MAX}
            onClick={() => set(stone(), sulfur() + 1)}
          >
            +
          </TipButton>
        </div>
        <div class="faint words">{words()}</div>
      </section>
    </Show>
  );
}
