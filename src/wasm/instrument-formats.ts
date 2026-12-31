/**
 * Instrument formats provided by the ym2612_format WASM module.
 *
 * `instrument-formats.test.ts` checks these lists against the module's own
 * `listFormats()` table, so a library that gains or drops a format fails the
 * test instead of silently diverging.
 */

/**
 * Extensions (lowercase, dotted) classified as instrument files.
 *
 * Every readable format of the library except `mml`, which megamml owns as its
 * source language and classifies as `mml`, not `instrument`.
 */
export const INSTRUMENT_EXTENSIONS = [
  '.dmp', '.fui', '.fur', '.gin', '.rym2612', '.dmf', '.ginpkg',
  '.tfi', '.opm', '.vgi', '.eif', '.spat', '.tyi', '.y12', '.dat', '.ins',
  '.vgm', '.vgz',
] as const;

const INSTRUMENT_EXTENSION_SET: ReadonlySet<string> = new Set(INSTRUMENT_EXTENSIONS);

/** True for a lowercase dotted extension of an instrument file. */
export function isInstrumentExtension(ext: string): boolean {
  return INSTRUMENT_EXTENSION_SET.has(ext);
}

/** Formats a patch can be serialized to. */
export const PATCH_TARGET_FORMATS = [
  'dmp', 'fui', 'tfi', 'gin', 'mml', 'vgi', 'eif', 'spat', 'tyi', 'y12',
] as const;

export type PatchTargetFormat = (typeof PATCH_TARGET_FORMATS)[number];

/** Target formats offered by the save-patch dialog. */
export const PATCH_SAVE_FORMATS = [
  'dmp', 'fui', 'tfi', 'vgi', 'eif', 'spat', 'tyi', 'y12',
] as const;

export type PatchSaveFormat = (typeof PATCH_SAVE_FORMATS)[number];
