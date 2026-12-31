/** Mini piano keyboard that previews the instrument in the right panel. */

import "../styles/preview-keyboard.css";
import { NOTE_NAMES } from "../audio/fm-pitch";
import {
  previewKeyLayout,
  previewOctave,
  type KeyLayout,
} from "../settings/panel-prefs";
import { createSelect, el, setVisible } from "./dom";
import { isTypingContext } from "./typing-context";

/**
 * The places of the typing keys, from C up, by KeyboardEvent.code: the middle
 * row of a US keyboard for the white notes and the row above for the black
 * ones. A code names a place, so the keys make a piano's shape on any layout.
 */
const KEY_CODES = [
  ...[..."AWSEDFTGYHUJKOLP"].map((letter) => `Key${letter}`),
  "Semicolon",
  "Quote",
  "BracketRight",
  "Backslash",
];

/** What a US keyboard types at each of KEY_CODES. */
const US_LABELS = [..."AWSEDFTGYHUJKOLP;']\\"];

const KEYS = KEY_CODES.map((_, semitone) => {
  const note = NOTE_NAMES[semitone % 12];
  return { note, black: note.endsWith("#") };
});
const WHITE_KEY_COUNT = KEYS.filter((key) => !key.black).length;

/** The white notes of the first octave, typed as themselves. */
const NOTE_LABELS = KEYS.map(({ note, black }, semitone) =>
  semitone < 12 && !black ? note : "",
);

/** The semitone a typing key plays, or -1. */
const semitoneForKey = (layout: KeyLayout, e: KeyboardEvent): number =>
  layout === "mml"
    ? NOTE_NAMES.indexOf(e.key.toUpperCase())
    : KEY_CODES.indexOf(e.code);

/**
 * What each of KEY_CODES types on the layout in use, where the browser can say
 * (Chromium's navigator.keyboard); US labels otherwise.
 */
async function pianoLabels(): Promise<string[]> {
  const { keyboard } = navigator as Navigator & {
    keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> };
  };
  try {
    const map = await keyboard?.getLayoutMap?.();
    return KEY_CODES.map(
      (code, i) => map?.get(code)?.toUpperCase() ?? US_LABELS[i],
    );
  } catch {
    // Not allowed here, e.g. in a frame.
    return US_LABELS;
  }
}

const ALL_OPERATORS = 0x0f;

type PsgMode = "tone" | "noise0" | "noise1" | "noise2";

export interface PreviewKeyboard {
  container: HTMLElement;
  setOctave(octave: number): void;
  setOpMaskVisible(visible: boolean): void;
  /** The operators that are on: bit 0 is OP1, bit 3 is OP4. */
  getOpMask(): number;
  setPsgModeVisible(visible: boolean): void;
  getPsgMode(): PsgMode;
  onNoteOn: ((midi: number) => void) | null;
  onNoteOff: ((midi: number) => void) | null;
  onOpMaskChange: ((mask: number) => void) | null;
  onPsgModeChange: ((mode: PsgMode) => void) | null;
}

/** A key that is done with a toolbar control. */
const isCommitKey = (e: KeyboardEvent): boolean =>
  e.key === "Enter" || e.key === "Escape";

