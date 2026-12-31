// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { createPreviewKeyboard, type PreviewKeyboard } from "./preview-keyboard";

let kb: PreviewKeyboard;
let events: string[];
/** The octave and the layout the keyboard starts with. */
let initial: string[];

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const get = <T extends HTMLElement>(selector: string) =>
  kb.container.querySelector<T>(selector)!;
const choose = (selector: string, value: string) => {
  get<HTMLSelectElement>(selector).value = value;
  get(selector).dispatchEvent(new Event("change"));
};

// One keyboard for all tests: it listens on the document for good.
beforeEach(() => {
  if (!kb) {
    const getLayoutMap = async () => new Map([["KeyA", "q"], ["KeyW", "z"]]);
    Object.defineProperty(navigator, "keyboard", { value: { getLayoutMap } });
    localStorage.setItem("ctrmml:previewOctave", "3");
    localStorage.setItem("ctrmml:previewKeyLayout", "piano");
    kb = createPreviewKeyboard();
    initial = [
      get<HTMLInputElement>(".pk-octave-input").value,
      get<HTMLSelectElement>(".pk-layout-select").value,
      get(".pk-label").textContent,
    ];
    document.body.append(kb.container);
    kb.onNoteOn = (midi) => events.push(`on ${midi}`);
    kb.onNoteOff = (midi) => events.push(`off ${midi}`);
    kb.onOpMaskChange = (mask) => events.push(`mask ${mask}`);
    kb.onPsgModeChange = (mode) => events.push(`mode ${mode}`);
  }
  window.dispatchEvent(new Event("blur"));
  choose(".pk-layout-select", "mml");
  kb.setOctave(5);
  kb.setOpMaskVisible(false);
  events = [];
});

const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key, cancelable: true, ...init });
  document.dispatchEvent(event);
  return event;
};
const release = (key: string, code = "") =>
  document.dispatchEvent(new KeyboardEvent("keyup", { key, code }));

it("starts with the stored octave and layout, and stores another layout", () => {
  expect(initial).toEqual(["3", "piano", "A"]);
  for (const layout of ["mml", "piano"]) {
    choose(".pk-layout-select", layout);
    const stored = localStorage.getItem("ctrmml:previewKeyLayout");
    expect(stored ?? "mml").toBe(layout);
  }
});

describe("typing keys", () => {
  it("ends the note that was started, whatever the octave is by then", () => {
    press("c");
    press(".");
    release("c");
    press("c");
    release("c");
    expect(events).toEqual(["on 60", "off 60", "on 72", "off 72"]);
  });

  it("leaves shortcuts alone", () => {
    for (const modifier of ["metaKey", "ctrlKey", "altKey"]) {
      expect(press("c", { [modifier]: true }).defaultPrevented).toBe(false);
    }
    expect(events).toEqual([]);
  });

  it("ends the held notes when the window loses the focus", () => {
    press("c");
    press("e");
    window.dispatchEvent(new Event("blur"));
    release("c");
    expect(events).toEqual(["on 60", "on 64", "off 60", "off 64"]);
  });

  it("goes by the place of the keys in the piano layout", () => {
    choose(".pk-layout-select", "piano");
    press("q", { code: "KeyA" });
    press(";", { code: "Comma" });
    press("z", { code: "KeyW" });
    press("c", { code: "KeyC" });
    release("q", "KeyA");
    expect(events).toEqual(["on 60", "on 49", "off 60"]);
  });

  it("does nothing while text is typed", async () => {
    const field = document.createElement("input");
    document.body.append(field);
    press("c");
    field.focus();
    await settle();
    expect(press("d").defaultPrevented).toBe(false);
    field.remove();
    expect(events).toEqual(["on 60", "off 60"]);
  });

  it("plays, and chooses no option, while a select has the focus", async () => {
    const select = document.createElement("select");
    document.body.append(select);
    select.focus();
    await settle();
    expect(kb.container.className).toContain("focused");
    expect(press("c").defaultPrevented).toBe(true);
    select.remove();
    expect(events).toEqual(["on 60"]);
  });
});

