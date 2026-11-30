/** The building panel's lines about a paddy's field and spoiling food. */
import {Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import {fieldLine, spoilLine} from './fieldView';
import {GoodIcon, Glyph} from './icons';
import {simTick} from './store';

export function FieldStatus(props: {building: BuildingSnap}): JSX.Element {
  const field = createMemo(() => fieldLine(props.building, simTick()));
  const spoil = createMemo(() => spoilLine(props.building, simTick()));
  return (
    <>
      <Show when={field()}>
        {line => (
          <div class="status idle field">
            <GoodIcon good={GoodId.rice} />
            {line()}
          </div>
        )}
      </Show>
      <Show when={spoil()}>
        {line => (
          <div class="status" classList={{warn: line().urgent}}>
            <Glyph name="warning" />
            {line().text}
          </div>
        )}
      </Show>
    </>
  );
}
