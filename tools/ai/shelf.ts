/**
 * How people's matches went under each home ground and omen: the public
 * replay shelf (or replay files exported from the menu), played back on this
 * build and read at fixed minutes. A long run: it is not part of the test
 * suite.
 *
 *   node tools/ai/shelf.ts [--origin https://fireandrice.app] [--key KEY]
 *     [--since 2026-12-20] [--source solo|net|all] [--ids a,b]
 *     [--minutes 10,20,30] [file.json ...]
 *
 * Only recordings of this build's REPLAY_VERSION play back the same, so the
 * rest are counted and skipped. Prints a line per match for the seat the
 * recording watches through, then, per home ground and omens, the medians.
 * Where a recording came from is never printed.
 */
import {readFileSync} from 'node:fs';
import type {UploadedReplay} from '../../src/account/replayUpload.ts';
import {parseReplay} from '../../src/protocol/replay.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import {playBack, unreadable, type MatchReport} from './shelfReport.ts';

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}
const origin = flag('origin') ?? 'https://fireandrice.app';
const key = flag('key');
const since = flag('since');
const source = flag('source') ?? 'solo';
const ids = flag('ids')?.split(',');
const minutes = (flag('minutes') ?? '10,20,30').split(',').map(Number);
const files = process.argv
  .slice(2)
  .filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'));

const withKey = (url: string): string =>
  key ? `${url}?key=${encodeURIComponent(key)}` : url;

async function shelf(): Promise<{name: string; raw: string}[]> {
  const res = await fetch(withKey(`${origin}/api/all-replays`));
  if (!res.ok) throw new Error(`the shelf answered ${res.status}`);
  const rows = ((await res.json()) as {replays: UploadedReplay[]}).replays;
  const sinceMs = since ? Date.parse(since) : 0;
  const wanted = rows.filter(
    r =>
      (ids ? ids.includes(r.id) : r.uploadedMs >= sinceMs) &&
      (source === 'all' || r.source === source),
  );
  const old = wanted.filter(r => r.replayVersion !== REPLAY_VERSION).length;
  if (old > 0) {
    console.log(
      `${old} of ${wanted.length} recordings are of another replay version; skipped`,
    );
  }
  const out: {name: string; raw: string}[] = [];
  for (const r of wanted.filter(r => r.replayVersion === REPLAY_VERSION)) {
    const one = await fetch(withKey(`${origin}/api/all-replays/${r.id}`));
    if (one.ok) out.push({name: r.id, raw: await one.text()});
  }
  return out;
}

const median = (ns: number[]): number => {
  if (ns.length === 0) return NaN;
  const s = [...ns].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const round = (n: number): string =>
  Number.isNaN(n) ? '—' : `${Math.round(n)}`;
const groupOf = (r: MatchReport): string =>
  `${r.home} / ${r.omens.length > 0 ? r.omens.join('+') : 'no omen'}`;

const recordings = files.length
  ? files.map(f => ({name: f, raw: readFileSync(f, 'utf8')}))
  : await shelf();
const groups = new Map<string, {report: MatchReport; seat: number}[]>();
for (const {name, raw} of recordings) {
  const replay = parseReplay(raw);
  const why = replay ? unreadable(replay) : 'not a replay';
  if (!replay || why) {
    console.log(`${name}: skipped, ${why}`);
    continue;
  }
  const report = playBack(replay, minutes);
  const seat = report.seat ?? 0;
  const me = report.seats[seat]!;
  const ending = report.decided
    ? report.winner === seat
      ? 'won'
      : report.winner === null
        ? 'nobody won'
        : 'lost'
    : 'left';
  const marks = me.marks
    .map(m => `${m.minute}m rice ${m.rice} army ${round(m.army)}`)
    .join(' | ');
  console.log(
    `${name}  ${groupOf(report).padEnd(24)} ${report.seats.length} seats  ` +
      `${ending} at ${report.minutes.toFixed(1)}m  famines ${me.famines}  ${marks}`,
  );
  const list = groups.get(groupOf(report)) ?? [];
  list.push({report, seat});
  groups.set(groupOf(report), list);
}

console.log('\nThe watched seat, medians by home ground and omens:');
for (const [group, list] of groups) {
  const mine = list.map(({report, seat}) => report.seats[seat]!);
  const decided = list.filter(l => l.report.decided);
  const won = decided.filter(l => l.report.winner === l.seat).length;
  const at = minutes
    .map(m => {
      const reached = mine.flatMap(s => s.marks.filter(x => x.minute === m));
      return `${m}m rice ${round(median(reached.map(x => x.rice)))} army ${round(median(reached.map(x => x.army)))} (${reached.length})`;
    })
    .join(' | ');
  console.log(
    `${group.padEnd(24)} ${list.length} matches, won ${won} of ${decided.length} decided  ` +
      `famines ${round(median(mine.map(s => s.famines)))}  ${at}`,
  );
}
