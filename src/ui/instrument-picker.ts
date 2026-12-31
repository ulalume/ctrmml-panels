import "../styles/instruments.css";
import type { Instrument } from "../panels/instruments";
import { createCodicon, createIconButton } from "./codicon";
import { showContextMenu } from "./context-menu";
import { createOptionGroup, createSelect, el, setVisible } from "./dom";

interface InstrumentPickerHost {
  /** The row for a PSG instrument. */
  psgActions: HTMLElement;
  /** At the right end of the row for a PCM one, if the app has it. */
  editWav?: HTMLElement;
  onChoose(index: number): void;
  /** Shows where the chosen instrument is in the text. */
  onReveal(): void;
  onNew(type: Instrument["type"], anchor: HTMLElement): void;
  onLoad(anchor: HTMLElement): void;
  onSave(): void;
}

const TYPES = { fm: "FM", "2op": "2op", psg: "PSG", pcm: "PCM" } as const;

/** Chooses one of the instruments of a file, with a row of what to do to it. */
export function createInstrumentPicker(host: InstrumentPickerHost) {
  const select = createSelect("field instrument-select", [], (index) =>
    host.onChoose(Number(index)),
  );
  select.setAttribute("aria-label", "Instrument");
  const reveal = createIconButton("arrow-left", "Show in Code", () =>
    host.onReveal(),
  );
  const add = el("button", "row pane-icon-btn", createCodicon("add"));
  add.title = "New Instrument";
  add.addEventListener("click", () =>
    showContextMenu(
      Object.entries(TYPES).map(([type, label]) => ({
        // A PCM one starts with its file.
        label: `New ${label}${type === "pcm" ? "..." : ""}`,
        disabled: type === "2op" && !hasFm,
        action: () => host.onNew(type as Instrument["type"], add),
      })),
      add,
    ),
  );
  const load = el("button", "instrument-btn", "Load...");
  load.addEventListener("click", () => host.onLoad(load));
  const save = el("button", "instrument-btn", "Save As...");
  save.addEventListener("click", () => host.onSave());
  const files = el("div", "row instrument-actions", load, save);
  if (host.editWav) files.append(el("span", "spacer"), host.editWav);
  const empty = el(
    "div",
    "muted instrument-empty",
    "No instruments in this file",
  );
  let shown = "";
  /** A 2op one is made from an FM one. */
  let hasFm = false;

  return {
    container: el(
      "div",
      "col instrument-picker",
      el("div", "row instrument-row", reveal, select, add),
      files,
      host.psgActions,
      empty,
    ),

    show(
      instruments: Instrument[],
      chosen: Instrument | null,
      readOnly: boolean,
    ): void {
      const labels = instruments.map(
        ({ type, number, name }) => `${type}@${number} ${name}`,
      );
      // An open list would close.
      if (labels.join("\n") !== shown || instruments.length === 0) {
        shown = labels.join("\n");
        const groups = Object.entries(TYPES).map(([type, label]) => {
          const own = instruments.filter((each) => each.type === type);
          return createOptionGroup(
            label,
            own.map(({ index, number, name }) => [`${index}`, `@${number} ${name}`]),
          );
        });
        select.replaceChildren(
          ...groups.filter((group) => group.children.length > 0),
        );
      }
      hasFm = instruments.some(({ type }) => type === "fm");
      select.value = String(chosen?.index ?? "");
      select.disabled = instruments.length === 0;
      reveal.disabled = !chosen;
      add.disabled = load.disabled = readOnly;
      setVisible(files, chosen?.type === "fm" || chosen?.type === "pcm");
      setVisible(save, chosen?.type === "fm");
      if (host.editWav) setVisible(host.editWav, chosen?.type === "pcm");
      setVisible(host.psgActions, chosen?.type === "psg");
      setVisible(empty, !chosen);
    },
  };
}
