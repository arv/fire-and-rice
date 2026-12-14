/**
 * The playing screen: a worker that stands for the world, the main thread's
 * mirror of it, the world view, the HUD and the input, and the one frame
 * loop.
 */
import {batch} from 'solid-js';
import {createMatchAudio} from '../audio/matchAudio';
import {Controls} from '../input/controls';
import {installMouseCapture} from '../input/mouseCapture';
import type {NetInfo, StructuralUpdate} from '../protocol/messages';
import {readRow} from '../protocol/sabLayout';
import {applyStats} from '../protocol/statsFeed';
import {ART_STEPS, loadWholeArt, watchArtProgress} from '../render/art/gameArt';
import {FrameMeter} from '../render/frameMeter';
import {readyGroundTextures} from '../render/groundTexture';
import {createMatchView, VIEW_STEPS} from '../render/matchView';
import {startMark} from '../render/startMark';
import {START_HEADING} from '../render/viewApi';
import {inBounds, tileIdx} from '../shared/grid';
import {missionAllows, missionDef} from '../sim/defs/missions';
import {PRESTIGE_PER_CEREMONY} from '../sim/defs/prestige';
import {WINTER_WORK_SPEED} from '../sim/defs/seasons';
import {EVERYONE, type GameEvent} from '../sim/events';
import {footprintCentre, footprintOf} from '../sim/footprint';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as EventKind from '../sim/ids/eventKindEnum.ts';
import * as Match from '../sim/ids/matchStateEnum.ts';
import type {Owner} from '../sim/ids/types';
import {
  alertFor,
  plantingAlert,
  plantingDue,
  postAlert,
  setAlerts,
  type Spot,
} from '../ui/alertView';
import {TIER_NAMES} from '../ui/buildLock';
import {markMissionComplete} from '../ui/campaign';
import {countdownNews, lapseNews, stillPlaying} from '../ui/endView';
import {mountHud} from '../ui/mount';
import {
  mission,
  myPlayerId,
  setBriefing,
  debugLines,
  setDebugLines,
  setFrameReading,
  setMission,
  setMyPlayerId,
  setNetStatus,
  setNotice,
  setOutcome,
  outcome,
  players,
  setOwnedTypes,
  setPlayers,
  setReplayFog,
  setSimTick,
  setSpeed,
  setStandstill,
  setStats,
  setViolations,
  violations,
  setWeather,
  speed,
  standstill,
} from '../ui/store';
import {seatLabel} from '../ui/vassalView';
import {artFailed, showFatal} from './fatalScreen';
import {stampName} from './fileStore';
import {missionUrl, type GameConfig} from './gameConfig';
import {HiddenSync} from './hiddenSync';
import {hideLoading, progressLoading, showLoading} from './loadingScreen';
import {WorldMirror} from './mirror';
import {wantsPrint} from './printSwitch';
import type {ReplayData} from './replay';
import {
  keepFinishedMatch,
  saveReplayFile,
  stageReplay,
  type KeptMatch,
} from './replayStore';
import {apiOrigin, uploadReplay, worthUploading} from './replayUpload';
import {goto} from './router';
import {envelopeSave} from './saveEnvelope';
import {saveWithNotice} from './saveStore';
import type {Screen} from './screen';
import {matchReady} from './serviceWorker';
import {WorkerSimHost} from './simHost';
import {createWakeLock, domWakeLockPort} from './wakeLock';
import {coolDown, takeWarm, warmUp} from './warmStart';

/** What each season's first day is news of, in season order. */
const SEASON_NEWS = [
  'Spring: farmers plant the paddies.',
  'Summer: rice grows. Typhoons can strike.',
  'Autumn: the harvest begins.',
  `Winter: carriers and construction at ${Math.round(WINTER_WORK_SPEED * 100)}% speed.`,
];

function ceremonyNews(rank: number): string {
  const earned = `Tea ceremony: +${PRESTIGE_PER_CEREMONY} prestige`;
  return rank > 0
    ? `${earned}, and a samurai rose to rank ${rank}.`
    : `${earned}.`;
}

/** How long the worker waits on a quit match's recording before it goes:
 * the point at which one that has not answered is taken not to. */
const QUIT_GRACE_MS = 2_000;

