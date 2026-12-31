/** The editor of an `@N psg` envelope: its graph, how it ends, and its text. */

import "../styles/psg-editor.css";
import {
  definitionLine,
  readEnvelope,
  withDefinitionLine,
  withEnvelope,
} from "../mml/psg-definition";
import {
  endingOf,
  fitsDriver,
  withEnding,
  type PsgEnding,
  type PsgEnvelope,
} from "../mml/psg-envelope";
import { debounce } from "../utils/debounce";
import { showContextMenu } from "./context-menu";
import { createSegments, el, setVisible } from "./dom";
import { createPsgEnvelopeGraph } from "./psg-envelope-graph";
import { isComposing } from "./typing-context";

export interface PsgEditorPanelElements {
  container: HTMLElement;
  /** The presets, and how the sound ends. */
  actions: HTMLElement;
  /** Shows the definition of an instrument, as it is in the song. */
  update(definition: string, instrumentNumber: number): void;
  clear(): void;
  setReadOnly(readOnly: boolean): void;
  /** Called with the whole new text of the definition. */
  onChange: ((definition: string) => void) | null;
  /** Called at the end of an interaction, to mark an undo boundary. */
  onCommit: (() => void) | null;
}

const PROBLEM_DELAY_MS = 500;

const ENDINGS: [PsgEnding, string][] = [
  ["stop", "Stop"],
  ["hold", "Hold"],
  ["lfo", "LFO"],
  ["repeat", "Repeat"],
];

const PRESETS: Record<string, Record<string, string>> = {
  Stop: {
    "Closed hi-hat": "15 11 8 6 4 3 2 1 0",
    "Open hi-hat": "13>11:3 10>6:6 5>0:20",
    Ride: "12>6:3 5>1:15 1>0:20",
    Clap: "15>5:3 15>5:3 15>0:20",
    Clav: "15 12 7 5 3 2 1:2 0",
    Pluck: "15>10:4 10>0:30",
  },
  Hold: {
    Organ: "15 / 0",
    Piano: "15>10:6 10>4:90 / 4>0:8",
    Swell: "0>15:20 15>11:12 / 11>0:20",
  },
  LFO: {
    Tremolo: "15 | 15>11:6 11>15:6",
    "Slow tremolo": "0>13:10 | 13>9:16 9>13:16",
    Trill: "15 | 15:3 8:3",
  },
  Repeat: {
    "Repeated attack": "| 0>15:3 15>4:14",
    Siren: "| 4>15:20 15>4:20",
  },
};

