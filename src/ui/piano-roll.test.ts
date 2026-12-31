// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setTheme } from "../theme/theme";
import type { SongTrackData } from "../mml/track-data";
import { PianoRoll } from "./piano-roll";

vi.mock("../wasm/lang-core", () => ({
  DEFAULT_TIME_SIGNATURE: { numerator: 4, denominator: 4 },
  docs: () => ({ channel_descriptions: ["FM1", ""] }),
}));

const STYLESHEET = readFileSync("src/styles/piano-roll.css", "utf8");

const VIEW = new DOMRect(10, 20, 430, 600);
/** Width of the octave labels, where tick 0 starts. */
const LABELS = 32;

/** `events` are `[tick, note, on_time]`; a track without a loop starts it at -1. */
const track = (
  id: number,
  length: number,
  loop_start: number,
  events: [number, number, number][],
) => ({
  id,
  length,
  loop_start,
  loop_length: loop_start < 0 ? 0 : length - loop_start,
  events: events.map(([tick, note, on_time]) => ({
    line: id,
    col: tick,
    tick,
    note,
    on_time,
    instrument: 1,
    transpose: 1,
  })),
});

const song = (...tracks: ReturnType<typeof track>[]) =>
  ({ ppqn: 24, tracks }) as unknown as SongTrackData;

const REST: [number, number, number] = [48, 0, 0];
const A = track(0, 1000, -1, [[0, 39, 20], [24, 41, 20], REST, [900, 44, 90]]);
const LOOPED = track(1, 72, 24, [
  [0, 49, 24],
  [24, 51, 12],
  [48, 53, 12],
]);
const SUBROUTINE = track(30, 24, -1, [[0, 59, 24]]);

let frames: FrameRequestCallback[];
let lines: { x: number; width: number }[];
let roll: PianoRoll;
let viewport: HTMLElement;

const nextFrame = () => frames.splice(0).forEach((frame) => frame(0));

const shown = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].filter(
    (element) => element.style.display !== "none",
  );

const texts = (selector: string) =>
  shown(selector).map((element) => element.textContent);

const pointerDown = (note: HTMLElement, pointerType: string, button = 0) =>
  note.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, pointerType, button }),
  );

/** The notes in the roll as `track:tick:note`; a click tells all but the tick. */
function notes(selector = ".piano-roll-note"): string[] {
  const clicked: string[] = [];
  for (const note of shown(selector)) {
    const tick = note.style.getPropertyValue("--tick");
    roll.onNoteClick = ({ trackId, midiNote }) =>
      clicked.push(`${trackId}:${tick}:${midiNote}`);
    pointerDown(note, "mouse");
  }
  return clicked.sort();
}

/** Where the stylesheet puts an element in the scrolled content. */
function position(selector: string, side: "left" | "top"): number {
  const value = getComputedStyle(shown(selector)[0])[side];
  return Function(`return ${value.replace(/calc|px/g, "")}`)();
}

function scrollTo(left: number, top = 0): void {
  viewport.scrollLeft = left;
  viewport.scrollTop = top;
  viewport.dispatchEvent(new Event("scroll"));
  nextFrame();
}

