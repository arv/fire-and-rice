/**
 * Where to play a match: the Durable Object location hint nearest the
 * players who sat down for it.
 *
 * A room object is created near the first request that reaches it and
 * never moves, so the lobby creates it at the word go, when it knows who is
 * playing, and names a region. The hint is Cloudflare's coarse unit of
 * placement, and only a hint: the object lands in some data centre in that
 * region that hosts Durable Objects.
 */

/** Cloudflare's location hints, each at a city in the middle of where its
 * data centres are. */
export const REGIONS = {
  wnam: {lat: 37.4, lon: -121.9}, // San Jose
  enam: {lat: 39.0, lon: -77.5}, // Ashburn
  sam: {lat: -23.5, lon: -46.6}, // São Paulo
  weur: {lat: 50.1, lon: 8.7}, // Frankfurt
  eeur: {lat: 52.2, lon: 21.0}, // Warsaw
  apac: {lat: 1.35, lon: 103.8}, // Singapore
  oc: {lat: -33.9, lon: 151.2}, // Sydney
  afr: {lat: -26.2, lon: 28.0}, // Johannesburg
  me: {lat: 25.2, lon: 55.3}, // Dubai
} as const;

export type Region = keyof typeof REGIONS;

export interface Place {
  lat: number;
  lon: number;
}

/** Great-circle distance in km: the part of a round trip that geography
 * decides, which is the part a choice of region can change. */
export function distanceKm(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The region that keeps the farthest player closest, ties going to the
 * one nearer everyone on the whole. In a real-time match the player with
 * the worst connection sets the feel of it for the table, so a region
 * equally far from two continents beats one next door to three players and
 * across an ocean from the fourth.
 *
 * Undefined with nobody to place (a local run has no locations): the
 * object then lands near the lobby's own request, which is Cloudflare's
 * default.
 */
export function pickRegion(players: readonly Place[]): Region | undefined {
  if (players.length === 0) return undefined;
  let best: Region | undefined;
  let bestWorst = Infinity;
  let bestSum = Infinity;
  for (const region of Object.keys(REGIONS) as Region[]) {
    const at = REGIONS[region];
    let worst = 0;
    let sum = 0;
    for (const p of players) {
      const d = distanceKm(p, at);
      worst = Math.max(worst, d);
      sum += d;
    }
    if (worst < bestWorst || (worst === bestWorst && sum < bestSum)) {
      best = region;
      bestWorst = worst;
      bestSum = sum;
    }
  }
  return best;
}