export function createPsgEditorPanel(): PsgEditorPanelElements {
  let instrument: number | null = null;
  /** The text at the last commit, which every edit starts from. */
  let committed = "";
  let definition = "";
  /** What the graph shows; not of `definition` while that cannot be read. */
  let envelope: PsgEnvelope | null = null;
  /** The shapes left by choosing another ending, until the next edit. */
  let shapes: Partial<Record<PsgEnding, PsgEnvelope>> = {};
  let readOnly = false;

  const graph = createPsgEnvelopeGraph({
    onEdit(next) {
      const hasEdited = edit(next);
      if (hasEdited) showLine();
      return hasEdited;
    },
    onCommit: commit,
  });

  const endings = createSegments(
    "psg-ending",
    "How the sound ends",
    ENDINGS,
    chooseEnding,
  );

  const load = el("button", "instrument-btn", "Load...");
  load.title = "Load a preset";
  load.addEventListener("click", () =>
    showContextMenu(
      Object.entries(PRESETS).flatMap(([label, lines]) => [
        { separator: true, label },
        ...Object.entries(lines).map(([name, line]) => ({
          label: name,
          action: () => loadPreset(line),
        })),
      ]),
      load,
    ),
  );

  const prefix = el("span", "muted");
  const field = el("input");
  field.type = "text";
  field.setAttribute("aria-label", "Definition");
  field.autocomplete = "off";
  field.autocapitalize = "off";
  field.spellcheck = false;
  const revert = el("button", "psg-editor-revert", "Revert");
  const fieldBox = el(
    "div",
    "row field code-text psg-editor-field",
    prefix,
    field,
    revert,
  );
  const problem = el("div", "psg-editor-problem");
  problem.setAttribute("role", "status");

  const empty = el(
    "div",
    "centered muted psg-editor-empty",
    "The definition cannot be read",
  );
  const content = el(
    "div",
    "col psg-editor-content",
    graph.element,
    el("div", "", fieldBox, problem),
  );
  setVisible(content, false);

  /** Takes a new text over; false if it is the same. */
  function write(text: string, next: PsgEnvelope): boolean {
    if (text === definition) return false;
    definition = text;
    envelope = next;
    shapes = {};
    showEnding();
    panel.onChange?.(text);
    return true;
  }

  const edit = (next: PsgEnvelope): boolean =>
    fitsDriver(next) && write(withEnvelope(committed, next), next);

  /** Edits by a line for the definition; false if it cannot be read. */
  function editLine(line: string): boolean {
    const text = withDefinitionLine(committed, line);
    const next = readEnvelope(text);
    if (typeof next === "string") return false;
    write(text, next);
    return true;
  }

  function commit(): void {
    if (committed === definition) return;
    committed = definition;
    panel.onCommit?.();
  }

  function loadPreset(line: string): void {
    editLine(line);
    show();
    commit();
    graph.element.focus();
  }

  function chooseEnding(ending: PsgEnding): void {
    if (!envelope) return;
    const left = { ...shapes, [endingOf(envelope)]: envelope };
    if (edit(shapes[ending] ?? withEnding(envelope, ending))) shapes = left;
    show();
    commit();
  }

  function showEnding(): void {
    endings.set(envelope && endingOf(envelope));
    endings.setDisabled(readOnly || !envelope);
  }

  function showProblem(text: string): void {
    problem.textContent = text;
    fieldBox.classList.toggle("invalid", text !== "");
    const isChanged = field.value !== definitionLine(definition);
    setVisible(revert, text !== "" && isChanged);
  }

  /** Tells why the graph cannot show what is in the field by then. */
  const checkFieldLater = debounce(PROBLEM_DELAY_MS, () => {
    const read = readEnvelope(`@1 psg ${field.value}`);
    showProblem(typeof read === "string" ? read : "");
  });

  function showLine(): void {
    field.value = definitionLine(definition);
    showProblem("");
    checkFieldLater();
  }

  function show(): void {
    showLine();
    showEnding();
    graph.show(envelope);
  }

  function revertField(): void {
    showLine();
    field.focus();
    commit();
  }

  field.addEventListener("input", () => {
    const line = field.value.replace(/^\s*@\d+\s+psg\b\s*/i, "");
    if (line !== field.value) field.value = line;
    if (editLine(line)) {
      showProblem("");
      graph.show(envelope);
    } else {
      checkFieldLater();
    }
  });
  field.addEventListener("change", commit);
  field.addEventListener("keydown", (e) => {
    if (isComposing(e)) return;
    if (e.key === "Enter") graph.element.focus();
    if (e.key === "Escape") revertField();
  });
  revert.addEventListener("click", revertField);

  const panel: PsgEditorPanelElements = {
    container: el("div", "col psg-editor-container", empty, content),
    actions: el(
      "div",
      "row instrument-actions",
      load,
      el("span", "spacer"),
      endings.element,
    ),
    onChange: null,
    onCommit: null,

    update(next, instrumentNumber) {
      const read = readEnvelope(next);
      if (typeof read !== "string") envelope = read;
      else if (instrumentNumber !== instrument) envelope = null;
      instrument = instrumentNumber;
      committed = definition = next;
      shapes = {};
      prefix.textContent = `@${instrumentNumber} psg`;
      setVisible(empty, false);
      setVisible(content, true);
      show();
    },

    clear() {
      instrument = envelope = null;
      committed = definition = "";
      setVisible(empty, true);
      setVisible(content, false);
      graph.show(null);
    },

    setReadOnly(next) {
      readOnly = next;
      load.disabled = field.disabled = readOnly;
      showEnding();
      graph.setReadOnly(readOnly);
    },
  };
  return panel;
}
