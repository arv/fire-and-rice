/**
 * The bytes of the ground's paintings, from a worker each, so that they are
 * painted side by side and the page keeps answering. Nothing of three.js is
 * wanted to ask for them, so the boot can, before the match's code is in.
 */
import type {GroundName} from './groundPaint.ts';

export type GroundBytes = Record<GroundName, Uint8Array<ArrayBuffer>>;

function paint(name: GroundName): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./groundWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<Uint8Array<ArrayBuffer>>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error(`The ground's ${name} was not painted.`));
    };
    worker.postMessage(name);
  });
}

let asked: Promise<GroundBytes | null> | null = null;

/** Starts the painting, once for the page. Null where it cannot be had, and
 * the page paints for itself. */
export function groundBytes(): Promise<GroundBytes | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  asked ??= Promise.all([paint('grass'), paint('stone'), paint('soil')]).then(
    ([grass, stone, soil]) => ({grass, stone, soil}),
    (error: unknown) => {
      console.warn(error);
      return null;
    },
  );
  return asked;
}
