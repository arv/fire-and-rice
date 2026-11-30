/** What grows by itself: saplings into trees, fish stocks coming back. Task
 * 1A. (A forester's planting is a production job and belongs there.) */
import type {System} from './system.ts';

export function natureSystem(): System {
  return {name: 'nature'};
}
