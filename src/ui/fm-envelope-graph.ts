/**
 * Draws an operator's envelope: real milliseconds across, attenuation down.
 *
 * The held envelope (attack, decay, sustain) is a line. The release is a filled
 * area that starts from full volume at x = 0, since no key-off is implied. Each
 * sounding voice adds its own curve, its release and a cursor.
 */

import type { FmPitch } from "../audio/fm-pitch";
import { withAlpha } from "../theme/color-utils";
import { themeVar } from "../theme/theme";
import {
  FULL_SCALE,
  type EnvelopeHandle,
  type EnvelopeKey,
  type EnvelopeSlot,
  type PlotArea,
  type VoiceCursor,
  type Ym2612EgModule,
} from "../wasm/ym2612-eg";

export const RELEASE_ALPHA = 0.15;
const VOICE_CURVE_ALPHA = 0.35;

/** The room around the plot, in CSS pixels as all that follows. */
const LEFT = 24;
const RIGHT = 10;
const TOP = 8;
const BOTTOM = 20;

const LINE_WIDTH = 2;
const HANDLE_RADIUS = 4;
const LIT_HANDLE_RADIUS = 6;
const HANDLE_RING = 2;

const LABEL_FONT_PX = 10;
/** The gap a label keeps from whatever follows it. */
const LABEL_GAP_PX = 6;

/** The labels down the side, as TL counts. */
const LEVELS = [0, 32, 64, 96, 127];
const OUT_PER_TL = 8;

/** One sounding voice on one operator. */
export interface DrawnVoice {
  pitch: FmPitch;
  cursor: VoiceCursor;
  alpha: number;
}

export interface EnvelopeGraphView {
  slot: EnvelopeSlot;
  /** The registers to light up. */
  highlight: ReadonlySet<EnvelopeKey>;
  /** In drawing order. */
  voices: DrawnVoice[];
  /** The note the axis is drawn at. */
  noteLabel: string;
  isCarrier: boolean;
}

export function plotAreaFor(
  width: number,
  height: number,
  spanMs: number,
): PlotArea {
  return {
    min: { x: LEFT, y: TOP },
    max: { x: width - RIGHT, y: height - BOTTOM },
    spanMs,
  };
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

function xOf({ min, max, spanMs }: PlotArea, ms: number): number {
  return min.x + clamp01(ms / spanMs) * (max.x - min.x);
}

function yOf({ min, max }: PlotArea, out: number): number {
  return min.y + clamp01(out / FULL_SCALE) * (max.y - min.y);
}

/** Where a 1px line lands on whole pixels, inside `limit`. */
function crisp(value: number, limit: number): number {
  return Math.min(Math.round(value) + 0.5, limit - 0.5);
}

/** Add a rule across the plot at the attenuation `out` to the path. */
function levelRule(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  out: number,
): void {
  const y = crisp(yOf(plot, out), plot.max.y);
  ctx.moveTo(plot.min.x, y);
  ctx.lineTo(plot.max.x, y);
}

/** The line through `count` vertices of a trace from `first`. */
function strokeTrace(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  vertices: Float64Array,
  color: string,
  first = 0,
  count = vertices.length / 2,
): void {
  ctx.strokeStyle = color;
  ctx.beginPath();
  for (let i = first; i < first + count; i++) {
    ctx.lineTo(xOf(plot, vertices[i * 2]), yOf(plot, vertices[i * 2 + 1]));
  }
  ctx.stroke();
}

/** The area under a trace: one quad per edge, because an SSG-EG release is not
 * convex, in a single path, so that no seam shows between them. */
function fillTrace(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  vertices: Float64Array,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i + 3 < vertices.length; i += 2) {
    const left = xOf(plot, vertices[i]);
    const right = xOf(plot, vertices[i + 2]);
    if (right <= left) continue;
    ctx.moveTo(left, yOf(plot, vertices[i + 1]));
    ctx.lineTo(right, yOf(plot, vertices[i + 3]));
    ctx.lineTo(right, plot.max.y);
    ctx.lineTo(left, plot.max.y);
    ctx.closePath();
  }
  ctx.fill();
}

/** The box the envelope is drawn in, with its levels. */
export function drawPlot(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  isCarrier: boolean,
): void {
  const { min, max } = plot;
  ctx.font = `${LABEL_FONT_PX}px ${themeVar("--font-ui")}`;
  ctx.lineWidth = 1;
  ctx.fillStyle = themeVar("--bg-primary");
  ctx.fillRect(min.x, min.y, max.x - min.x, max.y - min.y);

  ctx.strokeStyle = themeVar("--border");
  ctx.beginPath();
  for (const level of LEVELS.slice(1, -1)) {
    levelRule(ctx, plot, level * OUT_PER_TL);
  }
  ctx.stroke();
  if (isCarrier) ctx.strokeStyle = themeVar("--fm-carrier");
  ctx.strokeRect(min.x + 0.5, min.y + 0.5, max.x - min.x - 1, max.y - min.y - 1);

  ctx.fillStyle = themeVar("--text-muted");
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const level of LEVELS) {
    ctx.fillText(
      String(level),
      min.x - LABEL_GAP_PX,
      yOf(plot, level * OUT_PER_TL),
    );
  }
}

/** The times under the plot, and the note they are for at the right. Where
 * there is no room for every label, there is one for every nth step, so that
 * they stay evenly spaced. */
