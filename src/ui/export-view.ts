/** The format and the songs of an export, with the size of what it holds. */

import "../styles/export-view.css";
import { SAMPLE_RATE } from "../audio/timing";
import {
  EXPORT_FORMATS,
  parseExportError,
  type ExportFormat,
  type ExportSource,
  type Failure,
  type LinkFormat,
  type LinkInfo,
  type SongInfo,
} from "../panels/export-source";
import { exportFormat } from "../settings/panel-prefs";
import { formatSize } from "../utils/format-utils";
import { createSegments, el, setVisible } from "./dom";
import { createExportTree } from "./export-tree";

export interface ExportChoice {
  format: ExportFormat;
  /** In the order of the rows. */
  paths: string[];
}

export interface ExportViewOptions {
  /** The paths of all songs. */
  songs: readonly string[];
  /** Those chosen at first. */
  chosen: readonly string[];
  /** The song or folder to show; the first of `chosen` without it. */
  root?: string;
  source: ExportSource;
  /** A song cannot be exported. */
  onError?(message: string): void;
  /** `isReady` once there are songs, and none is known to fail. */
  onChange(choice: ExportChoice, isReady: boolean): void;
}

/** A WAV of a loop ends when all channels have looped twice, with a fade after
 * it. One of any song ends at the end of a block of samples, and at the longest
 * play time. */
const WAV_BLOCK = 2048;
const WAV_MAX_SAMPLES = SAMPLE_RATE * 600;
const WAV_FADE_SAMPLES = SAMPLE_RATE * 8;
const WAV_FRAME_SIZE = 4;

const isFailure = (info: object): info is Failure => "error" in info;
const isLinked = (format: ExportFormat): format is LinkFormat =>
  format === "rom" || format === "mdslink";

interface Part {
  name: string;
  detail: string;
  size: number;
  kind: "song" | "pcm" | "driver" | "rest";
}

function linkedParts(format: LinkFormat, info: LinkInfo, count: number): Part[] {
  const isRom = format === "rom";
  const rest = info.size - info.songSize - info.pcmSize - info.driverSize;
  const parts: Part[] = [
    { name: count > 1 ? "Songs" : "Song", detail: isRom ? "" : "mdsseq.bin", size: info.songSize, kind: "song" },
    { name: "Samples", detail: isRom ? "" : "mdspcm.bin", size: info.pcmSize, kind: "pcm" },
    { name: "Player", detail: "With MDSDRV", size: info.driverSize, kind: "driver" },
    isRom
      ? { name: "Unused", detail: "", size: rest, kind: "rest" }
      : { name: "Song Numbers", detail: "mdsseq.h, mdsseq.inc", size: rest, kind: "rest" },
  ];
  return parts.filter(({ size }) => size > 0);
}

function vgmParts(infos: readonly SongInfo[]): Part[] {
  const sum = (sizeOf: (info: SongInfo) => number) =>
    infos.reduce((total, info) => total + sizeOf(info), 0);
  const pcmSize = sum((info) => info.pcmSize);
  const parts: Part[] = [
    {
      name: infos.length > 1 ? "Songs" : "Song",
      detail: "",
      size: sum((info) => info.size) - pcmSize,
      kind: "song",
    },
    { name: "Samples", detail: "", size: pcmSize, kind: "pcm" },
  ];
  return parts.filter(({ size }) => size > 0);
}

function wavSize({ introSamples, loopSamples, passSamples }: SongInfo): number {
  const played = Math.min(introSamples + passSamples * 2, WAV_MAX_SAMPLES);
  const frames = Math.ceil(played / WAV_BLOCK) * WAV_BLOCK;
  return (frames + (loopSamples ? WAV_FADE_SAMPLES : 0)) * WAV_FRAME_SIZE;
}

