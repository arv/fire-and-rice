/** How many sounds may play at once: a limit for each sound, for each group
 * and a least gap between two starts of the same one. Nothing playing is cut
 * short; what has no room is simply not heard. */
import type {SoundDef, SoundGroup} from './sounds.ts';

export const GROUP_VOICES: Readonly<Record<SoundGroup, number>> = {
  work: 5,
  combat: 7,
  notice: 4,
  nature: 2,
};

type Limited = Pick<SoundDef, 'id' | 'group' | 'seconds' | 'atOnce' | 'gap'>;

export class VoiceLimiter {
  #playing: {id: string; group: SoundGroup; until: number}[] = [];
  #started = new Map<string, number>();

  /** Take a voice for this sound at `now` (seconds), or say there is none. */
  take(sound: Limited, now: number): boolean {
    this.#playing = this.#playing.filter(p => p.until > now);
    const last = this.#started.get(sound.id);
    if (last !== undefined && now - last < sound.gap) return false;
    let same = 0;
    let group = 0;
    for (const p of this.#playing) {
      if (p.id === sound.id) same++;
      if (p.group === sound.group) group++;
    }
    if (same >= sound.atOnce || group >= GROUP_VOICES[sound.group]) {
      return false;
    }
    this.#started.set(sound.id, now);
    this.#playing.push({
      id: sound.id,
      group: sound.group,
      until: now + sound.seconds,
    });
    return true;
  }

  /** Start afresh: nothing playing and no gaps running. */
  clear(): void {
    this.#playing = [];
    this.#started.clear();
  }

  /** How many are sounding at `now`. */
  count(now: number): number {
    return this.#playing.filter(p => p.until > now).length;
  }
}
