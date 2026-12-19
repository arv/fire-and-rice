/** The building panel's lines about a crop and about spoiling food. */
import {Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {SPOIL_TICKS} from '../sim/defs/economy';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {paddyYieldShare} from '../sim/defs/variety';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import {ashLine, fieldLine, spoilLine} from './fieldView';
import {GoodIcon, Glyph} from './icons';
import {simTick, variety} from './store';
import {Info} from './Tooltip';

const SPOIL_MINUTES = SPOIL_TICKS / TICKS_PER_SECOND / 60;

export function FieldStatus(props: {building: BuildingSnap}): JSX.Element {
  const field = createMemo(() =>
    fieldLine(props.building, simTick(), paddyYieldShare(variety().omens)),
  );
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
                ? 'Picked in spring and summer. Leaves not picked by the end of the season are lost.'
                : 'Planted in spring, grows in summer, reaped in autumn.'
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
            <h3>Fertilising</h3>
            <Info
              class="status"
              classList={{
                good: line().have >= line().need,
                warn: line().short,
                idle: !line().short && line().have < line().need,
              }}
              tip="Ash from a charcoal kiln. Used when the crop ripens in autumn."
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
            tip={`Rice and fish left outside spoil after ${SPOIL_MINUTES} minutes.`}
          >
            <Glyph name="warning" />
            {line().text}
          </Info>
        )}
      </Show>
    </>
  );
}
