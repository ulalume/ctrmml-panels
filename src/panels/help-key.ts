import { HELP_TRACKS_KEY } from "../ui/help-panel";
import { linesOf } from "../utils/lines";
import { hoverAt } from "../wasm/lang-core";
import { instrumentAt, listInstruments } from "./instruments";
import type { TextPosition } from "./song-host";

/** Tables whose hover key is the help panel key. */
const HELP_KEYED_TABLES = [
  "commands",
  "at_meta",
  "rate_offset",
  "instrument_types",
  "platform_commands",
];

/** The help panel key for a position. */
export function helpKeyAt(
  text: string,
  { line, character }: TextPosition,
): string | null {
  const shown = linesOf(text)[line] ?? "";
  // A meta line selects its keyword anywhere before a comment.
  const keyword = /^#\w+/.exec(shown)?.[0];
  if (keyword) {
    const comment = shown.indexOf(";");
    return comment >= 0 && character > comment ? null : keyword;
  }
  const hit = hoverAt(text, line, character);
  if (hit?.table === "tracks") return HELP_TRACKS_KEY;
  if (hit?.table && HELP_KEYED_TABLES.includes(hit.table)) return hit.key;
  return instrumentAt(listInstruments(text), line)?.type ?? null;
}
