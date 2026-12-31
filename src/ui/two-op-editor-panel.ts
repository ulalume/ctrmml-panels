/** The 2op instrument editor: the FM instrument and the interval of its chord. */

import "../styles/two-op-editor.css";
import {
  INTERVALS,
  intervalOf,
  MAX_TRANSPOSE,
  MIN_TRANSPOSE,
  withInterval,
} from "../mml/two-op-interval";
import {
  readTwoOp,
  writeTwoOp,
  type TwoOpDefinition,
} from "../wasm/lang-core";
import { createOption, createSelect, el, setVisible } from "./dom";
import { createSlider, ROW_CLASSES } from "./slider";

/** An FM instrument that a 2op one can be made from. */
interface TwoOpBase {
  number: number;
  name: string;
}

export function createTwoOpEditorPanel() {
  let definition = "";
  let chord: TwoOpDefinition | null = null;
  /** The definition before an interval was chosen: each is made from it. */
  let origin = "";

  const base = createSelect("field instrument-select", [], (number: string) => {
    edit({ base: Number(number) });
    panel.onCommit?.();
  });
  const interval = createSelect(
    "field instrument-select",
    [
      ["", "Other"],
      ...Object.keys(INTERVALS).map((name) => [name, name] as const),
    ],
    (name) => {
      const from = readTwoOp(origin);
      if (from && name) write(withInterval(from, name), origin);
      panel.onCommit?.();
    },
  );
  // Only what the sliders are at.
  interval.options[0].hidden = true;

  const multiples = [0, 1, 2, 3].map((op) =>
    createSlider(
      ROW_CLASSES,
      `ML${op + 1}`,
      [0, 15],
      (value) => {
        if (!chord) return;
        const next: TwoOpDefinition["multiples"] = [...chord.multiples];
        next[op] = value;
        edit({ multiples: next });
      },
      (value) => String(value || 0.5),
    ),
  );
  const transpose = createSlider(
    ROW_CLASSES,
    "TRS",
    [MIN_TRANSPOSE, MAX_TRANSPOSE],
    (value) => edit({ transpose: value }),
    (value) => (value > 0 ? `+${value}` : String(value)),
  );
  const sliders = [...multiples, transpose];
  for (const { input } of sliders)
    input.addEventListener("change", () => panel.onCommit?.());

  const labelled = (label: string, select: HTMLSelectElement) => {
    select.setAttribute("aria-label", label);
    return el("div", "row two-op-row", el("span", "muted", label), select);
  };
  const content = el(
    "div",
    "col two-op-content",
    labelled("Base", base),
    labelled("Interval", interval),
    el("div", "col two-op-sliders", ...sliders.map(({ row }) => row)),
  );
  const problem = el(
    "div",
    "muted instrument-empty",
    "The definition cannot be read",
  );

  function edit(values: Partial<TwoOpDefinition>): void {
    if (chord) write({ ...chord, ...values });
    origin = definition;
  }

  function write(next: TwoOpDefinition, from = definition): void {
    const text = writeTwoOp(from, next);
    if (text === definition) return;
    definition = text;
    chord = next;
    show();
    panel.onChange?.(text);
  }

  function show(): void {
    if (!chord) return;
    base.value = String(chord.base);
    interval.value = intervalOf(chord) ?? "";
    chord.multiples.forEach((value, i) => multiples[i].setValue(value));
    transpose.setValue(chord.transpose);
  }

  const panel = {
    container: el("div", "col two-op-container", content, problem),
    onChange: null as ((definition: string) => void) | null,
    /** Called at the end of an interaction, to mark an undo boundary. */
    onCommit: null as (() => void) | null,

    /** `bases` are the FM instruments above the definition. */
    update(next: string, bases: TwoOpBase[]): void {
      if (next !== definition) origin = next;
      definition = next;
      chord = readTwoOp(next);
      setVisible(content, !!chord);
      setVisible(problem, !chord);
      const options = bases.map(({ number, name }) =>
        createOption(String(number), `@${number} ${name}`),
      );
      if (chord && !bases.some(({ number }) => number === chord!.base)) {
        options.unshift(
          createOption(String(chord.base), `@${chord.base} (not found)`),
        );
      }
      base.replaceChildren(...options);
      show();
    },

    setReadOnly(readOnly: boolean): void {
      base.disabled = interval.disabled = readOnly;
      for (const { input } of sliders) input.disabled = readOnly;
    },
  };
  return panel;
}
