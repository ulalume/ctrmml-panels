import type { PreviewSynth } from "./preview-synth";

/** The end of the note that each synth sounds. */
const timers = new WeakMap<PreviewSynth, number>();

/** Ends a note of the one voice in mono mode; the note before is not ended. */
export function endNoteIn(synth: PreviewSynth, ms: number, midi: number): void {
  clearTimeout(timers.get(synth));
  timers.set(
    synth,
    window.setTimeout(() => synth.noteOff(midi), ms),
  );
}
