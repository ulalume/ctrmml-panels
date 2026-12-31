/** The graph of a PSG envelope, with points to drag, to add and to remove. */

import {
  loopFrom,
  MAX_VOLUME,
  movePoint,
  pointsOf,
  removePoint,
  splitSegment,
  volumeAt,
  volumesOf,
  type PsgEnvelope,
  type PsgPoint,
  type PsgSegment,
} from "../mml/psg-envelope";

export interface PsgEnvelopeGraphHost {
  /** Takes an edit over; false if it changes nothing or cannot be written. */
  onEdit(envelope: PsgEnvelope): boolean;
  /** The end of a drag, a key press, or a point added or removed. */
  onCommit(): void;
}

const SVG = "http://www.w3.org/2000/svg";

/** In CSS pixels, as all that follows. */
const HEIGHT = 200;
const LEFT = 24;
const RIGHT = 10;
const TOP = 18;
const PLOT_HEIGHT = HEIGHT - TOP - 22;
const VOLUME_HEIGHT = PLOT_HEIGHT / MAX_VOLUME;
const FLAG_WIDTH = 34;
const KEY_OFF_WIDTH = 50;

/** How far from it the pointer still takes something. */
const POINT_REACH = 15;
const BAR_REACH = 7;
const LINE_REACH = 22;
/** A press becomes a drag from here on. */
const DRAG_DISTANCE = 4;
const DOUBLE_TAP_DISTANCE = 14;
const DOUBLE_TAP_MS = 450;

const LABEL_WIDTH = 36;
const LABEL_STEPS = [5, 10, 20, 30, 60, 120, 240, 480, 960, 1920, 3840];

const MIN_FRAMES = 24;
/** Of the axis, for the time a note is held. */
const GAP_SHARE = 0.14;
/** How often a loop is drawn again. */
const LATER_ROUNDS = 1.4;
const MARGIN = 1.06;

