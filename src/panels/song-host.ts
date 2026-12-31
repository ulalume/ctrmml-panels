import type { InstrumentData } from "../mml/instrument-data";
import type {
  CoreTextEdit,
  EditRange,
  ExtractedBlock,
} from "../wasm/lang-core";

/** A line and a UTF-16 character in it, both from 0. */
export type TextPosition = EditRange["start"];

export type TextEdit = CoreTextEdit;

/** An FM patch of an instrument file; `path` is only shown and searched. */
export interface FmPatchFile {
  name: string | null;
  path: string;
  mml: string;
}

/** The app around the panels: the text of the shown file, and its project. */
export interface SongHost {
  /** Names the file shown: the same object as long as it is the same file. */
  document(): object | null;
  /** Empty if the file has no text for the panels. */
  text(): string;
  cursor(): TextPosition | null;
  isReadOnly(): boolean;
  /** Writes the edits; `text()` has them on return. */
  edit(edits: TextEdit[]): void;
  /** Ends an undo step: what is written next is undone apart. */
  endStep(): void;
  undo(): void;
  /** Brings lines, both included, into view; with `isLit`, lights them up. */
  reveal(start: number, end: number, isLit: boolean): void;

  /** A file by its path in the song; null if there is none. */
  readFile(path: string): Promise<ArrayBuffer | null>;
  listPatches(): Promise<FmPatchFile[]>;
  /** The paths of the WAV files, as the song would have them. */
  listWavs(): Promise<string[]>;
  savePatch(block: ExtractedBlock, name: string): void;
  /** Plays a PCM instrument, with `isTry` because it was changed. */
  playPcm(block: ExtractedBlock, isTry: boolean): void;
  /**
   * The data of an instrument in the compiled song, if there is one. Without
   * a compiler, the data is made from the text.
   */
  instrumentData?(number: number): Promise<InstrumentData | null>;

  // Left out where the app cannot do it: then there is no button for it.
  /** Opens a file by its path in the song. */
  openFile?(path: string): void;
  /** Adds FM patches to the project. */
  importPatches?(): Promise<void>;
  /** Lets WAV files be picked and adds them to the project. */
  importWavs?(): Promise<void>;
}
