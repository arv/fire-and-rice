/// <reference lib="webworker" />

import {packExplored, unpackExplored} from '../account/saveEnvelope';
import {BuildingFeed} from '../protocol/buildingFeed';
import * as MainToWorkerKind from '../protocol/mainToWorkerKindEnum.ts';
import type {
  MainToWorker,
  StructuralUpdate,
  WorkerToMain,
} from '../protocol/messages';
import {missionSnap} from '../protocol/missionSnap';
import {
  REPLAY_FORMAT,
  serializeReplay,
  type ReplayData,
} from '../protocol/replay';
import {SAB_BYTES, SabWriter} from '../protocol/sabLayout';
import {
  snapCargo,
  snapHeaps,
  snapPlayers,
  unitRows,
} from '../protocol/snapshot';
import {StatsFeed} from '../protocol/statsFeed';
import * as WorkerToMainKind from '../protocol/workerToMainKindEnum.ts';
import {tileCount} from '../shared/grid';
import {REPLAY_VERSION} from '../shared/replayVersion';
import {AiSeats} from '../sim/aiSeats';
import {createWorldAsync, type WorldConfig} from '../sim/create';
import {checkInvariants} from '../sim/debug/invariants';
import {debugOverlay} from '../sim/debug/overlay';
import * as Match from '../sim/ids/matchStateEnum.ts';
import {deserializeWorld, serializeWorld} from '../sim/save';
import {historyOf} from '../sim/systems/history';
import {varietyOf} from '../sim/systems/variety';
import {weatherOf} from '../sim/systems/weather';
import {TICK_MS, tickWorld, type PlayerCommand} from '../sim/tick';
import type {World} from '../sim/world';
import {SoloWatch} from './soloWatch';

/** Ticks between structural frames when the seat watching has no news of
 * the ground. */
const STRUCT_INTERVAL = 5;

/**
 * Single player: owns the World and the fixed-timestep loop, publishes unit
 * state to the SAB and structural state over postMessage. Of the ground and
 * the buildings it posts what the seat watching has seen (soloWatch.ts), as
 * the server does; every unit is published, and the view hides those out of
 * the seat's sight.
 *
 * Multiplayer does not come through here at all — the server owns that
 * world and netWorker.ts renders what it sends. The two speak the same
 * worker protocol, so nothing downstream can tell them apart.
 */

let world: World | null = null;
let writer: SabWriter | null = null;
let speed = 1; // ticks per interval; 0 = paused
let pendingCommands: PlayerCommand[] = [];
let lastInvariantViolations: string[] = [];
let ai: AiSeats | null = null;
/** The seat the match was started as. */
let viewer = 0;
/** What the seat watching has seen of the world, which is what it is shown. */
let watch: SoloWatch | null = null;
/** A replay's watcher asked to see as another seat, or without the fog, and
 * has not been answered. */
let asked: {seat: number; fog: boolean} | null = null;
/** Debug overlay open on the main thread — only then send debug lines. */
let debugEnabled = false;

/**
 * The match's replay log, written as it happens: the config and save the
 * world booted from, plus every command each tick executed — the player's
 * and the AI seats' alike. Storing the AI's moves (rather than re-deciding
 * them on playback) is what frees the AI algorithm to change between
 * builds without invalidating old replays; the sim itself must still
 * match, which is what the REPLAY_VERSION stamp guards. Always on for a live
 * solo match (the cost is a few bytes per order); null while *playing
 * back* a replay.
 */
let recording: {
  config: ReplayData['config'];
  loadData?: string;
  /** The ground the seat had seen when `loadData` was saved. */
  explored?: Uint8Array;
  commands: ReplayData['commands'];
} | null = null;

/** Playback mode: the log being replayed, and a cursor into it. */
let replay: ReplayData | null = null;
let replayCmdIdx = 0;
/** Cursor into the log's chat, walked the same way as the commands'. */
let replayChatIdx = 0;
let replayEndedPosted = false;

const post = (msg: WorkerToMain): void => {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
};

