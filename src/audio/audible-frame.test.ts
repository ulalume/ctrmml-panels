import { describe, expect, it } from 'vitest';
import { audibleFrame, type AudibleClock } from './audible-frame';

const RATE = 44_100;

describe('audibleFrame', () => {
  it('carries the output timestamp forward to now', () => {
    const context: AudibleClock = {
      currentTime: 2,
      sampleRate: RATE,
      baseLatency: 0.01,
      outputLatency: 0.5,
      getOutputTimestamp: () => ({ contextTime: 1.9, performanceTime: 10_000 }),
    };
    expect(audibleFrame(context, 10_000)).toBe(83_790);
    expect(audibleFrame(context, 10_050)).toBe(85_995);
  });

  it('never runs past the current time', () => {
    const context: AudibleClock = {
      currentTime: 2,
      sampleRate: RATE,
      getOutputTimestamp: () => ({ contextTime: 1.9, performanceTime: 10_000 }),
    };
    expect(audibleFrame(context, 11_000)).toBe(88_200);
  });

  it('takes the latency off the current time until there is a timestamp', () => {
    const context: AudibleClock = {
      currentTime: 2,
      sampleRate: RATE,
      baseLatency: 0.01,
      outputLatency: 0.03,
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    };
    expect(audibleFrame(context, 10_000)).toBe(86_436);
  });

  it('takes the latency off the current time without getOutputTimestamp', () => {
    const context: AudibleClock = { currentTime: 2, sampleRate: RATE, baseLatency: 0.04 };
    expect(audibleFrame(context, 10_000)).toBe(86_436);
  });

  it('is the current frame when there is no latency to go by', () => {
    expect(audibleFrame({ currentTime: 1, sampleRate: RATE }, 10_000)).toBe(RATE);
  });

  it('is 0 before the latency has passed', () => {
    const context: AudibleClock = { currentTime: 0.01, sampleRate: RATE, outputLatency: 0.04 };
    expect(audibleFrame(context, 10_000)).toBe(0);
  });
});
