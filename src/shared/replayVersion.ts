/**
 * The replay compatibility version. A replay is a command log re-run through
 * the sim, so it plays back faithfully only on a build whose sim ticks like
 * the one that recorded it, and this number says which that is. One number
 * for the file format and the sim's behaviour: a change to either
 * invalidates old replays alike.
 *
 * 100 starts the Sengoku rebuild. While the rebuild is under way no replay
 * is expected to survive a change, so nothing forces a bump. Before the
 * first build that keeps replays, pin the replay surface again: the old test
 * (git show 047fc869:src/shared/replayVersion.test.ts) hashed every sim file
 * and failed until someone decided whether to bump. It is off because every
 * parallel task would have had to edit its one pinned hash.
 *
 * 101: a campaign mission refuses the buildings and policies it does not
 * allow, and a new mission moved the last one's number.
 *
 * 102: trails count in travel-time routes, so walkers go other ways.
 *
 * 103: smaller generated maps, an 8-minute year, halved production times,
 * stipends and recruiting, and the computer seat's faster schedule.
 *
 * Lives in shared/ because both recorders read it: the client bundles it and
 * the server imports it.
 */
export const REPLAY_VERSION = 103;