self.onmessage = (e: MessageEvent<MainToWorker>) => {
  const msg = e.data;
  switch (msg.type) {
    case MainToWorkerKind.init:
      // init awaits a mission's code-split map chunk, so it's async; a
      // failure must still reach worker.onerror (simHost surfaces it and
      // rejects start), so rethrow outside the promise chain — as a real
      // Error, because onerror's message is built from the thrown value
      // and a bare string or undefined would reach the main thread as
      // "sim worker failed: undefined". Messages landing in the window
      // before the world exists are safe: commands queue, and every pump
      // path guards on a null world.
      viewer = msg.viewer;
      init(msg.config, msg.loadData, msg.explored, msg.replay).catch(
        (err: unknown) => {
          setTimeout(() => {
            throw err instanceof Error ? err : new Error(String(err));
          });
        },
      );
      break;
    case MainToWorkerKind.commands:
      // A replay's diet is the log, nothing else: a stray order clicked
      // during playback must not fork the recorded history.
      if (replay) break;
      pendingCommands.push(...msg.commands);
      break;
    case MainToWorkerKind.setSpeed:
      speed = msg.speed;
      // Pausing stopped the pump timer (see pump); waking restarts it.
      if (speed > 0) startPump();
      break;
    case MainToWorkerKind.setDebug:
      debugEnabled = msg.enabled;
      // Fill the overlay at once instead of waiting for the next matcher
      // interval to ship a structural frame.
      if (debugEnabled) postStructural();
      break;
    case MainToWorkerKind.watch:
      // Answered at once, with the whole of what that seat is shown: a
      // replay may be standing still. Only a replay keeps the memory of
      // every seat; a match being played is seen as the seat that plays it.
      asked = (replay && watch?.watch(msg.seat, msg.fog)) || null;
      if (asked) postStructural();
      break;
    case MainToWorkerKind.setHidden:
      // Backgrounded: freeze the world where it stands. The timer goes too —
      // not just the ticks — so the worker stops waking the CPU 100 times a
      // second for nothing. `speed` is untouched: coming back resumes at
      // whatever rate the player had chosen, with no time having passed.
      hidden = msg.hidden;
      if (hidden) stopPump();
      else startPump();
      break;
    case MainToWorkerKind.requestSave:
      if (world && watch) {
        post({
          type: WorkerToMainKind.saved,
          data: serializeWorld(world),
          explored: watch.explored(viewer),
        });
      }
      break;
    case MainToWorkerKind.chat:
      // Nobody at a solo table to say it to; the HUD never opens the chat
      // line outside a networked match anyway.
      break;
    case MainToWorkerKind.requestReplay:
      // Unlike the server's replayFor, solo answers at any point in the
      // match: the only human whose game could be spoiled is the one
      // asking. endTick marks where the recording was cut — playback
      // pauses there — and the recording itself never pauses, so saving
      // again later simply captures more. Empty only in playback (no
      // recording to hand out), which the Save button reports as nothing
      // to save.
      if (world && recording) {
        post({
          type: WorkerToMainKind.replayData,
          // replayVersion right after format — readReplayVersion scans
          // only the head of the file for it.
          data: serializeReplay({
            format: REPLAY_FORMAT,
            replayVersion: REPLAY_VERSION,
            savedAt: new Date().toISOString(),
            config: recording.config,
            ...(recording.loadData !== undefined
              ? {loadData: recording.loadData}
              : {}),
            // The fog the match booted with. Only rides a replay that
            // resumes from a save — the world it belongs to.
            ...(recording.loadData !== undefined && recording.explored
              ? {explored: packExplored(recording.explored)}
              : {}),
            commands: recording.commands,
            endTick: world.tick,
          }),
        });
      } else {
        post({type: WorkerToMainKind.replayData, data: ''});
      }
      break;
  }
};

async function init(
  config: WorldConfig,
  loadData?: string,
  fogSeed?: string,
  replayData?: ReplayData,
): Promise<void> {
  if (replayData) {
    // Playback: the log carries its own recipe; whatever rode the init
    // message beside it is ignored, and nothing is re-recorded.
    replay = replayData;
    config = replayData.config;
    loadData = replayData.loadData;
    fogSeed = replayData.explored;
  }
  world =
    loadData !== undefined
      ? deserializeWorld(loadData)
      : await createWorldAsync(config);
  const explored =
    fogSeed !== undefined
      ? unpackExplored(fogSeed, tileCount(world.map.size))
      : undefined;
  if (!replay) recording = {config, loadData, explored, commands: []};
  // AI seats think next to the world, the same way the server runs them —
  // live only. Playback never boots the brains: the log already holds
  // every move they made, which is exactly what lets their algorithm
  // change under an old replay's feet.
  ai = replay ? null : new AiSeats(world);
  const sab = new SharedArrayBuffer(SAB_BYTES);
  writer = new SabWriter(sab);

  // A replay can be watched as any seat of it, so every seat's memory is
  // kept from the start.
  watch = new SoloWatch(
    world,
    viewer,
    explored,
    replay ? world.players.map((_, seat) => seat) : [],
  );
  const shown = watch.show(world);
  post({
    type: WorkerToMainKind.ready,
    sab,
    // The first showing is of the whole ground.
    map: shown.fullMap!,
    buildings: shown.buildings,
    ...(shown.explored ? {explored: shown.explored} : {}),
  });

  publish();
  postStructural();
  startPump();
}

