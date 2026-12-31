/** An operator's envelope graph on its canvas, with the handles it is dragged
 * by. */

import { fmPitchForMidi, mmlNoteName, type FmPitch } from "../audio/fm-pitch";
import {
  HANDLE_NONE,
  type EnvelopeKey,
  type EnvelopeSlot,
  type EnvelopeValues,
  type VoiceCursor,
  type Ym2612EgModule,
} from "../wasm/ym2612-eg";
import type { FmOperator } from "../wasm/ym2612-module";
import { beginCanvasFrame } from "./canvas";
import { approachSpanMs } from "./envelope-axis";
import {
  drawEnvelopeGraph,
  drawEnvelopeHandles,
  plotAreaFor,
  type DrawnVoice,
} from "./fm-envelope-graph";

/** What a graph reads from the panel, and what it tells it. */
export interface EnvelopeEditorHost {
  /** Null while the module loads, which the first call starts; `sync` is called
   * when it is there. */
  eg(): Ym2612EgModule | null;
  operator(): FmOperator | null;
  voices(): DrawnVoice[];
  readOnly(): boolean;
  /** The note the axis is drawn at, as a MIDI number. */
  referenceNote(): number;
  /** The axis has somewhere to go: call `advanceAxis` every frame. */
  requestFrame(): void;
  /** A handle standing for `key` is pointed at, or no longer. */
  onPoint(key: EnvelopeKey, pointed: boolean): void;
  /** Write what a drag asks for; false if the operator has it already. */
  onDrag(values: EnvelopeValues): boolean;
  onCommit(): void;
}

export class EnvelopeEditor {
  readonly canvas = document.createElement("canvas");

  protected readonly host: EnvelopeEditorHost;
  protected readonly highlight = new Set<EnvelopeKey>();
  protected isCarrier = false;
  /** The curves, from the first `sync` to the next `reset`. */
  private slot: EnvelopeSlot | null = null;
  private hovered = HANDLE_NONE;
  /** Where the held handle was grabbed, and whether it has changed anything. */
  private drag: { x: number; y: number; edited: boolean } | null = null;
  /** The axis as drawn, on its way to the one the curve asks for. */
  private spanMs = 0;
  /** The width last drawn at, in CSS pixels. */
  private plotWidth = 1;
  /** `sync` has been called since the last frame of the axis. */
  private synced = false;

  constructor(host: EnvelopeEditorHost) {
    this.host = host;
    const { canvas } = this;
    canvas.className = "fm-editor-envelope-canvas";
    canvas.addEventListener("pointerdown", (e) => this.startDrag(e));
    canvas.addEventListener("pointermove", (e) => {
      if (this.drag) this.dragTo(e);
      else this.setHovered(this.handleAt(e));
    });
    canvas.addEventListener("pointerleave", () => {
      if (!this.drag) this.setHovered(HANDLE_NONE);
    });
    canvas.addEventListener("pointerup", (e) => this.endDrag(e));
    canvas.addEventListener("pointercancel", (e) => this.endDrag(e));
  }

  /** Take the curve the registers describe, then draw it. */
  sync(): void {
    const op = this.host.operator();
    const eg = op && this.host.eg();
    if (!eg) return;
    this.slot ??= new eg.EnvelopeSlot();
    this.takeCurve();
    this.synced = true;
    // The first curve is drawn on the axis it asks for; a later one is reached
    // over the frames that follow.
    if (this.spanMs === 0) this.spanMs = this.targetSpanMs();
    this.requestAxisFrame();
    this.redraw();
  }

  /** Let the curves go; the next drawing takes new ones. */
  reset(): void {
    this.slot?.delete();
    this.slot = null;
    this.spanMs = 0;
  }

  redraw(): void {
    if (!this.slot) {
      this.sync();
      return;
    }
    const eg = this.host.eg();
    const frame = beginCanvasFrame(this.canvas);
    if (!eg || !frame) return;
    const { ctx, width, height } = frame;
    this.plotWidth = width;
    const plot = plotAreaFor(width, height, this.spanMs);
    drawEnvelopeGraph(ctx, plot, eg.gridStepMs(this.spanMs), {
      slot: this.slot,
      highlight: this.highlight,
      voices: this.host.voices(),
      noteLabel: mmlNoteName(this.host.referenceNote()),
      isCarrier: this.isCarrier,
    });
    if (this.host.readOnly()) return;
    drawEnvelopeHandles(ctx, eg, this.slot.handles(plot), this.highlight);
  }

