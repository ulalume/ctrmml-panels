/** The notes sounding on the FM editor's envelope graphs. */

import { fmPitchForMidi, type FmPitch } from "../audio/fm-pitch";
import { SAMPLE_RATE } from "../audio/timing";
import type { VoiceCursor, Ym2612EgModule } from "../wasm/ym2612-eg";
import type { EnvelopeEditor } from "./fm-envelope-editor";
import type { DrawnVoice } from "./fm-envelope-graph";

/** The voices of the preview synth: a seventh note-on steals the oldest. */
const MAX_VOICES = 6;
/** How much fainter each older voice is drawn. */
const RECENCY_FALLOFF = 0.65;
/** Below this a voice is not worth the draw calls. */
const MIN_ALPHA = 0.02;
const MS_PER_FRAME = 1000 / SAMPLE_RATE;

interface Voice {
  midi: number;
  pitch: FmPitch;
  onFrame: number;
  offFrame: number | null;
  /** Where the note is on each graph; kept as it was once it has finished. */
  cursors: Map<EnvelopeEditor, VoiceCursor>;
}

export class FmVoices {
  /** Newest first. */
  private voices: Voice[] = [];

  noteOn(midi: number, transpose: number, atFrame: number): void {
    const voice: Voice = {
      midi,
      pitch: fmPitchForMidi(midi, transpose),
      onFrame: atFrame,
      offFrame: null,
      cursors: new Map(),
    };
    const others = this.voices.filter((other) => other.midi !== midi);
    this.voices = [voice, ...others].slice(0, MAX_VOICES);
  }

  noteOff(midi: number, atFrame: number): void {
    const voice = this.voices.find((voice) => voice.midi === midi);
    if (voice) voice.offFrame ??= atFrame;
  }

  clear(): void {
    this.voices = [];
  }

  /** The voices to draw on a graph, oldest first, so the newest is on top. */
  drawnOn(graph: EnvelopeEditor): DrawnVoice[] {
    const drawn: DrawnVoice[] = [];
    this.voices.forEach(({ pitch, cursors }, age) => {
      const cursor = cursors.get(graph);
      if (!cursor) return;
      const alpha = RECENCY_FALLOFF ** age * cursor.fade;
      if (alpha >= MIN_ALPHA) drawn.unshift({ pitch, cursor, alpha });
    });
    return drawn;
  }

  /** Move every voice on `graphs` to where it is at `playedFrame`, which is
   * negative when nothing plays; true while any of them moves. */
  advance(
    eg: Ym2612EgModule,
    graphs: EnvelopeEditor[],
    playedFrame: number,
  ): boolean {
    if (playedFrame < 0) this.clear();
    const msSince = (frame: number): number =>
      (playedFrame - frame) * MS_PER_FRAME;
    let moving = false;
    eg.beginEnvelopeFrame();
    this.voices = this.voices.filter((voice) => {
      const { pitch, onFrame, offFrame, cursors } = voice;
      const sinceOff = offFrame === null ? -1 : msSince(offFrame);
      if (eg.voiceExpired(sinceOff)) return false;
      for (const graph of graphs) {
        if (cursors.get(graph)?.finished) continue;
        const cursor = graph.cursor(pitch, msSince(onFrame), sinceOff);
        if (cursor) cursors.set(graph, cursor);
        if (!cursor?.finished) moving = true;
      }
      return true;
    });
    return moving;
  }
}
