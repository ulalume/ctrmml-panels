import { describe, expect, it, vi } from 'vitest';
import { createFrameCoalescer } from './frame-coalescer';

describe('createFrameCoalescer', () => {
  it('drops superseded requests and can run again on a later frame', () => {
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    const requestFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    });
    const run = vi.fn();
    const coalescer = createFrameCoalescer(run, requestFrame, vi.fn());

    coalescer.schedule();
    coalescer.schedule();
    coalescer.schedule();
    expect(requestFrame).toHaveBeenCalledTimes(1);

    callbacks.get(1)?.(16);
    expect(run).toHaveBeenCalledTimes(1);

    coalescer.schedule();
    expect(requestFrame).toHaveBeenCalledTimes(2);
  });

  it('cancels pending work', () => {
    const cancelFrame = vi.fn();
    const coalescer = createFrameCoalescer(vi.fn(), () => 42, cancelFrame);

    coalescer.schedule();
    coalescer.cancel();

    expect(cancelFrame).toHaveBeenCalledWith(42);
  });
});