function wheel(init: WheelEventInit): void {
  // happy-dom's wheel events leave out what they share with mouse events.
  viewport.dispatchEvent(Object.assign(new WheelEvent("wheel"), init));
  nextFrame();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  frames = [];
  lines = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) =>
    frames.push(frame),
  );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(resized: () => void) {
        resized();
      }
      observe() {}
    },
  );
  const layout = HTMLElement.prototype;
  vi.spyOn(layout, "clientWidth", "get").mockReturnValue(VIEW.width);
  vi.spyOn(layout, "clientHeight", "get").mockReturnValue(VIEW.height);
  vi.spyOn(layout, "getBoundingClientRect").mockReturnValue(VIEW);

  let from = 0;
  const context = {
    lineWidth: 0,
    moveTo: (x: number) => (from = x),
    lineTo(x: number) {
      if (x === from) lines.push({ x, width: this.lineWidth });
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    new Proxy(context, {
      get: (target, key) => Reflect.get(target, key) ?? (() => {}),
    }) as never,
  );

  document.head.innerHTML = `<style>${STYLESHEET}</style>`;
  document.body.replaceChildren();
  roll = new PianoRoll(document.body);
  document.body.append(roll.legendEl);
  viewport = document.querySelector<HTMLElement>(".piano-roll-viewport")!;
  roll.setData(song(A, LOOPED, SUBROUTINE));
  scrollTo(0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  [300, false],
  [299, true],
])("has room of %d for the channels; without their names: %j", (width, isCompact) => {
  const { legendEl } = roll;
  Object.defineProperties(legendEl, {
    scrollWidth: {
      get: () => (legendEl.classList.contains("compact") ? 100 : 300),
    },
    clientWidth: { get: () => width },
  });
  for (let i = 0; i < 2; i++) {
    roll.setData(song(...(i ? [A] : [A, LOOPED])));
    expect(legendEl.classList.contains("compact")).toBe(isCompact);
  }
  const [name] = legendEl.querySelectorAll<HTMLElement>(".ch-desc");
  expect(getComputedStyle(name).display === "none").toBe(isCompact);
  expect(name.closest("button")!.title).toBe(name.textContent);
});

it("has the notes in view only, with loops repeated", () => {
  const first = ["0:0:40", "0:24:42", "1:0:50", "1:24:52", "1:48:54"];
  const repeated = [
    "1:72:52",
    "1:96:54",
    "1:120:52",
    "1:144:54",
    "1:168:52",
    "1:192:54",
  ];
  expect(notes()).toEqual([...first, ...repeated].sort());
  const dimmed = shown(".piano-roll-note").filter(
    (note) => getComputedStyle(note).opacity === "0.5",
  );
  expect(dimmed).toHaveLength(repeated.length);

  scrollTo(1800);
  expect(notes()).toContain("0:900:45");
  expect(notes()).not.toContain("0:24:42");
  expect(notes()).toContain("1:912:54");

  // The last of 32 passes.
  scrollTo(3000);
  expect(notes()).toEqual(["1:1488:54", "1:1512:52", "1:1536:54"]);
  scrollTo(0, 600);
  expect(notes()).toEqual([]);
});

it("tells o1 c from a rest", () => {
  roll.setData(song(track(0, 96, -1, [[0, 0, 24], REST])));
  scrollTo(0);
  expect(notes()).toEqual(["0:0:1"]);
});

it("shows the message only while there are no tracks", () => {
  expect(shown(".piano-roll-empty")).toEqual([]);
  roll.setData(song());
  expect(texts(".piano-roll-empty")).toEqual(["Compile to show piano roll"]);
  expect(texts(".piano-roll-viewport .piano-roll-empty")).toEqual([]);
  expect(notes()).toEqual([]);
  expect(shown(".piano-roll-ch-btn, .piano-roll-loop-marker")).toEqual([]);
});

it.each([
  ["4/4", { numerator: 4, denominator: 4 }, 48, 192],
  ["3/8", { numerator: 3, denominator: 8 }, 24, 72],
  ["no measures", null, 48, Infinity],
])("draws beat and measure lines: %s", (_name, signature, beat, measure) => {
  roll.setData(song(LOOPED), signature);
  lines = [];
  scrollTo(100);
  const expected = [];
  for (let at = Math.ceil(100 / beat) * beat; ; at += beat) {
    const x = LABELS + at - 100;
    if (x > VIEW.width) break;
    expected.push({ x, width: at % measure === 0 ? 1 : 0.5 });
  }
  expect(lines).toEqual(expected);

  roll.setEditorTick(96);
  const cursor = position(".piano-roll-edit-cursor", "left") - 100;
  expect(lines.map(({ x }) => x)).toContain(cursor);

  // They end with the roll, after 32 passes of the loop.
  lines = [];
  scrollTo(3000);
  expect(lines[lines.length - 1].x).toBe(LABELS + 2 * 1560 - 3000);
});

