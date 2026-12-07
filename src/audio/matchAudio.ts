/**
 * A match's sound: the one thing the match screen makes of src/audio/. It
 * reads what the screen already has (the published units, the mirrored
 * buildings, the structural frames and the view's ground corners and fog) and
 * changes none of it.
 */
import type {StructuralUpdate} from '../protocol/messages.ts';
import type {SabReader} from '../protocol/sabLayout.ts';
import type {MatchView, ViewWorld} from '../render/viewApi.ts';
import {inBounds, tileIdx} from '../shared/grid.ts';
import {seasonAt} from '../sim/defs/seasons.ts';
import {footprintCentre, footprintOf} from '../sim/footprint.ts';
import * as Season from '../sim/ids/seasonIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {Owner} from '../sim/ids/types.ts';
import type {Weather} from '../sim/systems/weather.ts';
import {Ambience, SILENCE, type AmbienceMix} from './ambience.ts';
import {audioEngine} from './engine.ts';
import {BuildingWatch, newsCue} from './newsCues.ts';
import {lean, listenerFrom, place, type Listener} from './spatial.ts';
import {UnitCues} from './unitCues.ts';

/** How often the units are listened to, in milliseconds. */
const SCAN_MS = 50;
/** How often the wind and water are set. */
const MIX_MS = 400;
/** A sim whose tick has not moved for this long is paused or waiting. */
const STILL_MS = 400;
/** Ground samples across the view, each way. */
const SAMPLES = 9;

export interface MatchAudioInit {
  view: Pick<MatchView, 'viewCorners' | 'fog' | 'workBeat'>;
  units: SabReader;
  world: ViewWorld;
  /** The seat watching now. */
  viewer: () => Owner;
}

export interface MatchAudio {
  /** A structural frame, already applied to the world. */
  structural(msg: StructuralUpdate): void;
  /** Once an animation frame, with its time. */
  frame(nowMs: number): void;
  setHidden(away: boolean): void;
  dispose(): void;
}

/** What share of the ground in view is water, and what share woods. */
function ground(
  world: ViewWorld,
  listener: Listener,
): {water: number; woods: number} {
  const {size, terrain} = world.map;
  let water = 0;
  let woods = 0;
  const {right} = listener;
  for (let i = 0; i < SAMPLES; i++) {
    // Across the screen and down it, whichever way the camera looks.
    const across = ((i / (SAMPLES - 1)) * 2 - 1) * listener.halfWidth;
    for (let j = 0; j < SAMPLES; j++) {
      const down = ((j / (SAMPLES - 1)) * 2 - 1) * listener.halfDepth;
      const x = Math.floor(listener.x + across * right.x - down * right.y);
      const y = Math.floor(listener.y + across * right.y + down * right.x);
      if (!inBounds(x, y, size)) continue;
      const here = terrain[tileIdx(x, y, size)];
      if (here === Terrain.water) water++;
      else if (here === Terrain.forest) woods++;
    }
  }
  const all = SAMPLES * SAMPLES;
  return {water: water / all, woods: woods / all};
}

export function createMatchAudio(init: MatchAudioInit): MatchAudio {
  const {view, units, world, viewer} = init;
  const engine = audioEngine();
  engine.reset();
  const cues = new UnitCues();
  const watch = new BuildingWatch(world.buildings);
  let ambience: Ambience | null = null;
  const cancelReady = engine.whenReady((ctx, out) => {
    ambience = new Ambience(ctx, out);
  });
  let weather: Weather = {rain: false, typhoon: null};
  let tick = units.tick;
  let tickMoved = 0;
  let scanned = 0;
  let mixed = 0;
  let creatureAt = 0;

  const listener = (): Listener | null => listenerFrom(view.viewCorners());
  const sees = (x: number, y: number): boolean => {
    const fog = view.fog();
    const {size} = world.map;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    return (
      !fog || (inBounds(tx, ty, size) && !!fog.visible[tileIdx(tx, ty, size)])
    );
  };

  /** Set the bed from what is in view, and now and then let a bird or a
   * cricket be heard. */
  const nature = (nowMs: number, ear: Listener): void => {
    const season = seasonAt(units.tick);
    const here = ground(world, ear);
    const storm = weather.typhoon?.raging === true;
    const mix: AmbienceMix = {
      wind: storm ? 1.8 : season === Season.winter ? 1 : 0.6,
      water: Math.min(1, here.water * 2.5),
      rain: storm ? 1.6 : weather.rain ? 1 : 0,
    };
    ambience?.set(mix);
    if (nowMs < creatureAt) return;
    const first = creatureAt === 0;
    creatureAt = nowMs + 3500 + Math.random() * 9000;
    if (first || weather.rain || storm) return;
    const bird = season === Season.spring || season === Season.summer;
    if (!bird && season !== Season.autumn) return;
    // Fewer birds over bare ground.
    if (bird && Math.random() > 0.35 + here.woods * 2) return;
    engine.play(bird ? 'bird' : 'cricket', {
      gain: 0.4 + Math.random() * 0.6,
      pan: Math.random() * 1.4 - 0.7,
    });
  };

  return {
    structural(msg) {
      if (msg.weather) weather = msg.weather;
      const ear = listener();
      for (const event of msg.events) {
        const cue = newsCue(event, viewer());
        if (cue) {
          engine.play(cue.id, {pan: ear && cue.at ? lean(ear, cue.at) : 0});
        }
      }
      if (!msg.buildings) return;
      const {placed, gone} = watch.changes(world.buildings, viewer());
      // A reconnect's whole new picture is not news.
      if (msg.fullMap) return;
      if (placed.length > 0) {
        const at = footprintCentre(footprintOf(placed[0]!));
        engine.play('placed', {pan: ear ? lean(ear, at) : 0});
      }
      for (const b of gone) {
        const at = footprintCentre(footprintOf(b));
        const heard = ear && place(ear, at);
        if (heard && (b.owner === viewer() || sees(at.x, at.y))) {
          engine.play('collapse', heard);
        }
      }
    },
    frame(nowMs) {
      if (nowMs - scanned < SCAN_MS) return;
      scanned = nowMs;
      if (units.tick !== tick) {
        tick = units.tick;
        tickMoved = nowMs;
      }
      if (!engine.running) return;
      const ear = listener();
      if (!ear) return;
      if (nowMs - mixed >= MIX_MS) {
        mixed = nowMs;
        nature(nowMs, ear);
      }
      // Nobody swings an axe in a paused world.
      if (nowMs - tickMoved > STILL_MS || units.latest.publishSeq <= 0) return;
      const due = cues.scan(units.latest, {
        now: nowMs / 1000,
        listener: ear,
        viewer: viewer(),
        sees,
        beat: id => view.workBeat(id),
      });
      for (const cue of due) engine.play(cue.id, cue);
    },
    setHidden(away) {
      engine.setHidden(away);
    },
    dispose() {
      cancelReady();
      ambience?.set(SILENCE);
      ambience?.dispose();
      ambience = null;
      engine.reset();
      engine.setHidden(false);
    },
  };
}
