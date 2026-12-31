interface Drag {
  move(event: PointerEvent): void;
  /** At the last position. */
  end(): void;
}

/** Drags with the primary button; `start` returns null for no drag. */
export function onPointerDrag(
  element: HTMLElement,
  start: (event: PointerEvent) => Drag | null,
): void {
  element.addEventListener("pointerdown", (event) => {
    // The context menu keeps the release of the other buttons to itself.
    if (event.button > 0 || event.ctrlKey) return;
    const drag = start(event);
    if (!drag) return;
    element.setPointerCapture(event.pointerId);
    const listeners = new AbortController();
    const { signal } = listeners;
    const end = () => {
      listeners.abort();
      drag.end();
    };
    const onMove = (move: PointerEvent) => {
      // A release outside of the window may never arrive.
      if (move.buttons === 0) end();
      else drag.move(move);
    };
    const onUp = (up: PointerEvent) => {
      drag.move(up);
      end();
    };
    element.addEventListener("pointermove", onMove, { signal });
    element.addEventListener("pointerup", onUp, { signal });
    // These have no position.
    element.addEventListener("pointercancel", end, { signal });
    element.addEventListener("lostpointercapture", end, { signal });
  });
}