it.each([
  ["measures only", { numerator: 96, denominator: 200 }, 92.16],
  ["nothing", { numerator: 4, denominator: 1e9 }, 0],
])("leaves out lines that are too close: %s", (_name, signature, gap) => {
  roll.setData(song(LOOPED), signature);
  lines = [];
  scrollTo(0);
  const count = gap && Math.floor((VIEW.width - LABELS) / gap) + 1;
  expect(lines.filter(({ width }) => width === 1)).toHaveLength(count);
  expect(lines).toHaveLength(count);
});

it("lights the notes and channels sounding at a tick, flashing at the onset", () => {
  const lit = (tick: number) => {
    nextFrame();
    roll.setPlaybackTick(tick);
    return [
      notes(".piano-roll-note.playing"),
      texts(".piano-roll-ch-btn.playing"),
      texts(".piano-roll-ch-btn.attack"),
    ];
  };
  const both = ["AFM1", "B"];
  expect(lit(10)).toEqual([["0:0:40", "1:0:50"], both, both]);
  expect(lit(11)[2]).toEqual(both);
  expect(lit(12)).toEqual([["0:0:40", "1:0:50"], both, []]);
  expect(lit(30)).toEqual([["0:24:42", "1:24:52"], both, both]);
  lit(31);
  expect(lit(40)).toEqual([["0:24:42"], ["AFM1"], []]);
  expect(lit(44)).toEqual([[], [], []]);
  expect(lit(80)).toEqual([["1:72:52"], ["B"], ["B"]]);
  roll.setData(song(A, LOOPED));
  expect(lit(81)).toEqual([["1:72:52"], ["B"], ["B"]]);

  // A note that comes into view while it sounds.
  lit(910);
  scrollTo(viewport.scrollLeft);
  expect(lit(911)[0]).toEqual(["0:900:45"]);
  expect(shown(".piano-roll-cursor")).toHaveLength(1);

  roll.clearPlayback();
  expect(shown(".playing, .attack, .piano-roll-cursor")).toEqual([]);
});

it("reports a note as the mouse goes down on it, and flashes it", () => {
  roll.onNoteClick = vi.fn();
  const note = shown(".piano-roll-note")[1];
  pointerDown(note, "mouse", 2);
  expect(roll.onNoteClick).not.toHaveBeenCalled();
  pointerDown(note, "mouse");
  expect(roll.onNoteClick).toHaveBeenCalledWith({
    trackId: 0,
    line: 0,
    col: 24,
    midiNote: 42,
    instrument: 1,
  });
  expect(note.classList).toContain("attack");
  vi.advanceTimersByTime(280);
  expect(note.classList).not.toContain("attack");
  note.click();
  expect(roll.onNoteClick).toHaveBeenCalledOnce();
});

it("reports a tapped note, not one that a touch scrolls", () => {
  roll.onNoteClick = vi.fn();
  const note = shown(".piano-roll-note")[1];
  pointerDown(note, "touch");
  expect(roll.onNoteClick).not.toHaveBeenCalled();
  note.click();
  expect(roll.onNoteClick).toHaveBeenCalledOnce();
});

it("hides a track with its button, and keeps it hidden in new data", () => {
  roll.onMuteChange = vi.fn();
  expect(texts(".piano-roll-loop-marker")).toEqual(["B loop", "B loop end"]);
  shown(".piano-roll-ch-btn")[1].click();
  expect(roll.onMuteChange).toHaveBeenCalledOnce();
  expect(notes()).toEqual(["0:0:40", "0:24:42"]);
  expect(texts(".piano-roll-loop-marker")).toEqual([]);

  const next = song(A, LOOPED, track(2, 24, -1, [[0, 59, 24]]), SUBROUTINE);
  expect([...roll.visibleTracksFor(next)]).toEqual([0, 2]);
  roll.setData(next);
  expect([...roll.getVisibleTracks()]).toEqual([0, 2]);
  expect(texts(".piano-roll-ch-btn.active")).toEqual(["AFM1", "C"]);
  expect(notes()).toEqual(["0:0:40", "0:24:42", "2:0:60"]);
});

