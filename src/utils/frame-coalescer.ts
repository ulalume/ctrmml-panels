export interface FrameCoalescer {
  schedule(): void;
  cancel(): void;
}

type RequestFrame = (callback: FrameRequestCallback) => number;
type CancelFrame = (handle: number) => void;

/** Collapse repeated work requests into one callback on the next frame. */
export function createFrameCoalescer(
  callback: () => void,
  requestFrame: RequestFrame = requestAnimationFrame,
  cancelFrame: CancelFrame = cancelAnimationFrame,
): FrameCoalescer {
  let frameId: number | null = null;

  return {
    schedule(): void {
      if (frameId !== null) return;
      frameId = requestFrame(() => {
        frameId = null;
        callback();
      });
    },

    cancel(): void {
      if (frameId === null) return;
      cancelFrame(frameId);
      frameId = null;
    },
  };
}