export interface MatchOptions {
  loadData?: string;
  /** The packed explored grid a save carries, beside `loadData`. */
  fogSeed?: string;
  net?: NetInfo;
  replay?: ReplayData;
}

/** Work a match does at its start that does not depend on it, done ahead
 * while the menu is idle (warmStart.ts). */
export function warmMatch(): void {
  warmUp();
}

/** Drop what warmMatch got ready: the page goes where no match is drawn. */
export function coolMatch(): void {
  coolDown();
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
    setMyPlayerId(config.myPlayerId);

    // What the menu got ready, if it did: a worker and a renderer that has
    // drawn a match already, on a canvas that is now the page's.
    const warm = takeWarm(net ? 'net' : 'sim');
    const canvas =
      warm.stage?.canvas ??
      (document.getElementById('canvas') as HTMLCanvasElement);
    // A canvas hands out one WebGL context in its life, so the next screen
    // needs a clean copy.
    teardown.push(() => canvas.replaceWith(canvas.cloneNode(false)));
    // The rehearsal, if no view of the match ever takes its renderer.
    teardown.push(() => warm.stage?.retire());

    // Behind the loading screen until it can be looked at.
    const loadingSince = performance.now();
    startMark('match-start', true);
    const claim = showLoading();
    teardown.push(() => hideLoading(claim));

    // The art loads while the world is made, not after it: a page that came
    // straight here has not been to the menu, which would have started it.
    const steps = (done: number): void =>
      progressLoading(done, ART_STEPS + VIEW_STEPS);
    const unwatch = watchArtProgress(steps);
    teardown.push(unwatch);
    const loadingArt = loadWholeArt();
    // Told where it is waited for, if the world does not fail first.
    loadingArt.catch(() => undefined);
    const host = warm.host ?? new WorkerSimHost(net ? 'net' : 'sim');
    /** The recording a match walked out of was asked for (see the quit
     * step below), which this worker has to stay up to answer. */
    let quitReport: Promise<unknown> | null = null;
    teardown.push(() => {
      if (!quitReport) {
        host.dispose();
        return;
      }
      // One postMessage round trip, and no longer: a worker that has not
      // answered by then will not, and must not leak one per quit.
      host.setSpeed(0);
      const grace = new Promise(done => setTimeout(done, QUIT_GRACE_MS));
      void Promise.race([quitReport, grace]).then(() => host.dispose());
    });
    const started = host.start(config, loadData, net, replay, fogSeed);
    // And the ground's pictures are painted meanwhile.
    const ground = readyGroundTextures();
    // A solo world (new, loaded or replayed) holds its clock while the art
    // loads; the message goes in behind the start, before its first tick.
    // A shared one cannot wait for one seat: it runs on, and the view
    // catches up once it is ready.
    if (!net) host.setSpeed(0);
    const [init] = await Promise.all([started, ground]);
    startMark('sim-ready');
    const art = await loadingArt.catch(artFailed);
    unwatch();
    const mirror = new WorldMirror(init.map, init.buildings);
    const {explored} = init;

    const view = createMatchView(
      {
        canvas,
        world: mirror,
        art,
        units: init.reader,
        viewer: config.myPlayerId,
        ...(explored ? {explored} : {}),
        // The saved interface look, or ?look=print, read as the view is made.
        ...(wantsPrint() ? {look: 'print' as const} : {}),
        onProgress: done => steps(ART_STEPS + done),
        onContextLoss: lost =>
          setNotice(
            lost
              ? 'The graphics card dropped the picture. Waiting for it to come back…'
              : 'The picture is back.',
          ),
      },
      warm.stage?.renderer,
    );
    teardown.push(() => view.dispose());
    // Before the view goes, the rehearsal, while the renderer is still there.
    teardown.push(() => warm.stage?.retire(view));
    if (import.meta.env.DEV) {
      // For tools/gl's context-loss and leak runs: the live view.
      Object.assign(window, {__serfView: view});
      teardown.push(() => Reflect.deleteProperty(window, '__serfView'));
    }
    const audio = createMatchAudio({
      view,
      units: init.reader,
      world: mirror,
      viewer: myPlayerId,
    });
    teardown.push(() => audio.dispose());
    /** The seat's headquarters, while it stands. */
    const homeSpot = (): Spot | undefined => {
      const hq = [...mirror.buildings.values()].find(
        b => b.owner === myPlayerId() && b.type === BuildingTypeId.headquarters,
      );
      if (hq) return {...footprintCentre(footprintOf(hq)), buildingId: hq.id};
      // A band with no town (a mission's camp): where its people stand.
      let n = 0;
      let x = 0;
      let y = 0;
      const people = init.reader.latest;
      for (let i = 0; i < people.count; i++) {
        if (readRow(people, i).owner !== myPlayerId()) continue;
        n++;
        x += people.xs[i]!;
        y += people.ys[i]!;
      }
      return n > 0 ? {x: x / n, y: y / n} : undefined;
    };
    /** Where to centre the view for a spot to stand a little above the
     * middle: three tiles nearer the camera than it, looking `heading`. */
    const below = (spot: Spot, heading: number): {x: number; y: number} => ({
      x: spot.x - Math.sin(heading) * 3,
      y: spot.y + Math.cos(heading) * 3,
    });
    /** Look at a spot so that it stands a little above the middle of the
     * view, whichever way the camera looks. */
    const lookAbove = (spot: Spot): void => {
      const at = below(spot, view.heading());
      view.focusOn(at.x, at.y);
    };
    const start = homeSpot();
    if (start) lookAbove(start);
    /** A band with no town is not known of until the first word of its
     * people is in: the view opens on it then (the loop, below). */
    let opened = !!start;
    /** The compass and N: turn back to the start's heading and glide to the
     * headquarters, where a match opens (Erik, 2026-12-08). The zoom stays
     * as the player left it. Without a headquarters standing, only the
     * turn. */
    const faceHome = (): void => {
      const home = homeSpot();
      view.faceStart(home && below(home, START_HEADING));
    };

    let resumeSpeed = 1;
    const changeSpeed = (next: number): void => {
      if (standstill()) return;
      if (next > 0) resumeSpeed = next;
      setSpeed(next);
      host.setSpeed(next);
    };

    /** The end: the sim has stopped, and so does everybody in the picture. */
    const standStill = (): void => {
      changeSpeed(0);
      setStandstill(true);
    };

    const newMission =
      config.mission !== undefined && !loadData && !replay && !net;

    const controls = new Controls({
      canvas,
      view,
      faceHome,
      mirror,
      units: init.reader,
      // A replay's orders are all in its log.
      send: commands => {
        if (!replay) host.sendCommands(commands);
      },
      // A shared world waits for nobody.
      togglePause: () => {
        if (!net) changeSpeed(speed() === 0 ? resumeSpeed : 0);
      },
      canOrder: !replay,
    });
    /** What the seat has finished building, which is what unlocks. */
    const publishOwned = (): void => {
      setOwnedTypes(
        new Set(
          [...mirror.buildings.values()]
            .filter(
              b => b.owner === myPlayerId() && b.state === BuildingState.built,
            )
            .map(b => b.type),
        ),
      );
    };
    publishOwned();
    /** The seat may build a rice paddy in this mission (-1: none) and has
     * placed none. */
    const needsPaddy = (missionId: number): boolean =>
      missionAllows(missionId, BuildingTypeId.ricePaddy) &&
      ![...mirror.buildings.values()].some(
        b => b.owner === myPlayerId() && b.type === BuildingTypeId.ricePaddy,
      );
    /** How far the match got, for whether quitting it is worth filing. */
    let lastTick = 0;
    /** The match was seen still being played, so its end happened here. */
    let playedOut = false;
    /** The server a finished match is filed with: read now, while the
     * address bar is still this match's (see uploadReplay). */
    const uploadOrigin = apiOrigin();
    /** This match's log, as far as it goes. */
    const requestLog = (): Promise<string> => host.requestReplay();
    /** The worker's half of keeping the decided match: its log, which a
     * screen torn down right after the end must stay up to receive. */
    let keptLog: Promise<string> | null = null;
    /** The decided match, filed on the shelf once (keepFinishedMatch). */
    let kept: Promise<KeptMatch | null> | null = null;
    const keep = (): Promise<KeptMatch | null> => {
      if (kept) return kept;
      keptLog = requestLog();
      kept = keptLog.then(data =>
        data
          ? keepFinishedMatch(data, {
              endedAt: new Date(),
              source: net ? 'net' : 'solo',
              origin: uploadOrigin,
            })
          : null,
      );
      return kept;
    };
    // Leaving holds the worker for the recording it still owes: the
    // decided match's, if keeping it is under way, or else the log of a
    // match walked out of, which goes up to the server too: a game people
    // leave says where the game loses them. Not a networked one, whose
    // relay will not hand out a live room's log, and not one bounced off
    // before it was a game (worthUploading). Pushed after the worker's
    // step, so it runs before it.
    teardown.push(() => {
      if (keptLog) {
        quitReport = keptLog;
        return;
      }
      if (replay || net || !worthUploading('abandoned', lastTick)) return;
      const log = requestLog();
      quitReport = log;
      void log.then(data =>
        uploadReplay(data, {
          source: 'solo',
          ending: 'abandoned',
          origin: uploadOrigin,
        }),
      );
    });
    const decided = (): boolean => outcome()?.state === Match.over;
    /** Play this match back: the kept file once it is decided, and before
     * that (a solo seat out while the computers fight on) the log so far,
     * through the scratch slot. */
    const watchReplay = (): void => {
      const ready = decided()
        ? keep().then(match => match?.url ?? null)
        : requestLog().then(async data => {
            if (!data) return null;
            await stageReplay(data);
            return '?rewatch';
          });
      void ready.then(url => {
        if (url) goto(url, {force: true});
        else setNotice('No replay to watch');
      });
    };
    /** A replay is shown, from the frame the mirror has just taken, as a
     * seat of it saw it, or without the fog (StructuralUpdate.watch). */
    const watchAs = (seat: Owner, withFog: boolean): void => {
      const moved = seat !== myPlayerId();
      batch(() => {
        setMyPlayerId(seat);
        setReplayFog(withFog);
        if (moved) {
          controls.showBuilding(-1);
          setAlerts([]);
          publishOwned();
        }
      });
      view.watch(seat, withFog);
    };
    /** Where the camera is, the seat now watched may never have been: go to
     * its home. */
    const lookWhereSeen = (): void => {
      const fog = view.fog();
      const corners = view.viewCorners();
      const mid = (of: 'x' | 'y'): number =>
        Math.floor(corners.reduce((sum, c) => sum + c[of], 0) / corners.length);
      const {size} = mirror.map;
      const [x, y] = [mid('x'), mid('y')];
      const dark =
        fog && !(inBounds(x, y, size) && fog.explored[tileIdx(x, y, size)]);
      const home = homeSpot();
      if (dark && home) lookAbove(home);
    };
    const hear = (event: GameEvent, tick: number): void => {
      if (event.playerId !== EVERYONE && event.playerId !== myPlayerId()) {
        return;
      }
      const card = alertFor(event, {
        viewer: myPlayerId(),
        buildingOf: id => mirror.buildings.get(id),
        home: homeSpot(),
        tick,
        missionKey: missionDef(mission()?.id ?? -1)?.key,
      });
      if (card) postAlert(card);
      if (event.kind === EventKind.prestigeCountdown) {
        setNotice(countdownNews(event.leader, myPlayerId()));
      } else if (
        event.kind === EventKind.playerDefeated &&
        event.loser !== myPlayerId()
      ) {
        setNotice(
          `${seatLabel(event.loser, myPlayerId())} is out of the match.`,
        );
      }
      if (event.kind === EventKind.tierUnlocked) {
        setNotice(
          `Tier ${'I'.repeat(event.tier)}: ${TIER_NAMES[event.tier]} unlocked`,
        );
      }
      if (event.kind === EventKind.teaCeremony) {
        setNotice(ceremonyNews(event.rank));
      }
      if (event.kind === EventKind.seasonChanged) {
        setNotice(SEASON_NEWS[event.season]!);
      }
    };
    teardown.push(() => controls.dispose());
    teardown.push(installMouseCapture());

    const jump = (x: number, y: number, buildingId?: number): void => {
      view.focusOn(x, y);
      if (buildingId === undefined) return;
      const there = mirror.buildings.get(buildingId);
      if (there?.owner === myPlayerId()) controls.showBuilding(buildingId);
    };
    if (import.meta.env.DEV) {
      // For tools/ui's layout-shift run: the world as the page has it, a
      // way to send commands, and the jump the notices use.
      Object.assign(window, {
        __serfMatch: {mirror, send: host.sendCommands.bind(host), jump},
      });
      teardown.push(() => Reflect.deleteProperty(window, '__serfMatch'));
    }

    // A loaded save knows its own seats and mission; the URL that loaded it
    // does not.
    const opponents = (): number => players().length - 1;
    const missionKey = (): string | undefined =>
      missionDef(mission()?.id ?? -1)?.key;
    const root = document.getElementById('ui')!;
    teardown.push(
      mountHud(root, {
        ...(net ? {} : {onSpeed: changeSpeed}),
        ...(net || replay
          ? {}
          : {
              onSave: () => {
                void saveWithNotice(async () => {
                  const {world, explored} = await host.requestSave();
                  return envelopeSave(world, explored, {
                    opponents: opponents(),
                    ...(missionKey() ? {mission: missionKey()} : {}),
                  });
                }).then(setNotice);
              },
            }),
        ...(replay ? {} : {onWatchReplay: watchReplay, replayWaits: !!net}),
        ...(replay
          ? {}
          : {
              onSaveReplay: () => {
                // A decided match is already on the shelf: name it rather
                // than file a second copy.
                const saved = decided()
                  ? keep().then(match => match?.name ?? null)
                  : requestLog().then(data =>
                      data ? saveReplayFile(stampName(new Date()), data) : null,
                    );
                void saved.then(name => {
                  setNotice(
                    name
                      ? `Replay saved as ${name}`
                      : net
                        ? // The log would show the whole world to a seat
                          // still playing in fog.
                          'A replay is ready once the match is decided'
                        : 'No replay to save',
                  );
                });
              },
            }),
        ...(replay
          ? {}
          : {
              onCommand: command => host.sendCommands([command]),
              orders: {
                arm: mode => controls.arm(mode),
                hold: () => controls.hold(),
                stop: () => controls.stop(),
                spearWall: () => controls.spearWall(),
                charge: () => controls.charge(),
                sendOut: () => controls.sendOut(),
              },
            }),
        ...(replay
          ? {
              watch: {
                recorder: config.myPlayerId,
                // The sim answers with what that seat is shown, and the
                // screen changes with it (onStructural). Each is asked
                // alone: the sim knows what was last asked of the other,
                // which the screen may not show yet.
                as: seat => host.watch({seat}),
                fog: fog => host.watch({fog}),
              },
            }
          : {}),
        onGroup: digit => controls.recall(digit),
        onBand: on => controls.armBand(on),
        onBack: () => void controls.back(),
        onBuildPinned: () => controls.buildPinned(),
        onJump: jump,
        onShowOwn: type => {
          const own = [...mirror.buildings.values()].find(
            b =>
              b.owner === myPlayerId() &&
              b.type === type &&
              b.state === BuildingState.built,
          );
          if (!own) return;
          const centre = footprintCentre(footprintOf(own));
          jump(centre.x, centre.y, own.id);
        },
        onPickUnit: (id, shift) => controls.pickUnit(id, shift),
        onSelectArmy: kind => controls.selectArmy(kind),
        onMenu: () => goto('/', {force: true}),
        ...(net || replay
          ? {}
          : {
              onPlayMission: id => goto(missionUrl(id), {force: true}),
            }),
        minimap: {
          world: mirror,
          get viewer() {
            return myPlayerId();
          },
          units: init.reader,
          fog: () => view.fog(),
          viewCorners: () => view.viewCorners(),
          focusOn: (x, y) => view.focusOn(x, y),
          heading: () => view.heading(),
          faceHome,
          orderArmed: () => controls.orderArmed(),
          order: (x, y, secondary, px, py, queue) =>
            controls.orderAtMapPoint(x, y, secondary, px, py, queue),
        },
      }),
    );

    host.onStructural((msg: StructuralUpdate) => {
      const changes = mirror.apply(msg);
      // Before the view takes the frame: its ground is that seat's.
      if (msg.watch) watchAs(msg.watch.seat, msg.watch.fog);
      view.update(changes, msg);
      if (msg.watch) lookWhereSeen();
      view.setDebugOverlay(msg.debug ?? null);
      audio.structural(msg);
      batch(() => {
        // The first frame brings the mission with it: ask of that one. A
        // replay's watcher can build nothing, so is not told to.
        if (
          !replay &&
          plantingDue(lastTick, msg.tick) &&
          needsPaddy((msg.mission ?? mission())?.id ?? -1)
        ) {
          postAlert(plantingAlert(msg.tick, homeSpot()));
        }
        setSimTick(msg.tick);
        lastTick = msg.tick;
        if (msg.players) setPlayers(msg.players);
        const news = msg.stats;
        if (news) setStats(held => applyStats(held, news));
        // Before the events, so that a new countdown's news wins over the
        // old one's end.
        const lapsed = lapseNews(outcome(), msg.outcome, myPlayerId());
        if (lapsed) setNotice(lapsed);
        setOutcome(msg.outcome);
        // A live match stands still at its end and files its own replay.
        // (A replay stops itself at the end of its log, and says so.)
        if (msg.outcome.state !== Match.over) playedOut = true;
        else if (!replay) {
          standStill();
          // Only a match decided here: a save loaded already decided was
          // kept when it ended, and would file a copy on every load.
          if (playedOut) void keep();
        }
        if (msg.mission) {
          setMission(msg.mission);
          const won =
            msg.outcome.state === Match.over &&
            msg.outcome.winner === myPlayerId();
          const key = missionKey();
          if (won && key && !replay) markMissionComplete(key);
        }
        if (msg.weather) setWeather(msg.weather);
        // Almost always empty both times: a new empty array is a change to
        // everything that reads it, and this runs four times a second.
        if (msg.invariantViolations.length > 0 || violations().length > 0) {
          setViolations(msg.invariantViolations);
        }
        const lines = msg.debug?.lines ?? [];
        if (lines.length > 0 || debugLines().length > 0) setDebugLines(lines);
        for (const event of msg.events) hear(event, msg.tick);
        // A seat that is out has the end screen, not a pile of notices
        // about everything it has just lost.
        if (!stillPlaying(msg.outcome, players(), myPlayerId())) {
          setAlerts([]);
        }
        if (msg.buildings) {
          publishOwned();
          controls.refreshSelection();
        }
      });
    });
    host.onReplayEnded(() => {
      standStill();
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
    hidden.add(away => audio.setHidden(away));
    audio.setHidden(document.hidden);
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

    // The shaders compiled and the pictures in.
    await view.ready.catch(artFailed);
    // A first frame drawn under the screen, so that the one the player
    // sees does not hitch on uploads.
    const programsBefore = view.stats().programs;
    view.frame(performance.now());
    // The rehearsal has done its work. Its compiles are the match's, so they
    // are done too, or nearly; it goes once they are.
    const {stage} = warm;
    if (stage) {
      const retire = (): void => stage.retire(view);
      void stage.ready.then(retire, retire);
    }
    startMark('first-frame', false, {
      programsBefore,
      programsAfter: view.stats().programs,
    });
    // A new version asked to take the page while this loaded reloads it
    // into the same match, from behind the loading screen; otherwise the
    // match starts, and no new version takes the page until the menu.
    await matchReady();

    // The clock starts now. A new mission waits, paused, for its briefing
    // to be read; a saved one carries on where it stood.
    if (!net) {
      if (newMission) {
        setSpeed(0);
        setBriefing('start');
      } else {
        host.setSpeed(speed());
      }
    }
    hideLoading(claim);
    console.info(
      `[match] ready after ${(performance.now() - loadingSince).toFixed(0)} ms`,
    );

    const meter = new FrameMeter();
    let frame = 0;
    /** What has gone wrong in a frame, each said once. */
    const failed = new Set<string>();
    const loop = (): void => {
      // The next frame first: one that throws is a frame lost, not the
      // picture frozen for the rest of the match.
      frame = requestAnimationFrame(loop);
      try {
        const now = performance.now();
        hidden.frame(now);
        controls.frame(now);
        audio.frame(now);
        view.setPace(speed());
        if (view.frame(now)) {
          const reading = meter.drawn(now);
          if (reading) setFrameReading(reading);
        }
        setSimTick(init.reader.tick);
        if (!opened) {
          const at = homeSpot();
          if (at) {
            lookAbove(at);
            opened = true;
          }
        }
      } catch (error) {
        const said = String(error);
        if (!failed.has(said)) {
          failed.add(said);
          console.error('A frame failed:', error);
        }
      }
    };
    frame = requestAnimationFrame(loop);
    teardown.push(() => cancelAnimationFrame(frame));
    return screen;
  } catch (err) {
    screen.dispose();
    throw err;
  }
}