const ARROWS: Record<string, [frames: number, volumes: number] | undefined> = {
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

interface Place {
  x: number;
  y: number;
}

interface PlacedPoint extends Place {
  kind: "point";
  point: PsgPoint;
}

/** What the pointer takes. On the line, `point` is the one that is made
 * `frames` into its segment. */
type Hit =
  | PlacedPoint
  | ({ kind: "line"; point: PsgPoint; frames: number } & Place)
  | { kind: "loop"; frame: number };

interface Drag extends Place {
  hit: Hit;
  pointerId: number;
  from: PsgEnvelope;
  hasMoved: boolean;
  hasEdited: boolean;
}

const framesOf = (segments: PsgSegment[]): number =>
  segments.reduce((frames, { length }) => frames + length, 0);

/** The frames of the whole axis, and those that stand for the held time. */
function axisOf({ segments, hold, loop }: PsgEnvelope) {
  const round = loop === null ? 0 : framesOf(segments.slice(loop));
  const shown = (framesOf(segments) + round * LATER_ROUNDS) * MARGIN;
  const frames = Math.max(MIN_FRAMES, shown);
  const gap = hold === null ? 0 : Math.round(frames * GAP_SHARE);
  return { frames: frames + gap, gap };
}

const distance = (a: Place, b: Place): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

const toY = (volume: number): number =>
  TOP + (MAX_VOLUME - volume) * VOLUME_HEIGHT;

export function createPsgEnvelopeGraph(host: PsgEnvelopeGraphHost) {
  const svg = document.createElementNS(SVG, "svg");
  for (const [name, value] of Object.entries({
    class: "psg-graph",
    height: HEIGHT,
    tabindex: 0,
    role: "application",
    "aria-label": "Volume over frames",
  })) {
    svg.setAttribute(name, String(value));
  }

  let envelope: PsgEnvelope | null = null;
  let readOnly = false;
  let width = 0;
  /** As drawn; a drag keeps the axis. */
  let axis = { frames: MIN_FRAMES, gap: 0 };
  let starts: number[] = [];
  let selected: PsgPoint | null = null;
  let drag: Drag | null = null;
  let lastTap: (Place & { time: number }) | null = null;
  /** Where the line under the pointer would get a point. */
  let preview: SVGElement | null = null;

  const plotWidth = (): number => width - LEFT - RIGHT;
  const toX = (frame: number): number =>
    LEFT + (frame / axis.frames) * plotWidth();
  const toFrames = (pixels: number): number =>
    (pixels / plotWidth()) * axis.frames;
  /** The flag of the loop bar is on its left where there is no room. */
  const flagX = (barX: number): number =>
    barX + FLAG_WIDTH > width ? barX - FLAG_WIDTH : barX;

  function add(
    tag: string,
    className: string,
    attributes: Record<string, string | number>,
    text = "",
  ): SVGElement {
    const element = document.createElementNS(SVG, tag);
    element.setAttribute("class", className);
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, String(value));
    }
    element.textContent = text;
    svg.append(element);
    return element;
  }

  const addLabel = (x: number, y: number, anchor: string, text: string) =>
    add("text", "", { x, y, "text-anchor": anchor }, text);

  /** Draws a step for each volume, as far as the axis goes. */
  function addSteps(volumes: number[], from: number, className = ""): void {
    const path = volumes
      .slice(0, Math.max(0, Math.floor(axis.frames - from)))
      .map((volume, i) => {
        const [x, end] = [from + i, from + i + 1].map((f) => toX(f).toFixed(1));
        return `${i ? "L" : "M"}${x} ${toY(volume).toFixed(1)}H${end}`;
      });
    add("path", `psg-graph-line ${className}`, { d: path.join("") });
  }

  function addGrid(): void {
    add("rect", "psg-graph-plot", {
      x: LEFT,
      y: TOP,
      width: plotWidth(),
      height: PLOT_HEIGHT,
    });
    for (const volume of [0, 5, 10, 15]) {
      addLabel(LEFT - 6, toY(volume) + 3, "end", String(volume));
    }
    for (const y of [5, 10].map(toY)) {
      const ends = { x1: LEFT, x2: width - RIGHT, y1: y, y2: y };
      add("line", "psg-graph-grid", ends);
    }
    const step =
      LABEL_STEPS.find((frames) => frames >= toFrames(LABEL_WIDTH)) ?? Infinity;
    for (let frame = 0; frame <= axis.frames; frame += step) {
      const text = frame ? String(frame) : "0 fr";
      addLabel(toX(frame), HEIGHT - 6, "middle", text);
    }
  }

  function addLoop({ segments, hold }: PsgEnvelope, loop: number): void {
    const x = toX(starts[loop]);
    const last = segments.length - 1;
    const end = starts[last] + segments[last].length;
    add("rect", "psg-graph-loop", {
      x,
      y: TOP,
      width: Math.max(0, Math.min(width - RIGHT, toX(end)) - x),
      height: PLOT_HEIGHT,
    });
    // A round that comes to the hold stays there.
    const isHeld = hold !== null && loop < hold;
    const round = segments
      .slice(loop, isHeld ? hold : undefined)
      .flatMap(volumesOf);
    const length = isHeld ? round.length : Math.ceil(axis.frames);
    const later = Array.from({ length }, (_, i) => round[i % round.length]);
    addSteps(later, end, "later");
    add("line", "psg-graph-loop-bar", {
      x1: x,
      x2: x,
      y1: TOP - 4,
      y2: TOP + PLOT_HEIGHT,
    });
    const flag = { x: flagX(x), y: 2, width: FLAG_WIDTH, height: 13 };
    add("rect", "psg-graph-loop-flag", flag);
    addLabel(flag.x + FLAG_WIDTH / 2, 12, "middle", "loop").setAttribute(
      "class",
      "psg-graph-loop-text",
    );
  }

  function addHold({ segments }: PsgEnvelope, hold: number): void {
    const x = toX(starts[hold]);
    const y = toY(segments[hold - 1].target);
    const x1 = toX(starts[hold] - axis.gap);
    add("line", "psg-graph-line held", { x1, x2: x, y1: y, y2: y });
    const y2 = TOP + PLOT_HEIGHT;
    add("line", "psg-graph-key-off", { x1: x, x2: x, y1: TOP, y2 });
    const isRight = x + KEY_OFF_WIDTH > width;
    const [labelX, anchor] = isRight ? [x - 5, "end"] : [x + 5, "start"];
    addLabel(labelX, y2 - 8, anchor, "key off");
  }

  const placedPoints = (shown: PsgEnvelope): PlacedPoint[] =>
    pointsOf(shown).map((point) => {
      const { segment, isStart } = point;
      const length = isStart ? 0 : shown.segments[segment].length;
      const x = toX(starts[segment] + length);
      return { kind: "point", point, x, y: toY(volumeAt(shown, point)) };
    });

  function draw(): void {
    svg.replaceChildren();
    if (plotWidth() <= 0) return;
    if (!drag) {
      axis = envelope ? axisOf(envelope) : { frames: MIN_FRAMES, gap: 0 };
    }
    addGrid();
    if (!envelope) return;
    const { segments, hold, loop } = envelope;
    let frame = 0;
    starts = segments.map(({ length }, i) => {
      if (i === hold) frame += axis.gap;
      frame += length;
      return frame - length;
    });
    if (loop !== null) addLoop(envelope, loop);
    if (hold !== null) addHold(envelope, hold);
    const release = hold ?? segments.length;
    addSteps(segments.slice(0, release).flatMap(volumesOf), 0);
    if (hold !== null) {
      addSteps(segments.slice(hold).flatMap(volumesOf), starts[hold]);
    }
    if (readOnly) return;
    for (const { point, x, y } of placedPoints(envelope)) {
      const { segment, isStart } = point;
      const isStep = isStart && segment > 0;
      const isSelected =
        selected?.segment === segment && selected.isStart === isStart;
      const className = `psg-graph-point ${isStep ? "step" : ""}`;
      add("circle", className, { cx: x, cy: y, r: isSelected ? 8 : 6 });
    }
  }

  function hitAt(place: Place): Hit | null {
    if (!envelope || readOnly) return null;
    const { segments, loop } = envelope;
    const { x, y } = place;
    const frame = toFrames(x - LEFT);
    const barX = loop === null ? -Infinity : toX(starts[loop]);
    // Next to the bar, the flag leaves room for a point of full volume.
    const fromFlag = x - flagX(barX);
    const isOnFlag = fromFlag > 6 && fromFlag < FLAG_WIDTH + 2 && y < TOP;
    if (isOnFlag) return { kind: "loop", frame };

    const nearest = placedPoints(envelope).sort(
      (a, b) => distance(a, place) - distance(b, place),
    );
    if (distance(nearest[0], place) < POINT_REACH) return nearest[0];
    if (Math.abs(x - barX) < BAR_REACH && y < TOP + PLOT_HEIGHT + 4) {
      return { kind: "loop", frame };
    }

    const segment = segments.findIndex(
      ({ length }, i) => frame >= starts[i] && frame < starts[i] + length,
    );
    if (segment < 0) return null;
    const inside = frame - starts[segment];
    const at = framesOf(segments.slice(0, segment)) + Math.floor(inside);
    const volumes = segments.flatMap(volumesOf);
    const beside = volumes.slice(Math.max(0, at - 1), at + 2).map(toY);
    if (
      y < Math.min(...beside) - LINE_REACH ||
      y > Math.max(...beside) + LINE_REACH
    ) {
      return null;
    }
    const { length } = segments[segment];
    if (length === 1) {
      return nearest.find(({ point }) => point.segment === segment)!;
    }
    const frames = Math.min(length - 1, Math.max(1, Math.round(inside)));
    return {
      kind: "line",
      point: { segment, isStart: false },
      frames,
      x: toX(starts[segment] + frames),
      y: toY(volumesOf(segments[segment])[frames - 1]),
    };
  }

  function edit(next: PsgEnvelope, point: PsgPoint | null): boolean {
    if (!host.onEdit(next)) return false;
    envelope = next;
    selected = point;
    draw();
    return true;
  }

  function move(
    from: PsgEnvelope,
    point: PsgPoint,
    frames: number,
    volumes: number,
  ): boolean {
    const next = movePoint(from, point, frames, volumes);
    // The end of an attack that was added is where the point is now.
    const hasAttack = next.segments.length > from.segments.length;
    return edit(next, hasAttack ? { ...point, isStart: false } : point);
  }

  function remove(point: PsgPoint): void {
    const next = envelope && removePoint(envelope, point);
    if (next && edit(next, null)) host.onCommit();
  }

  function showHover(hit: Hit | null): void {
    preview?.remove();
    if (hit?.kind === "line") {
      preview = add("circle", "psg-graph-preview", {
        cx: hit.x,
        cy: hit.y,
        r: 6,
      });
    }
    const cursors = { point: "grab", line: "copy", loop: "ew-resize" };
    svg.style.cursor = hit ? cursors[hit.kind] : "";
  }

  const placeOf = ({ clientX, clientY }: PointerEvent): Place => {
    const { left, top } = svg.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };

  function dragTo(held: Drag, place: Place): void {
    const { hit } = held;
    if (!held.hasMoved) {
      if (distance(place, held) < DRAG_DISTANCE) return;
      held.hasMoved = true;
      selected = hit.kind === "loop" ? null : hit.point;
      if (hit.kind === "line") {
        held.from = splitSegment(held.from, hit.point.segment, hit.frames);
      }
    }
    const origin = hit.kind === "line" ? hit : held;
    const frames = toFrames(place.x - origin.x);
    const volumes = (origin.y - place.y) / VOLUME_HEIGHT;
    let hasEdited: boolean;
    if (hit.kind === "loop") {
      const far = starts.map((start) => Math.abs(start - hit.frame - frames));
      const loop = far.indexOf(Math.min(...far));
      hasEdited = edit(loopFrom(held.from, loop), null);
    } else {
      const [byFrames, byVolumes] = [frames, volumes].map(Math.round);
      hasEdited = move(held.from, hit.point, byFrames, byVolumes);
    }
    held.hasEdited ||= hasEdited;
  }

  function endDrag(): void {
    const hasEdited = drag?.hasEdited;
    drag = null;
    draw();
    if (hasEdited) host.onCommit();
  }

  /** A press without a drag selects a point; the second one in a row takes it
   * out, or puts one into the line. */
  function onTap(hit: Hit, tap: Place & { time: number }): void {
    const isDouble =
      lastTap !== null &&
      tap.time - lastTap.time < DOUBLE_TAP_MS &&
      distance(tap, lastTap) < DOUBLE_TAP_DISTANCE;
    lastTap = isDouble ? null : tap;
    if (isDouble && hit.kind === "point") {
      remove(hit.point);
    } else if (isDouble && hit.kind === "line") {
      const { point, frames } = hit;
      const next = splitSegment(envelope!, point.segment, frames);
      if (edit(next, point)) host.onCommit();
    } else {
      selected = hit.kind === "point" ? hit.point : null;
      draw();
    }
  }

  svg.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    svg.focus({ preventScroll: true });
    const place = placeOf(e);
    const hit = hitAt(place);
    if (!hit) {
      selected = lastTap = null;
      draw();
      return;
    }
    svg.setPointerCapture(e.pointerId);
    drag = {
      ...place,
      hit,
      pointerId: e.pointerId,
      from: envelope!,
      hasMoved: false,
      hasEdited: false,
    };
  });
  svg.addEventListener("pointermove", (e) => {
    if (drag?.pointerId === e.pointerId) dragTo(drag, placeOf(e));
    else if (!drag && e.pointerType !== "touch") showHover(hitAt(placeOf(e)));
  });
  svg.addEventListener("pointerup", (e) => {
    if (drag?.pointerId !== e.pointerId) return;
    const { hit, hasMoved } = drag;
    endDrag();
    if (hasMoved) lastTap = null;
    else onTap(hit, { ...placeOf(e), time: e.timeStamp });
  });
  svg.addEventListener("pointercancel", (e) => {
    if (drag?.pointerId === e.pointerId) endDrag();
  });
  svg.addEventListener("pointerleave", () => {
    if (!drag) showHover(null);
  });
  svg.addEventListener("keydown", (e) => {
    const arrow = ARROWS[e.key];
    const isRemoval = e.key === "Delete" || e.key === "Backspace";
    if (!envelope || !selected || !(arrow || isRemoval)) return;
    e.preventDefault();
    if (isRemoval) remove(selected);
    else if (move(envelope, selected, ...arrow!)) host.onCommit();
  });
  new ResizeObserver(([{ contentRect }]) => {
    width = contentRect.width;
    draw();
  }).observe(svg);

  /** Ends what is being done in the graph. */
  function reset(): void {
    selected = drag = lastTap = null;
    draw();
  }

  return {
    element: svg,

    /** Shows an envelope, or the grid only. */
    show(next: PsgEnvelope | null): void {
      envelope = next;
      reset();
    },

    /** Without points, nothing can be edited. */
    setReadOnly(next: boolean): void {
      readOnly = next;
      reset();
    },
  };
}
