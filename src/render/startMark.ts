/**
 * Start-up phases, as `serf:*` performance marks, for tools/perf/startup.mjs
 * and the console. A mark made twice keeps its first time: the second match of
 * a visit does not rewrite the first one's story unless asked.
 */
export function startMark(name: string, again = false, detail?: unknown): void {
  if (typeof performance === 'undefined') return;
  const key = `serf:${name}`;
  if (!again && performance.getEntriesByName(key).length > 0) return;
  performance.mark(key, detail === undefined ? {} : {detail});
}
