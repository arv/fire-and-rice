/** The steps of a frame, run once a frame, each on its own. */
export type FrameStep = (now: number) => void;

/** What the loop needs of the page: frames to wait for, a clock, and where
 * a failure is told. */
export interface FrameHost {
  request(run: () => void): number;
  cancel(handle: number): void;
  now(): number;
  report(error: unknown): void;
}

const PAGE: FrameHost = {
  request: run => requestAnimationFrame(run),
  cancel: handle => cancelAnimationFrame(handle),
  now: () => performance.now(),
  report: error => console.error('A frame failed:', error),
};

/** How many different failures are told before the rest go untold. */
const TOLD_MOST = 32;

/**
 * Runs `steps` once a frame until the returned stop is called. The next
 * frame is asked for first, and each step runs on its own: one that throws
 * is that step lost for that frame, not the picture frozen for the rest of
 * the match, nor the steps after it. Each different failure is told once.
 */
export function frameLoop(
  steps: readonly FrameStep[],
  host: FrameHost = PAGE,
): () => void {
  const told = new Set<string>();
  let handle = 0;
  const loop = (): void => {
    handle = host.request(loop);
    const now = host.now();
    for (const step of steps) {
      try {
        step(now);
      } catch (error) {
        const said = String(error);
        if (told.has(said) || told.size >= TOLD_MOST) continue;
        told.add(said);
        host.report(error);
      }
    }
  };
  handle = host.request(loop);
  return () => host.cancel(handle);
}
