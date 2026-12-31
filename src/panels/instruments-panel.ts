import type { PreviewSynth } from "../audio/preview-synth";
import { instrumentData } from "../mml/instrument-data";
import { envelopeReferenceNote } from "../settings/panel-prefs";
import { el, setVisible } from "../ui/dom";
import { showFilePicker } from "../ui/file-picker";
import { createFmEditorPanel, OPERATOR_SLOTS } from "../ui/fm-editor-panel";
import { createInstrumentPicker } from "../ui/instrument-picker";
import { createPcmEditorPanel } from "../ui/pcm-editor-panel";
import { createPreviewKeyboard } from "../ui/preview-keyboard";
import { createPsgEditorPanel } from "../ui/psg-editor-panel";
import { createTwoOpEditorPanel } from "../ui/two-op-editor-panel";
import { debounce } from "../utils/debounce";
import { linesOf } from "../utils/lines";
import { basename, dirname } from "../utils/path-utils";
import {
  extractInstrumentBlock,
  freeInstrumentNumber,
  metaValues,
  readPcm,
  renumberInstrument,
  writePcm,
  type EditRange,
  type ExtractedBlock,
} from "../wasm/lang-core";
import { parseFmMml, serializeFmMml, type FmPatch } from "../wasm/ym2612-module";
import {
  findAgain,
  instrumentAt,
  instrumentToShow,
  lineForNew,
  listInstruments,
  NEW_DEFINITIONS,
  newTwoOp,
  type Instrument,
} from "./instruments";
import { createKeyboardNotes, type ShownInstrument } from "./keyboard-notes";
import type { SongHost } from "./song-host";

/** A PCM definition with another file, which is played whole at its own rate. */
const withFile = (definition: string, path: string): string =>
  writePcm(definition, { path, rate: null, offset: 0 });

/** The file of a PCM instrument, as the song has it. */
const wavPath = ({ mml_text: text }: ExtractedBlock): string | null =>
  readPcm(text)?.path || null;

const REPARSE_MS = 150;
const EDIT_DONE_MS = 200;

interface InstrumentsPanelOptions {
  /** Sounds the notes of the keyboard. */
  synth: PreviewSynth;
  /** Whether the panel is on screen; it reads no instrument while it is not. */
  isShown?(): boolean;
  /** 200 ms after the last edit of an instrument editor. */
  onEditDone?(): void;
}

export type InstrumentsPanel = ReturnType<typeof createInstrumentsPanel>;