let lastPump = 0;
let acc = 0;
/** Cap on banked time, so a long stall catches up rather than stampeding. */
const MAX_CATCHUP_QUANTA = 10;
/** Page hidden (main thread's report): the sim holds still, timer stopped. */
let hidden = false;
let pumpTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Dedicated-worker timers are not throttled like main-thread timers, so a
 * plain interval drives the sim at full rate however the page is displayed —
 * until the main thread says it isn't displayed at all, and the timer stops
 * outright (see 'setHidden'). The accumulator carries the remainder, so the
 * loop never quantises to whatever the timer actually did — which is what
 * lets the interval run at half a tick rather than finer: frequent timer
 * wakeups are exactly the thing that keeps a phone's CPU out of its deep
 * idle states, and 100 wakes a second for a 20 Hz sim bought only command
 * latency nobody could feel below half a tick anyway. Starting always
 * resets the clock and drops banked time: a resume continues, it does not
 * catch up.
 */
function startPump(): void {
  if (pumpTimer !== null || hidden || !world || decided()) return;
  lastPump = performance.now();
  acc = 0;
  pumpTimer = setInterval(pump, TICK_MS / 2);
}

/** A decided match stands still, so that its replay ends where it was
 * decided. Playback stops where its log does instead. */
function decided(): boolean {
  return !replay && world?.outcome.state === Match.over;
}

function stopPump(): void {
  if (pumpTimer === null) return;
  clearInterval(pumpTimer);
  pumpTimer = null;
}

function pump(): void {
  if (!world || !writer) return;
  const now = performance.now();
  acc = Math.min(acc + (now - lastPump), TICK_MS * MAX_CATCHUP_QUANTA);
  lastPump = now;
  // While paused, commands stay queued and apply on unpause — the classic
  // "issue orders during pause" affordance. Banked time is dropped, and so
  // is the timer itself: nothing can happen until setSpeed restarts it, so
  // ticking an interval just to return here would be wakeups for nothing.
  if (speed <= 0) {
    acc = 0;
    stopPump();
    return;
  }
  let ran = false;
  outer: while (acc >= TICK_MS) {
    acc -= TICK_MS;
    // One 50ms quantum = `speed` ticks, commands on its first tick.
    const commands = pendingCommands;
    pendingCommands = [];
    for (let i = 0; i < speed; i++) {
      if (decided()) {
        stopPump();
        break outer;
      }
      // Playback stops where the recording stopped: pause in place rather
      // than run on into ticks the log never saw.
      if (replay && world.tick >= replay.endTick) {
        speed = 0;
        if (!replayEndedPosted) {
          replayEndedPosted = true;
          // The last words: a line said after the final tick ran carries
          // that tick's number, and this branch is reached before the
          // tick below would have said it.
          postReplayChat(world.tick);
          post({type: WorkerToMainKind.replayEnded});
          // The pause skips future matcher intervals, so whatever the HUD
          // is still owed (outcome, rosters) ships now or never.
          postStructural();
        }
        break outer;
      }
      const executed = replay
        ? replayCommandsFor(world.tick)
        : i === 0
          ? commands
          : [];
      // What the table said as this tick arrived, said again on screen.
      // Off the sim's path entirely: chat never reaches tickWorld.
      if (replay) postReplayChat(world.tick);
      // Brains decide from the state this tick starts in, and go in with
      // the player's orders — no frame of hindsight. (Playback has no
      // brains; their moves are already in `executed`, off the log.)
      if (ai) executed.push(...ai.decide(world));
      // Log everything this tick executes — the player's orders and the
      // AI's — under the tick it actually applies on, which is this one,
      // not the tick it was sent on.
      if (recording && executed.length > 0) {
        recording.commands.push({tick: world.tick, commands: executed.slice()});
      }
      tickWorld(world, executed);
      // At every tick, so that what the seat remembers is the match's and
      // not this pump's.
      watch?.look(world, world.pendingDeltas.splice(0));
      // Per tick, not per quantum: the replay's end can break out of the
      // middle of a quantum, and the ticks that ran before it still owe
      // the SAB their final positions.
      ran = true;
      if (import.meta.env.DEV && world.tick % 20 === 0) {
        lastInvariantViolations = checkInvariants(world).violations;
        for (const v of lastInvariantViolations)
          console.warn(`[invariant] t${world.tick} ${v}`);
      }
    }
  }
  // Both of these are guarded, and the tick loop above deliberately is
  // not: a tick that throws is a sim bug, and swallowing it would leave a
  // half-stepped world running. These two are read-only projections of a
  // world that has already ticked cleanly, and a projection that fails is
  // worth strictly less than the match it used to take down with it.
  //
  // Unguarded, one bad projection threw out of pump() on every interval —
  // and it threw AFTER the ticks and after publish(), so the units kept
  // walking about on the SAB while the HUD's only structural channel was
  // dead. Every panel fed by that channel (the building roster, the
  // players, stock, techs, research, the selected building's card) froze
  // at its last value for the rest of the match, and nothing anywhere said
  // so — simHost's worker.onerror answered by rejecting a promise that had
  // resolved long before. A frozen HUD over a moving world is the worst of
  // the outcomes available here, worse than a missed frame and worse than
  // an error card, precisely because it still looks like a working game.
  if (ran) {
    try {
      publish();
    } catch (err) {
      reportFatal(err);
    }
    // Guards itself — see postStructural.
    if (world.tick % STRUCT_INTERVAL === 0 || watch?.owes || decided()) {
      postStructural();
    }
  }
}

