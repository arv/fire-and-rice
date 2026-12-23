import {
  keepFinishedMatch,
  saveReplayFile,
  stageReplay,
  type KeptMatch,
} from '../account/replayStore';
import {apiOrigin, uploadReplay, worthUploading} from '../account/replayUpload';
import {stampName} from '../platform/fileStore';

/**
 * What becomes of the log the worker keeps of a match being played (a replay
 * being watched has none). A decided match is filed on the shelf once,
 * unasked, and everything the player does with it after that is done with the
 * filed one. Before that there is only the log so far.
 */
export class MatchRecording {
  /** The server a finished match is filed with: read now, while the address
   * bar is still this match's (see uploadReplay). */
  readonly #origin = apiOrigin();
  readonly #request: () => Promise<string>;
  readonly #source: 'solo' | 'net';
  #lastTick = 0;
  #decided = false;
  /** The match was seen still being played, so its end happened here. */
  #playedOut = false;
  /** The worker's half of keeping the decided match: its log, which a screen
   * torn down right after the end must stay up to receive. */
  #keptLog: Promise<string> | null = null;
  #kept: Promise<KeptMatch | null> | null = null;

  /** `request` asks the worker for the log as far as it goes. */
  constructor(request: () => Promise<string>, source: 'solo' | 'net') {
    this.#request = request;
    this.#source = source;
  }

  /** The tick of the newest frame. */
  get lastTick(): number {
    return this.#lastTick;
  }

  /** A frame came in. The one that decides the match files it. */
  saw(tick: number, over: boolean): void {
    this.#lastTick = tick;
    this.#decided = over;
    if (!over) this.#playedOut = true;
    // Only a match decided here: a save loaded already decided was kept when
    // it ended, and would file a copy on every load.
    else if (this.#playedOut) void this.#keep();
  }

  /** The address that plays this match back, or null if there is nothing to
   * play: the kept file once it is decided, and before that (a solo seat out
   * while the computers fight on) the log so far, through the scratch
   * slot. */
  async watch(): Promise<string | null> {
    if (this.#decided) return (await this.#keep())?.url ?? null;
    const data = await this.#request();
    if (!data) return null;
    await stageReplay(data);
    return '?rewatch';
  }

  /** The name it is saved under, or null if there is nothing to save. A
   * decided match is already on the shelf: named, not filed again. */
  async save(): Promise<string | null> {
    if (this.#decided) return (await this.#keep())?.name ?? null;
    const data = await this.#request();
    return data ? saveReplayFile(stampName(new Date()), data) : null;
  }

  /**
   * The player leaves. Answers with the log the worker still owes, which it
   * has to stay up for, or null: the decided match's, if keeping it is under
   * way, or else that of a match walked out of, which goes up to the server
   * too: a game people leave says where the game loses them. Not a networked
   * one, whose relay will not hand out a live room's log, and not one bounced
   * off before it was a game (worthUploading).
   */
  leave(): Promise<string> | null {
    if (this.#keptLog) return this.#keptLog;
    if (this.#source === 'net' || !worthUploading('abandoned', this.#lastTick))
      return null;
    const log = this.#request();
    void log.then(data =>
      uploadReplay(data, {
        source: 'solo',
        ending: 'abandoned',
        origin: this.#origin,
      }),
    );
    return log;
  }

  #keep(): Promise<KeptMatch | null> {
    if (this.#kept) return this.#kept;
    this.#keptLog = this.#request();
    this.#kept = this.#keptLog.then(data =>
      data
        ? keepFinishedMatch(data, {
            endedAt: new Date(),
            source: this.#source,
            origin: this.#origin,
          })
        : null,
    );
    return this.#kept;
  }
}
