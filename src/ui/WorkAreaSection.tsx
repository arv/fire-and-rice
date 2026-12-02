/**
 * The building panel's part for a work area that can be moved: what to expect
 * of it where it is, or where it is being put, and the way back home.
 */
import {Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {isWinter} from '../sim/defs/seasons';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import {auraBonus} from './buildingView';
import type {HudHooks} from './hooks';
import {Glyph} from './icons';
import {useMe} from './standing';
import {setWorkAim, simTick, workAim} from './store';
import {Info, TipButton} from './Tooltip';
import {
  WORK_AREA_FAR_WORDS,
  WORK_AREA_HOME_WORDS,
  WORK_AREA_RATE_WORDS,
} from './tooltipText';
import {aimedBuilding, workPreview, workWords} from './workAreaView';

/** How often what lies in the area is looked at again. */
const LOOK_TICKS = 10;

export function WorkAreaSection(props: {
  building: BuildingSnap;
  hooks: HudHooks;
}): JSX.Element {
  const me = useMe();
  const shown = createMemo(() => aimedBuilding(props.building, workAim()));
  const moving = (): boolean =>
    workAim()?.moving === true && workAim()!.buildingId === props.building.id;
  const preview = createMemo(() => {
    const b = shown();
    const tick = Math.floor(simTick() / LOOK_TICKS) * LOOK_TICKS;
    const {world} = props.hooks.minimap;
    const buildings = [...world.buildings.values()];
    return workPreview({map: world.map, buildings}, b, {
      winter: isWinter(tick),
      bonus: auraBonus(b, buildings, me()?.economyPolicy ?? 0).bonus,
    });
  });
  const words = createMemo(() => {
    const p = preview();
    return p ? workWords(shown(), p) : null;
  });
  const hint = (): string => {
    if (!moving()) return 'Right-click the ground or drag the ring to move it.';
    return workAim()!.clamped
      ? WORK_AREA_FAR_WORDS
      : 'Release to put it here. Escape leaves it.';
  };
  const goHome = (): void => {
    const b = props.building;
    setWorkAim({
      buildingId: b.id,
      x: b.x,
      y: b.y,
      moving: false,
      clamped: false,
      was: {workX: b.workX, workY: b.workY},
    });
    props.hooks.onCommand?.({
      kind: CommandKind.setWorkArea,
      buildingId: b.id,
      x: b.x,
      y: b.y,
    });
  };
  return (
    <Show when={buildingDef(props.building.type).movableArea && words()}>
      {w => (
        <section class="work-area">
          <h3>Work area</h3>
          <Info tabindex={-1} tip={WORK_AREA_RATE_WORDS}>
            {props.building.state === BuildingState.site ? 'Once built: ' : ''}
            {w().rate}
          </Info>
          <div class="faint holds">{w().holds}</div>
          <Show when={props.hooks.onCommand}>
            <div
              class="faint hint"
              classList={{far: moving() && workAim()!.clamped}}
            >
              {hint()}
            </div>
            <TipButton
              tip={WORK_AREA_HOME_WORDS}
              inactive={shown().workX < 0}
              onClick={goHome}
            >
              <Glyph name="home" />
              Back to the building
            </TipButton>
          </Show>
        </section>
      )}
    </Show>
  );
}