it("keeps the tick and the row under the pointer when zooming", () => {
  scrollTo(100, 200);
  roll.setEditorTick(120);
  const cursor = () =>
    position(".piano-roll-edit-cursor", "left") - viewport.scrollLeft;
  const row = () =>
    position(".piano-roll-loop-marker", "top") - viewport.scrollTop;
  const [x, y] = [cursor(), row()];
  const pointer = {
    ctrlKey: true,
    clientX: VIEW.left + x,
    clientY: VIEW.top + y,
  };
  const counts = [];
  for (const deltaY of [-1, -1, 1, 1, 1, 1]) {
    wheel({ ...pointer, deltaY });
    expect(cursor()).toBeCloseTo(x);
    wheel({ ...pointer, deltaY, shiftKey: true });
    expect(row()).toBeCloseTo(y);
    counts.push(notes().length);
  }
  expect(counts[1]).toBeLessThan(counts[0]);
  expect(counts[5]).toBeGreaterThan(counts[0]);
});

it("zooms in pitch both ways when Shift turns the wheel sideways", () => {
  const top = () => position(".piano-roll-loop-marker", "top");
  const start = top();
  wheel({ ctrlKey: true, shiftKey: true, deltaX: -1, deltaY: 0 });
  expect(top()).toBeGreaterThan(start);
  wheel({ ctrlKey: true, shiftKey: true, deltaX: 1, deltaY: 0 });
  expect(top()).toBeCloseTo(start);
});

it("puts the cursor between ticks", () => {
  const tick = () =>
    shown(".piano-roll-cursor")[0].style.getPropertyValue("--tick");
  roll.setPlaybackTick(10, 10.25);
  expect(tick()).toBe("10.25");
  roll.setPlaybackTick(10, 10.75);
  expect(tick()).toBe("10.75");
});

it("follows playback until the user scrolls sideways", () => {
  const button = () => shown(".piano-roll-follow-btn");
  wheel({ deltaX: 5, deltaY: 1 });
  expect(button()).toEqual([]);
  roll.setPlaybackTick(100);
  expect(viewport.scrollLeft).toBe(0);
  roll.setPlaybackTick(161);
  expect(viewport.scrollLeft).toBeCloseTo(322 - 0.2 * 398);

  wheel({ deltaX: 1, deltaY: 5 });
  expect(button()).toEqual([]);
  wheel({ deltaX: 5, deltaY: 1 });
  expect(button()).toHaveLength(1);
  roll.setPlaybackTick(900);
  expect(viewport.scrollLeft).toBeCloseTo(322 - 0.2 * 398);

  button()[0].click();
  expect(button()).toEqual([]);
  expect(viewport.scrollLeft).toBeCloseTo(1800 - 0.2 * 398);

  // Past the end of the roll, which grows by further passes of the loop.
  roll.setPlaybackTick(5000);
  scrollTo(viewport.scrollLeft);
  expect(notes()).toContain("1:4992:54");
});

it("takes over the colors of a new theme", () => {
  roll.setData(song(A));
  const { style } = document.documentElement;
  const colors = () => [
    shown(".piano-roll-ch-btn")[0].style.getPropertyValue("--ch-color"),
    shown(".piano-roll-note")[0].style.background,
  ];
  for (const color of ["red", "blue"]) {
    style.setProperty("--track-fm1", color);
    setTheme("dark");
    expect(colors()).toEqual([color, color]);
  }
});
