/** A schematic of the envelope, drawn from the registers without the chip's
 * envelope generator. */

import { withAlpha } from "../theme/color-utils";
import { themeVar } from "../theme/theme";
import type { EnvelopeKey } from "../wasm/ym2612-eg";
import type { FmOperator } from "../wasm/ym2612-module";
import { beginCanvasFrame, type CanvasFrame } from "./canvas";
import { EnvelopeEditor } from "./fm-envelope-editor";
import { drawPlot, plotAreaFor, RELEASE_ALPHA } from "./fm-envelope-graph";

const ATTACK_STEPS = 20;
const MAX_ATTENUATION = 1023;

type Point = [x: number, y: number];

/** The graph with the schematic on it and no handles, voices or time axis. */
export class SchematicEnvelopeEditor extends EnvelopeEditor {
  override sync(): void {
    this.redraw();
  }

  override redraw(): void {
    const op = this.host.operator();
    const frame = op && beginCanvasFrame(this.canvas);
    if (!frame) return;
    const { ctx, width, height } = frame;
    const plot = plotAreaFor(width, height, 1);
    drawPlot(ctx, plot, this.isCarrier);
    const { min, max } = plot;
    ctx.translate(min.x, min.y);
    const inside = { ctx, width: max.x - min.x, height: max.y - min.y };
    drawSchematicEnvelope(inside, op, this.highlight);
  }
}

function drawSchematicEnvelope(
  { ctx, width, height }: CanvasFrame,
  op: FmOperator,
  highlight: ReadonlySet<EnvelopeKey>,
): void {
  const accent = themeVar("--accent");
  const line = themeVar("--text-secondary");
  const colorOf = (key: EnvelopeKey): string =>
    highlight.has(key) ? accent : line;
  const stroke = (color: string, lineWidth: number, ...points: Point[]) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.stroke();
  };

  // The chip's effective rates, with the key scale in place of the key code.
  const effective = (rate: number): number =>
    rate === 0 ? 0 : Math.min(63, rate * 2 + op.key_scale);
  const attack = effective(op.attack_rate);
  const decay = effective(op.decay_rate);
  const sustain = effective(op.sustain_rate);
  const release = Math.min(63, op.release_rate * 4 + 2 + op.key_scale);

  const yOf = (attenuation: number): number =>
    (height * Math.min(MAX_ATTENUATION, attenuation)) / MAX_ATTENUATION;
  const peak = op.total_level * 8;
  const tlY = yOf(peak);
  // SL 15 stands for 31.
  const slSteps = op.sustain_level === 15 ? 31 : op.sustain_level;
  const slY = yOf(peak + slSteps * 32);

  // A phase is as wide as the level it covers over its rate. From rate 62 the
  // attack is instant.
  const silent = attack === 0;
  const instant = attack >= 62;
  const attackWidth = silent || instant ? 0 : (height - tlY) / (attack / 2);
  const decayWidth = decay === 0 ? 0 : (slY - tlY) / (decay / 2);
  const sustainWidth = sustain === 0 ? 3 : (height - slY) / (sustain / 2);
  const releaseWidth = (height - tlY) / (release / 2);
  const heldWidth = attackWidth + decayWidth + sustainWidth;
  // The graph is `height` units wide, or as wide as a longer envelope.
  const scale = width / Math.max(height, heldWidth, releaseWidth);

  ctx.lineCap = "round";
  const top = silent ? height : tlY;
  ctx.fillStyle = withAlpha(colorOf("release_rate"), RELEASE_ALPHA);
  ctx.beginPath();
  ctx.moveTo(0, top);
  ctx.lineTo(releaseWidth * scale, height);
  ctx.lineTo(0, height);
  ctx.fill();

  const attackEnd = attackWidth * scale;
  const decayEnd = attackEnd + decayWidth * scale;
  const sustainEnd = decayEnd + sustainWidth * scale;
  const knee = silent ? height : slY;
  const end = sustain === 0 ? knee : height;
  const attackCurve: Point[] = [[0, height]];
  if (instant) attackCurve.push([0, top]);
  for (let i = 1; attackEnd > 0 && i <= ATTACK_STEPS; i++) {
    const t = i / ATTACK_STEPS;
    attackCurve.push([t * attackEnd, top + (height - top) * 1024 ** -t]);
  }
  stroke(colorOf("attack_rate"), 2, ...attackCurve);
  stroke(colorOf("decay_rate"), 2, [attackEnd, top], [decayEnd, knee]);
  stroke(colorOf("sustain_rate"), 2, [decayEnd, knee], [sustainEnd, end]);
  stroke(line, 1, [sustainEnd, end], [width, end]);

  ctx.setLineDash([3, 3]);
  if (highlight.has("total_level")) stroke(accent, 1, [0, tlY], [width, tlY]);
  if (highlight.has("sustain_level")) stroke(accent, 1, [0, slY], [width, slY]);
}
