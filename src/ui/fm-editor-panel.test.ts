// @vitest-environment happy-dom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { installYm2612 } from "../wasm/built-module.test-util";
import {
  loadYm2612Module,
  type FmOperator,
  type FmPatch,
} from "../wasm/ym2612-module";
import {
  createFmEditorPanel,
  type FmEditorPanelElements,
} from "./fm-editor-panel";

const audio = vi.hoisted(() => ({ playedFrame: -1 }));
vi.mock("../audio/playback", () => ({
  previewPlayedFrame: () => audio.playedFrame,
}));

const WIDTH = 260;
const HEIGHT = 116;

/** The centers of the handle dots in the last drawing on each canvas. */
const dots = new Map<HTMLCanvasElement, [x: number, y: number][]>();
/** The vertices of the last drawing on each canvas, in whole pixels. */
const vertices = new Map<HTMLCanvasElement, string[]>();

function fakeContext(this: HTMLCanvasElement) {
  const calls: Record<string, unknown> = {
    scale: () => {
      dots.set(this, []);
      vertices.set(this, []);
    },
    lineTo: (x: number, y: number) =>
      vertices.get(this)!.push(`${Math.round(x)},${Math.round(y)}`),
    arc: (x: number, y: number) => dots.get(this)!.push([x, y]),
    measureText: (text: string) => ({ width: text.length * 5 }),
  };
  return new Proxy(calls, {
    get: (target, name: string) => target[name] ?? (() => {}),
    set: () => true,
  });
}

const operator = (values: Partial<FmOperator> = {}): FmOperator => ({
  attack_rate: 20,
  decay_rate: 12,
  sustain_rate: 5,
  release_rate: 7,
  sustain_level: 4,
  total_level: 20,
  key_scale: 1,
  multiple: 1,
  detune: 0,
  ssg_type_envelope_control: 0,
  ssg_enable: false,
  amplitude_modulation_enable: false,
  ...values,
});

/** Operators are given in slot order: OP1, OP3, OP2, OP4. */
const patch = (algorithm = 0, ...operators: Partial<FmOperator>[]) =>
  ({
    name: "test",
    instrument: {
      algorithm,
      feedback: 3,
      operators: [0, 1, 2, 3].map((slot) => operator(operators[slot])),
    },
  }) as FmPatch;

let panel: FmEditorPanelElements;
let shown: boolean;
let changes: number;
let commits: number;

beforeAll(async () => {
  installYm2612();
  await loadYm2612Module();
});

beforeEach(async () => {
  vi.useFakeTimers();
  const canvas = HTMLCanvasElement.prototype;
  vi.spyOn(canvas, "getContext").mockImplementation(fakeContext as never);
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, WIDTH, HEIGHT),
  );
  audio.playedFrame = -1;
  panel = createFmEditorPanel();
  shown = true;
  Object.defineProperty(panel.container, "offsetParent", {
    get: () => (shown ? document.body : null),
  });
  document.body.append(panel.container);
  changes = commits = 0;
  panel.onChange = () => changes++;
  panel.onCommit = () => commits++;
});

