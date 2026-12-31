/** Preview synthesizer — plays notes using the cursor's active instrument. */

import { postPlayerCommand, setPreviewState } from './player-node';

/** The YM2612 TL attenuation of a `v` volume or, when `isFine`, of a `V` one. */
export function mmlVolumeToTlAttenuation(volume: number, isFine = false): number {
  const steps = 15 - Math.min(15, volume);
  const attenuation = isFine ? volume : 2 + steps * 3 - Math.floor(steps / 3);
  return Math.min(127, Math.max(0, attenuation));
}

/**
 * The preview synth of the player worklet. Calls become commands to it;
 * instrument and mode settings are kept for a worklet created later.
 */
export class PreviewSynth {
  private initialized = false;
  private loadedInstrument = '';

  async init(): Promise<void> {
    if (this.initialized) return;
    setPreviewState({ type: 'previewInit' });
    this.initialized = true;
  }

  /** Load FM instrument from MDSDRV 30-byte binary data. */
  loadFmInstrument(data: number[]): void {
    if (data.length < 30) return;
    this.load('previewLoadFm', data, 0);
  }

  /** Load PSG envelope from compiled MDSDRV binary data. */
  loadPsgEnvelope(data: number[], noiseMode?: number): void {
    if (data.length === 0) return;
    this.load('previewLoadPsg', data, noiseMode === undefined ? 1 : noiseMode + 2);
  }

  /** Loading ends the sounding notes, so the instrument already loaded is left alone. */
  private load(type: 'previewLoadFm' | 'previewLoadPsg', data: number[], mode: number): void {
    if (!this.initialized) return;
    const instrument = `${type}:${data}`;
    if (instrument !== this.loadedInstrument) {
      setPreviewState({ type, data: new Uint8Array(data).buffer });
      this.loadedInstrument = instrument;
    }
    this.setMode(mode);
  }

  noteOn(midiNote: number, velocity = 100): void {
    if (!this.initialized) return;
    postPlayerCommand({ type: 'noteOn', note: midiNote, velocity });
  }

  noteOnAttenuation(midiNote: number, tlAttenuation: number): void {
    if (!this.initialized) return;
    postPlayerCommand({ type: 'noteOnAttenuation', note: midiNote, attenuation: tlAttenuation });
  }

  noteOff(midiNote: number): void {
    if (!this.initialized) return;
    postPlayerCommand({ type: 'noteOff', note: midiNote });
  }

  /**
   * Set mode: 0=FM, 1=PSG tone, 2=PSG noise(mode0), 3=PSG noise(mode1),
   * 4=PSG noise(mode2). The synth ignores the mode it is already in.
   */
  setMode(mode: number): void {
    if (!this.initialized) return;
    setPreviewState({ type: 'previewMode', mode });
  }

  /** Set FM operator mask for key-on (4 bits: bit0=OP1..bit3=OP4). */
  setFmOpMask(mask: number): void {
    if (!this.initialized) return;
    setPreviewState({ type: 'previewOpMask', mask: mask & 0x0f });
  }

  /**
   * Monophonic preview: a new note takes over the voice and cuts the previous
   * one. The synth ignores the setting it already has.
   */
  setMono(mono: boolean): void {
    if (!this.initialized) return;
    setPreviewState({ type: 'previewMono', mono });
  }

  allNotesOff(): void {
    if (!this.initialized) return;
    postPlayerCommand({ type: 'allNotesOff' });
  }
}
