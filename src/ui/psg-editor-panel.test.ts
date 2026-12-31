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
import { loadLangCore } from "../wasm/built-module.test-util";
import {
  createPsgEditorPanel,
  type PsgEditorPanelElements,
} from "./psg-editor-panel";

const WIDTH = 316;
const SWING = "15>12:6 | 12>8:6 8>12:6";

let panel: PsgEditorPanelElements;
/** The texts given to `onChange`, and "commit" for each `onCommit`. */
let calls: string[];

beforeAll(loadLangCore);

beforeEach(() => {
  vi.useFakeTimers();
  const box = new DOMRect(0, 0, WIDTH, 200);
  vi.spyOn(SVGElement.prototype, "getBoundingClientRect").mockReturnValue(box);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private run: (entries: object[]) => void) {}
      observe() {
        this.run([{ contentRect: box }]);
      }
    },
  );
  panel = createPsgEditorPanel();
  document.body.replaceChildren(panel.actions, panel.container);
  calls = [];
  panel.onChange = (definition) => calls.push(definition);
  panel.onCommit = () => calls.push("commit");
});

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const find = <T extends Element>(selector: string) =>
  document.body.querySelector<T>(selector)!;
const findAll = <T extends Element>(selector: string) => [
  ...document.body.querySelectorAll<T>(selector),
];
const graph = () => find<SVGSVGElement>(".psg-graph");
const points = () => findAll(".psg-graph-point");
const field = () => find<HTMLInputElement>(".psg-editor-field input");
const load = () => find<HTMLButtonElement>(".instrument-btn");
/** The menu of the presets, without its lines. */
const presets = () =>
  findAll<HTMLElement>(".context-menu > :not(.context-menu-separator)");
const radio = (ending: string) =>
  find<HTMLInputElement>(`input[value=${ending}]`);
const ending = () => find<HTMLInputElement>("input:checked")?.value;
const problem = () => ({
  text: find(".psg-editor-problem").textContent,
  isMarked: find(".psg-editor-field").classList.contains("invalid"),
  canRevert: find<HTMLElement>(".psg-editor-revert").style.display !== "none",
});
const NO_PROBLEM = { text: "", isMarked: false, canRevert: false };

const show = (line: string, number = 3) =>
  panel.update(`@${number} psg ${line}`.trimEnd(), number);

type Place = [x: number, y: number];

/** Where a volume is at a frame, by the labels of the axes. */
function at(frame: number, volume: number): Place {
  const place = (anchor: string, text: string, axis: string) => {
    const labels = findAll(`.psg-graph text[text-anchor=${anchor}]`);
    const label = labels.find((it) => it.textContent === text)!;
    return Number(label.getAttribute(axis));
  };
  const x0 = place("middle", "0 fr", "x");
  const x10 = place("middle", "10", "x");
  const [y0, y15] = ["0", "15"].map((text) => place("end", text, "y"));
  // The baseline is 3 pixels below the line.
  return [x0 + (frame * (x10 - x0)) / 10, y0 - 3 + (volume * (y15 - y0)) / 15];
}
function placeOf(point: number): Place {
  const circle = points()[point];
  return ["cx", "cy"].map((name) => Number(circle.getAttribute(name))) as Place;
}

function point(type: string, [clientX, clientY]: Place): void {
  const init = { pointerId: 1, bubbles: true, clientX, clientY };
  graph().dispatchEvent(new PointerEvent(type, init));
}
function tap(place: Place): void {
  point("pointerdown", place);
  point("pointerup", place);
}
/** Drags in three moves. */
function drag(from: Place, to: Place): void {
  point("pointerdown", from);
  for (const part of [0.3, 0.6, 1]) {
    const [x, y] = from.map((start, i) => start + (to[i] - start) * part);
    point("pointermove", [x, y]);
  }
  point("pointerup", to);
}

function press(target: Element, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}
function type(text: string): void {
  field().value = text;
  field().dispatchEvent(new Event("input", { bubbles: true }));
}
const leaveField = () => field().dispatchEvent(new Event("change"));
function choosePreset(name: string): void {
  load().click();
  presets().find((it) => it.textContent === name)!.click();
}

