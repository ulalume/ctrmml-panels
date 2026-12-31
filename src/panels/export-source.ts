/** What the export view asks its app. Songs are named by their paths in the tree. */

export const EXPORT_FORMATS = [
  ["vgm", "VGM"],
  ["wav", "WAV"],
  ["rom", "Genesis ROM"],
  ["mdslink", "MDSLINK"],
] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number][0];
/** The formats that make one output of all the songs. */
export type LinkFormat = Extract<ExportFormat, "rom" | "mdslink">;

/** The VGM file of a song. */
export interface SongInfo {
  /** Bytes: of the file, and of its PCM data. */
  size: number;
  pcmSize: number;
  /** Samples at 44,100 Hz: up to the end or the loop, and of the loop. */
  introSamples: number;
  loopSamples: number;
  /** Samples until every channel has looped; 0 without a loop. */
  passSamples: number;
  /** Whether the loops of all channels line up at the end of the loop. */
  linesUp: boolean;
}

/** Bytes. */
export interface LinkInfo {
  size: number;
  driverSize: number;
  songSize: number;
  pcmSize: number;
}

export type Failure = { error: string };

/** What an export of songs would hold, or why it fails; null if unknown. */
export interface ExportSource {
  song(path: string): Promise<SongInfo | Failure | null>;
  link(
    format: LinkFormat,
    paths: readonly string[],
  ): Promise<LinkInfo | Failure | null>;
}

const SONG_ERROR = /^(\/[^:\n]+\.mml):(?:(\d+):(\d+):)?\s*([^\n]*)/i;

/** The parts of an export error that starts with its song. */
export function parseExportError(message: string) {
  const [, path, line, column, detail] = SONG_ERROR.exec(message) ?? [];
  if (!path) return null;
  return { path, line: Number(line ?? 0), column: Number(column ?? 0), detail };
}
