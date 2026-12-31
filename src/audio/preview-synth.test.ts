import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mmlVolumeToTlAttenuation, PreviewSynth } from './preview-synth';

const posted: string[] = [];
vi.mock('./player-node', () => ({
  postPlayerCommand: vi.fn(),
  setPreviewState: (command: { type: string; data?: ArrayBuffer; mode?: number }) =>
    posted.push(`${command.type} ${command.data ? new Uint8Array(command.data)[0] : command.mode}`),
}));

describe('mmlVolumeToTlAttenuation', () => {
  it('matches ctrmml coarse volume attenuation for v0-v15', () => {
    expect(
      Array.from({ length: 16 }, (_, volume) =>
        mmlVolumeToTlAttenuation(volume),
      ),
    ).toEqual([
      42, 40, 37, 34, 32, 29, 26, 24,
      21, 18, 16, 13, 10, 8, 5, 2,
    ]);
    expect(mmlVolumeToTlAttenuation(16)).toBe(2);
  });

  it('is the volume of a fine one', () => {
    expect([-1, 0, 20, 200].map((volume) => mmlVolumeToTlAttenuation(volume, true)))
      .toEqual([0, 0, 20, 127]);
  });
});

describe('PreviewSynth', () => {
  const fm = (first: number) => [first, ...Array<number>(29).fill(0)];
  let synth: PreviewSynth;

  beforeEach(async () => {
    synth = new PreviewSynth();
    await synth.init();
    posted.length = 0;
  });

  it('loads an instrument again only when another one took its place', () => {
    synth.loadFmInstrument(fm(1));
    synth.loadFmInstrument(fm(1));
    synth.loadFmInstrument(fm(2));
    synth.loadFmInstrument(fm(1));
    expect(posted.filter((command) => command.startsWith('previewLoad'))).toEqual([
      'previewLoadFm 1', 'previewLoadFm 2', 'previewLoadFm 1',
    ]);
  });

  it('sets the mode of an envelope that is already loaded', () => {
    synth.loadPsgEnvelope([15], 1);
    synth.loadPsgEnvelope([15]);
    expect(posted).toEqual(['previewLoadPsg 15', 'previewMode 3', 'previewMode 1']);
  });
});
