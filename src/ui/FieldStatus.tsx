/** The building panel's lines about a crop and about spoiling food. */
import {Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import {ashLine, fieldLine, spoilLine} from './fieldView';
import {GoodIcon, Glyph} from './icons';
import {simTick} from './store';
import {Info} from './Tooltip';

export function FieldStatus(props: {building: BuildingSnap}): JSX.Element {
  const field = createMemo(() => fieldLine(props.building, simTick()));
  const spoil = createMemo(() => spoilLine(props.building, simTick()));
  const ash = createMemo(() => ashLine(props.building, simTick()));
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
      <Show when={ash()}>
        {line => (
          <section>
            <h3>Fertiliser</h3>
            <Info
              class="status"
              classList={{
                good: line().have >= line().need,
                warn: line().short,
                idle: !line().short && line().have < line().need,
              }}
              tip="Ash from a charcoal kiln. Carriers keep a year’s worth here; it is spread when the crop ripens."
            >
              <GoodIcon good={GoodId.ash} />
              Ash {line().have} / {line().need}
            </Info>
            <div class="faint">{line().text}</div>
          </section>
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