function drawTimes(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  stepMs: number,
  noteLabel: string,
): void {
  const y = plot.max.y + LABEL_GAP_PX;
  ctx.textBaseline = "top";
  ctx.textAlign = "right";
  ctx.fillText(noteLabel, plot.max.x, y);
  const limit = plot.max.x - ctx.measureText(noteLabel).width - LABEL_GAP_PX;

  const steps = Math.floor(plot.spanMs / stepMs + 1e-6);
  const format = (ms: number): string =>
    ms === 0 ? "0 ms" : stepMs < 1 ? ms.toFixed(1) : String(Math.round(ms));
  const widest = Math.max(
    ...[0, stepMs * steps].map((ms) => ctx.measureText(format(ms)).width),
  );
  const pitch = (plot.max.x - plot.min.x) * (stepMs / plot.spanMs);
  const every = Math.ceil((widest + LABEL_GAP_PX) / Math.max(pitch, 1));
  ctx.textAlign = "center";
  for (let i = 0; i <= steps; i += every) {
    const label = format(stepMs * i);
    const x = xOf(plot, stepMs * i);
    if (x + ctx.measureText(label).width / 2 > limit) break;
    ctx.fillText(label, x, y);
  }
}

/** The curve's warning, wrapped, bottom left. */
function drawWarning(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  warning: string,
): void {
  const inset = 5;
  ctx.fillStyle = themeVar("--text-muted");
  ctx.textAlign = "left";
  const wrapWidth = plot.max.x - plot.min.x - inset * 2;
  const lines = [""];
  for (const word of warning.split(" ")) {
    const line = lines[lines.length - 1];
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > wrapWidth) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  const lineHeight = LABEL_FONT_PX + 2;
  const top = plot.max.y - inset - lines.length * lineHeight;
  lines.forEach((line, i) => {
    ctx.fillText(line, plot.min.x + inset, top + i * lineHeight);
  });
}

/** The dots the curve is dragged by, each larger with either of its registers
 * lit. */
export function drawEnvelopeHandles(
  ctx: CanvasRenderingContext2D,
  eg: Ym2612EgModule,
  handles: EnvelopeHandle[],
  highlight: ReadonlySet<EnvelopeKey>,
): void {
  ctx.fillStyle = themeVar("--accent");
  ctx.strokeStyle = themeVar("--bg-primary");
  ctx.lineWidth = HANDLE_RING * 2;
  handles.forEach(({ shown, x, y }, handle) => {
    if (!shown) return;
    const lit = eg.handleKeys(handle).some((key) => highlight.has(key));
    ctx.beginPath();
    ctx.arc(x, y, lit ? LIT_HANDLE_RADIUS : HANDLE_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fill();
  });
}

export function drawEnvelopeGraph(
  ctx: CanvasRenderingContext2D,
  plot: PlotArea,
  gridStepMs: number,
  { slot, highlight, voices, noteLabel, isCarrier }: EnvelopeGraphView,
): void {
  const accent = themeVar("--accent");
  const line = themeVar("--text-secondary");
  const colorOf = (key: EnvelopeKey): string =>
    highlight.has(key) ? accent : line;
  const voiceColor = (alpha: number): string =>
    withAlpha(line, alpha * VOICE_CURVE_ALPHA);
  const { spanMs } = plot;
  const { peakOut, sustainOut, warning } = slot.curve();

  drawPlot(ctx, plot, isCarrier);
  drawTimes(ctx, plot, gridStepMs, noteLabel);
  ctx.lineJoin = "round";

  for (const { pitch, cursor, alpha } of voices) {
    if (cursor.sharesReference) continue;
    const { vertices } = slot.heldTrace(spanMs, cursor.heldToMs, pitch);
    strokeTrace(ctx, plot, vertices, voiceColor(alpha));
  }
  // The release a voice is taking: the drawn one, entered at the level the key
  // came up on and slid to where that happened.
  for (const { pitch, cursor, alpha } of voices) {
    const { releaseFromMs, releaseOriginMs, ms } = cursor;
    if (releaseFromMs < 0) continue;
    const vertices = slot.releaseTrace(
      spanMs,
      releaseFromMs,
      releaseOriginMs,
      ms,
      pitch,
    );
    strokeTrace(ctx, plot, vertices, voiceColor(alpha));
  }

  const release = slot.releaseTrace(spanMs, 0, 0, spanMs);
  const releaseColor = withAlpha(colorOf("release_rate"), RELEASE_ALPHA);
  fillTrace(ctx, plot, release, releaseColor);
  const held = slot.heldTrace(spanMs, spanMs);
  ctx.lineWidth = LINE_WIDTH;
  for (const { key, first, count } of held.runs) {
    strokeTrace(ctx, plot, held.vertices, colorOf(key), first, count);
  }
  ctx.lineWidth = 1;

  // TL and SL are levels, so they light up as a rule across the graph.
  ctx.strokeStyle = accent;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  if (highlight.has("total_level")) levelRule(ctx, plot, peakOut);
  if (highlight.has("sustain_level")) levelRule(ctx, plot, sustainOut);
  ctx.stroke();
  ctx.setLineDash([]);

  for (const { cursor, alpha } of voices) {
    if (!cursor.cursorOnAxis) continue;
    ctx.strokeStyle = withAlpha(accent, alpha);
    ctx.beginPath();
    const x = crisp(xOf(plot, cursor.ms), plot.max.x);
    ctx.moveTo(x, plot.min.y);
    ctx.lineTo(x, plot.max.y);
    ctx.stroke();
  }

  if (warning) drawWarning(ctx, plot, warning);
}
