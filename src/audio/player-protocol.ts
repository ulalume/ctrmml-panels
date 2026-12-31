/** Messages between the page and the player worklet (player-worklet.ts). */

export const PLAYER_PROCESSOR_NAME = 'ctrmml-player';

export interface PlayerProcessorOptions {
  /** ctrmml_player.wasm, compiled or as bytes. */
  wasm: WebAssembly.Module | ArrayBuffer;
  /** 0 = YM2612, 1 = YM3438. */
  chipType: number;
}

/** Commands to the worklet, applied in order at the start of a block. */
export type PlayerCommand =
  | {
      type: 'load';
      /** Names the song in the worklet's events; never 0. */
      session: number;
      /** A song from ctrmml_cmd_wasm_pack_song(). */
      song: ArrayBuffer;
      startTick: number;
      /** [chip id, mask] pairs. */
      muteMasks: [number, number][];
      stopAtPcmEnd: boolean;
    }
  | { type: 'relink'; song: ArrayBuffer }
  | { type: 'stop' }
  | { type: 'muteMask'; chip: number; mask: number }
  | { type: 'chipType'; chipType: number }
  | { type: 'previewInit' }
  | { type: 'previewLoadFm'; data: ArrayBuffer }
  | { type: 'previewLoadPsg'; data: ArrayBuffer }
  | { type: 'previewMode'; mode: number }
  | { type: 'previewOpMask'; mask: number }
  | { type: 'previewMono'; mono: boolean }
  | { type: 'noteOn'; note: number; velocity: number }
  | { type: 'noteOnAttenuation'; note: number; attenuation: number }
  | { type: 'noteOff'; note: number }
  | { type: 'allNotesOff' }
  /** Frees the player and ends the processor; taken by the worklet itself. */
  | { type: 'dispose' };

/** Error text: bytes from the player module, or text from the worklet. */
export type PlayerErrorText = Uint8Array | string;

/**
 * Events from the worklet. Frames are the audio context's frames; a song's
 * events carry the session of the load that started it.
 */
export type PlayerEvent =
  | { type: 'ready' }
  /** The player module could not be instantiated. */
  | { type: 'failed'; message: string }
  /** A load was applied: `frame` is where the song starts, at `ticks`. */
  | { type: 'loaded'; session: number; frame: number; ticks: number }
  | { type: 'loadFailed'; session: number; error: PlayerErrorText }
  /** The song had reached `ticks` by `frame`. */
  | { type: 'report'; session: number; frame: number; ticks: number }
  /** The song stopped by itself; `error` is empty unless it failed. */
  | { type: 'ended'; session: number; error: PlayerErrorText }
  /** Rendering threw; the worklet stays silent from then on. */
  | { type: 'fault'; message: string };
