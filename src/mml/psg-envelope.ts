/** The volume envelope of an `@N psg` definition, and what the graph does to it. */

/** `length` frames from volume `value` to `target`; one frame has only one. */
export interface PsgSegment {
  value: number;
  target: number;
  length: number;
}

/** `hold` is never 0, and never one past the last segment, nor is `loop`. */
export interface PsgEnvelope {
  segments: PsgSegment[];
  /** The segment that starts at key off; the one before it holds until then. */
  hold: number | null;
  /** The segment that follows the last one again. */
  loop: number | null;
}

/** The end of a segment, or its start where that shows: at the first one, and
 * after a step. */
export interface PsgPoint {
  segment: number;
  isStart: boolean;
}

export type PsgEnding = "stop" | "hold" | "lfo" | "repeat";

export const MAX_VOLUME = 15;
/** The driver counts the frames of a segment in 8 bits. */
export const MAX_LENGTH = 255;
/** Of a definition's compiled data. */
const MAX_BYTES = 255;
/** A byte of it holds a volume for up to so many frames. */
const MAX_FRAMES_PER_BYTE = 15;

const NEW_RELEASE_FRAMES = 12;
const NEW_SWING_FRAMES = 6;
const NEW_SWING_DEPTH = 4;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const clampVolume = (volume: number): number => clamp(volume, 0, MAX_VOLUME);

/** Whether a slide goes on between the two: no more than one volume apart. */
const isJoined = (a: number, b: number): boolean => Math.abs(a - b) <= 1;

export const segment = (
  value: number,
  target = value,
  length = 1,
): PsgSegment => ({ value: length > 1 ? value : target, target, length });

const copyOf = (envelope: PsgEnvelope): PsgEnvelope => ({
  ...envelope,
  segments: envelope.segments.map((s) => ({ ...s })),
});

/** The volume of each frame, rounded as in the compiled data: the steps add up. */
export function volumesOf({ value, target, length }: PsgSegment): number[] {
  const step = (target - value) / (length - 1);
  const volumes: number[] = [];
  let volume = value + 0.5;
  while (volumes.length < length - 1) {
    volumes.push(Math.trunc(volume));
    volume += step;
  }
  return [...volumes, target];
}

/** Whether the compiled data is short enough for the driver. */
export function fitsDriver({ segments, hold, loop }: PsgEnvelope): boolean {
  // The end takes a byte, and a loop one more for its target.
  let bytes = (hold === null ? 0 : 1) + (loop === null ? 1 : 2);
  let volume = -1;
  let frames = 0;
  segments.forEach((s, i) => {
    if (i === hold || i === loop) volume = -1;
    for (const next of volumesOf(s)) {
      if (next !== volume || frames === MAX_FRAMES_PER_BYTE) {
        bytes++;
        volume = next;
        frames = 0;
      }
      frames++;
    }
  });
  return bytes <= MAX_BYTES;
}

export function endingOf({ hold, loop }: PsgEnvelope): PsgEnding {
  if (hold !== null) return "hold";
  if (loop === null) return "stop";
  return loop > 0 ? "lfo" : "repeat";
}

export function pointsOf({ segments }: PsgEnvelope): PsgPoint[] {
  return segments.flatMap((s, i) => {
    const isStep =
      i === 0 || (s.length > 1 && !isJoined(s.value, segments[i - 1].target));
    const end = { segment: i, isStart: false };
    return isStep ? [{ segment: i, isStart: true }, end] : [end];
  });
}

export function volumeAt(
  { segments }: PsgEnvelope,
  { segment: i, isStart }: PsgPoint,
): number {
  return isStart ? segments[i].value : segments[i].target;
}

function setValue(s: PsgSegment, volume: number): void {
  s.value = volume;
  if (s.length === 1) s.target = volume;
}

function setTarget(s: PsgSegment, volume: number): void {
  s.target = volume;
  if (s.length === 1) s.value = volume;
}

/** Puts a segment in at `at`; the marks stay on the segments they are at. */
function insertAt(envelope: PsgEnvelope, at: number, added: PsgSegment): void {
  const { hold, loop } = envelope;
  envelope.segments.splice(at, 0, added);
  if (hold !== null && hold >= at) envelope.hold = hold + 1;
  // A loop from the start stays there.
  if (loop && loop >= at) envelope.loop = loop + 1;
}

/** Takes a segment out; a mark at it moves to the next one. */
function removeAt(envelope: PsgEnvelope, at: number): void {
  const { hold, loop } = envelope;
  envelope.segments.splice(at, 1);
  if (hold !== null && hold > at) envelope.hold = hold - 1;
  if (loop !== null && loop > at) envelope.loop = loop - 1;
}

/** Whether the loop leaves the volume before it and comes back to it. */
function isSwing({ segments, hold, loop }: PsgEnvelope): boolean {
  if (!loop || (hold !== null && hold > loop)) return false;
  const { value } = segments[loop];
  return (
    isJoined(segments[loop - 1].target, value) &&
    isJoined(segments[segments.length - 1].target, value)
  );
}

/**
 * Moves a point by frames and volumes, and what is joined to it along. The
 * first point moves right by an attack from silence before it, which adds a
 * segment.
 */