/** The editor of one of the instruments of a file, and the preview keyboard. */
export function createInstrumentsPanel(
  host: SongHost,
  { synth, isShown = () => true, onEditDone }: InstrumentsPanelOptions,
) {
  const fm = createFmEditorPanel();
  const psg = createPsgEditorPanel();
  const pcm = createPcmEditorPanel();
  const twoOp = createTwoOpEditorPanel();
  const keyboard = createPreviewKeyboard();
  const picker = createInstrumentPicker({
    psgActions: psg.actions,
    editWav: host.openFile && pcm.editWav,
    onChoose: (index) => choose(listInstruments(host.text())[index]),
    onReveal: () => {
      const target = chosenBlock();
      if (target) host.reveal(target.start_line, target.end_line, true);
    },
    onNew: (type, anchor) => {
      if (type === "pcm") return void addPcm(anchor);
      if (type === "2op") return void addTwoOp();
      addInstrument(NEW_DEFINITIONS[type]);
      host.endStep();
    },
    onLoad: (anchor) => void load(anchor),
    onSave: () => {
      const saved = chosenBlock();
      if (saved) host.savePatch(saved, chosen?.name ?? "");
    },
  });

  /** The instrument in the editor, as it was found last in the text. */
  let chosen: Instrument | null = null;
  /** The instrument that was chosen in each file. */
  const chosenIn = new WeakMap<object, Instrument>();
  /** Where the cursor was last in each file. */
  const cursorIn = new WeakMap<object, string>();
  let block: ExtractedBlock | null = null;
  let instrument: ShownInstrument | null = null;
  let lastFmEdit = 0;
  /** Whether the text changed since the last edit of an instrument editor. */
  let isTyped = false;

  const notes = createKeyboardNotes({
    synth,
    keyboard,
    fm,
    shown: () => instrument,
    instrumentData: async (number) =>
      host.instrumentData
        ? host.instrumentData(number)
        : instrumentData(host.text(), number),
  });

  /** Shows the editor for the type of the instrument, or neither. */
  function showEditor(type: Instrument["type"] | null): void {
    const isOnScreen = isShown();
    setVisible(fm.container, type === "fm");
    setVisible(psg.container, type === "psg");
    setVisible(pcm.container, type === "pcm");
    setVisible(twoOp.container, type === "2op");
    setVisible(keyboard.container, isOnScreen && !!type && type !== "pcm");
    // Hiding the toggles sounds all operators again.
    keyboard.setOpMaskVisible(isOnScreen && (type === "fm" || type === "2op"));
    keyboard.setPsgModeVisible(isOnScreen && type === "psg");
    if (!type) instrument = null;
  }

  /** Brings the panel up to date with the file and the cursor. */
  function refresh(isEdit = false): void {
    if (!isShown()) {
      showEditor(null);
      return;
    }
    const instruments = listInstruments(host.text());
    const next = instrumentToShow(instruments, chosen, cursorLine());
    picker.show(instruments, next, host.isReadOnly());
    void enter(next, isEdit);
  }

  const cursorLine = (): number => host.cursor()?.line ?? -1;

  function choose(next: Instrument | undefined): void {
    if (!next) return;
    chosen = next;
    refresh();
  }

  /** With `isEdit`, the text of the instrument that is shown was edited. */
  async function enter(next: Instrument | null, isEdit: boolean): Promise<void> {
    chosen = next;
    const file = host.document();
    if (file && next) chosenIn.set(file, next);
    const found =
      next && extractInstrumentBlock(host.text(), next.start, next.type);
    block = found;
    if (!next || !found) {
      showEditor(null);
      return;
    }
    const { type, number } = next;
    const patch = type === "fm" ? await parseFmMml(found.mml_text) : null;
    const wav = type === "pcm" ? await readWav(found) : null;
    if (block !== found) return;
    showEditor(type);
    if (type === "pcm") {
      const platform = metaValues(host.text())
        .filter(({ key }) => key === "platform")
        .at(-1);
      pcm.update(found.mml_text, wav, platform?.value.toLowerCase() ?? "");
      instrument = null;
      return;
    }
    if (type === "2op") {
      const bases = listInstruments(host.text()).filter(
        (each) => each.type === "fm" && each.start < found.start_line,
      );
      twoOp.update(found.mml_text, bases);
      instrument = { number, patch: null };
      return;
    }
    if (patch) {
      // Another name comes with another patch loaded over the block.
      fm.update(patch, isEdit && instrument?.patch?.name === patch.name);
    } else if (type === "psg") {
      psg.update(found.mml_text, number);
    } else {
      fm.clear();
      instrument = null;
      return;
    }
    instrument = { number, patch };
  }

  const reparse = debounce(REPARSE_MS, () => refresh(true));

  const endEdit = debounce(EDIT_DONE_MS, () => {
    onEditDone?.();
    picker.show(listInstruments(host.text()), chosen, host.isReadOnly());
  });

  function edit(range: EditRange, text: string): void {
    // It would be undone along with what was typed before it.
    if (isTyped) host.endStep();
    isTyped = false;
    host.edit([{ range, new_text: text }]);
    endEdit();
  }

  /** The chosen instrument as the text has it now. */
  function chosenBlock(): ExtractedBlock | null {
    const text = host.text();
    const at = chosen && findAgain(listInstruments(text), chosen);
    return (at && extractInstrumentBlock(text, at.start, at.type)) ?? null;
  }

  async function readWav(target: ExtractedBlock): Promise<ArrayBuffer | null> {
    const file = wavPath(target);
    return file ? host.readFile(file) : null;
  }

  /** Writes a new text over the instrument, as far as it differs. */
  function writeBlock(text: string): void {
    const target = chosenBlock();
    if (!target) return;
    const { start_line: first, end_line: last } = target;
    const before = linesOf(host.text())
      .slice(first, last + 1)
      .join("\n");
    const shorter = Math.min(before.length, text.length);
    let head = 0;
    while (head < shorter && before[head] === text[head]) head++;
    let tail = 0;
    while (
      tail < shorter - head &&
      before.at(-1 - tail) === text.at(-1 - tail)
    ) {
      tail++;
    }
    const [start, end] = [head, before.length - tail].map((offset) => {
      const above = before.slice(0, offset).split("\n");
      return {
        line: first + above.length - 1,
        character: above.at(-1)!.length,
      };
    });
    edit({ start, end }, text.slice(head, text.length - tail));
  }

  /** Writes what an editor made of the text of the instrument. */
  function writeDefinition(text: string): void {
    writeBlock(text);
    // Comments that are left at the end are no longer part of it.
    if (chosenBlock()?.mml_text !== text) refresh();
  }

  /** Writes the patch over its block, unless that was left or edited again. */
  async function writeFmBlock(patch: FmPatch): Promise<void> {
    const target = block;
    if (target?.instrument_type !== "fm") return;
    const call = ++lastFmEdit;
    const mml = await serializeFmMml(patch);
    if (!mml || block !== target || call !== lastFmEdit) return;
    const isNamed = /^.*;/.test(target.mml_text);
    const header = `@${target.instrument_number} fm`;
    const text = mml.replace(isNamed ? /^@1\s+fm/ : /^@1\s+fm.*/, header);
    writeBlock(text.trimEnd());
  }

  const pickPatch = (anchor: HTMLElement, onTry: (mml: string) => void) =>
    showFilePicker(anchor, {
      placeholder: "Search patches",
      empty: {
        text: "No FM patches in this project",
        label: "Import FM Patches",
        fill: host.importPatches?.bind(host),
      },
      list: async () =>
        (await host.listPatches()).map(({ name, path: file, mml }) => {
          const base = basename(file);
          const label = name || base;
          // The name is often that of the file already.
          const from = label === base ? basename(dirname(file)) : base;
          return { label, from, file, value: mml };
        }),
      onTry,
    });

  const pickWav = (anchor: HTMLElement, onTry: (path: string) => void) =>
    showFilePicker(anchor, {
      placeholder: "Search WAV files",
      empty: {
        text: "No WAV files in this project",
        label: "Import WAV Files...",
        fill: host.importWavs?.bind(host),
      },
      list: async () =>
        (await host.listWavs()).map((file) => ({
          label: basename(file),
          from: file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "",
          file,
          value: file,
        })),
      onTry,
    });

  /** Lets a file be picked; each one tried is in the text right away. */
  async function load(anchor: HTMLElement): Promise<void> {
    const before = chosenBlock()?.mml_text;
    const from = chosen;
    if (before === undefined || !from) return;
    const write = async (mml: string) => {
      chosen = from;
      writeBlock(mml.trimEnd());
      await enter(from, false);
    };
    host.endStep();
    const isKept =
      from.type === "pcm"
        ? await pickWav(anchor, (file) => {
            void write(withFile(before, file)).then(() => playPcm(true));
          })
        : await pickPatch(anchor, (mml) => {
            void write(renumberInstrument(mml, from.number)).then(() => {
              if (instrument?.patch) notes.tryPatch(instrument.patch);
            });
          });
    if (!isKept) await write(before);
    host.endStep();
  }

  /** Lets the file of a new PCM instrument be picked. */
  async function addPcm(anchor: HTMLElement): Promise<void> {
    let added: string | null = null;
    const isKept = await pickWav(anchor, (file) => {
      if (added === null) addInstrument((added = withFile("@1 pcm", file)));
      else {
        writeBlock(withFile(chosenBlock()?.mml_text ?? "", file));
        refresh();
      }
      playPcm(true);
    });
    if (!isKept && added !== null) {
      host.undo();
      refresh();
    }
    host.endStep();
  }

  /** Adds a chord of the FM instrument that is shown, or of the first one. */
  async function addTwoOp(): Promise<void> {
    const file = host.document();
    const text = host.text();
    const base =
      chosen?.type === "fm"
        ? chosen
        : listInstruments(text).find(({ type }) => type === "fm");
    const found = base && extractInstrumentBlock(text, base.start, "fm");
    if (!found) return;
    const patch = await parseFmMml(found.mml_text);
    if (host.document() !== file) return;
    const operator = patch?.instrument.operators[OPERATOR_SLOTS[1]];
    addInstrument(newTwoOp(base.number, operator?.multiple ?? 1));
    host.endStep();
  }

  /** With `isTry`, only if notes sound as they are entered. */
  function playPcm(isTry: boolean): void {
    const played = chosenBlock();
    if (played?.instrument_type === "pcm") host.playPcm(played, isTry);
  }

  /** Adds an instrument with a free number instead of its own. */
  function addInstrument(definition: string): void {
    if (!host.document()) return;
    const text = host.text();
    const line = lineForNew(text);
    const added = renumberInstrument(definition, freeInstrumentNumber(text, 1));
    const lines = linesOf(text);
    const isAtEnd = line >= lines.length;
    const at = isAtEnd
      ? { line: line - 1, character: lines[line - 1].length }
      : { line, character: 0 };
    host.endStep();
    edit({ start: at, end: at }, isAtEnd ? `\n\n${added}` : `\n${added}\n`);
    choose(listInstruments(host.text()).find(({ start }) => start > line - 1));
    host.reveal(line + 1, line + 1, false);
  }

  fm.setReferenceNote(envelopeReferenceNote.get());
  fm.onChange = (patch) => void writeFmBlock(patch);
  // While a block of another type is being read, it is the chosen one already.
  const writeWhile = (type: Instrument["type"]) => (definition: string) => {
    if (block?.instrument_type === type) writeDefinition(definition);
  };
  psg.onChange = writeWhile("psg");
  pcm.onChange = writeWhile("pcm");
  twoOp.onChange = writeWhile("2op");
  fm.onCommit = psg.onCommit = () => host.endStep();
  twoOp.onCommit = () => {
    host.endStep();
    // The list may have had a base that is not in the song.
    refresh();
  };
  pcm.onCommit = () => {
    host.endStep();
    playPcm(true);
  };
  pcm.onPlay = () => playPcm(false);
  pcm.onEditWav = () => {
    const target = chosenBlock();
    const file = target && wavPath(target);
    if (file) host.openFile?.(file);
  };

  return {
    container: el(
      "div",
      "col instruments-view",
      picker.container,
      fm.container,
      psg.container,
      pcm.container,
      twoOp.container,
    ),
    /** Its container goes below that of the panel. */
    keyboard,
    fm,

    /** The instrument that is shown; `patch` is that of an FM one. */
    get instrument() {
      return instrument;
    },

    /** The cursor is told; with `isMoved` false, only an edit shifted it. */
    onCursor(isMoved = true): void {
      const file = host.document();
      if (!file || !isShown()) return;
      const place = JSON.stringify(host.cursor());
      const isSame = cursorIn.get(file) === place;
      cursorIn.set(file, place);
      if (isSame || !isMoved) return;
      const next = instrumentAt(listInstruments(host.text()), cursorLine());
      if (next && next.index !== chosen?.index) choose(next);
    },

    /** The text of the shown file changed, not by `edit()` of the host. */
    onEdit(): void {
      isTyped = true;
      reparse();
    },

    /** Another file is shown, or none. */
    onFile(): void {
      const file = host.document();
      chosen = (file && chosenIn.get(file)) ?? null;
      block = null;
      for (const editor of [fm, psg, pcm, twoOp]) {
        editor.setReadOnly(host.isReadOnly());
      }
      psg.clear();
      refresh();
    },

    /**
     * Opens the editor of the instrument at a line, from 0. The text loses the
     * focus, so that typed keys play the instrument.
     */
    editInstrument(line: number): void {
      (document.activeElement as HTMLElement | null)?.blur();
      chosen = instrumentAt(listInstruments(host.text()), line) ?? chosen;
      refresh();
    },

    /** The panel was shown or hidden. */
    refresh: () => refresh(),

    /** Files changed; `isChanged` tells it of a path in the song. */
    onFileChange(isChanged: (path: string) => boolean): void {
      const file = block?.instrument_type === "pcm" && wavPath(block);
      if (file && isChanged(file)) refresh();
    },
  };
}