describe("the graph", () => {
  it.each([
    ["a point", "15>12:4 12>0:14", [4, 12], [6, 9], "15>9:6 9>0:14"],
    ["the first point", "15>0:8", [0, 15], [6, 15], "0>15:6 15>0:8"],
    [
      "the start after a step",
      "15>5:3 15>0:20",
      [3, 15],
      [9, 12],
      "15>5:3 12>0:20",
    ],
    ["a new point out of the line", "15>0:16", [8, 8], [7, 4], "15>4:7 4>0:8"],
    ["the only frame there", "15 9 0", [1.5, 9], [1.5, 6], "15 6 0"],
    ["the loop bar", SWING, [6, 1], [11, 2], "15>12:6 12>8:6 | 8>12:6"],
    ["the loop bar", SWING, [6, 1], [1, 2], "| 15>12:6 12>8:6 8>12:6"],
  ])("drags %s of %j", (_, line, from, to, expected) => {
    show(`${line} ; note`);
    drag(at(...(from as Place)), at(...(to as Place)));
    expect(calls.at(-2)).toBe(`@3 psg ${expected} ; note`);
    expect(calls.indexOf("commit")).toBe(calls.length - 1);
    expect(field().value).toBe(expected);
  });

  it("leaves a definition that nothing was dragged of", () => {
    show("15>0:16");
    drag(at(8, 15), at(8, 8));
    drag(at(16, 0), at(16.1, 0.2));
    point("pointermove", at(8, 8));
    expect(find(".psg-graph-preview")).not.toBeNull();
    expect(calls).toEqual([]);
  });

  it("removes and adds a point by a double tap", () => {
    show("15>12:4 12>0:14");
    tap(placeOf(1));
    expect(calls).toEqual([]);
    tap(placeOf(1));
    expect(calls).toEqual(["@3 psg 15>0:18", "commit"]);
    tap(at(6, 10));
    tap(at(6, 10));
    expect(calls.slice(2)).toEqual(["@3 psg 15>11:6 11>0", "commit"]);
  });

  it("edits the selected point by keys", () => {
    show("15>12:4 12>0:14");
    press(graph(), "Delete");
    tap(placeOf(1));
    for (const key of ["ArrowUp", "ArrowRight", "a", "Delete", "ArrowUp"]) {
      press(graph(), key);
    }
    const lines = ["15>13:4 13>0", "15>13:5 13>0", "15>0:19"];
    expect(calls).toEqual(
      lines.flatMap((line) => [`@3 psg ${line}`, "commit"]),
    );
  });

  it("keeps the first point selected when it goes to the right", () => {
    show("15>0:8");
    drag(at(0, 15), at(6, 15));
    press(graph(), "ArrowRight");
    expect(field().value).toBe("0>15:7 15>0:8");
  });
});

it("changes the ending, and back to the shape before", () => {
  show(SWING);
  expect(ending()).toBe("lfo");
  radio("hold").click();
  radio("stop").click();
  radio("lfo").click();
  expect(calls).toEqual(
    ["15>12:6 / 12>0:12", "15>12:6 12>0:12", SWING].flatMap((line) => [
      `@3 psg ${line}`,
      "commit",
    ]),
  );

  radio("stop").click();
  type("15>10:6");
  radio("lfo").click();
  expect(field().value).toBe("15>10 | 10>6:6 6>10:6");
});

it("replaces the definition by any of the presets", () => {
  show("15 ; note");
  load().click();
  const names = presets().map(({ className, textContent }) => ({
    isGroup: className.includes("label"),
    name: textContent!,
  }));
  load().click();
  expect(names).toHaveLength(18);
  let group = "";
  const lines = new Set<string>();
  for (const { isGroup, name } of names) {
    if (isGroup) group = name.toLowerCase();
    else {
      choosePreset(name);
      expect(ending()).toBe(group);
      lines.add(field().value);
    }
  }
  expect(lines.size).toBe(14);
  expect(calls.slice(0, 2)).toEqual([
    "@3 psg 15 11 8 6 4 3 2 1 0 ; note",
    "commit",
  ]);
  expect(presets()).toEqual([]);
  expect(document.activeElement).toBe(graph());
});