export function movePoint(
  from: PsgEnvelope,
  { segment: i, isStart }: PsgPoint,
  frames: number,
  volumes: number,
): PsgEnvelope {
  const envelope = copyOf(from);
  const { segments, loop } = envelope;
  const moved = segments[i];
  if (isStart) {
    setValue(moved, clampVolume(moved.value + volumes));
    if (i === 0 && frames > 0 && moved.target <= moved.value) {
      // One frame has no room for silence.
      const length = clamp(frames, 2, MAX_LENGTH);
      insertAt(envelope, 0, segment(0, moved.value, length));
    }
    return envelope;
  }

  const { target: before, length } = moved;
  const target = clampVolume(before + volumes);
  moved.length = clamp(length + frames, 1, MAX_LENGTH);
  if (length === 1 && moved.length > 1) {
    moved.value = segments[i - 1]?.target ?? moved.value;
  }
  setTarget(moved, target);

  const next = segments[i + 1];
  const swing = isSwing(from) ? loop! : null;
  if (swing !== null && i === swing - 1) {
    for (const s of segments.slice(swing)) {
      s.value = clampVolume(s.value + target - before);
      s.target = clampVolume(s.target + target - before);
    }
  } else if (next && next.length > 1 && isJoined(next.value, before)) {
    next.value = clampVolume(next.value + target - before);
  }
  if (swing !== null && i === segments.length - 1) {
    setValue(segments[swing], target);
    setTarget(segments[swing - 1], target);
  }
  return envelope;
}

/** Makes the frame boundary `frames` into a segment a point: the segment's end. */
export function splitSegment(
  from: PsgEnvelope,
  i: number,
  frames: number,
): PsgEnvelope {
  const envelope = copyOf(from);
  const { value, target, length } = envelope.segments[i];
  const volume = volumesOf(envelope.segments[i])[frames - 1];
  envelope.segments[i] = segment(value, volume, frames);
  const rest = segment(volume, target, length - frames);
  insertAt(envelope, i + 1, rest);
  return envelope;
}

/**
 * Takes a point out and joins its neighbors. An end point without a neighbor
 * goes with its segment. Null for the last frame that is left.
 */
export function removePoint(
  from: PsgEnvelope,
  { segment: i, isStart }: PsgPoint,
): PsgEnvelope | null {
  const envelope = copyOf(from);
  const { segments, hold, loop } = envelope;
  const removed = segments[i];
  const next: PsgSegment | undefined = segments[i + 1];
  const previous: PsgSegment | undefined = segments[i - 1];
  const isHeld = hold === i + 1;
  const shrinkTo = (volume: number): PsgEnvelope | null => {
    if (removed.length === 1) return null;
    segments[i] = segment(volume);
    return envelope;
  };

  if (isStart) {
    if (previous) removed.value = previous.target;
    else if (!next || isHeld) return shrinkTo(removed.target);
    else removeAt(envelope, 0);
  } else if (next && !isHeld) {
    const length = Math.min(MAX_LENGTH, removed.length + next.length);
    segments[i + 1] = segment(removed.value, next.target, length);
    removeAt(envelope, i);
  } else if (next) {
    if (!previous) return shrinkTo(removed.value);
    if (next.length > 1 && isJoined(next.value, removed.target)) {
      next.value = previous.target;
    }
    removeAt(envelope, i);
  } else if (hold === i && (removed.length > 1 || removed.target > 0)) {
    segments[i] = segment(0);
  } else if (!previous) {
    return shrinkTo(removed.value);
  } else {
    segments.pop();
    if (hold === i) envelope.hold = null;
    if (loop === i) envelope.loop = null;
  }
  return envelope;
}

/** The envelope with the loop from the segment at `loop`. */
export const loopFrom = (from: PsgEnvelope, loop: number): PsgEnvelope => ({
  ...copyOf(from),
  loop,
});

/** The shape with another ending, which takes and leaves what belongs to one. */
export function withEnding(from: PsgEnvelope, ending: PsgEnding): PsgEnvelope {
  const envelope = copyOf(from);
  const { segments, hold, loop } = envelope;
  const last = (): PsgSegment => segments[segments.length - 1];
  if (loop && (hold === null || hold < loop)) segments.length = loop;
  envelope.loop = null;

  if (hold !== null && ending !== "hold") {
    if (ending === "lfo") segments.length = hold;
    else if (last().length === 1 && last().target === 0) segments.pop();
    envelope.hold = null;
  }
  if (ending === "repeat") envelope.loop = 0;
  if (ending === "hold" && hold === null) {
    const { value, target } = last();
    if (target > 0) segments.push(segment(target, 0, NEW_RELEASE_FRAMES));
    else if (segments.length === 1)
      segments.unshift(segment(value || MAX_VOLUME));
    envelope.hold = segments.length - 1;
  }
  if (ending === "lfo") {
    if (last().target === 0) {
      const { value } = segments.pop()!;
      if (!segments.length) segments.push(segment(value || MAX_VOLUME));
    }
    if (last().target === 0) setTarget(last(), Math.ceil(MAX_VOLUME / 2));
    const level = last().target;
    const depth = level < NEW_SWING_DEPTH ? -NEW_SWING_DEPTH : NEW_SWING_DEPTH;
    envelope.loop = segments.length;
    segments.push(
      segment(level, level - depth, NEW_SWING_FRAMES),
      segment(level - depth, level, NEW_SWING_FRAMES),
    );
  }
  return envelope;
}
