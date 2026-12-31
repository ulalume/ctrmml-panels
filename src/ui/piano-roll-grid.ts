/** The background of the piano roll: rows, octave labels, beats and measures. */

import type { TimeSignature } from "../wasm/lang-core";
import { themeVar } from "../theme/theme";
import type { CanvasFrame } from "./canvas";

/** Width of the octave labels at the left edge, in pixels. */
export const KEY_LABEL_WIDTH = 32;

/** The top row, o8 a; the bottom one is note 0, o1 c. */
export const NOTE_MAX = 93;

const BLACK_KEYS = [1, 3, 6, 8, 10];

export interface RollView {
  /** Pixels per tick and per semitone. */
  xScale: number;
  yScale: number;
  scrollLeft: number;
  scrollTop: number;
}

export function drawPitchGrid(
  { ctx, width, height }: CanvasFrame,
  { yScale, scrollTop }: RollView,
): void {
  ctx.font = "9px monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (let note = 0; note <= NOTE_MAX; note++) {
    const top = (NOTE_MAX - note) * yScale - scrollTop;
    const bottom = top + yScale;
    if (bottom < 0 || top > height) continue;
    const isC = note % 12 === 0;

    ctx.strokeStyle = themeVar(
      isC ? "--piano-roll-pitch-line-c" : "--piano-roll-pitch-line",
    );
    ctx.lineWidth = isC ? 1 : 0.5;
    ctx.beginPath();
    ctx.moveTo(KEY_LABEL_WIDTH, bottom);
    ctx.lineTo(width, bottom);
    ctx.stroke();

    ctx.fillStyle = themeVar(
      BLACK_KEYS.includes(note % 12)
        ? "--piano-roll-black-key-overlay"
        : "--piano-roll-white-key-overlay",
    );
    ctx.fillRect(KEY_LABEL_WIDTH, top, width - KEY_LABEL_WIDTH, yScale);

    const center = top + yScale / 2;
    if (isC && center >= 0 && center <= height) {
      ctx.fillStyle = themeVar("--piano-roll-key-label-text");
      ctx.fillText(`C${note / 12 + 1}`, KEY_LABEL_WIDTH - 3, center);
    }
  }
}

/** Pixels between lines, below which they are left out. */
const MIN_LINE_GAP = 2;

/**
 * Beat and measure lines up to `totalTicks`; without a signature, beats only.
 * Where beats are too close, there are only measures.
 */
export function drawTimeGrid(
  { ctx, width, height }: CanvasFrame,
  { xScale, scrollLeft }: RollView,
  ppqn: number,
  timeSignature: TimeSignature | null,
  totalTicks: number,
): void {
  if (ppqn <= 0) return;
  const beatTicks = timeSignature
    ? (ppqn * 4) / timeSignature.denominator
    : ppqn;
  const measureBeats = timeSignature?.numerator ?? 1;
  const isFine = beatTicks * xScale >= MIN_LINE_GAP;
  const step = isFine ? 1 : measureBeats;
  if (step * beatTicks * xScale < MIN_LINE_GAP) return;
  const firstBeat = Math.ceil(scrollLeft / xScale / beatTicks / step) * step;
  for (let beat = firstBeat; beat * beatTicks <= totalTicks; beat += step) {
    const x = KEY_LABEL_WIDTH + beat * beatTicks * xScale - scrollLeft;
    if (x > width) break;
    const isMeasure = timeSignature && beat % measureBeats === 0;
    ctx.strokeStyle = themeVar(
      isMeasure
        ? "--piano-roll-grid-line-measure"
        : "--piano-roll-grid-line-beat",
    );
    ctx.lineWidth = isMeasure ? 1 : 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
}