afterEach(() => {
  panel.clear();
  panel.container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function show(value: FmPatch, isEdit?: boolean): Promise<void> {
  panel.update(value, isEdit);
  await vi.advanceTimersByTimeAsync(0);
}

const operatorEl = (op: number) =>
  panel.container.querySelectorAll<HTMLElement>(".fm-editor-operator")[op - 1];
const canvasOf = (op: number) => operatorEl(op).querySelector("canvas")!;

/** The row of a slider in an operator, or of ALG with `op` 0. */
function row(op: number, label: string): HTMLElement {
  const scope = op === 0 ? panel.container : operatorEl(op);
  const labels = [...scope.querySelectorAll("label")];
  return labels.find((el) => el.textContent === label)!.parentElement!;
}
const sliderOf = (op: number, label: string) =>
  row(op, label).querySelector("input")!;
const textOf = (op: number, label: string) =>
  row(op, label).querySelector("span")!.textContent;

/** Moves a slider to the `step`th value from its lowest one. */
function slide(op: number, label: string, step: number): void {
  const input = sliderOf(op, label);
  input.value = String(Number(input.min) + step);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const checkboxes = (op: number) => [
  ...operatorEl(op).querySelectorAll<HTMLInputElement>("input[type=checkbox]"),
];

function point(op: number, type: string, [x, y]: [number, number]): void {
  const event = new PointerEvent(type, { pointerId: 1, bubbles: true });
  Object.defineProperties(event, {
    offsetX: { value: x },
    offsetY: { value: y },
  });
  canvasOf(op).dispatchEvent(event);
}

const textsIn = (element: Element, selector: string) =>
  [...element.querySelectorAll(selector)].map((el) => el.textContent);
const litSliders = (op: number) => textsIn(operatorEl(op), ".lit label");

describe("the sliders", () => {
  const cases: [
    label: string,
    key: keyof FmOperator,
    step: number,
    value: number,
    text: string,
  ][] = [
    ["TL", "total_level", 100, 100, "100"],
    ["AR", "attack_rate", 9, 9, "9"],
    ["DR", "decay_rate", 31, 31, "31"],
    ["SL", "sustain_level", 15, 15, "15"],
    ["SR", "sustain_rate", 0, 0, "0"],
    ["RR", "release_rate", 1, 1, "1"],
    ["KS", "key_scale", 3, 3, "3"],
    ["ML", "multiple", 0, 0, "0.5"],
    ["ML", "multiple", 12, 12, "12"],
    ["DT", "detune", 0, 7, "-3"],
    ["DT", "detune", 2, 5, "-1"],
    ["DT", "detune", 3, 0, "0"],
    ["DT", "detune", 6, 3, "+3"],
    ["Type", "ssg_type_envelope_control", 6, 6, "6"],
  ];

  it.each(cases)("%s writes %s", async (label, key, step, value, text) => {
    // OP2 is the third operator of the patch.
    const edited = patch(0, {}, {}, { [key]: value === 2 ? 1 : 2 });
    await show(edited);
    slide(2, label, step);
    expect(edited.instrument.operators[2][key]).toBe(value);
    expect(textOf(2, label)).toBe(text);
    expect(changes).toBe(1);
  });

  it.each(cases)("%s shows %s", async (label, key, step, value, text) => {
    await show(patch(0, {}, {}, { [key]: value }));
    const { value: shownValue, min } = sliderOf(2, label);
    expect(Number(shownValue) - Number(min)).toBe(step);
    expect(textOf(2, label)).toBe(text);
    expect(changes).toBe(0);
  });

  it("shows detune 4 as 0", async () => {
    await show(patch(0, { detune: 4 }));
    expect(textOf(1, "DT")).toBe("0");
  });

  it("write the feedback, and commit when they are let go", async () => {
    const edited = patch();
    await show(edited);
    slide(1, "FB", 6);
    expect(edited.instrument.feedback).toBe(6);
    expect([changes, commits]).toEqual([1, 0]);
    sliderOf(1, "FB").dispatchEvent(new Event("change", { bubbles: true }));
    expect([changes, commits]).toEqual([1, 1]);
  });
});

it("writes the checkboxes and shows the type while SSG-EG is on", async () => {
  const edited = patch(0, {}, {}, {}, { ssg_enable: true });
  await show(edited);
  expect(checkboxes(4).map((box) => box.checked)).toEqual([false, true]);
  expect(row(4, "Type").style.display).toBe("");
  for (const box of checkboxes(4)) box.click();
  expect(edited.instrument.operators[3]).toMatchObject({
    amplitude_modulation_enable: true,
    ssg_enable: false,
  });
  expect(row(4, "Type").style.display).toBe("none");
  expect([changes, commits]).toEqual([2, 2]);
});

it.each([
  [0, [4]],
  [1, [4]],
  [2, [4]],
  [3, [4]],
  [4, [2, 4]],
  [5, [2, 3, 4]],
  [6, [2, 3, 4]],
  [7, [1, 2, 3, 4]],
])("marks the carriers of algorithm %i", async (algorithm, carriers) => {
  const edited = patch(algorithm === 0 ? 7 : 0);
  await show(edited);
  slide(0, "ALG", algorithm);
  expect(edited.instrument.algorithm).toBe(algorithm);
  expect(changes).toBe(1);
  for (const op of [1, 2, 3, 4]) {
    const carrier = carriers.includes(op);
    expect(operatorEl(op).classList.contains("carrier")).toBe(carrier);
    expect(textsIn(operatorEl(op), ".fm-editor-op-label")).toEqual([
      carrier ? `OP${op} (Carrier)` : `OP${op}`,
    ]);
  }
  const diagram = panel.container.querySelector(".fm-editor-alg-diagram svg")!;
  expect(diagram.querySelectorAll("rect")).toHaveLength(4);
  expect(textsIn(diagram, "text")).toEqual(["1", "2", "3", "4"]);
});

describe("the handles", () => {
  it.each([
    [0, ["TL", "AR"]],
    [1, ["DR", "SL"]],
    [2, ["SR"]],
    [3, ["RR"]],
  ])("light their sliders (%i)", async (handle, labels) => {
    await show(patch());
    const at = dots.get(canvasOf(1))![handle];
    point(1, "pointermove", at);
    expect(litSliders(1)).toEqual(labels);
    expect(canvasOf(1).style.cursor).toBe("grab");
    point(1, "pointerleave", at);
    expect(litSliders(1)).toEqual([]);
    expect(canvasOf(1).style.cursor).toBe("");
  });

  it("write the registers as they are dragged, and commit once", async () => {
    const edited = patch();
    await show(edited);
    const [x, y] = dots.get(canvasOf(1))![1];
    point(1, "pointerdown", [x, y]);
    expect(canvasOf(1).style.cursor).toBe("grabbing");
    point(1, "pointermove", [x + 20, y + 20]);
    const { sustain_level, decay_rate } = edited.instrument.operators[0];
    expect(sustain_level).toBeGreaterThan(4);
    expect(decay_rate).toBeLessThan(12);
    expect(textOf(1, "SL")).toBe(String(sustain_level));
    expect(sliderOf(1, "DR").value).toBe(String(decay_rate));
    point(1, "pointermove", [x + 20, y + 20]);
    expect([changes, commits]).toEqual([1, 0]);
    point(1, "pointerup", [x + 20, y + 20]);
    expect([changes, commits]).toEqual([1, 1]);
  });

  it("write nothing for a click", async () => {
    await show(patch());
    const at = dots.get(canvasOf(1))![0];
    point(1, "pointerdown", at);
    point(1, "pointerup", at);
    expect([changes, commits]).toEqual([0, 0]);
  });
});

it("cannot be edited while it is read-only", async () => {
  panel.setReadOnly(true);
  panel.update(patch());
  await vi.advanceTimersByTimeAsync(0);
  const inputs = [...panel.container.querySelectorAll("input")];
  expect(inputs.every((input) => input.disabled)).toBe(true);
  expect(panel.container.classList.contains("is-read-only")).toBe(true);
  expect(dots.get(canvasOf(1))).toEqual([]);

  panel.setReadOnly(false);
  expect(inputs.some((input) => input.disabled)).toBe(false);
  const [x, y] = dots.get(canvasOf(1))![0];
  panel.setReadOnly(true);
  point(1, "pointerdown", [x, y]);
  point(1, "pointermove", [x, y + 20]);
  point(1, "pointerup", [x, y + 20]);
  expect([changes, commits]).toEqual([0, 0]);
});

it("shows a hint instead of the editor without a patch", async () => {
  const [hint, editor] = panel.container.children as unknown as HTMLElement[];
  const visible = () => [hint, editor].map((el) => el.style.display !== "none");
  expect(hint.textContent).toBe("The definition cannot be read");
  expect(visible()).toEqual([true, false]);
  await show(patch());
  expect(visible()).toEqual([false, true]);
  panel.clear();
  expect(visible()).toEqual([true, false]);
});

describe("the frame loop", () => {
  /** Lets `count` frames of the preview pass; how many asked for one more. */
  function runFrames(count: number): number {
    const request = vi.spyOn(globalThis, "requestAnimationFrame").mockClear();
    for (let i = 0; i < count; i++) {
      audio.playedFrame += 735;
      vi.advanceTimersToNextFrame();
    }
    return request.mock.calls.length;
  }

  it("runs while a note sounds", async () => {
    await show(patch());
    expect(runFrames(10)).toBe(0);
    audio.playedFrame = 1000;
    panel.noteOn(60, 0, 1000);
    expect(runFrames(100)).toBe(100);
    panel.noteOff(60, audio.playedFrame);
    const frames = runFrames(1000);
    expect(frames).toBeGreaterThan(10);
    expect(frames).toBeLessThan(500);
  });

  it("stops while the panel is hidden", async () => {
    await show(patch());
    audio.playedFrame = 1000;
    panel.noteOn(60, 0, 1000);
    runFrames(10);
    shown = false;
    expect(runFrames(10)).toBe(0);
    shown = true;
    dots.clear();
    document.dispatchEvent(new CustomEvent("app-theme-change"));
    expect(dots.get(canvasOf(1))?.length).toBeGreaterThan(0);
    expect(runFrames(10)).toBe(0);
  });
});

describe("the time axis", () => {
  const LONG = { attack_rate: 31, sustain_rate: 1, release_rate: 1 };
  /** An SSG-EG loop with a period of 1 ms. */
  const FAST_LOOP = {
    attack_rate: 31,
    decay_rate: 26,
    sustain_rate: 14,
    release_rate: 15,
    sustain_level: 15,
    total_level: 25,
    key_scale: 3,
    ssg_type_envelope_control: 4,
    ssg_enable: true,
  };
  const drawing = () => vertices.get(canvasOf(1))!;

  /** The drawing of a patch that no other was shown before. */
  async function drawnAlone(values: Partial<FmOperator>): Promise<string[]> {
    await show(patch(0, values));
    const alone = drawing();
    panel.clear();
    return alone;
  }

  it("starts at the width of another patch", async () => {
    const alone = await drawnAlone(FAST_LOOP);
    await show(patch(0, LONG));
    await show(patch(0, FAST_LOOP));
    expect(drawing()).toEqual(alone);
  });

  it("moves to the width of an edited patch, drawn as finely", async () => {
    const alone = await drawnAlone(FAST_LOOP);
    await show(patch(0, LONG));
    await show(patch(0, FAST_LOOP), true);
    expect(drawing()).not.toEqual(alone);
    await vi.advanceTimersByTimeAsync(3000);
    expect(drawing()).toEqual(alone);
  });

  it("reaches the width of an edit whose curve was put off", async () => {
    const alone = await drawnAlone(FAST_LOOP);
    const start = performance.now();
    let calls = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => start + 5 * calls++);
    await show(patch(0, LONG));
    await show(patch(0, FAST_LOOP), true);
    clock.mockRestore();
    await vi.advanceTimersByTimeAsync(3000);
    expect(drawing()).toEqual(alone);
  });
});

it("asks for the module again after it has failed to load", async () => {
  const load = vi.fn(() => Promise.reject(new Error("offline")));
  vi.resetModules();
  vi.doMock("../wasm/ym2612-module", () => ({ loadYm2612Module: load }));
  const offlineModule = await import("./fm-editor-panel");
  vi.doUnmock("../wasm/ym2612-module");
  const offline = offlineModule.createFmEditorPanel();
  for (const calls of [1, 2]) {
    offline.update(patch());
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(calls);
  }
});