/** Listens on the document for good, so there is one for the page. */
export function createPreviewKeyboard(): PreviewKeyboard {
  // Focusable but not by Tab: the place the focus returns to from the toolbar
  // and goes to with a click on the piano.
  const keysWrap = el("div", "pk-keys-wrap");
  keysWrap.tabIndex = -1;
  const focusKeys = (): void => keysWrap.focus({ preventScroll: true });

  /** Give the focus back to the keys once a toolbar control is done with. */
  const returnFocusFrom = (control: HTMLElement): void => {
    control.addEventListener("change", focusKeys);
    control.addEventListener("blur", () => {
      setTimeout(() => {
        // Not when it moved to another control.
        const active = document.activeElement;
        if (active === null || active === document.body) focusKeys();
      });
    });
    control.addEventListener("keydown", (e) => {
      // A select closes with the key before it loses the focus.
      if (isCommitKey(e)) setTimeout(focusKeys);
    });
  };

  const octaveLabel = el("span", "pk-toolbar-label", "Octave:");
  octaveLabel.title =
    "Preview octave (hover here). Use , and . while the preview keyboard is active.";
  const octaveInput = el("input", "pk-octave-input");
  octaveInput.type = "number";
  octaveInput.min = "1";
  octaveInput.max = "8";
  octaveInput.title =
    "Preview octave. Use , and . while the preview keyboard is active.";

  /** From 0, as MIDI notes count; the box and the setting have MML's, from 1. */
  let octave = 5;
  const setOctave = (next: number): void => {
    octave = Math.max(0, Math.min(7, next));
    octaveInput.value = String(octave + 1);
  };
  const changeOctave = (next: number): void => {
    setOctave(next);
    previewOctave.set(octave + 1);
  };
  const commitOctave = (): void => {
    const typed = parseInt(octaveInput.value, 10);
    changeOctave(Number.isNaN(typed) ? octave : typed - 1);
  };
  setOctave(previewOctave.get() - 1);
  octaveInput.addEventListener("change", commitOctave);
  octaveInput.addEventListener("keydown", (e) => {
    if (!isCommitKey(e)) return;
    e.preventDefault();
    commitOctave();
  });
  returnFocusFrom(octaveInput);

  let layout = previewKeyLayout.get();
  const layoutSelect = createSelect<KeyLayout>(
    "pk-layout-select",
    [
      ["piano", "Piano"],
      ["mml", "Note names"],
    ],
    (value) => {
      layout = value;
      previewKeyLayout.set(layout);
      updateLabels();
    },
  );
  layoutSelect.options[0].title =
    "A S D F ... play the white keys and W E T ... the black ones, " +
    "wherever those places are on your keyboard.";
  layoutSelect.options[1].title = "C D E F G A B play the notes they name.";
  layoutSelect.value = layout;
  returnFocusFrom(layoutSelect);

  let opMask = ALL_OPERATORS;
  const opButtons = [0, 1, 2, 3].map((op) => {
    const button = el("button", "pk-op-toggle active", String(op + 1));
    button.title = `OP${op + 1}`;
    button.addEventListener("click", () => {
      setOpMask(opMask ^ (1 << op));
      focusKeys();
    });
    return button;
  });
  const opToggles = el(
    "span",
    "row pk-op-toggles",
    el("span", "pk-toolbar-label", "OP:"),
    ...opButtons,
  );
  setVisible(opToggles, false);
  const setOpMask = (mask: number): void => {
    if (mask === opMask) return;
    opMask = mask;
    opButtons.forEach((button, op) => {
      button.classList.toggle("active", (mask & (1 << op)) !== 0);
    });
    kb.onOpMaskChange?.(mask);
  };

  const psgModeSelect = createSelect<PsgMode>(
    "pk-psg-mode-select",
    [
      ["tone", "Square"],
      ["noise0", "Noise mode=0"],
      ["noise1", "Noise mode=1"],
      ["noise2", "Noise mode=2"],
    ],
    (mode) => kb.onPsgModeChange?.(mode),
  );
  returnFocusFrom(psgModeSelect);
  const psgMode = el("span", "row", psgModeSelect);
  setVisible(psgMode, false);

  const toolbar = el(
    "div",
    "row pk-toolbar",
    octaveLabel,
    octaveInput,
    el("span", "spacer"),
    opToggles,
    psgMode,
    el("span", "spacer"),
    el("span", "pk-toolbar-label", "Keys:"),
    layoutSelect,
  );

  const labelEls = KEYS.map(() => el("span", "pk-label"));
  let whitesBefore = 0;
  const keyEls = KEYS.map(({ note, black }, semitone) => {
    const key = el("div", "pk-key", labelEls[semitone]);
    key.classList.add(black ? "pk-black" : "pk-white");
    key.title = note;
    if (black) {
      // Centred on the line between the two white keys around it.
      key.style.left = `calc(100% / ${WHITE_KEY_COUNT} * ${whitesBefore - 0.3})`;
      key.style.width = `calc(100% / ${WHITE_KEY_COUNT} * 0.6)`;
    } else {
      whitesBefore++;
    }
    return key;
  });
  keysWrap.append(
    el("div", "pk-white-keys", ...keyEls.filter((_, i) => !KEYS[i].black)),
    el("div", "pk-black-keys", ...keyEls.filter((_, i) => KEYS[i].black)),
  );

  let placeLabels = US_LABELS;
  function updateLabels(): void {
    const labels = layout === "mml" ? NOTE_LABELS : placeLabels;
    labelEls.forEach((label, i) => (label.textContent = labels[i]));
  }
  updateLabels();
  void pianoLabels().then((labels) => {
    placeLabels = labels;
    updateLabels();
  });

  const container = el("div", "preview-keyboard", toolbar, keysWrap);

  const kb: PreviewKeyboard = {
    container,
    setOctave,
    setOpMaskVisible(visible) {
      if (!visible) setOpMask(ALL_OPERATORS);
      setVisible(opToggles, visible);
    },
    getOpMask: () => opMask,
    setPsgModeVisible: (visible) => setVisible(psgMode, visible),
    getPsgMode: () => psgModeSelect.value as PsgMode,
    onNoteOn: null,
    onNoteOff: null,
    onOpMaskChange: null,
    onPsgModeChange: null,
  };

  // The semitones held by typing keys, and by pointers by their id.
  const typed = new Set<number>();
  const pointed = new Map<number, number>();
  /** The MIDI note each semitone started; the octave may have changed since. */
  const sounding = new Map<number, number>();

  const noteOn = (semitone: number): void => {
    const midi = octave * 12 + semitone;
    const previous = sounding.get(semitone);
    if (previous !== undefined && previous !== midi) kb.onNoteOff?.(previous);
    sounding.set(semitone, midi);
    kb.onNoteOn?.(midi);
    keyEls[semitone].classList.add("active");
  };

  /** End the note of a key that was let go, unless something else holds it. */
  const noteOff = (semitone: number): void => {
    if (typed.has(semitone) || [...pointed.values()].includes(semitone)) return;
    const midi = sounding.get(semitone);
    if (midi === undefined) return;
    sounding.delete(semitone);
    kb.onNoteOff?.(midi);
    keyEls[semitone].classList.remove("active");
  };

  const releaseTyped = (): void => {
    const held = [...typed];
    typed.clear();
    held.forEach(noteOff);
  };

  /** Whether a typed key plays: not while text is typed or a dialog is open. */
  const isActive = (): boolean => {
    if (container.style.display === "none") return false;
    if (
      document.querySelector("#app.right-panel-hidden, .dialog-popup[open]")
    ) {
      return false;
    }
    const focused = document.activeElement;
    return !isTypingContext(focused) && !focused?.closest("dialog[open]");
  };
  const updateFocused = (): void => {
    container.classList.toggle("focused", isActive());
  };
  updateFocused();
  new MutationObserver(updateFocused).observe(container, {
    attributes: true,
    attributeFilter: ["style"],
  });
  document.addEventListener("focusin", updateFocused);
  document.addEventListener("focusout", () => {
    setTimeout(() => {
      updateFocused();
      if (!isActive()) releaseTyped();
    });
  });
  // The window gets no keyup while another one has the focus.
  window.addEventListener("blur", releaseTyped);

  const semitoneAt = ({ clientX, clientY }: PointerEvent): number => {
    const target = document.elementFromPoint(clientX, clientY);
    return keyEls.findIndex((key) => key === target);
  };
  const pressKey = (e: PointerEvent): void => {
    const semitone = semitoneAt(e);
    if (semitone < 0) return;
    pointed.set(e.pointerId, semitone);
    noteOn(semitone);
  };
  const releaseKey = ({ pointerId }: PointerEvent): void => {
    const semitone = pointed.get(pointerId);
    if (semitone === undefined) return;
    pointed.delete(pointerId);
    noteOff(semitone);
  };
  keysWrap.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    focusKeys();
    keysWrap.setPointerCapture(e.pointerId);
    pressKey(e);
  });
  keysWrap.addEventListener("pointermove", (e) => {
    const semitone = pointed.get(e.pointerId);
    if (semitone === undefined || semitone === semitoneAt(e)) return;
    releaseKey(e);
    pressKey(e);
  });
  keysWrap.addEventListener("pointerup", releaseKey);
  keysWrap.addEventListener("pointercancel", releaseKey);

  document.addEventListener("keydown", (e) => {
    if (e.repeat || !isActive()) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Where a US keyboard has "," and "." in Piano, as its notes are.
    const down = layout === "piano" ? e.code === "Comma" : e.key === ",";
    const up = layout === "piano" ? e.code === "Period" : e.key === ".";
    if (down || up) {
      e.preventDefault();
      changeOctave(octave + (down ? -1 : 1));
      return;
    }
    const semitone = semitoneForKey(layout, e);
    if (semitone < 0) return;
    e.preventDefault();
    if (typed.has(semitone)) return;
    typed.add(semitone);
    noteOn(semitone);
  });
  document.addEventListener("keyup", (e) => {
    const semitone = semitoneForKey(layout, e);
    if (!typed.delete(semitone)) return;
    e.preventDefault();
    noteOff(semitone);
  });

  return kb;
}
