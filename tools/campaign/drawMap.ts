/** A plain picture of a map from above: one square a tile. Grid lines every
 * ten tiles, counted from the playable area's corner. */
import {writeFileSync} from 'node:fs';
import {crc32, deflateSync} from 'node:zlib';
import type {EditorMapState} from '../../src/editor/editorMap.ts';
import {playMin} from '../../src/sim/map.ts';

type Colour = readonly [number, number, number];

/** By terrain id, then by node id. */
const GROUND: readonly Colour[] = [
  [150, 180, 90],
  [110, 165, 135],
  [175, 150, 90],
  [110, 100, 95],
  [60, 110, 50],
  [60, 110, 190],
];
const SEA: Colour = [30, 70, 140];
const NODES: readonly Colour[] = [
  [0, 0, 0],
  [20, 70, 20],
  [90, 150, 50],
  [225, 225, 225],
  [255, 230, 0],
  [230, 60, 40],
  [255, 140, 220],
];
const BLACK: Colour = [0, 0, 0];

const SCALE = 6;

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, sum]);
}

export function drawMap(path: string, state: EditorMapState): void {
  const {map, starts} = state;
  const margin = playMin(map);
  const side = map.play * SCALE;
  const row = side * 3 + 1;
  const pixels = Buffer.alloc(row * side);
  const put = (x: number, y: number, [r, g, b]: Colour): void => {
    pixels.set([r, g, b], y * row + 1 + x * 3);
  };
  for (let py = 0; py < side; py++) {
    for (let px = 0; px < side; px++) {
      const tx = Math.floor(px / SCALE);
      const ty = Math.floor(py / SCALE);
      const i = (ty + margin) * map.size + tx + margin;
      const dx = px % SCALE;
      const dy = py % SCALE;
      const inner = dx > 0 && dy > 0 && dx < SCALE - 1 && dy < SCALE - 1;
      let colour = map.sea[i] ? SEA : GROUND[map.terrain[i]!]!;
      if (map.node[i] && inner) colour = NODES[map.node[i]!]!;
      const line = (tx % 10 === 0 && dx === 0) || (ty % 10 === 0 && dy === 0);
      const home = starts.some(
        s =>
          tx + margin >= s.x &&
          tx + margin < s.x + 3 &&
          ty + margin >= s.y &&
          ty + margin < s.y + 3,
      );
      if (home) colour = BLACK;
      else if (line) {
        colour = [colour[0] * 0.8, colour[1] * 0.8, colour[2] * 0.8];
      }
      put(px, py, colour);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header[8] = 8;
  header[9] = 2;
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(pixels)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
