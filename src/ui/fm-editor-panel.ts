/** The FM patch editor: a graph and sliders for each operator. */

import "../styles/fm-editor.css";
import { previewPlayedFrame } from "../audio/playback";
import { APP_THEME_CHANGE_EVENT } from "../theme/theme";
import type { EnvelopeKey, Ym2612EgModule } from "../wasm/ym2612-eg";
import {
  loadYm2612Module,
  type FmOperator,
  type FmPatch,
} from "../wasm/ym2612-module";
import { el, setVisible } from "./dom";
import { algorithmSvg, isCarrier } from "./fm-algorithms";
import { EnvelopeEditor } from "./fm-envelope-editor";
import { SchematicEnvelopeEditor } from "./fm-envelope-renderer";
import { ssgWaveformSvg } from "./fm-ssg-waveform";
import { FmVoices } from "./fm-voices";
import { createSlider, ROW_CLASSES } from "./slider";

/** Whether the graphs are drawn by the chip's envelope generator. Off, they are
 * schematics, and the panel loads no module and asks for no timer or frame. */
const USE_ACCURATE_ENVELOPE: boolean = true;
const OperatorGraph = USE_ACCURATE_ENVELOPE
  ? EnvelopeEditor
  : SchematicEnvelopeEditor;

/** How long after the last change the curves are asked for once more: the
 * library puts an expensive rebuild off by up to 150 ms. */
const SETTLE_MS = 160;

/** Where OP1 to OP4 are in the patch, which stores them in slot order. */
export const OPERATOR_SLOTS = [0, 2, 1, 3];

const ENVELOPE_SLIDERS: { key: EnvelopeKey; label: string; max: number }[] = [
  { key: "total_level", label: "TL", max: 127 },
  { key: "attack_rate", label: "AR", max: 31 },
  { key: "decay_rate", label: "DR", max: 31 },
  { key: "sustain_level", label: "SL", max: 15 },
  { key: "sustain_rate", label: "SR", max: 31 },
  { key: "release_rate", label: "RR", max: 15 },
];

/** The detune register is a sign in bit 2 and a magnitude below it. */
function detuneOf(register: number): number {
  const magnitude = register & 3;
  return register & 4 ? -magnitude : magnitude;
}

export interface FmEditorPanelElements {
  container: HTMLElement;
  /** With `isEdit`, `patch` is the one shown, changed: the time axes move to
   * their new widths, where those of another patch start at theirs. */
  update(patch: FmPatch, isEdit?: boolean): void;
  clear(): void;
  setReadOnly(readOnly: boolean): void;
  /** The note the envelope axis is drawn at, as a MIDI number. */
  setReferenceNote(midi: number): void;
  /** A note the preview synth has been given, keyed on at `atFrame`. */
  noteOn(midi: number, transpose: number, atFrame: number): void;
  noteOff(midi: number, atFrame: number): void;
  /** Which operators the preview keys on; the others show no cursor. */
  setOpMask(mask: number): void;
  onChange: ((patch: FmPatch) => void) | null;
  /** Called at the end of an interaction, to mark an undo boundary. */
  onCommit: (() => void) | null;
}

const COLUMN_CLASSES = {
  row: "col fm-editor-vslider-col",
  input: "fm-editor-vslider",
  value: "code-text fm-editor-vslider-value",
};

function createCheckbox(
  tag: "label" | "div",
  className: string,
  label: string,
  onToggle: (checked: boolean) => void,
) {
  const input = el("input");
  input.type = "checkbox";
  input.addEventListener("change", () => onToggle(input.checked));
  return { row: el(tag, className, input, el("span", "", label)), input };
}