/**
 * The frame could not be drawn up. Say so once — to the console for
 * whoever is debugging, and to the main thread, which is the half that can
 * actually tell the player their HUD has stopped being true.
 *
 * Once, not once per interval: this fires at up to 40 Hz, and a report per
 * failure would bury the first one (the only one that names the cause)
 * under thousands of copies of itself.
 */
let fatalReported = false;
function reportFatal(err: unknown): void {
  if (fatalReported) return;
  fatalReported = true;
  const message = err instanceof Error ? err.message : String(err);
  // The thrown value beside the line, not just the message read off it:
  // the stack is the half that says WHERE the frame came apart, and this
  // is the one report anybody gets. Losing it in the error path whose
  // whole job is making a failure diagnosable would be a poor joke.
  console.error(
    `[sim worker] could not post a structural frame: ${message}`,
    err,
  );
  // Stop here rather than wait to be told. The main thread pauses us when
  // it takes the message, but that is a round trip, and in the case worth
  // caring about — a frame that fails before runMatch has registered for
  // it — the message is latched and the pause does not come until the
  // asset loads finish, seconds later. Every tick in that window is a tick
  // nobody can be shown: the roster this world would need to explain
  // itself is exactly what just failed, so the sim would only run further
  // from the last frame the player actually saw, on a phone's battery.
  //
  // `speed` and not the timer alone: stopPump by itself is undone by the
  // next startPump (an unhide would do it), while a zero speed puts the
  // pump straight back to sleep on its first pass, whoever wakes it.
  speed = 0;
  stopPump();
  post({type: WorkerToMainKind.fatal, message});
}

/** The lines said up to and including this tick that have not been shown
 * yet. Unlike the commands, a line stamped before the world's tick is
 * still said rather than dropped: a replay resumed from a save has no
 * order to misapply here, only words the player would otherwise miss. */
function postReplayChat(tick: number): void {
  const entries = replay?.chat;
  if (!entries) return;
  while (
    replayChatIdx < entries.length &&
    entries[replayChatIdx]!.tick <= tick
  ) {
    const {playerId, text} = entries[replayChatIdx]!;
    post({type: WorkerToMainKind.chat, playerId, text});
    replayChatIdx++;
  }
}

/** The logged commands for one tick — players' and AI seats' alike — as a
 * fresh array. The log is sorted, so a cursor walks it once. */
function replayCommandsFor(tick: number): PlayerCommand[] {
  const out: PlayerCommand[] = [];
  if (!replay) return out;
  const entries = replay.commands;
  while (replayCmdIdx < entries.length && entries[replayCmdIdx]!.tick <= tick) {
    // `<` can only mean a log from a save the world has already moved past;
    // dropping is safer than applying an order to the wrong tick.
    if (entries[replayCmdIdx]!.tick === tick)
      out.push(...entries[replayCmdIdx]!.commands);
    replayCmdIdx++;
  }
  return out;
}

