import { endNoteIn } from "../audio/note-off";
import { previewWriteFrame } from "../audio/playback";
import type { PreviewSynth } from "../audio/preview-synth";
import {
  patchData,
  transposeOf,
  type InstrumentData,
} from "../mml/instrument-data";
import { notePreview } from "../settings/panel-prefs";
import type { FmEditorPanelElements } from "../ui/fm-editor-panel";
import type { PreviewKeyboard } from "../ui/preview-keyboard";
import type { FmPatch } from "../wasm/ym2612-module";

const TRIED_NOTE = 60;
const TRIED_NOTE_MS = 300;

/** The numbers of `PreviewSynth.setMode`. */
const PSG_MODES = { tone: 1, noise0: 2, noise1: 3, noise2: 4 } as const;
/** The noise modes of `PreviewSynth.loadPsgEnvelope`. */
const NOISE_MODES = {
  tone: undefined,
  noise0: 0,
  noise1: 1,
  noise2: 2,
} as const;

/** The instrument in the editor; `patch` is that of an FM one. */
export interface ShownInstrument {
  number: number;
  patch: FmPatch | null;
}

interface KeyboardNotesHost {
  synth: PreviewSynth;
  keyboard: PreviewKeyboard;
  /** Shows the notes on its envelopes. */
  fm: Pick<FmEditorPanelElements, "noteOn" | "noteOff" | "setOpMask">;
  shown(): ShownInstrument | null;
  /** The compiled data of an instrument, null if there is none. */
  instrumentData(number: number): Promise<InstrumentData | null>;
}

/** Sounds the notes of the preview keyboard with the shown instrument. */
export function createKeyboardNotes({
  synth,
  keyboard,
  fm,
  shown,
  instrumentData,
}: KeyboardNotesHost) {
  function loadFm(data: number[]): void {
    synth.loadFmInstrument(data);
    // Others that play on the synth have a mask of their own.
    synth.setFmOpMask(keyboard.getOpMask());
  }

  async function play(midi: number): Promise<void> {
    const instrument = shown();
    if (!instrument) return;
    const { number, patch } = instrument;
    const compiled = await instrumentData(number);
    if (!compiled?.data && !patch) return;
    synth.setMono(false);
    let transpose = 0;
    if (compiled?.data && compiled.instrument_type !== "fm") {
      const noiseMode = NOISE_MODES[keyboard.getPsgMode()];
      synth.loadPsgEnvelope(compiled.data, noiseMode);
    } else if (compiled?.data) {
      loadFm(compiled.data);
      transpose = transposeOf(compiled.data);
    } else if (patch) {
      loadFm(patchData(patch));
    }
    synth.noteOn(midi, 127);
    if (patch) fm.noteOn(midi, transpose, previewWriteFrame());
  }

  keyboard.onNoteOn = (midi) => void play(midi);
  keyboard.onNoteOff = (midi) => {
    synth.noteOff(midi);
    fm.noteOff(midi, previewWriteFrame());
  };
  keyboard.onOpMaskChange = (mask) => fm.setOpMask(mask);
  keyboard.onPsgModeChange = (mode) => synth.setMode(PSG_MODES[mode]);

  return {
    /** Sounds a patch that was picked, if notes sound as they are entered. */
    tryPatch(patch: FmPatch): void {
      if (!notePreview.get()) return;
      synth.allNotesOff();
      synth.setMono(true);
      loadFm(patchData(patch));
      synth.noteOn(TRIED_NOTE, 127);
      endNoteIn(synth, TRIED_NOTE_MS, TRIED_NOTE);
    },
  };
}
