/** The time axis of an envelope graph reaches a new width over several frames. */

/** Time constant, in ms, of the axis' exponential approach to a new width. */
const TIME_CONSTANT_MS = 120;

/** The longest step one frame may take: a hidden tab reports the whole gap it
 * was away for. */
const MAX_STEP_MS = 100;

/** One frame of the approach to `targetMs` from `currentMs` over `dtMs`. Within
 * `snapMs`, the smallest visible difference, the target is returned; a current
 * width of 0 (nothing drawn yet) starts at the target. */
export function approachSpanMs(
  currentMs: number,
  targetMs: number,
  dtMs: number,
  snapMs: number,
): number {
  if (!(currentMs > 0)) return targetMs;
  if (Math.abs(targetMs - currentMs) <= snapMs) return targetMs;
  if (!(dtMs > 0)) return currentMs;
  // Exponential in real time, so the motion is the same whatever the frame
  // rate, and a long frame lands further along rather than overshooting.
  const alpha = 1 - Math.exp(-Math.min(dtMs, MAX_STEP_MS) / TIME_CONSTANT_MS);
  return currentMs + (targetMs - currentMs) * alpha;
}