  /** One frame of the axis; true until it is as wide as the curve asks. A held
   * handle stops it, because the pointer is measured against it. */
  advanceAxis(dtMs: number): boolean {
    const target = this.targetSpanMs();
    if (this.drag || this.spanMs === target) return false;
    const pixelMs = target / this.plotWidth;
    this.spanMs = approachSpanMs(this.spanMs, target, dtMs, pixelMs);
    // Setting the same registers twice builds a curve that was put off, which
    // is too slow for every frame of a slider's drag.
    if (!this.synced) this.takeCurve();
    this.synced = false;
    return true;
  }

  /** Where a voice is on this envelope; null while its curve is being built. */
  cursor(
    pitch: FmPitch,
    sinceOnMs: number,
    sinceOffMs: number,
  ): VoiceCursor | null {
    return (
      this.slot?.cursor(pitch, sinceOnMs, sinceOffMs, this.spanMs) ?? null
    );
  }

  setHighlight(key: EnvelopeKey, on: boolean): void {
    if (on) this.highlight.add(key);
    else this.highlight.delete(key);
    this.redraw();
  }

  setCarrier(isCarrier: boolean): void {
    if (isCarrier === this.isCarrier) return;
    this.isCarrier = isCarrier;
    this.redraw();
  }

  /** Take the curve as fine as the axis now drawn needs it. */
  private takeCurve(): void {
    const op = this.host.operator();
    if (!op) return;
    const pitch = fmPitchForMidi(this.host.referenceNote());
    this.slot?.set(op, pitch, this.spanMs);
  }

  /** The axis the curve asks for, or 0 without one. */
  private targetSpanMs(): number {
    return this.slot ? Math.max(this.slot.curve().spanMs, 1) : 0;
  }

  private requestAxisFrame(): void {
    if (!this.drag && this.spanMs !== this.targetSpanMs()) {
      this.host.requestFrame();
    }
  }

  private handleAt({ offsetX, offsetY }: PointerEvent): number {
    if (!this.slot || this.host.readOnly()) return HANDLE_NONE;
    return this.slot.nearest(offsetX, offsetY);
  }

  /** Light the handle's registers, on the curve and on their sliders. */
  private setHovered(handle: number): void {
    if (handle === this.hovered) return;
    const eg = this.host.eg();
    if (!eg) return;
    for (const key of eg.handleKeys(this.hovered)) {
      this.highlight.delete(key);
      this.host.onPoint(key, false);
    }
    for (const key of eg.handleKeys(handle)) {
      this.highlight.add(key);
      this.host.onPoint(key, true);
    }
    this.hovered = handle;
    this.canvas.style.cursor = handle === HANDLE_NONE ? "" : "grab";
    this.redraw();
  }

  private startDrag(event: PointerEvent): void {
    if (event.button > 0) return;
    const handle = this.handleAt(event);
    if (handle === HANDLE_NONE || !this.slot?.grab(handle)) return;
    this.drag = { x: event.offsetX, y: event.offsetY, edited: false };
    this.spanMs = this.targetSpanMs();
    this.takeCurve();
    this.canvas.setPointerCapture(event.pointerId);
    this.setHovered(handle);
    this.canvas.style.cursor = "grabbing";
    this.redraw();
    event.preventDefault();
  }

  private dragTo({ offsetX, offsetY }: PointerEvent): void {
    if (!this.drag || !this.slot) return;
    const { x, y } = this.drag;
    const values = this.slot.drag(offsetX - x, offsetY - y);
    if (this.host.onDrag(values)) this.drag.edited = true;
  }

  private endDrag(event: PointerEvent): void {
    if (!this.drag) return;
    const { edited } = this.drag;
    this.drag = null;
    this.requestAxisFrame();
    // The handle has usually moved out from under the pointer by now.
    this.setHovered(HANDLE_NONE);
    this.setHovered(this.handleAt(event));
    if (edited) this.host.onCommit();
  }
}
