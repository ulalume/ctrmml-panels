/**
 * The ym2612_format module: instrument conversion and the envelope graph.
 * Loaded on demand, to keep the start of the page small.
 */

import { assetUrl, ym2612WasmUrl } from '../asset-urls';
import { moduleLoader, withScratch, type EmscriptenModule } from './emscripten';
import type { PatchTargetFormat } from './instrument-formats';
import type { Ym2612EgModule } from './ym2612-eg';

/**
 * The library's C API (include/ym2612_format/c_api.h) plus the envelope
 * generator. Every pointer the conversion calls return is malloc'd by the
 * library and must be released with `_ym2612_free`.
 */
export interface Ym2612Module extends EmscriptenModule, Ym2612EgModule {
  _ym2612_version(): number;
  _ym2612_formats_json(): number;
  _ym2612_parse_json(
    data: number, size: number, name: number, format: number, error: number,
  ): number;
  _ym2612_convert(
    data: number, size: number, name: number, format: number, index: number,
    targetFormat: number, outSize: number, error: number,
  ): number;
  _ym2612_free(ptr: number): void;
}

export const loadYm2612Module = moduleLoader<Ym2612Module>(
  'createYm2612Module', () => assetUrl('ym2612Js'), ym2612WasmUrl,
);

/** Decode a library-owned C string and release it. */
function takeString(mod: Ym2612Module, ptr: number): string {
  const value = mod.UTF8ToString(ptr);
  mod._ym2612_free(ptr);
  return value;
}

/** Decode and release the message left in an error slot, if any. */
function takeError(mod: Ym2612Module, slot: number, fallback: string): string {
  const ptr = mod.HEAPU32[slot >> 2];
  return (ptr && takeString(mod, ptr)) || fallback;
}

/**
 * Parse `data` and serialize patch 0 to `targetFormat`.
 * `format` forces the source format; null lets `name`'s extension decide.
 * Throws with the library's message on failure.
 */
function convertBytes(
  mod: Ym2612Module,
  data: Uint8Array,
  name: string,
  format: string | null,
  targetFormat: string,
): Uint8Array {
  return withScratch(mod, (scratch) => {
    const size = scratch.slot();
    const error = scratch.slot();
    const ptr = mod._ym2612_convert(
      scratch.bytes(data), data.byteLength, scratch.string(name),
      format === null ? 0 : scratch.string(format), 0, scratch.string(targetFormat),
      size, error,
    );
    if (!ptr) throw new Error(takeError(mod, error, 'patch conversion failed'));
    const bytes = mod.HEAPU8.slice(ptr, ptr + mod.HEAPU32[size >> 2]);
    mod._ym2612_free(ptr);
    return bytes;
  });
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export interface InstrumentPatch {
  name: string;
  mml: string | null;
  has_macros: boolean;
}

export interface ConvertInstrumentResult {
  patches?: InstrumentPatch[];
  error?: string;
}

/** One entry of the library's format table. */
export interface Ym2612FormatInfo {
  /** Canonical format name, equal to the primary extension. */
  format: string;
  /** Human-readable format name. */
  name: string;
  /** Primary extension, without a leading dot. */
  extension: string;
  /** Primary extension followed by any aliases (e.g. `["vgm", "vgz"]`). */
  extensions: string[];
  can_read: boolean;
  can_write: boolean;
  /** True for text formats (mml, opm). */
  is_text: boolean;
}

/** The library's format table. */
export async function listFormats(): Promise<Ym2612FormatInfo[]> {
  const mod = await loadYm2612Module();
  return JSON.parse(takeString(mod, mod._ym2612_formats_json())) as Ym2612FormatInfo[];
}

/** Version of the linked ym2612_format library (e.g. `"0.3.0"`). */
export async function libraryVersion(): Promise<string> {
  const mod = await loadYm2612Module();
  return mod.UTF8ToString(mod._ym2612_version());
}

export interface FmOperator {
  attack_rate: number;                  // 0-31
  decay_rate: number;                   // 0-31
  sustain_rate: number;                 // 0-31
  release_rate: number;                 // 0-15
  sustain_level: number;                // 0-15
  total_level: number;                  // 0-127
  key_scale: number;                    // 0-3
  multiple: number;                     // 0-15
  detune: number;                       // 0-7 (hardware register encoding)
  ssg_type_envelope_control: number;    // 0-7
  ssg_enable: boolean;
  amplitude_modulation_enable: boolean;
}

export interface FmPatch {
  name: string;
  channel: {
    amplitude_modulation_sensitivity: number;
    frequency_modulation_sensitivity: number;
  };
  instrument: {
    algorithm: number;   // 0-7
    feedback: number;    // 0-7
    operators: [FmOperator, FmOperator, FmOperator, FmOperator];
  };
  macros?: unknown;
}

/**
 * Parse an MML instrument block text to a structured FmPatch via WASM.
 * Returns null if parsing fails.
 */
export async function parseFmMml(mmlText: string): Promise<FmPatch | null> {
  const mod = await loadYm2612Module();
  try {
    const gin = convertBytes(mod, encoder.encode(mmlText), 'input.mml', 'mml', 'gin');
    return JSON.parse(decoder.decode(gin)) as FmPatch;
  } catch {
    return null;
  }
}

/**
 * Serialize a structured FmPatch back to MML text via WASM.
 * Returns null if serialization fails.
 */
export async function serializeFmMml(patch: FmPatch): Promise<string | null> {
  const mod = await loadYm2612Module();
  try {
    const json = encoder.encode(JSON.stringify(patch));
    return decoder.decode(convertBytes(mod, json, 'input.gin', 'gin', 'mml'));
  } catch {
    return null;
  }
}

/**
 * Convert any supported patch representation (binary or text) to the requested
 * target format via the ym2612_format WASM module.
 *
 * The source format is auto-detected; `filename` provides an extension hint
 * (pass a pseudo-name like `input.mml` for raw MML text). Only the first patch
 * in a multi-patch source is converted.
 *
 * Throws with the library's error message on failure.
 */
export async function convertPatch(
  data: Uint8Array,
  filename: string,
  targetFormat: PatchTargetFormat,
): Promise<Uint8Array> {
  const mod = await loadYm2612Module();
  return convertBytes(mod, data, filename, null, targetFormat);
}

/** Read the patches of an instrument file, each as MML text. */
export async function convertInstrument(
  fileData: Uint8Array,
  filename: string,
): Promise<ConvertInstrumentResult> {
  const mod = await loadYm2612Module();
  return withScratch(mod, (scratch) => {
    const error = scratch.slot();
    const json = mod._ym2612_parse_json(
      scratch.bytes(fileData), fileData.byteLength, scratch.string(filename), 0, error,
    );
    if (!json) return { error: takeError(mod, error, 'instrument conversion failed') };
    const { patches } = JSON.parse(takeString(mod, json)) as { patches: InstrumentPatch[] };
    return { patches: patches.map(({ name, mml, has_macros }) => ({ name, mml, has_macros })) };
  });
}
