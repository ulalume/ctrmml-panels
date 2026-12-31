// @vitest-environment happy-dom
import * as prefs from "./panel-prefs";
import { testPrefs } from "./pref.test-util";

testPrefs({
  notePreviewEnabled: {
    pref: prefs.notePreview,
    fallback: true,
    reads: { off: false, on: true, "": true },
    stores: [[false, "off"]],
  },
  ym2612ChipType: {
    pref: prefs.ym2612ChipType,
    fallback: 0,
    reads: { ym3438: 1, ym2612: 0, "1": 0 },
    stores: [[1, "ym3438"]],
  },
  envelopeReferenceNote: {
    pref: prefs.envelopeReferenceNote,
    fallback: 60,
    reads: {
      "69": 69,
      "12": 12,
      "11": 12,
      "95": 95,
      "96": 95,
      "-1": 12,
      x: 60,
    },
    stores: [
      [12, "12"],
      [95, "95"],
    ],
  },
  previewOctave: {
    pref: prefs.previewOctave,
    fallback: 6,
    reads: { "1": 1, "6": 6, "8": 8, x: 6 },
    stores: [[3, "3"]],
  },
  previewKeyLayout: {
    pref: prefs.previewKeyLayout,
    fallback: "mml",
    reads: { mml: "mml", piano: "piano", qwerty: "piano" },
    stores: [["piano", "piano"]],
  },
});