/** Each roster as last posted, stringified — how an unchanged section is
 * recognized and left out of the frame (see postStructural). */
const buildingFeed = new BuildingFeed();
const statsFeed = new StatsFeed();
let lastPlayersBody = '';
let lastMiscBody = '';
let lastWeatherBody = '';
/** The match's home and omens are told once, with the first frame. */
let varietyTold = false;
let lastCargoBody = '';
let lastHeapsBody = '';

/**
 * Draw up and post a structural frame, and never throw out of it.
 *
 * Guarded here rather than at each of the three call sites, because the
 * one that matters most is the hardest to see: init() posts the opening
 * frame, and a throw there escapes through init's own rethrow into
 * worker.onerror — the same path a boot failure takes, at a moment when
 * the match has already reported itself ready. Every route into this
 * function ends the same way, so the guard belongs on the function.
 */
function postStructural(): void {
  try {
    postStructuralOrThrow();
  } catch (err) {
    reportFatal(err);
  }
}

function postStructuralOrThrow(): void {
  if (!world || !watch) return;
  // A village changes its rosters far less often than the struct cadence,
  // yet each full frame made the main thread — the battery-relevant one —
  // rebuild its building mirror, re-key the roster and republish the
  // selected building. So each section ships only when it changed: deltas
  // and events are one-shot news and always do, and an entirely news-less
  // frame is not posted at all. (Stringifying to compare costs this worker
  // about what the structured clone would have.)
  const {mapDeltas, fullMap, explored, ...shown} = watch.show(world);
  const buildings = buildingFeed.next(shown.buildings);
  const players = snapPlayers(world);
  const watching = asked;
  asked = null;
  const events = world.pendingEvents.splice(0);
  // While the debug overlay is open it counts as news every interval.
  const debug = debugEnabled ? debugOverlay(world) : undefined;
  const playersBody = JSON.stringify(players);
  const stats = statsFeed.next(
    historyOf(world),
    viewer,
    // A replay is watched as any seat, so it tells every seat's.
    replay !== null ||
      world.outcome.state === Match.over ||
      world.players[viewer]?.alive === false,
  );
  const mission = missionSnap(world);
  const weather = weatherOf(world);
  const weatherBody = JSON.stringify(weather);
  const miscBody = JSON.stringify([
    world.admin,
    world.outcome,
    lastInvariantViolations,
    mission,
  ]);
  const playersChanged = playersBody !== lastPlayersBody;
  const miscChanged = miscBody !== lastMiscBody;
  const weatherChanged = weatherBody !== lastWeatherBody;
  const cargo = snapCargo(world);
  const cargoBody = JSON.stringify(cargo);
  const cargoChanged = cargoBody !== lastCargoBody;
  const heaps = snapHeaps(world);
  const heapsBody = JSON.stringify(heaps);
  const heapsChanged = heapsBody !== lastHeapsBody;
  if (
    mapDeltas.length === 0 &&
    !fullMap &&
    !watching &&
    events.length === 0 &&
    !buildings &&
    !playersChanged &&
    !miscChanged &&
    !weatherChanged &&
    !cargoChanged &&
    !heapsChanged &&
    !stats &&
    debug === undefined
  ) {
    return;
  }
  lastPlayersBody = playersBody;
  lastMiscBody = miscBody;
  lastWeatherBody = weatherBody;
  lastCargoBody = cargoBody;
  lastHeapsBody = heapsBody;
  const msg: StructuralUpdate = {
    type: WorkerToMainKind.structural,
    tick: world.tick,
    mapDeltas,
    ...(fullMap ? {fullMap} : {}),
    ...(explored ? {explored} : {}),
    ...(watching ? {watch: watching} : {}),
    admin: {...world.admin},
    events,
    outcome: world.outcome,
    invariantViolations: lastInvariantViolations,
    ...(buildings ? {buildings} : {}),
    ...(playersChanged ? {players} : {}),
    ...(weatherChanged ? {weather} : {}),
    ...(varietyTold ? {} : {variety: varietyOf(world)}),
    ...(cargoChanged ? {cargo} : {}),
    ...(heapsChanged ? {heaps} : {}),
    ...(stats ? {stats} : {}),
    ...(debug ? {debug} : {}),
    ...(mission ? {mission} : {}),
  };
  post(msg);
  varietyTold = true;
}

function publish(): void {
  if (!world || !writer) return;
  writer.publish(unitRows(world), world.tick);
}
