import { beforeAll, describe, expect, it } from 'vitest';
import {
  INSTRUMENT_EXTENSIONS,
  PATCH_SAVE_FORMATS,
  PATCH_TARGET_FORMATS,
} from './instrument-formats';
import { installYm2612 } from './built-module.test-util';
import {
  convertInstrument,
  convertPatch,
  libraryVersion,
  listFormats,
  parseFmMml,
  serializeFmMml,
  type Ym2612FormatInfo,
} from './ym2612-module';

/**
 * Parity between the hand-written format lists and the ym2612_format library,
 * plus a conversion round trip over the built module.
 */

const MML_PATCH = [
  '@1 fm ; organ.dmp',
  '; ALG  FB',
  '    7   4',
  ';  AR  DR  SR  RR  SL  TL  KS  ML  DT SSG',
  '   31  12   0   5   3   9   0   1   3   0 ; OP1',
  '   31   0   0   5   0  22   0   8   2   0 ; OP2',
  '   31   0   0   5   0  12   0   4   1   0 ; OP3',
  '   31   0   0   5   0   7   0   2   0   0 ; OP4',
  '',
].join('\n');

let formats: Ym2612FormatInfo[];

beforeAll(async () => {
  installYm2612();
  formats = await listFormats();
});

/** Formats megamml imports as instrument files: everything readable but mml. */
function readableInstrumentFormats(): Ym2612FormatInfo[] {
  return formats.filter((f) => f.can_read && f.format !== 'mml');
}

describe('instrument format lists', () => {
  it('reports a library version', async () => {
    await expect(libraryVersion()).resolves.toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('covers every readable extension except mml', () => {
    const expected = readableInstrumentFormats()
      .flatMap((f) => f.extensions)
      .map((ext) => `.${ext}`)
      .sort();
    expect([...INSTRUMENT_EXTENSIONS].sort()).toEqual(expected);
  });

  it('classifies no text format as an instrument except opm', () => {
    const text = readableInstrumentFormats().filter((f) => f.is_text);
    expect(text.map((f) => f.format)).toEqual(['opm']);
  });

  it('offers every writable format as a conversion target', () => {
    const expected = formats.filter((f) => f.can_write).map((f) => f.format).sort();
    expect([...PATCH_TARGET_FORMATS].sort()).toEqual(expected);
  });

  it('only saves patches to conversion targets', () => {
    for (const format of PATCH_SAVE_FORMATS) {
      expect(PATCH_TARGET_FORMATS).toContain(format);
    }
  });
});

describe('instrument conversion', () => {
  it('parses MML to a patch and back', async () => {
    const patch = await parseFmMml(MML_PATCH);
    expect(patch?.instrument.algorithm).toBe(7);
    expect(patch?.instrument.feedback).toBe(4);

    const mml = await serializeFmMml(patch!);
    expect(mml).toContain('@1 fm');
    expect(mml).toContain('    7   4');
  });

  it('converts MML to a binary format and reads it back', async () => {
    const dmp = await convertPatch(
      new TextEncoder().encode(MML_PATCH), 'input.mml', 'dmp',
    );
    expect(dmp.byteLength).toBeGreaterThan(0);

    const result = await convertInstrument(dmp, 'organ.dmp');
    expect(result.error).toBeUndefined();
    expect(result.patches).toHaveLength(1);
    expect(result.patches?.[0].mml).toContain('    7   4');
    expect(result.patches?.[0].has_macros).toBe(false);
  });

  it('reports the library error message', async () => {
    const result = await convertInstrument(new Uint8Array(0), 'empty.dmp');
    expect(result.patches).toBeUndefined();
    expect(result.error).toBeTruthy();

    await expect(
      convertPatch(new Uint8Array(0), 'empty.dmp', 'tfi'),
    ).rejects.toThrow();
  });
});
