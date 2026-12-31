/** The settings of the panels, and of what plays their notes. */

import { EXPORT_FORMATS } from "../panels/export-source";
import { choice, positive, pref } from "./pref";

export const notePreview = pref(
  "notePreviewEnabled",
  true,
  (stored) => stored !== "off",
  () => "off",
);

export type Ym2612ChipType = 0 | 1;
export const ym2612ChipType = pref<Ym2612ChipType>(
  "ym2612ChipType",
  0,
  (stored) => (stored === "ym3438" ? 1 : 0),
  () => "ym3438",
);

export const ENVELOPE_REFERENCE_NOTE_MIN = 12;
export const ENVELOPE_REFERENCE_NOTE_MAX = 95;
/** The note the FM envelope graph draws its axis at, as a MIDI number. */
export const envelopeReferenceNote = pref(
  "envelopeReferenceNote",
  60,
  (stored) => {
    const midi = parseInt(stored, 10);
    if (Number.isNaN(midi)) return undefined;
    return Math.min(
      ENVELOPE_REFERENCE_NOTE_MAX,
      Math.max(ENVELOPE_REFERENCE_NOTE_MIN, midi),
    );
  },
);

/** MML's octave, from 1. */
export const previewOctave = pref("previewOctave", 6, positive);
export type KeyLayout = "mml" | "piano";
/** Any other stored value is an older name of the piano layout. */
export const previewKeyLayout = pref<KeyLayout>(
  "previewKeyLayout",
  "mml",
  (stored) => (stored === "mml" ? "mml" : "piano"),
);

export const exportFormat = choice(
  "exportFormat",
  EXPORT_FORMATS.map(([format]) => format),
);
