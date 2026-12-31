/** Entries kept: the newest, about twelve seconds of reports. */
const KEPT_ENTRIES = 1024;
/** Entries on each side of a frame that positionAt() reads, about a third of a second. */
const FITTED_ENTRIES = 32;

/**
 * Where the song was on the audio context's frame timeline, from the
 * player's reports: each entry says the song was at `ticks` by `frame`.
 */
export class TickTimeline {
  private readonly frames: number[] = [];
  private readonly ticks: number[] = [];

  clear(): void {
    this.frames.length = 0;
    this.ticks.length = 0;
  }

  /** Adds an entry; frames never go back. */
  add(frame: number, ticks: number): void {
    this.frames.push(frame);
    this.ticks.push(ticks);
    if (this.frames.length >= KEPT_ENTRIES * 2) {
      this.frames.splice(0, KEPT_ENTRIES);
      this.ticks.splice(0, KEPT_ENTRIES);
    }
  }

  /**
   * Ticks at `frame`: those of the last entry at or before it, or of the
   * first entry before that. 0 when there are none.
   */
  ticksAt(frame: number): number {
    return this.ticks[this.indexAt(frame)] ?? 0;
  }

  /**
   * The position at `frame` in fractions of a tick. Ticks come in uneven steps;
   * this moves at the speed of the song, on the line that fits the entries
   * around the frame.
   */
  positionAt(frame: number): number {
    const at = this.indexAt(frame);
    const from = Math.max(0, at - FITTED_ENTRIES);
    const frames = this.frames.slice(from, at + FITTED_ENTRIES);
    const ticks = this.ticks.slice(from, at + FITTED_ENTRIES);
    if (frames.length === 0) return 0;
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const middle = mean(frames);
    const spread = mean(frames.map((f) => (f - middle) ** 2));
    const slope = spread && mean(frames.map((f, i) => (f - middle) * ticks[i])) / spread;
    return mean(ticks) + slope * (Math.max(frame, frames[0]) - middle);
  }

  /** The last entry at or before `frame`, or the first one. */
  private indexAt(frame: number): number {
    const frames = this.frames;
    let lo = 0;
    let hi = frames.length - 1;
    let found = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (frames[mid] <= frame) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  }

  /** The newest entry, or null when there are none. */
  latest(): { frame: number; ticks: number } | null {
    const last = this.frames.length - 1;
    return last < 0 ? null : { frame: this.frames[last], ticks: this.ticks[last] };
  }
}
