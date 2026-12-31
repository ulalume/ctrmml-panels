import "../styles/popup.css";
import { el } from "./dom";
import { isComposing } from "./typing-context";

/**
 * Where a popup opens: under an element or a rectangle, above it where there is
 * no room, or at a point. Without one a dialog is centered.
 */
export type Anchor = HTMLElement | DOMRect | { x: number; y: number } | null;

/** Moves an element to its anchor, at least `margin` inside the window. */
function place(element: HTMLElement, anchor: Anchor, margin: number): void {
  element.classList.toggle("dialog-centered", !anchor);
  if (!anchor) return;
  const at =
    anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
  const { width, height } = element.getBoundingClientRect();
  const inside = (value: number, end: number) =>
    `${Math.round(Math.max(margin, Math.min(value, end - margin)))}px`;
  const end = window.innerHeight - height;
  let top = at instanceof DOMRect ? at.bottom + 4 : at.y;
  if (at instanceof DOMRect && top > end - margin) {
    const above = at.top - 4 - height;
    if (above >= margin) top = above;
  }
  element.style.left = inside(at.x, window.innerWidth - width);
  element.style.top = inside(top, end);
}

/** The popup on screen. */
let current: { anchor: Anchor; close: () => void } | null = null;

/** Closes the popup on screen. Returns whether it was opened from `anchor`. */
export function closePopup(anchor: Anchor): boolean {
  const popup = current;
  popup?.close();
  return anchor instanceof HTMLElement && popup?.anchor === anchor;
}

/**
 * Keeps an element at its anchor, and calls `close` on Escape or a press
 * outside of both. Returns what ends this.
 */
export function float(
  element: HTMLElement,
  anchor: Anchor,
  margin: number,
  close: () => void,
): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  const popup = { anchor, close };
  current = popup;

  place(element, anchor, margin);
  window.addEventListener("resize", () => place(element, anchor, margin), {
    signal,
  });
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || isComposing(event)) return;
      // Neither the dialog below nor playback takes the same key.
      event.preventDefault();
      event.stopPropagation();
      close();
    },
    { signal, capture: true },
  );
  const onPress = ({ target }: Event) => {
    const inside = [element, anchor].some(
      (own) => own instanceof HTMLElement && own.contains(target as Node),
    );
    if (!inside) close();
  };
  // Later, so that the press that opens the popup does not close it.
  setTimeout(() =>
    document.addEventListener("pointerdown", onPress, { signal }),
  );

  return () => {
    listeners.abort();
    if (current === popup) current = null;
  };
}

export interface DialogOptions<T> {
  className?: string;
  anchor?: Anchor;
  /** The result when the dialog is dismissed. */
  cancelResult: T;
  closeOnBackdrop?: boolean;
  /** Escape does not close the dialog. */
  preventCancel?: boolean;
  setup: (dialog: HTMLDialogElement, close: (result: T) => void) => void;
}

/** Calls `close` for a click that starts and ends on the backdrop. */
function onBackdropClick(dialog: HTMLDialogElement, close: () => void): void {
  const isOutside = ({ target, clientX, clientY }: MouseEvent) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return (
      target === dialog &&
      (clientX < left || clientX > right || clientY < top || clientY > bottom)
    );
  };
  let pressed = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressed = isOutside(event);
  });
  dialog.addEventListener("click", (event) => {
    if (pressed && isOutside(event)) close();
  });
}

function openDialog<T>(options: DialogOptions<T>, modal: boolean): Promise<T> {
  const { className = "", anchor = null, cancelResult } = options;
  return new Promise((resolve) => {
    const dialog = el("dialog", className);
    let unfloat = () => {};
    let closed = false;
    const close = (result: T) => {
      if (closed) return;
      closed = true;
      unfloat();
      dialog.close();
      dialog.remove();
      if (!modal) (document.activeElement as HTMLElement | null)?.blur();
      resolve(result);
    };
    const cancel = () => close(cancelResult);

    dialog.addEventListener("close", cancel);
    if (options.preventCancel)
      dialog.addEventListener("cancel", (event) => event.preventDefault());
    if (options.closeOnBackdrop) onBackdropClick(dialog, cancel);
    options.setup(dialog, close);
    document.body.append(dialog);
    if (modal) {
      dialog.showModal();
      place(dialog, anchor, 8);
    } else {
      dialog.classList.add("dialog-popup");
      dialog.show();
      unfloat = float(dialog, anchor, 8, cancel);
    }
  });
}

/** Shows a dialog that blocks the page. */
export function showModalDialog<T>(options: DialogOptions<T>): Promise<T> {
  return openDialog(options, true);
}

/**
 * Shows a dialog that a press outside dismisses, or closes the popup that is
 * open for the same element.
 */
export function showPopupDialog<T>(options: DialogOptions<T>): Promise<T> {
  return closePopup(options.anchor ?? null)
    ? Promise.resolve(options.cancelResult)
    : openDialog(options, false);
}
