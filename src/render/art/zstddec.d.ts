/** The zstd decoder three.js carries (wasm); it ships no types for it. */
declare module 'three/examples/jsm/libs/zstddec.module.js' {
  export class ZSTDDecoder {
    init(): Promise<void>;
    /** The unpacked bytes of one frame, `size` of them. */
    decode(compressed: Uint8Array, size: number): Uint8Array;
  }
}
