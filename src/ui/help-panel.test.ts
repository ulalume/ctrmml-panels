// @vitest-environment happy-dom
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { loadLangCore } from "../wasm/built-module.test-util";
import { docs } from "../wasm/lang-core";
import { el } from "./dom";
import {
  createHelpPanel,
  HELP_TRACKS_KEY,
  type HelpPanelElements,
} from "./help-panel";

beforeAll(loadLangCore);

let panel: HelpPanelElements;
let resized: () => void;
const onTutorial = vi.fn();
const scrollIntoView = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      constructor(callback: () => void) {
        resized = callback;
      }
    },
  );
  panel = createHelpPanel({
    intro: [el("p", "", "Nothing"), el("p", "", "selected")],
    onTutorial,
    manualUrl: "/manual.html",
  });
});

const texts = (selector: string) =>
  [...panel.container.querySelectorAll(selector)].map((it) => it.textContent);
const item = (label: string) =>
  [...panel.container.querySelectorAll<HTMLElement>(".help-panel-item")].find(
    (it) => it.textContent === label,
  )!;
/** The texts of the detail area that are on screen. */
const detail = () =>
  [...panel.container.querySelector(".help-panel-detail")!.children]
    .filter((it) => (it as HTMLElement).style.display !== "none")
    .map((it) => it.textContent);
const NOTHING_SELECTED = ["Nothing", "selected"];

it("leads to the manual of the app", () => {
  const link = panel.container.querySelector<HTMLAnchorElement>("a")!;
  expect([link.textContent, link.pathname, link.target]).toEqual([
    "App Manual",
    "/manual.html",
    "_blank",
  ]);
});

it("has no links without a manual and tutorials", () => {
  panel = createHelpPanel({ intro: [] });
  expect(detail()).toEqual([]);
  panel.selectCommand("L");
  expect(detail()).toHaveLength(2);
  expect(texts("a")).toEqual([]);
});

it("has a section for every command", () => {
  expect(texts(".help-panel-section")).toEqual([
    "Meta Commands",
    "Editor",
    "@ Definitions",
    "Tracks",
    "Notes & Duration",
    "Volume & Pan",
    "Transpose & Pitch",
    "Instruments & Envelopes",
    "Tempo",
    "Control Flow",
    "Platform: FM / PSG",
    "Platform: PCM",
    "Platform: Macro Tracks",
    "Platform: FM Register Write",
  ]);
});

it("finds an item for every command and quotes only the platform commands", () => {
  const { commands, help_only_commands, instrument_types, platform_commands } =
    docs();
  const plain = [...commands, ...help_only_commands, ...instrument_types].map(
    ({ key }) => key,
  );
  const quoted = platform_commands
    .map(({ key }) => key)
    .filter((key) => !plain.includes(key));
  const isQuoted = (key: string) => {
    panel.selectCommand(null);
    panel.selectCommand(key);
    return texts(".active").map((label) => /^'.+'$/.test(label!));
  };
  for (const key of plain) expect([key, isQuoted(key)]).toEqual([key, [false]]);
  for (const key of quoted) expect([key, isQuoted(key)]).toEqual([key, [true]]);
});

it.each([
  ["v", "v<0..15>"],
  ["V", "V<0..127>"],
  ["[", "[ ]"],
  ["]", "[ ]"],
  ["}", "{ / }"],
  ["tl3", "'tl<1..4> <value>'"],
  ["lfo", "'lfo <0..3> <0..7>'"],
  ["rate=", "rate=<num>"],
  ["@<num>", "@<num>"],
  ["#timesig", "#timesig"],
  [HELP_TRACKS_KEY, "A..Z / *<num>"],
])("selects the item of %s", (key, label) => {
  panel.selectCommand(key);
  expect(texts(".active")).toEqual([label]);
  expect(detail()[0]).toBe(label);
  expect(scrollIntoView.mock.contexts).toEqual([item(label)]);
});

it.each([
  null,
  "",
  "#author",
  "#date",
  "#comment",
  "#game",
  "#composerj",
  "unknown",
])("clears the detail for %j", (key) => {
  expect(detail()).toEqual(NOTHING_SELECTED);
  panel.selectCommand("v");
  expect(detail()).not.toEqual(NOTHING_SELECTED);
  panel.selectCommand(key);
  expect(detail()).toEqual(NOTHING_SELECTED);
  expect(texts(".active")).toEqual([]);
});

it("shows a clicked item without scrolling", () => {
  item("Q<1..8>").click();
  item("V<-128..+127>").click();
  expect(texts(".active")).toEqual(["V<-128..+127>"]);
  const { doc } = docs().commands.find(
    ({ label }) => label === "V<-128..+127>",
  )!;
  expect(detail().slice(0, 2)).toEqual(["V<-128..+127>", doc]);
  expect(scrollIntoView).not.toHaveBeenCalled();
});

it("links the tutorials of a command", () => {
  const links = () => [...panel.container.querySelectorAll<HTMLElement>("a[title]")];
  panel.selectCommand("L");
  expect(links().map((link) => [link.textContent, link.title])).toEqual([
    [
      "Basic Tutorials/09_loops_and_loop_point.mml",
      "/Basic Tutorials/09_loops_and_loop_point.mml",
    ],
    [
      "Advanced Tutorials/11_independent_channel_loops.mml",
      "/Advanced Tutorials/11_independent_channel_loops.mml",
    ],
  ]);
  const [, link] = links();
  const click = new MouseEvent("click", { cancelable: true });
  link.dispatchEvent(click);
  expect(click.defaultPrevented).toBe(true);
  const ref = {
    category: "Advanced Tutorials",
    filename: "11_independent_channel_loops.mml",
  };
  expect(onTutorial.mock.calls).toEqual([[ref, link]]);

  panel.selectCommand("carry");
  expect(links()).toEqual([]);
});

it.each([
  [479, false],
  [480, true],
])("at %i px has the detail beside the list: %s", (width, isRow) => {
  Object.defineProperty(panel.container, "clientWidth", { value: width });
  resized();
  expect(panel.container.classList.contains("layout-row")).toBe(isRow);
});
