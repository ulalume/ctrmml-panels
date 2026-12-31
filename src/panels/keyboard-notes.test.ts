// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { instrumentData, type InstrumentData } from "../mml/instrument-data";
import { createPreviewKeyboard } from "../ui/preview-keyboard";
import { installYm2612, loadLangCore } from "../wasm/built-module.test-util";
import {
  loadYm2612Module,
  parseFmMml,
  type FmPatch,
} from "../wasm/ym2612-module";
import { createKeyboardNotes, type ShownInstrument } from "./keyboard-notes";

const FRAME = 1000;
vi.mock("../audio/playback", () => ({ previewWriteFrame: () => FRAME }));

const PATCH = `@1 fm
 4 7
 31 10 4 7 11 33 2 3 6 0
 30 11 5 8 12 34 1 4 7 109
 29 12 6 9 13 35 3 5 0 100
 28 13 7 10 14 36 0 6 2 15`;
const SONG = `${PATCH}
${PATCH.replace("@1", "@3")} 5
@2 psg
 15 12 9
`;

let keyboard: ReturnType<typeof createPreviewKeyboard>;
let notes: ReturnType<typeof createKeyboardNotes>;
let calls: unknown[][];
let shown: ShownInstrument | null;
/** The song that was compiled last. */
let compiled: string;
let patch: FmPatch;

/** An object that only notes the calls of its methods, as `name.method`. */
const recorder = (name: string) =>
  new Proxy(
    {},
    {
      get:
        (_, method: string) =>
        (...args: unknown[]) =>
          void calls.push([`${name}.${method}`, ...args]),
    },
  ) as never;

beforeAll(async () => {
  installYm2612();
  await Promise.all([loadLangCore(), loadYm2612Module()]);
});

beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.clear();
  calls = [];
  shown = null;
  compiled = SONG;
  patch = (await parseFmMml(PATCH))!;
  keyboard = createPreviewKeyboard();
  notes = createKeyboardNotes({
    synth: recorder("synth"),
    keyboard,
    fm: recorder("fm"),
    shown: () => shown,
    instrumentData: async (number): Promise<InstrumentData | null> =>
      instrumentData(compiled, number),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const dataOf = (number: number) => instrumentData(SONG, number)!.data!;

async function play(number: number, patch: FmPatch | null) {
  shown = { number, patch };
  calls = [];
  keyboard.onNoteOn!(60);
  await pass(0);
  return calls;
}

const FM_CALLS = (data: number[], transpose: number) => [
  ["synth.setMono", false],
  ["synth.loadFmInstrument", data],
  ["synth.setFmOpMask", 0b1111],
  ["synth.noteOn", 60, 127],
  ["fm.noteOn", 60, transpose, FRAME],
];

it("plays the shown FM instrument with its compiled data", async () => {
  // Edited since the song was compiled.
  patch.instrument.feedback = 0;
  expect(await play(1, patch)).toEqual(FM_CALLS(dataOf(1), 0));
  expect(await play(3, patch)).toEqual(FM_CALLS(dataOf(3), 5));

  calls = [];
  keyboard.onNoteOff!(60);
  expect(calls).toEqual([
    ["synth.noteOff", 60],
    ["fm.noteOff", 60, FRAME],
  ]);
});

it("plays the patch itself without compiled data", async () => {
  patch.instrument.feedback = 0;
  const data = dataOf(1).map((byte, i) => (i === 28 ? byte & 7 : byte));
  expect(await play(9, patch)).toEqual(FM_CALLS(data, 0));
  compiled = "";
  expect(await play(1, patch)).toEqual(FM_CALLS(data, 0));
  expect(await play(2, null)).toEqual([]);
});

it.each([
  ["tone", 1, undefined],
  ["noise0", 2, 0],
  ["noise1", 3, 1],
  ["noise2", 4, 2],
])(
  "plays the shown PSG instrument as %s",
  async (mode, synthMode, noiseMode) => {
    const select = keyboard.container.querySelector<HTMLSelectElement>(
      ".pk-psg-mode-select",
    )!;
    select.value = mode;
    select.dispatchEvent(new Event("change"));
    expect(calls).toEqual([["synth.setMode", synthMode]]);
    expect(await play(2, null)).toEqual([
      ["synth.setMono", false],
      ["synth.loadPsgEnvelope", dataOf(2), noiseMode],
      ["synth.noteOn", 60, 127],
    ]);
  },
);

it("plays nothing while no instrument is shown", async () => {
  keyboard.onNoteOn!(60);
  await pass(0);
  expect(calls).toEqual([]);
});

it("sounds a patch that is tried for 300 ms", async () => {
  notes.tryPatch(patch);
  expect(calls).toEqual([
    ["synth.allNotesOff"],
    ["synth.setMono", true],
    ["synth.loadFmInstrument", dataOf(1)],
    ["synth.setFmOpMask", 0b1111],
    ["synth.noteOn", 60, 127],
  ]);
  calls = [];
  await pass(200);
  notes.tryPatch(patch);
  calls = [];
  await pass(299);
  expect(calls).toEqual([]);
  await pass(1);
  expect(calls).toEqual([["synth.noteOff", 60]]);

  calls = [];
  localStorage.setItem("ctrmml:notePreviewEnabled", "off");
  notes.tryPatch(patch);
  expect(calls).toEqual([]);
});
