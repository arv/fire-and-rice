import {beforeEach, describe, expect, it, vi} from 'vitest';
import * as store from '../account/replayStore';
import * as upload from '../account/replayUpload';
import {MatchRecording} from './matchRecording';

vi.mock('../account/replayStore', () => ({
  keepFinishedMatch: vi.fn(async () => ({name: 'kept', url: '?kept'})),
  saveReplayFile: vi.fn(async (name: string) => name),
  stageReplay: vi.fn(async () => undefined),
}));
vi.mock('../account/replayUpload', () => ({
  apiOrigin: () => 'https://here',
  uploadReplay: vi.fn(),
  worthUploading: (_: string, tick: number) => tick >= 100,
}));

const request = vi.fn(async () => 'log');
const solo = (): MatchRecording => new MatchRecording(request, 'solo');

beforeEach(() => {
  vi.clearAllMocks();
  request.mockImplementation(async () => 'log');
});

describe('a match’s recording', () => {
  it('is filed once, however often its end is seen or asked for', async () => {
    const r = solo();
    r.saw(1, false);
    r.saw(2, true);
    r.saw(2, true);
    expect(await r.save()).toBe('kept');
    expect(await r.watch()).toBe('?kept');
    expect(request).toHaveBeenCalledTimes(1);
    expect(store.keepFinishedMatch).toHaveBeenCalledExactlyOnceWith(
      'log',
      expect.objectContaining({source: 'solo', origin: 'https://here'}),
    );
    expect(store.saveReplayFile).not.toHaveBeenCalled();
  });

  it('is not filed for a save loaded already decided', () => {
    solo().saw(9, true);
    expect(request).not.toHaveBeenCalled();
  });

  it('plays and saves the log so far while the match goes on', async () => {
    const r = solo();
    r.saw(1, false);
    expect(await r.watch()).toBe('?rewatch');
    expect(store.stageReplay).toHaveBeenCalledWith('log');
    expect(await r.save()).toBeTruthy();
    expect(store.keepFinishedMatch).not.toHaveBeenCalled();
  });

  it('has nothing to give when the worker has no log', async () => {
    request.mockImplementation(async () => '');
    const r = solo();
    r.saw(1, false);
    expect(await r.watch()).toBeNull();
    expect(await r.save()).toBeNull();
    r.saw(2, true);
    expect(await r.watch()).toBeNull();
    expect(store.keepFinishedMatch).not.toHaveBeenCalled();
  });

  it('goes up when a match that was a game is walked out of', async () => {
    const r = solo();
    r.saw(100, false);
    expect(await r.leave()).toBe('log');
    expect(upload.uploadReplay).toHaveBeenCalledExactlyOnceWith('log', {
      source: 'solo',
      ending: 'abandoned',
      origin: 'https://here',
    });
  });

  it('owes nothing for one bounced off, or a networked one', () => {
    const short = solo();
    short.saw(99, false);
    expect(short.leave()).toBeNull();
    const net = new MatchRecording(request, 'net');
    net.saw(100, false);
    expect(net.leave()).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('is waited for, not sent again, when the player leaves at the end', async () => {
    const r = new MatchRecording(request, 'net');
    r.saw(1, false);
    r.saw(2, true);
    expect(await r.leave()).toBe('log');
    expect(request).toHaveBeenCalledTimes(1);
    expect(upload.uploadReplay).not.toHaveBeenCalled();
  });
});
