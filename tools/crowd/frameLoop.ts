/**
 * The game's frame loop rule, copied from src/render/framesInFlight.ts so
 * that this tool does not depend on a tree that is being rebuilt: no more
 * than one unfinished frame behind the one about to be drawn.
 */
const STALL_FRAMES = 4;

export function createFramePacer(gl: WebGL2RenderingContext): {
  ready(): boolean;
  drawn(): void;
} {
  const fences: WebGLSync[] = [];
  let stalls = 0;
  return {
    ready() {
      while (
        fences.length > 0 &&
        gl.clientWaitSync(fences[0]!, 0, 0) !== gl.TIMEOUT_EXPIRED
      ) {
        gl.deleteSync(fences.shift()!);
      }
      if (fences.length > 1) {
        if (++stalls < STALL_FRAMES) return false;
        gl.deleteSync(fences.shift()!);
      }
      stalls = 0;
      return true;
    },
    drawn() {
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (fence !== null) fences.push(fence);
      gl.flush();
    },
  };
}