export function createFmEditorPanel(): FmEditorPanelElements {
  let currentPatch: FmPatch | null = null;
  let readOnly = false;
  let eg: Ym2612EgModule | null = null;
  let egLoading: Promise<void> | null = null;
  let opMask = 0x0f;
  let referenceNote = 60;
  let settleTimer = 0;
  let frameHandle = 0;
  let lastFrameMs = 0;
  const voices = new FmVoices();

  /** The envelope generator, or null while it loads. After a failure the next
   * call tries again. */
  function loadedEg(): Ym2612EgModule | null {
    if (!eg) {
      egLoading ??= loadYm2612Module().then(
        (mod) => {
          eg = mod;
          syncGraphs();
        },
        () => {
          egLoading = null;
        },
      );
    }
    return eg;
  }

  const isHeard = (operator: number): boolean =>
    (opMask & (1 << operator)) !== 0;

  function syncGraphs(): void {
    for (const graph of graphs) graph.sync();
  }

  function redrawGraphs(): void {
    for (const graph of graphs) graph.redraw();
  }

  function resetGraphs(): void {
    cancelAnimationFrame(frameHandle);
    frameHandle = 0;
    voices.clear();
    for (const graph of graphs) graph.reset();
  }

  function scheduleSettle(): void {
    clearTimeout(settleTimer);
    if (eg) settleTimer = window.setTimeout(syncGraphs, SETTLE_MS);
  }

  /** Start the frame loop, which runs for as long as anything moves. */
  function requestFrame(): void {
    if (frameHandle) return;
    lastFrameMs = performance.now();
    frameHandle = requestAnimationFrame(onFrame);
  }

  function onFrame(now: number): void {
    frameHandle = 0;
    if (!eg || container.offsetParent === null) {
      resetGraphs();
      return;
    }
    const axesMoving = graphs
      .map((graph) => graph.advanceAxis(now - lastFrameMs))
      .includes(true);
    lastFrameMs = now;
    const heard = graphs.filter((_, operator) => isHeard(operator));
    const voicesMoving = voices.advance(eg, heard, previewPlayedFrame());
    redrawGraphs();
    if (axesMoving || voicesMoving) {
      frameHandle = requestAnimationFrame(onFrame);
    }
  }

  /** Write to the patch and report it. */
  function edit(write: (patch: FmPatch) => void): void {
    if (!currentPatch) return;
    write(currentPatch);
    panel.onChange?.(currentPatch);
  }

  const algorithmDiagram = el("div", "centered fm-editor-alg-diagram");
  const algorithm = createSlider(ROW_CLASSES, "ALG", [0, 7], (value) =>
    edit((patch) => {
      patch.instrument.algorithm = value;
      showAlgorithm(value);
    }),
  );
  const feedback = createSlider(ROW_CLASSES, "FB", [0, 7], (value) =>
    edit((patch) => {
      patch.instrument.feedback = value;
    }),
  );

  function showAlgorithm(value: number): void {
    algorithmDiagram.innerHTML = algorithmSvg(value);
    operators.forEach((op, i) => op.setCarrier(isCarrier(value, i + 1)));
  }

  function createOperator(index: number) {
    const slot = OPERATOR_SLOTS[index];
    const name = `OP${index + 1}`;

    const current = (): FmOperator | null =>
      currentPatch?.instrument.operators[slot] ?? null;
    const editOperator = (values: Partial<FmOperator>): void =>
      edit((patch) => {
        Object.assign(patch.instrument.operators[slot], values);
      });
    /** An edit that moves the curve. */
    const editEnvelope = (values: Partial<FmOperator>): void =>
      edit((patch) => {
        Object.assign(patch.instrument.operators[slot], values);
        graph.sync();
        scheduleSettle();
      });

    const graph = new OperatorGraph({
      eg: loadedEg,
      operator: current,
      voices: () => (isHeard(index) ? voices.drawnOn(graph) : []),
      readOnly: () => readOnly,
      referenceNote: () => referenceNote,
      requestFrame,
      onPoint(key, pointed) {
        envelope.get(key)?.row.classList.toggle("lit", pointed);
      },
      onDrag(values) {
        const op = current();
        const written = Object.entries(values) as [EnvelopeKey, number][];
        if (!op || written.every(([key, value]) => op[key] === value)) {
          return false;
        }
        for (const [key, value] of written) envelope.get(key)?.setValue(value);
        editEnvelope(values);
        return true;
      },
      onCommit: () => panel.onCommit?.(),
    });

    const envelope = new Map(
      ENVELOPE_SLIDERS.map(({ key, label, max }) => {
        const slider = createSlider(COLUMN_CLASSES, label, [0, max], (value) =>
          editEnvelope({ [key]: value }),
        );
        slider.row.classList.toggle("tl", key === "total_level");
        slider.input.addEventListener("pointerenter", () =>
          graph.setHighlight(key, true),
        );
        slider.input.addEventListener("pointerleave", () =>
          graph.setHighlight(key, false),
        );
        return [key, slider];
      }),
    );

    const label = el("span", "muted fm-editor-op-label", name);
    const am = createCheckbox("label", "row muted fm-editor-am-toggle", "AM", (checked) =>
      editOperator({ amplitude_modulation_enable: checked }),
    );
    const keyScale = createSlider(ROW_CLASSES, "KS", [0, 3], (value) =>
      editEnvelope({ key_scale: value }),
    );
    const multiple = createSlider(
      ROW_CLASSES,
      "ML",
      [0, 15],
      (value) => editOperator({ multiple: value }),
      (value) => String(value || 0.5),
    );
    const detune = createSlider(
      ROW_CLASSES,
      "DT",
      [-3, 3],
      (value) => editOperator({ detune: value < 0 ? 4 - value : value }),
      (value) => (value > 0 ? `+${value}` : String(value)),
    );

    const ssg = createCheckbox("div", "row fm-editor-check-row", "SSG-EG", (on) => {
      showSsg(on);
      editEnvelope({ ssg_enable: on });
    });
    const ssgType = createSlider(ROW_CLASSES, "Type", [0, 7], (value) => {
      ssgWaveform.innerHTML = ssgWaveformSvg(value);
      editEnvelope({ ssg_type_envelope_control: value });
    });
    const ssgWaveform = el("div");
    const showSsg = (on: boolean): void => {
      setVisible(ssgType.row, on);
      setVisible(ssgWaveform, on);
    };

    const element = el(
      "div",
      "col fm-editor-operator",
      el("div", "row fm-editor-op-header", label, am.row),
      // The feedback is OP1's; OP2 keeps its place in the two-column layout.
      ...(index === 0 ? [feedback.row] : []),
      ...(index === 1 ? [el("div", "fm-editor-fb-spacer")] : []),
      el("div", "fm-editor-envelope", graph.canvas),
      el(
        "div",
        "col fm-editor-op-body",
        el(
          "div",
          "fm-editor-vsliders",
          ...[...envelope.values()].map((slider) => slider.row),
        ),
        el(
          "div",
          "col fm-editor-op-params-col",
          el("div", "col fm-editor-params", keyScale.row, multiple.row, detune.row),
          el("div", "col fm-editor-ssg", ssg.row, ssgType.row, ssgWaveform),
        ),
      ),
    );

    return {
      element,
      graph,
      setCarrier(carrier: boolean) {
        element.classList.toggle("carrier", carrier);
        graph.setCarrier(carrier);
        label.textContent = carrier ? `${name} (Carrier)` : name;
      },
      show(op: FmOperator) {
        for (const [key, slider] of envelope) slider.setValue(op[key]);
        am.input.checked = op.amplitude_modulation_enable;
        keyScale.setValue(op.key_scale);
        multiple.setValue(op.multiple);
        detune.setValue(detuneOf(op.detune));
        ssg.input.checked = op.ssg_enable;
        ssgType.setValue(op.ssg_type_envelope_control);
        ssgWaveform.innerHTML = ssgWaveformSvg(op.ssg_type_envelope_control);
        showSsg(op.ssg_enable);
        graph.sync();
      },
    };
  }

  const operators = [0, 1, 2, 3].map(createOperator);
  const graphs = operators.map((op) => op.graph);
  const operatorsEl = el(
    "div",
    "fm-editor-operators cols-1",
    ...operators.map((op) => op.element),
  );
  const editorEl = el(
    "div",
    "",
    el("div", "col fm-editor-algorithm", algorithmDiagram, algorithm.row),
    operatorsEl,
  );
  setVisible(editorEl, false);
  const empty = "The definition cannot be read";
  const emptyEl = el("div", "centered muted fm-editor-empty", empty);
  const container = el("div", "col fm-editor-container", emptyEl, editorEl);

  // Bubbles up when a slider is let go or a checkbox clicked.
  editorEl.addEventListener("change", () => {
    if (currentPatch && !readOnly) panel.onCommit?.();
  });
  document.addEventListener(APP_THEME_CHANGE_EVENT, redrawGraphs);
  new ResizeObserver(() => {
    const columns = operatorsEl.clientWidth >= 540 ? "cols-2" : "cols-1";
    operatorsEl.className = `fm-editor-operators ${columns}`;
    redrawGraphs();
  }).observe(operatorsEl);

  const panel: FmEditorPanelElements = {
    container,
    onChange: null,
    onCommit: null,

    update(patch, isEdit = false) {
      if (!isEdit) resetGraphs();
      currentPatch = patch;
      const { instrument } = patch;
      setVisible(emptyEl, false);
      setVisible(editorEl, true);
      algorithm.setValue(instrument.algorithm);
      feedback.setValue(instrument.feedback);
      showAlgorithm(instrument.algorithm);
      operators.forEach((op, i) =>
        op.show(instrument.operators[OPERATOR_SLOTS[i]]),
      );
      scheduleSettle();
    },

    clear() {
      currentPatch = null;
      setVisible(emptyEl, true);
      setVisible(editorEl, false);
      clearTimeout(settleTimer);
      resetGraphs();
    },

    setReadOnly(next) {
      readOnly = next;
      container.classList.toggle("is-read-only", readOnly);
      for (const input of editorEl.querySelectorAll("input")) {
        input.disabled = readOnly;
      }
      // The graphs carry handles only while they can be edited.
      redrawGraphs();
    },

    setReferenceNote(midi) {
      if (midi === referenceNote) return;
      referenceNote = midi;
      syncGraphs();
      scheduleSettle();
    },

    noteOn(midi, transpose, atFrame) {
      if (!eg || !currentPatch || atFrame < 0) return;
      voices.noteOn(midi, transpose, atFrame);
      requestFrame();
    },

    noteOff(midi, atFrame) {
      if (atFrame >= 0) voices.noteOff(midi, atFrame);
    },

    setOpMask(mask) {
      opMask = mask;
      redrawGraphs();
    },
  };
  return panel;
}