function time(samples: number): string {
  const seconds = samples / SAMPLE_RATE;
  if (seconds < 1) return `${seconds.toFixed(1)} s`;
  const rounded = Math.round(seconds);
  const rest = String(rounded % 60).padStart(2, "0");
  return `${Math.floor(rounded / 60)}:${rest}`;
}

function lengthOf({ introSamples, loopSamples }: SongInfo): string {
  if (!loopSamples) return introSamples ? time(introSamples) : "No notes";
  const loop = `loop ${time(loopSamples)}`;
  return introSamples < SAMPLE_RATE / 10 ? loop : `${time(introSamples)} + ${loop}`;
}

const unalignedLoop = ({ loopSamples }: SongInfo) =>
  `The channels loop at different lengths and need over 10 minutes to line up. The VGM loops after ${time(loopSamples)} instead, so it differs from the ROM from then on.`;

/** "Line 2: detail" for "/a.mml:2:8: detail", which the text of the line can follow. */
function shortError(message: string): string {
  const { line, detail } = parseExportError(message) ?? {};
  if (detail === undefined) return message.split("\n", 1)[0];
  return line ? `Line ${line}: ${detail}` : detail;
}

export function createExportView({
  songs,
  chosen,
  root,
  source,
  onError,
  onChange,
}: ExportViewOptions) {
  let format = exportFormat.get();
  const infos = new Map<string, SongInfo | Failure>();
  /** The songs that changed since their info. */
  const stale = new Set<string>();
  let linked: LinkInfo | Failure | null = null;
  /**
   * What the linker says about songs on their own, asked when it failed. One
   * song has the same errors in both of its formats.
   */
  const unlinkable = new Map<string, Failure | null>();
  /** Whether nothing more is asked about the choice. */
  let isMeasured = false;
  /** The last start of `measure`; those before it have ended. */
  let turn = 0;

  const formats = createSegments(
    "export-format",
    "Format",
    EXPORT_FORMATS,
    (next) => {
      format = next;
      exportFormat.set(next);
      update();
    },
  );
  const tree = createExportTree(songs, chosen, update);
  const size = el("strong");
  const bytes = el("span", "muted");
  const total = el("div", "row export-total", el("span", "", "Size"), size, bytes);
  const bar = el("div", "export-bar");
  const table = el("div", "col export-parts");
  const problem = el("div", "export-problem");
  problem.setAttribute("role", "alert");
  const details = el("div", "export-details", bar, table, problem);
  const element = el("div", "export-view", formats.element, tree.element, total, details);
  requestAnimationFrame(() => tree.reveal(root ?? tree.chosen()[0]));

  /** Why a song cannot be exported. */
  function failureOf(path: string): Failure | null {
    const info = infos.get(path);
    if (info && isFailure(info)) return info;
    return isLinked(format) ? (unlinkable.get(path) ?? null) : null;
  }

  function showInfo(path: string): void {
    const failure = failureOf(path);
    const info = infos.get(path);
    if (failure) {
      const text = shortError(failure.error);
      tree.describe(path, text, { kind: "failed", title: text });
    } else if (info && !isFailure(info)) {
      const isUnaligned = format === "vgm" && !info.linesUp;
      tree.describe(
        path,
        lengthOf(info),
        isUnaligned ? { kind: "warned", title: unalignedLoop(info) } : undefined,
      );
    } else tree.describe(path, "");
  }

  let shownProblem = "";
  /** Shows that some of `total` songs failed, or `message`. */
  function showProblem(failed: readonly string[], total: number, message: string): void {
    const next = failed.length > 0 ? `${total === 1}:${failed}` : message;
    // A button that is replaced loses the click on it.
    if (next === shownProblem) return;
    shownProblem = next;
    const count = failed.length;
    if (count === 0) problem.textContent = message;
    else if (total === 1) problem.textContent = "The song has an error.";
    else {
      const uncheck = el("button", "export-uncheck", "Uncheck");
      uncheck.addEventListener("click", () => tree.uncheck(failed));
      const text = count > 1 ? `${count} songs have errors. ` : "1 song has an error. ";
      problem.replaceChildren(text, uncheck);
    }
  }

  function showSize(): void {
    const paths = tree.chosen();
    const known = paths.flatMap((path) => infos.get(path) ?? []);
    const good = known.filter((info): info is SongInfo => !isFailure(info));
    let parts: Part[] = [];
    let sum = 0;
    let isKnown = false;
    if (isLinked(format)) {
      if (linked && !isFailure(linked)) {
        isKnown = true;
        sum = linked.size;
        parts = linkedParts(format, linked, paths.length);
      }
    } else {
      isKnown = paths.length > 0 && good.length === paths.length;
      const sizeOf = format === "wav" ? wavSize : ({ size }: SongInfo) => size;
      sum = good.reduce((total, info) => total + sizeOf(info), 0);
      if (format === "vgm") parts = vgmParts(good);
    }
    const failed = paths.filter(failureOf);
    const linkFailure = linked && isFailure(linked) ? linked.error : "";
    const isFailed = failed.length > 0 || linkFailure !== "";

    if (isKnown) {
      size.textContent = `${format === "wav" ? "About " : ""}${formatSize(sum)}`;
      bytes.textContent = format === "wav" ? "" : `${sum.toLocaleString("en-US")} bytes`;
    } else {
      size.textContent = isMeasured ? "-" : "...";
      bytes.textContent =
        isMeasured || paths.length < 2 ? "" : `${known.length} / ${paths.length}`;
    }
    if (!isKnown) parts = [];
    setVisible(bar, parts.length > 0);
    bar.replaceChildren(
      ...parts.map((part) => {
        const piece = el("span", part.kind);
        piece.style.flexGrow = String(part.size);
        return piece;
      }),
    );
    table.replaceChildren(
      ...parts.map((part) =>
        el(
          "div",
          "row export-part",
          el("i", part.kind),
          el("span", "", part.name),
          el("span", "muted ellipsis export-part-detail", part.detail),
          el("span", "", formatSize(part.size)),
        ),
      ),
    );
    // A row shows the error of its own song.
    showProblem(failed, paths.length, isMeasured ? linkFailure : "");
    onChange({ format, paths }, paths.length > 0 && !isFailed);
  }

  /** Asks for what is not known yet of the chosen songs. */
  async function measure(): Promise<void> {
    const own = ++turn;
    const paths = tree.chosen();
    if (isLinked(format) && paths.length > 0) {
      const info = await source.link(format, paths);
      if (own !== turn) return;
      linked = info;
      showSize();
    }
    // The linker stops at the first song with an error.
    const isAlone = linked !== null && isFailure(linked);
    for (const path of paths) {
      let info = infos.get(path);
      if (!info || stale.has(path)) {
        const answer = await source.song(path);
        if (own !== turn) return;
        // The export itself may still work.
        if (!answer) break;
        info = answer;
        infos.set(path, info);
        stale.delete(path);
        if (isFailure(info)) onError?.(info.error);
      }
      if (isAlone && isLinked(format) && !isFailure(info) && !unlinkable.has(path)) {
        const alone = await source.link(format, [path]);
        if (own !== turn) return;
        if (!alone) break;
        unlinkable.set(path, isFailure(alone) ? alone : null);
        if (isFailure(alone)) onError?.(alone.error);
      }
      showInfo(path);
      showSize();
    }
    isMeasured = true;
    showSize();
  }

  function update(): void {
    linked = null;
    isMeasured = false;
    formats.set(format);
    for (const path of infos.keys()) showInfo(path);
    showSize();
    void measure();
  }

  update();

  return {
    element,

    /** Measures songs again that changed, or all. */
    refresh(paths: Iterable<string> = infos.keys()): void {
      for (const path of paths) {
        stale.add(path);
        unlinkable.delete(path);
      }
      void measure();
    },

    /** Asks for nothing more. */
    close(): void {
      turn++;
    },
  };
}
