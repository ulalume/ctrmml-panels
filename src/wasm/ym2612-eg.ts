/** The envelope-graph side of the ym2612 module, as
 * `wasm-ym2612/src/eg_exports.cpp` binds it. */

import type { FmPitch } from "../audio/fm-pitch";
import type { FmOperator } from "./ym2612-module";

/** The registers an envelope is drawn and dragged by. */
export type EnvelopeKey =
  | "total_level"
  | "attack_rate"
  | "decay_rate"
  | "sustain_level"
  | "sustain_rate"
  | "release_rate";

/** Attenuation at the bottom of the graph; 0, full volume, is at the top. */
export const FULL_SCALE = 1023;
/** What `nearest` answers for a pointer on none of the four handles. */
export const HANDLE_NONE = 4;

export interface EnvelopeCurve {
  /** The width of time axis the curve asks for. */
  spanMs: number;
  /** Output attenuation at full volume (TL * 8). */
  peakOut: number;
  /** Output attenuation the decay aims at (SL + TL). */
  sustainOut: number;
  /** Empty when there is none. */
  warning: string;
}

/** Where a sounding voice is on its own envelope. */
export interface VoiceCursor {
  /** x on the time axis; past its end for a voice that has outrun it. */
  ms: number;
  /** Where on the release trace the voice's release begins, and where on the
   * axis that is drawn; both negative while the key is down. */
  releaseFromMs: number;
  releaseOriginMs: number;
  heldToMs: number;
  /** The note draws on the reference curve, so it needs no ghost of its own. */
  sharesReference: boolean;
  /** 1 while the voice can be heard, falling to 0 over the fade once silent. */
  fade: number;
  /** Released and faded out: nothing of it shows on this graph again. */
  finished: boolean;
  cursorOnAxis: boolean;
}

export interface HeldTrace {
  /** {ms, out} of each vertex in turn. */
  vertices: Float64Array;
  /** The `count` vertices from `first` that `key` shapes; neighbours share
   * one. */
  runs: { key: EnvelopeKey; first: number; count: number }[];
}

/** The plot the graph is drawn on, in CSS pixels. */
export interface PlotArea {
  min: { x: number; y: number };
  max: { x: number; y: number };
  spanMs: number;
}

export interface EnvelopeHandle {
  /** False for a handle that cannot be dragged honestly: not drawn, not hit. */
  shown: boolean;
  x: number;
  y: number;
}

export type EnvelopeValues = Partial<Record<EnvelopeKey, number>>;

/**
 * One operator's curves and handles; every other call needs a `set` first.
 * A trace is the reference curve's, or a note's, which is empty until `cursor`
 * has built it. Its vertices are a view of the heap, good until the next call
 * into the module.
 */
export interface EnvelopeSlot {
  /** `minSpanMs` is the axis being drawn. An expensive rebuild can be put off:
   * then the curve stays as it is until the same registers are set again. */
  set(op: FmOperator, pitch: FmPitch, minSpanMs: number): void;
  curve(): EnvelopeCurve;
  /** Null while the note's curve is still to be built. */
  cursor(
    note: FmPitch,
    sinceOnMs: number,
    sinceOffMs: number,
    spanMs: number,
  ): VoiceCursor | null;
  heldTrace(spanMs: number, toMs: number, note?: FmPitch): HeldTrace;
  /** The release entered at `fromMs`, drawn from `originMs` to `toMs`. */
  releaseTrace(
    spanMs: number,
    fromMs: number,
    originMs: number,
    toMs: number,
    note?: FmPitch,
  ): Float64Array;
  /** Lay the four handles out, for `nearest` and `grab` to answer against. */
  handles(plot: PlotArea): EnvelopeHandle[];
  nearest(x: number, y: number): number;
  /** False for a handle that is not shown. */
  grab(handle: number): boolean;
  /** What the pointer's travel since the grab asks the registers for. */
  drag(dx: number, dy: number): EnvelopeValues;
  /** Free the slot's memory. */
  delete(): void;
}

export interface Ym2612EgModule {
  EnvelopeSlot: new () => EnvelopeSlot;
  /** Once per animation frame: refills the voice-curve build budget. */
  beginEnvelopeFrame(): void;
  /** Whether a note let go `sinceOffMs` ago (negative while held) is gone. */
  voiceExpired(sinceOffMs: number): boolean;
  gridStepMs(spanMs: number): number;
  /** The registers a handle sets, across then down. */
  handleKeys(handle: number): EnvelopeKey[];
}
