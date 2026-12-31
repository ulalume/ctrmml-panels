/**
 * The ctrmml language core (Rust, built into `dist`). Positions are
 * 0-based lines and UTF-16 characters unless a name says otherwise.
 */

import { langCoreUrl } from "../asset-urls";
import init, * as core from "../../dist/ctrmml_lang_wasm.js";
import type {
  AllDocs,
  InitInput,
  LeadingTrackSpan,
  TimeSignature,
} from "../../dist/ctrmml_lang_wasm.js";

export {
  buildPreviewMml,
  checkReportToDiagnostics,
  codeLens,
  completionPlan,
  completionResolve,
  cursorContext,
  definitionAt,
  documentSymbols,
  extractInstrumentBlock,
  fillMeasureEdit,
  fillMeasurePlan,
  freeInstrumentNumber,
  hoverAt,
  instruments,
  metaValues,
  noteSong,
  pcmPaths,
  previewNoteAt,
  psgTokens,
  readPcm,
  readTwoOp,
  renumberInstrument,
  scanTimeSignature,
  setMetaValues,
  transpose,
  utf16Column,
  writePcm,
  writeTwoOp,
} from "../../dist/ctrmml_lang_wasm.js";
export type {
  ArpeggioPattern,
  CompletionSettings,
  CoreCompletionList,
  CoreItemKind,
  CoreTextEdit,
  DataPayload,
  DataRequest,
  DocEntry,
  EditRange,
  ExtractedBlock,
  FmPatchData,
  InstrumentType,
  PcmDefinition,
  PsgToken,
  TimeSignature,
  TwoOpDefinition,
} from "../../dist/ctrmml_lang_wasm.js";

let initPromise: Promise<unknown> | null = null;

/**
 * Load the module once, before any other call here; after a failure the next
 * call tries again. Node passes the bytes, which `fetch()` cannot read there.
 */
export async function initLangCore(
  wasmInput: InitInput | undefined = langCoreUrl(),
): Promise<void> {
  initPromise ??= init(wasmInput && { module_or_path: wasmInput }).catch(
    (error: unknown) => {
      initPromise = null;
      throw error;
    },
  );
  await initPromise;
}

/**
 * The 1-based byte column ctrmml-cmd counts for the 1-based editor
 * (UTF-16) `column` of `line`.
 */
export function compilerColumn(line: string, column: number): number {
  return core.byteColumn(line, Math.max(0, column - 1)) + 1;
}

let loadedDocs: AllDocs | null = null;

export const docs = (): AllDocs => (loadedDocs ??= core.docs());

/** What `scanTimeSignature` gives without a `#timesig`. */
export const DEFAULT_TIME_SIGNATURE: TimeSignature = {
  numerator: 4,
  denominator: 4,
};

/** The tracks a line's leading selector names; empty without one. */
export const leadingTracks = (line: string): LeadingTrackSpan[] =>
  core.parseLeadingTrackSelector(line)?.spans ?? [];