describe("the field", () => {
  it("edits by each line that can be read, as it is typed", () => {
    show("15 ; note");
    type("@7 psg 15,  5");
    type("15,  5>0");
    expect(calls).toEqual(["@3 psg 15 5 ; note", "@3 psg 15 5>0 ; note"]);
    expect(field().value).toBe("15,  5>0");
    expect(points()).toHaveLength(4);
    field().focus();
    press(field(), "Enter");
    expect(document.activeElement).toBe(graph());
    leaveField();
    leaveField();
    expect(calls.slice(2)).toEqual(["commit"]);
  });

  it.each([
    ["Revert", () => find<HTMLElement>(".psg-editor-revert").click()],
    ["Escape", () => press(field(), "Escape")],
  ])("tells what cannot be read until %s", (_, goBack) => {
    show("15>0:16");
    type("15>0:1x");
    vi.advanceTimersByTime(400);
    type("15>0:x");
    vi.advanceTimersByTime(499);
    expect(problem()).toEqual(NO_PROBLEM);
    vi.advanceTimersByTime(1);
    const text = "Cannot read 15>0:x";
    expect(problem()).toEqual({ text, isMarked: true, canRevert: true });
    leaveField();
    expect(calls).toEqual([]);
    expect(points()).toHaveLength(2);

    goBack();
    vi.advanceTimersByTime(500);
    expect(problem()).toEqual(NO_PROBLEM);
    expect(field().value).toBe("15>0:16");
  });

  it("is written over by an edit elsewhere", () => {
    show("15>12:4 12>0:14");
    type("x");
    vi.advanceTimersByTime(500);
    drag(at(4, 12), at(6, 12));
    expect(field().value).toBe("15>12:6 12>0:14");
    expect(problem()).toEqual(NO_PROBLEM);
  });
});

describe("a definition that the graph cannot show", () => {
  it("keeps the shape before of the same instrument", () => {
    show("15>0:20");
    show("15>0:20 x");
    expect(field().value).toBe("15>0:20 x");
    expect(problem()).toEqual(NO_PROBLEM);
    vi.advanceTimersByTime(500);
    expect(problem()).toEqual({
      text: "Cannot read x",
      isMarked: true,
      canRevert: false,
    });
    expect(points()).toHaveLength(2);
    radio("repeat").click();
    expect(calls).toEqual(["@3 psg | 15>0:20", "commit"]);
    expect(problem()).toEqual(NO_PROBLEM);
  });

  it.each([
    ["of another one", () => {}, 4],
    ["from before it was cleared", () => panel.clear(), 3],
  ])("shows no shape %s", (_, leave, number) => {
    show("15>0:16");
    leave();
    show("", number);
    expect(points()).toHaveLength(0);
    expect(ending()).toBeUndefined();
    expect(radio("stop").disabled).toBe(true);
    choosePreset("Organ");
    expect(calls).toEqual([`@${number} psg 15 / 0`, "commit"]);
    expect(ending()).toBe("hold");
  });
});

it("leaves the song when an edit is too long for the driver", () => {
  const line = "15 0 ".repeat(125).trim();
  show(line);
  radio("lfo").click();
  expect(calls).toEqual([]);
  expect(ending()).toBe("stop");
});

it("edits nothing while it is read only", () => {
  panel.setReadOnly(true);
  show("15>0:16");
  expect(find(".psg-graph-line").getAttribute("d")).not.toBe("");
  expect(points()).toHaveLength(0);
  drag(at(8, 8), at(8, 4));
  press(graph(), "Delete");
  expect(calls).toEqual([]);
  const controls = findAll<HTMLInputElement>("input, select");
  expect(controls.map(({ disabled }) => disabled)).not.toContain(false);
  panel.setReadOnly(false);
  expect(controls.map(({ disabled }) => disabled)).not.toContain(true);
  expect(points()).toHaveLength(2);
});
