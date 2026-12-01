/** The building panel's lines about a crop and about spoiling food. */
import {Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import {fieldLine, spoilLine} from './fieldView';
import {GoodIcon, Glyph} from './icons';
import {simTick} from './store';
import {Info} from './Tooltip';

export function FieldStatus(props: {building: BuildingSnap}): JSX.Element {
  const field = createMemo(() => fieldLine(props.building, simTick()));
  const spoil = createMemo(() => spoilLine(props.building, simTick()));
  return (
    <>
      <Show when={field()}>
        {line => (
          <Info
            class="status idle field"
            tip={
              props.building.type === BuildingTypeId.teaPlantation
                ? 'Tea is picked twice a year, in spring and in summer. Leaves left when the season ends are lost.'
                : 'The field’s year: planted in spring, grown in summer, reaped in autumn.'
            }
          >
            <GoodIcon
              good={
                props.building.type === BuildingTypeId.teaPlantation
                  ? GoodId.tea
                  : GoodId.rice
              }
            />
            {line()}
          </Info>
        )}
      </Show>
      <Show when={spoil()}>
        {line => (
          <Info
            class="status"
            classList={{warn: line().urgent}}
            tip="Rice and fish left outside go bad unless carriers fetch them in time."
          >
            <Glyph name="warning" />
            {line().text}
          </Info>
        )}
      </Show>
    </>
  );
}
