/** What audibleFrame() reads of an AudioContext. */
export interface AudibleClock {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly baseLatency?: number;
  readonly outputLatency?: number;
  getOutputTimestamp?(): AudioTimestamp;
}

/**
 * The frame of `context` being heard at `nowMs` (performance.now() time): the
 * output timestamp's context time carried forward to `nowMs`, or, until the
 * context gives a timestamp, the current time less the base and output
 * latency. Never past the current time nor below 0.
 */
export function audibleFrame(context: AudibleClock, nowMs = performance.now()): number {
  const current = context.currentTime;
  let time = current - ((context.baseLatency ?? 0) + (context.outputLatency ?? 0));
  const stamp = context.getOutputTimestamp?.();
  if (stamp?.contextTime !== undefined && stamp.performanceTime) {
    time = stamp.contextTime + (nowMs - stamp.performanceTime) / 1000;
  }
  return Math.round(Math.max(0, Math.min(current, time)) * context.sampleRate);
}
