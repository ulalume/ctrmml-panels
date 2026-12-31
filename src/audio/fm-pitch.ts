/**
 * The chip pitch a MIDI note sounds at. An operator's envelope depends on the
 * note only through the key code: the block and the upper bits of the F-number.
 */

/** The clock of the YM2612 in Hz, and how many clocks make a sample. */
const CLOCK = 7_670_454;
const CLOCKS_PER_SAMPLE = 144;

/** MIDI 0, which the editor writes as `o1c`, in Hz. */
const LOWEST_NOTE_HZ = 440 / 2 ** 4.75;

/** The F-number of a semitone from C up; the block is the octave. */
const fnumOf = (semitone: number) => {
  const hz = LOWEST_NOTE_HZ * 2 ** (semitone / 12);
  return Math.round((hz * CLOCKS_PER_SAMPLE * 2 ** 21) / CLOCK);
};

/** The highest note the preview synth accepts; anything above it is clamped. */
const MAX_NOTE = 95;

/** One octave from C up. */
export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export interface FmPitch {
  fnum: number;
  block: number;
}

/** The F-number and block `midi` is played at, transposed by `transpose`. */
export function fmPitchForMidi(midi: number, transpose = 0): FmPitch {
  const note = Math.min(MAX_NOTE, Math.max(0, midi + transpose));
  return { fnum: fnumOf(note % 12), block: Math.floor(note / 12) };
}

/**
 * `midi` written the way it would be typed in the editor, e.g. `o6c`.
 * The preview keyboard maps MIDI = (MML octave - 1) * 12 + semitone.
 */
export function mmlNoteName(midi: number): string {
  const note = Math.min(MAX_NOTE, Math.max(0, midi));
  const name = NOTE_NAMES[note % 12].toLowerCase().replace("#", "+");
  return `o${Math.floor(note / 12) + 1}${name}`;
}
