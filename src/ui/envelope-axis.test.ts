import { describe, expect, it } from "vitest";
import { approachSpanMs } from "./envelope-axis";

/** One pixel's worth of a 300 px wide axis, which is what the panel passes. */
function snapFor(targetMs: number): number {
  return targetMs / 300;
}

/** Frames of 1/60 s until the axis reaches `targetMs`, up to `limit`. */
function framesToReach(
  fromMs: number,
  targetMs: number,
  limit = 600,
): { frames: number; spanMs: number } {
  let spanMs = fromMs;
  for (let frames = 1; frames <= limit; frames++) {
    spanMs = approachSpanMs(spanMs, targetMs, 1000 / 60, snapFor(targetMs));
    if (spanMs === targetMs) return { frames, spanMs };
  }
  return { frames: limit, spanMs };
}

describe("approachSpanMs", () => {
  it("starts at the target when nothing has been drawn", () => {
    expect(approachSpanMs(0, 1000, 16, snapFor(1000))).toBe(1000);
    expect(approachSpanMs(-1, 1000, 16, snapFor(1000))).toBe(1000);
  });

  it("reaches a wider target within about 0.7 s", () => {
    const { frames, spanMs } = framesToReach(100, 1000);
    expect(spanMs).toBe(1000);
    expect(frames).toBeGreaterThan(20);
    expect(frames).toBeLessThan(50);
  });

  it("reaches a narrower target, where a pixel is a smaller step", () => {
    const { frames, spanMs } = framesToReach(1000, 100);
    expect(spanMs).toBe(100);
    expect(frames).toBeGreaterThan(20);
    expect(frames).toBeLessThan(70);
  });

  it("covers the same ground whatever the frame rate", () => {
    let fast = 100;
    for (let i = 0; i < 12; i++) fast = approachSpanMs(fast, 1000, 5, 0);
    const slow = approachSpanMs(100, 1000, 60, 0);
    expect(fast).toBeCloseTo(slow, 6);
  });

  it("holds still over a step of no time", () => {
    expect(approachSpanMs(100, 1000, 0, snapFor(1000))).toBe(100);
    expect(approachSpanMs(100, 1000, -5, snapFor(1000))).toBe(100);
  });

  it("does not pass the target over a very long step", () => {
    const wider = approachSpanMs(100, 1000, 60_000, 0);
    expect(wider).toBeGreaterThan(100);
    expect(wider).toBeLessThan(1000);
    const narrower = approachSpanMs(1000, 100, 60_000, 0);
    expect(narrower).toBeLessThan(1000);
    expect(narrower).toBeGreaterThan(100);
  });

  it("snaps once the rest of the way cannot be seen", () => {
    expect(approachSpanMs(1000.5, 1000, 16, snapFor(1000))).toBe(1000);
    expect(approachSpanMs(1004, 1000, 16, snapFor(1000))).not.toBe(1000);
  });
});
