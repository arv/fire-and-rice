/**
 * The anonymous replay shelf (src/app/replayUpload.ts, server/src/replayApi.ts)
 * answers under /api/all-replays. It is not on Cloudflare yet: until it is
 * ported here, its routes answer 503, which the game takes like any failed
 * upload or listing. They are its own, never the account API's (whose 404
 * would say there is no such route at all).
 */

const SHELF = '/api/all-replays';

/** The shelf's answer, or null for a path that is not the shelf's. */
export function replayShelfRoute(url: URL): Response | null {
  if (url.pathname !== SHELF && !url.pathname.startsWith(`${SHELF}/`)) {
    return null;
  }
  return Response.json(
    {error: 'the replay shelf is not available here yet'},
    {status: 503, headers: {'cache-control': 'no-store'}},
  );
}