describe("labels", () => {
  it.each([
    ["mml", "CDEFGAB"],
    ["piano", "QSDFGHJKL;'\\ZETYUOP]"],
  ])("shows what the keys of %s are", async (layout, labels) => {
    choose(".pk-layout-select", layout);
    await settle();
    expect(kb.container.querySelector(".pk-keys-wrap")!.textContent).toBe(labels);
  });
});

describe("pointers", () => {
  /** A pointer event over the nth white key, or beside the keys. */
  const point = (type: string, key: number | null, pointerId = 1) => {
    const keys = kb.container.querySelectorAll(".pk-white");
    document.elementFromPoint = () => (key === null ? null : keys[key]);
    get(".pk-keys-wrap").dispatchEvent(new PointerEvent(type, { pointerId }));
  };

  it("plays the keys it is dragged across", () => {
    point("pointerdown", 0);
    point("pointermove", 0);
    point("pointermove", 1);
    point("pointerup", 1);
    point("pointerdown", 2);
    point("pointermove", null);
    point("pointermove", 3);
    expect(events).toEqual(["on 60", "off 60", "on 62", "off 62", "on 64", "off 64"]);
    expect(kb.container.querySelector(".pk-key.active")).toBeNull();
  });

  it("ends the note of a held key when the key starts another one", () => {
    press("c");
    press(".");
    point("pointerdown", 0);
    release("c");
    point("pointerup", 0);
    expect(events).toEqual(["on 60", "off 60", "on 72", "off 72"]);
  });

  it.each(["pointerup", "pointercancel"])(
    "keeps a note until its last holder lets go: %s",
    (end) => {
      press("c");
      point("pointerdown", 0, 1);
      point("pointerdown", 0, 2);
      point(end, 0, 1);
      release("c");
      expect(events).toEqual(["on 60", "on 60", "on 60"]);
      point(end, 0, 2);
      expect(events.slice(3)).toEqual(["off 60"]);
    },
  );
});

describe("octave box", () => {
  const input = () => get<HTMLInputElement>(".pk-octave-input");

  it.each([
    ["3", "3"],
    ["", "6"],
    ["0", "1"],
    ["12", "8"],
  ])("turns %j into %s", (typed, shown) => {
    input().value = typed;
    input().dispatchEvent(new Event("change"));
    expect(input().value).toBe(shown);
  });

  it.each([
    ["Enter", true],
    ["Escape", true],
    ["1", false],
    ["a", false],
    ["ArrowUp", false],
    ["ArrowDown", false],
    ["Tab", false],
  ])("gives the focus back to the keys after %s: %s", async (key, done) => {
    input().focus();
    input().value = "3";
    input().dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
    await settle();
    expect(document.activeElement).toBe(done ? get(".pk-keys-wrap") : input());
    expect(localStorage.getItem("ctrmml:previewOctave") === "3").toBe(done);
    kb.setOctave(5);
    localStorage.clear();
  });
});

describe("operator mask", () => {
  it("drops the buttons' mask when they are hidden", () => {
    kb.setOpMaskVisible(true);
    get(".pk-op-toggle").click();
    kb.setOpMaskVisible(true);
    expect(kb.getOpMask()).toBe(0b1110);
    kb.setOpMaskVisible(false);
    expect(kb.getOpMask()).toBe(0b1111);
    expect(events).toEqual(["mask 14", "mask 15"]);
  });
});

it("reports the PSG mode and gives the focus back to the keys", () => {
  get(".pk-psg-mode-select").focus();
  choose(".pk-psg-mode-select", "noise1");
  expect(events).toEqual(["mode noise1"]);
  expect(kb.getPsgMode()).toBe("noise1");
  expect(document.activeElement).toBe(get(".pk-keys-wrap"));
});
