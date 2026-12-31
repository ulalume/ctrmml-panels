// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { PreviewSynth } from "../audio/preview-synth";
import { instrumentData } from "../mml/instrument-data";
import { closePopup } from "../ui/popup";
import { installYm2612, loadLangCore } from "../wasm/built-module.test-util";
import { loadYm2612Module } from "../wasm/ym2612-module";
import { createInstrumentsPanel, type InstrumentsPanel } from "./instruments-panel";
import type { SongHost } from "./song-host";

vi.mock("../audio/playback", () => ({
  previewPlayedFrame: () => -1,
  previewWriteFrame: () => -1,
}));

const FM = `@1 fm ; Lead
 4 7
${" 31 10 4 7 11 33 2 3 6 0\n".repeat(4)}`;
const SONG = `${FM}@2 psg 15 12 9\n@3 pcm "drums/kick.wav"\nA @1 c\n`;

let text: string;
let line: number;
let isShown: boolean;
let steps: string[];
let host: SongHost;
let panel: InstrumentsPanel;
const synth = {
  setMono: vi.fn(),
  loadPsgEnvelope: vi.fn(),
  loadFmInstrument: vi.fn(),
  setFmOpMask: vi.fn(),
  allNotesOff: vi.fn(),
  noteOn: vi.fn(),
  noteOff: vi.fn(),
};

/** An app that has only what the panel needs. */
const createHost = (): SongHost => {
  const file = {};
  return {
    document: () => file,
    text: () => text,
    cursor: () => ({ line, character: 0 }),
    isReadOnly: () => false,
    edit(edits) {
      steps.push(text);
      const lines = text.split("\n");
      const offsetOf = ({ line, character }: { line: number; character: number }) =>
        lines.slice(0, line).join("\n").length + (line > 0 ? 1 : 0) + character;
      for (const { range, new_text } of edits) {
        text =
          text.slice(0, offsetOf(range.start)) +
          new_text +
          text.slice(offsetOf(range.end));
      }
    },
    endStep: vi.fn(),
    undo: () => void (text = steps.pop()!),
    reveal: vi.fn(),
    readFile: vi.fn(async () => null),
    listPatches: async () => [],
    listWavs: async () => [],
    savePatch: vi.fn(),
    playPcm: vi.fn(),
  };
};

beforeAll(async () => {
  installYm2612();
  await Promise.all([loadLangCore(), loadYm2612Module()]);
  const context = new Proxy(
    {},
    { get: () => () => ({ width: 5 }), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as never,
  );
});

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
  [text, line, isShown, steps] = [SONG, 0, true, []];
  host = createHost();
  panel = createInstrumentsPanel(host, {
    synth: synth as unknown as PreviewSynth,
    isShown: () => isShown,
  });
  document.body.replaceChildren(panel.container, panel.keyboard.container);
  panel.onFile();
  await pass(0);
});

afterEach(() => {
  closePopup(null);
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (it) => (it.title || it.textContent) === label,
  );
const isVisible = (element: HTMLElement): boolean =>
  element.style.display !== "none" &&
  (!element.parentElement || isVisible(element.parentElement));
async function showLine(start: string): Promise<void> {
  line = text.split("\n").findIndex((each) => each.startsWith(start));
  panel.onCursor();
  await pass(0);
}

it("writes edits through the host", async () => {
  await showLine("@2");
  const field = document.querySelector<HTMLInputElement>(
    ".psg-editor-field input",
  )!;
  field.value = "15 7 9";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  expect(text).toBe(SONG.replace("15 12 9", "15 7 9"));
  expect(host.endStep).toHaveBeenCalled();
});

it("stays at the chosen instrument when an edit shifts the cursor", async () => {
  await showLine("@2");
  await showLine("@1");
  line = 7;
  panel.onCursor(false);
  await pass(0);
  expect(panel.instrument?.number).toBe(1);
  panel.onCursor();
  await pass(0);
  expect(panel.instrument?.number).toBe(1);
  await showLine("A @1");
  await showLine("@2");
  expect(panel.instrument?.number).toBe(2);
});

it("loads patches over the instrument that Load was pressed for", async () => {
  const patch = (algorithm: number) =>
    FM.replace(" 4 7", `${"; more\n".repeat(2 - algorithm)} ${algorithm} 7`).trimEnd();
  host.listPatches = async () =>
    [1, 2].map((algorithm) => ({
      name: `Patch ${algorithm}`,
      path: `${algorithm}.dmp`,
      mml: patch(algorithm),
    }));
  await showLine("@1");
  button("Load...")!.click();
  await pass(10);
  const rows = document.querySelectorAll<HTMLElement>(".file-picker-item");
  rows[0].click();
  await pass(0);
  await showLine("@2");
  rows[1].click();
  await pass(0);
  expect(text).toBe(SONG.replace(FM.trimEnd(), patch(2)));
  expect(panel.instrument?.number).toBe(1);
  closePopup(null);
  await pass(0);
});

it("adds an instrument and brings it into view", async () => {
  button("New Instrument")!.click();
  const items = document.querySelectorAll<HTMLElement>(".context-menu-item");
  [...items].find((it) => it.textContent === "New PSG")!.click();
  await pass(0);
  expect(text).toBe(SONG.replace("A @1", "\n@4 psg 15 / 0\nA @1"));
  expect(panel.instrument?.number).toBe(4);
  const added = text.split("\n").indexOf("@4 psg 15 / 0");
  expect(host.reveal).toHaveBeenCalledExactlyOnceWith(added, added, false);
});

it("asks for a file by its path in the song", async () => {
  await showLine("@3");
  expect(host.readFile).toHaveBeenLastCalledWith("drums/kick.wav");
  const changed = vi.fn(() => true);
  panel.onFileChange(changed);
  expect(changed).toHaveBeenCalledWith("drums/kick.wav");
  expect(host.readFile).toHaveBeenCalledTimes(2);
});

it("has no buttons for what the app cannot do", async () => {
  for (const [start, message] of [
    ["@1", "No FM patches in this project"],
    ["@3", "No WAV files in this project"],
  ]) {
    await showLine(start);
    button("Load...")!.click();
    await pass(10);
    const picker = document.querySelector<HTMLElement>(".file-picker-message")!;
    expect([isVisible(picker), picker.textContent]).toEqual([true, message]);
    expect(picker.querySelector("button")).toBeNull();
    closePopup(null);
    await pass(0);
  }
  expect(button("Change the sample rate of the file")).toBeUndefined();
});

it("plays the text of an instrument without a compiler", async () => {
  await showLine("@2");
  panel.keyboard.onNoteOn!(60);
  await pass(0);
  const { data } = instrumentData(SONG, 2)!;
  expect(synth.loadPsgEnvelope).toHaveBeenCalledWith(data, undefined);
  expect(synth.noteOn).toHaveBeenCalledWith(60, 127);
});

it("shows no instrument while it is not on screen", async () => {
  isShown = false;
  panel.refresh();
  await showLine("@2");
  expect(panel.instrument).toBeNull();
  expect(isVisible(panel.keyboard.container)).toBe(false);
  isShown = true;
  panel.refresh();
  await pass(0);
  expect(panel.instrument?.number).toBe(1);
  expect(isVisible(panel.keyboard.container)).toBe(true);
});
