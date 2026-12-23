/// <reference types="node" />
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, expect, it} from 'vitest';
import {createMatch} from '../sim/ai/match.ts';
import {minutes} from '../sim/defs/time.ts';
import {hashWorld} from '../sim/hash.ts';
import {REPLAY_VERSION} from './replayVersion.ts';

/**
 * The guard that keeps REPLAY_VERSION honest. A replay is a command log re-run
 * through the sim, so it plays back faithfully only if the sim ticks as it did
 * when the log was written. Two pins, both in replayPin.json:
 *
 * - `surface`: a hash of the TRACKED source files playback rests on. It says
 *   "the code changed". Strict on purpose: a comment edit moves it too.
 * - `golden`: the `hashWorld` of a scripted match (fixed seed, three computer
 *   seats, GOLDEN_MINUTES of ticks). It says "the behaviour changed", and
 *   catches what source text can't: a data file, a dependency, an engine
 *   difference.
 *
 * The surface is read from `git ls-files`, never a directory glob, so an
 * untracked stray (a scratch map, a half-written file, a merge's leftovers)
 * cannot move the hash: the old pin broke on those again and again.
 *
 * WHEN A PIN FAILS
 *  1. Did sim behaviour or the replay format change? (balance numbers,
 *     worldgen, tick systems, command semantics, serialized shape: yes.
 *     comments, formatting, error text, brain-only AI changes, which playback
 *     never runs: no.)
 *  2. If yes, bump REPLAY_VERSION in src/shared/replayVersion.ts and add a
 *     line saying why. Old replays then stop playing, the honest outcome.
 *  3. Either way, re-pin:
 *       REPLAY_PIN_UPDATE=1 pnpm exec vitest run src/shared/replayVersion.test.ts
 *     and commit replayPin.json.
 *
 * WHEN A MERGE CONFLICTS IN replayPin.json (or both sides bumped
 * REPLAY_VERSION): never hand-merge a hash. Take either side, finish the
 * merge, then step 3. If both sides bumped, keep one bump unless the two
 * changes had already shipped separately.
 */

const GOLDEN_SEED = 20_260_601;
const GOLDEN_SEATS = 3;
const GOLDEN_MINUTES = 20;

const PIN_FILE = resolve(import.meta.dirname, 'replayPin.json');
const ROOT = resolve(import.meta.dirname, '../..');

/** What playback depends on: the sim, authored maps, shared primitives, and
 * the replay format itself. */
const INCLUDE = [
  /^src\/sim\/.*\.(ts|json)$/,
  /^src\/shared\/[^/]+\.ts$/,
  /^src\/protocol\/replay\.ts$/,
];
const EXCLUDE = [
  /\.test\.ts$/,
  /^src\/sim\/testUtils\.ts$/, // test scaffolding, never ticks
  /^src\/sim\/debug\//, // DEV-only observers
  /^src\/shared\/replayVersion\.ts$/, // the version is the output
  /^src\/sim\/ai\/match\.ts$/, // the evaluation harness, not the sim
];

function surface(): string[] {
  const out = execFileSync('git', ['ls-files', '-z', '--', 'src'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  // A Set: an unmerged path is listed once per stage.
  return [...new Set(out.split('\0').filter(Boolean))]
    .filter(p => INCLUDE.some(r => r.test(p)) && !EXCLUDE.some(r => r.test(p)))
    .sort();
}

function surfaceHash(files: string[]): string {
  const h = createHash('sha256');
  for (const path of files) {
    let raw: string;
    try {
      raw = readFileSync(resolve(ROOT, path), 'utf8');
    } catch {
      continue; // tracked but deleted in the working tree
    }
    // Normalised newlines: "the code changed", not "the checkout differs".
    h.update(path + '\0' + raw.replaceAll('\r\n', '\n') + '\0');
  }
  return h.digest('hex').slice(0, 32);
}

function goldenHash(): string {
  const match = createMatch({seed: GOLDEN_SEED, seats: GOLDEN_SEATS});
  match.run(minutes(GOLDEN_MINUTES));
  return hashWorld(match.world).toString(16).padStart(8, '0');
}

interface Pin {
  version: number;
  surface: string;
  golden: string;
}

function readPin(): Pin {
  return JSON.parse(readFileSync(PIN_FILE, 'utf8')) as Pin;
}

const UPDATE = process.env.REPLAY_PIN_UPDATE === '1';

const HOW =
  'If sim behaviour or the replay format changed, bump REPLAY_VERSION in ' +
  'src/shared/replayVersion.ts (and say why there); if not, leave it. Then ' +
  're-pin with:\n  REPLAY_PIN_UPDATE=1 pnpm exec vitest run ' +
  'src/shared/replayVersion.test.ts\nand commit src/shared/replayPin.json.';

describe('replay version', () => {
  it('is bumped when the compatibility surface changes', () => {
    const files = surface();
    const actual = {version: REPLAY_VERSION, surface: surfaceHash(files)};
    if (UPDATE) {
      writeFileSync(
        PIN_FILE,
        JSON.stringify({...actual, golden: goldenHash()}, null, 2) + '\n',
      );
      return;
    }
    const pin = readPin();
    expect(
      actual,
      `The replay compatibility surface changed (${actual.surface} vs pinned ` +
        `${pin.surface}) or REPLAY_VERSION did. ${HOW}`,
    ).toEqual({version: pin.version, surface: pin.surface});
  });

  it('covers the files that exist (a moved surface must not vanish)', () => {
    const files = surface();
    expect(files).toContain('src/sim/tick.ts');
    expect(files).toContain('src/shared/rng.ts');
    expect(files).toContain('src/protocol/replay.ts');
    expect(files.length).toBeGreaterThan(30);
  });

  it('ticks a scripted match to the pinned world hash', () => {
    if (UPDATE) return; // the first test wrote it
    const pin = readPin();
    expect(
      goldenHash(),
      `The scripted match (seed ${GOLDEN_SEED}, ${GOLDEN_SEATS} computer ` +
        `seats, ${GOLDEN_MINUTES} minutes) no longer ends where it did: sim ` +
        `behaviour moved. ${HOW}`,
    ).toBe(pin.golden);
  }, 300_000);
});
