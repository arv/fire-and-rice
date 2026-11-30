/**
 * The playing screen: a worker that stands for the world, the main thread's
 * mirror of it, the world view, the HUD and the input, and the one frame
 * loop. A placeholder shell; task 1D grows it back.
 */
import {batch} from 'solid-js';
import {Controls} from '../input/controls';
import type {NetInfo, StructuralUpdate} from '../protocol/messages';
import {FrameMeter} from '../render/frameMeter';
import {createMatchView} from '../render/matchView';
import {tileCount} from '../shared/grid';
import {footprintCentre, footprintOf} from '../sim/footprint';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import {mountHud} from '../ui/mount';
import {
  setDebugLines,
  setFrameReading,
  setMyPlayerId,
  setNetStatus,
  setNotice,
  setOutcome,
  setPlayers,
  setSimTick,
  setSpeed,
  setViolations,
  speed,
} from '../ui/store';
import {showFatal} from './fatalScreen';
import {stampName} from './fileStore';
import type {GameConfig} from './gameConfig';
import {HiddenSync} from './hiddenSync';
import {WorldMirror} from './mirror';
import type {ReplayData} from './replay';
import {saveReplayFile} from './replayStore';
import {goto} from './router';
import {envelopeSave, unpackExplored} from './saveEnvelope';
import {saveGameNow} from './saveStore';
import type {Screen} from './screen';
import {holdServiceWorkerUpdates} from './serviceWorker';
import {WorkerSimHost} from './simHost';
import {createWakeLock, domWakeLockPort} from './wakeLock';

export interface MatchOptions {
  loadData?: string;
  /** The packed explored grid a save or replay carries. */
  fogSeed?: string;
  net?: NetInfo;
  replay?: ReplayData;
}

export async function runMatch(
  config: GameConfig,
  opts: MatchOptions,
  key: string,
): Promise<Screen> {
  const {loadData, fogSeed, net, replay} = opts;
  // Run in reverse at teardown, so each entry may assume what was pushed
  // before it is still standing.
  const teardown: (() => void)[] = [];
  const screen: Screen = {
    key,
    dispose() {
      while (teardown.length > 0) {
        try {
          teardown.pop()!();
        } catch (err) {
          console.warn('[match] teardown step failed:', err);
        }
      }
    },
  };
  try {
    // A service worker that finishes installing must not swap the shell out
    // from under a match.
    holdServiceWorkerUpdates();
    setMyPlayerId(config.myPlayerId);

    const canvas = document.getElementById('canvas') as HTMLCanvasElement;
    // A canvas hands out one WebGL context in its life, so the next screen
    // needs a clean copy.
    teardown.push(() => canvas.replaceWith(canvas.cloneNode(false)));

    const host = new WorkerSimHost(net ? 'net' : 'sim');
    teardown.push(() => host.dispose());
    const init = await host.start(config, loadData, net, replay);
    const mirror = new WorldMirror(init.map, init.buildings);
    const explored =
      init.explored ??
      (fogSeed !== undefined
        ? unpackExplored(fogSeed, tileCount(init.map.size))
        : undefined);

    const view = createMatchView({
      canvas,
      world: mirror,
      units: init.reader,
      viewer: config.myPlayerId,
      ...(explored ? {explored} : {}),
    });
    teardown.push(() => view.dispose());
    const hq = [...mirror.buildings.values()].find(
      b =>
        b.owner === config.myPlayerId && b.type === BuildingTypeId.headquarters,
    );
    if (hq) {
      const centre = footprintCentre(footprintOf(hq));
      view.focusOn(centre.x, centre.y + 3);
    }

    let resumeSpeed = 1;
    const changeSpeed = (next: number): void => {
      if (next > 0) resumeSpeed = next;
      setSpeed(next);
      host.setSpeed(next);
    };

    const controls = new Controls({
      canvas,
      view,
      mirror,
      units: init.reader,
      // A replay's orders are all in its log.
      send: commands => {
        if (!replay) host.sendCommands(commands);
      },
      togglePause: () => changeSpeed(speed() === 0 ? resumeSpeed : 0),
    });
    teardown.push(() => controls.dispose());

    const root = document.getElementById('ui')!;
    teardown.push(
      mountHud(root, {
        onSpeed: changeSpeed,
        ...(net || replay
          ? {}
          : {
              onSave: () => {
                void host
                  .requestSave()
                  .then(world =>
                    saveGameNow(
                      envelopeSave(
                        world,
                        explored ?? new Uint8Array(tileCount(init.map.size)),
                      ),
                    ),
                  )
                  .then(name =>
                    setNotice(name ? `Saved as ${name}` : 'Could not save'),
                  );
              },
            }),
        ...(replay
          ? {}
          : {
              onSaveReplay: () => {
                void host.requestReplay().then(async data => {
                  const name = data
                    ? await saveReplayFile(stampName(new Date()), data)
                    : null;
                  setNotice(
                    name ? `Replay saved as ${name}` : 'No replay to save',
                  );
                });
              },
            }),
        onDemolish: buildingId => {
          if (!replay) {
            host.sendCommands([{kind: CommandKind.demolish, buildingId}]);
          }
        },
        onMenu: () => goto('/', {force: true}),
      }),
    );

    host.onStructural((msg: StructuralUpdate) => {
      const changes = mirror.apply(msg);
      view.update(changes, msg);
      view.setDebugOverlay(msg.debug ?? null);
      batch(() => {
        setSimTick(msg.tick);
        if (msg.players) setPlayers(msg.players);
        setOutcome(msg.outcome);
        setViolations(msg.invariantViolations);
        setDebugLines(msg.debug?.lines ?? []);
        if (msg.buildings) controls.refreshSelection();
      });
    });
    host.onReplayEnded(() => {
      setSpeed(0);
      setNotice('The replay has ended.');
    });
    host.onNetStatus(setNetStatus);
    host.onFatal(message => showFatal(message, {menu: true}));

    // A hidden page freezes the single-player sim, and a visible one keeps
    // the screen awake.
    const hidden = new HiddenSync(document.hidden);
    hidden.add(away => host.setHidden(away));
    const wake = createWakeLock(domWakeLockPort());
    hidden.add(away => wake.setHidden(away));
    wake.setHidden(document.hidden);
    teardown.push(() => wake.dispose());
    const listeners = new AbortController();
    teardown.push(() => listeners.abort());
    document.addEventListener(
      'visibilitychange',
      () => hidden.set(document.hidden),
      {signal: listeners.signal},
    );
    window.addEventListener('resize', () => view.resize(), {
      signal: listeners.signal,
    });

    const meter = new FrameMeter();
    let frame = 0;
    const loop = (): void => {
      const now = performance.now();
      hidden.frame(now);
      controls.frame();
      if (view.frame(now)) {
        const reading = meter.drawn(now);
        if (reading) setFrameReading(reading);
      }
      setSimTick(init.reader.tick);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    teardown.push(() => cancelAnimationFrame(frame));
    return screen;
  } catch (err) {
    screen.dispose();
    throw err;
  }
}
