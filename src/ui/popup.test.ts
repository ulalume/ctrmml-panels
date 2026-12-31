// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showContextMenu } from "./context-menu";
import { showModalDialog, showPopupDialog, type Anchor } from "./popup";

const SIZE = { width: 100, height: 50 };
let anchor: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  vi.stubGlobal("innerWidth", 400);
  vi.stubGlobal("innerHeight", 300);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return this === anchor
        ? new DOMRect(30, 40, 20, 10)
        : new DOMRect(200, 100, SIZE.width, SIZE.height);
    },
  );
  anchor = document.createElement("button");
  document.body.replaceChildren(anchor);
});

afterEach(() => {
  press("Escape");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const press = (key: string) =>
  document.dispatchEvent(new KeyboardEvent("keydown", { key }));
const pointer = (type: string, target: Element, at = { clientX: 0, clientY: 0 }) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, ...at }));
const popup = () =>
  document.querySelector<HTMLElement>("dialog, body > .context-menu");
const position = () => [popup()!.style.left, popup()!.style.top];

const settled = vi.fn();
const open = (kind: string, at?: Anchor) => {
  settled.mockClear();
  if (kind === "menu") showContextMenu([{ label: "Item" }], at ?? null);
  else
    void (kind === "modal" ? showModalDialog : showPopupDialog)({
      anchor: at,
      cancelResult: "cancelled",
      closeOnBackdrop: true,
      setup: (dialog) => dialog.append(document.createElement("input")),
    }).then(settled);
  vi.runAllTimers();
};

it.each([
  ["dialog", 8],
  ["modal", 8],
  ["menu", 4],
])("places a %s at its anchor, inside the window", (kind, margin) => {
  open(kind, anchor);
  expect(position()).toEqual(["30px", "54px"]);
  popup()!.remove();
  open(kind, new DOMRect(10, 20, 5, 5));
  expect(position()).toEqual(["10px", "29px"]);
  popup()!.remove();
  open(kind, { x: 390, y: 290 });
  expect(position()).toEqual([`${300 - margin}px`, `${250 - margin}px`]);
  popup()!.remove();
  open(kind, { x: -5, y: 2 });
  expect(position()).toEqual([`${margin}px`, `${margin}px`]);
});

it("centers a dialog without an anchor", () => {
  open("modal");
  expect(popup()!.className).toBe("dialog-centered");
  expect(position()).toEqual(["", ""]);
});

it.each(["dialog", "menu"])("follows the window with a %s", (kind) => {
  open(kind, { x: 390, y: 40 });
  vi.stubGlobal("innerWidth", 1000);
  window.dispatchEvent(new Event("resize"));
  expect(position()[0]).toBe("390px");
});

it.each(["dialog", "menu"])("dismisses a %s", async (kind) => {
  for (const dismiss of [
    () => press("Escape"),
    () => pointer("pointerdown", document.body),
    () => open(kind, anchor),
  ]) {
    open(kind, anchor);
    press("a");
    pointer("pointerdown", popup()!.firstElementChild!);
    pointer("pointerdown", anchor);
    expect(popup()).not.toBeNull();
    dismiss();
    expect(popup()).toBeNull();
  }
});

it("resolves a dismissed dialog with its cancel result and drops the focus", async () => {
  open("dialog", anchor);
  document.querySelector("input")!.focus();
  press("Escape");
  await Promise.resolve();
  expect(settled).toHaveBeenCalledWith("cancelled");
  expect(document.activeElement).toBe(document.body);
});

it.each(["dialog", "menu"])("keeps the Escape that closes a %s", (kind) => {
  const seen = vi.fn();
  window.addEventListener("keydown", seen);
  const escape = () =>
    anchor.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  open(kind);
  expect(escape()).toBe(false);
  expect(popup()).toBeNull();
  expect(seen).not.toHaveBeenCalled();
  expect(escape()).toBe(true);
  expect(seen).toHaveBeenCalledOnce();
  window.removeEventListener("keydown", seen);
});

it("has one popup at a time", () => {
  open("menu", { x: 1, y: 1 });
  open("dialog", anchor);
  expect(document.querySelector(".context-menu")).toBeNull();
  open("menu", { x: 1, y: 1 });
  expect(document.querySelector("dialog")).toBeNull();
});

it("closes a modal dialog by a click that starts and ends on the backdrop", async () => {
  const outside = { clientX: 10, clientY: 10 };
  const inside = { clientX: 250, clientY: 120 };
  open("modal");
  const dialog = popup()!;
  for (const [from, to, target] of [
    [inside, outside, dialog],
    [outside, inside, dialog],
    [outside, outside, dialog.firstElementChild!],
  ] as const) {
    pointer("pointerdown", target, from);
    pointer("click", target, to);
    expect(popup()).toBe(dialog);
  }
  pointer("pointerdown", dialog, outside);
  pointer("click", dialog, outside);
  expect(popup()).toBeNull();
});

it("opens submenus on hover and toggles them with a tap", () => {
  const action = vi.fn();
  showContextMenu(
    [
      { label: "New", icon: "add", children: [{ label: "File", action }] },
      { separator: true },
      { label: "Off", disabled: true, action },
      { label: "Delete", danger: true },
    ],
    null,
  );
  const [parent, off, remove] = document.querySelectorAll<HTMLElement>(
    ".context-menu-item",
  );
  const submenu = () => document.querySelector<HTMLElement>(".context-submenu");
  expect([parent, off, remove].map((row) => row.textContent)).toEqual([
    " New",
    "Off",
    "Delete",
  ]);
  expect(off.classList).toContain("disabled");
  expect(remove.classList).toContain("danger");

  pointer("mouseenter", parent);
  // At the right of its row, which is mocked to the middle of the window.
  expect(submenu()!.style.left).toBe("300px");
  pointer("click", parent);
  expect(submenu()).toBeNull();
  pointer("click", parent);
  pointer("mouseenter", off);
  expect(submenu()).toBeNull();

  pointer("click", off);
  expect(action).not.toHaveBeenCalled();
  pointer("mouseenter", parent);
  pointer("click", submenu()!.firstElementChild!);
  expect(action).toHaveBeenCalledOnce();
  expect(popup()).toBeNull();
});
