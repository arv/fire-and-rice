/**
 * Paints one of the ground's pictures off the page's thread, and posts its
 * bytes (groundBytes.ts).
 */
import {PAINTINGS, type GroundName} from './groundPaint.ts';

self.onmessage = (event: MessageEvent<GroundName>): void => {
  const bytes = PAINTINGS[event.data]().detailBytes();
  self.postMessage(bytes, {transfer: [bytes.buffer]});
};
