import { basename } from "../utils/path-utils";
import { withInterval } from "../mml/two-op-interval";
import {
  documentSymbols,
  instruments,
  type EditRange,
  type InstrumentType,
} from "../wasm/lang-core";

/** An `@N` definition of an instrument; its lines count from 0. */
export interface Instrument {
  type: InstrumentType;
  number: number;
  /** That of its comment, or the file of a PCM one. */
  name: string;
  /** Among the definitions of its file. */
  index: number;
  start: number;
  end: number;
}

/** The instruments that a text defines, in its order. */
export const listInstruments = (text: string): Instrument[] =>
  instruments(text).map((each, index) => ({
    type: each.instrument_type,
    number: each.instrument_number,
    name: each.instrument_type === "pcm" ? basename(each.name) : each.name,
    index,
    start: each.start_line,
    end: each.end_line,
  }));

/** The instrument that `chosen` is after an edit of the text. */
export function findAgain(
  instruments: Instrument[],
  chosen: Instrument,
): Instrument | undefined {
  const same = instruments.filter(
    ({ type, number }) => type === chosen.type && number === chosen.number,
  );
  const inPlace = instruments[chosen.index];
  if (same.length > 0) return same.includes(inPlace) ? inPlace : same[0];
  // Its number was edited.
  return inPlace?.type === chosen.type ? inPlace : undefined;
}

/** The instrument whose definition a line, from 0, is in. */
export const instrumentAt = (instruments: Instrument[], line: number) =>
  instruments.find(({ start, end }) => start <= line && line <= end);

/** The instrument to show: the chosen one while the text has it, else the one
 * at the cursor, else the one nearest to where the chosen one was. */
export function instrumentToShow(
  instruments: Instrument[],
  chosen: Instrument | null,
  cursorLine: number,
): Instrument | null {
  const nearest = Math.min(chosen?.index ?? 0, instruments.length - 1);
  return (
    (chosen && findAgain(instruments, chosen)) ??
    instrumentAt(instruments, cursorLine) ??
    instruments[nearest] ??
    null
  );
}

const NEW_FM = `
; ALG  FB
    0   0
;  AR  DR  SR  RR  SL  TL  KS  ML  DT SSG
   31   0   0   8   0  30   0   1   0   0 ; OP1
   31   0   0   8   0  30   0   1   0   0 ; OP2
   31   0   0   8   0  30   0   1   0   0 ; OP3
   31   0   0   8   0   8   0   1   0   0 ; OP4`;

export const NEW_DEFINITIONS = { fm: `@1 fm${NEW_FM}`, psg: "@1 psg 15 / 0" };

/** A fifth from an FM instrument, whose OP2 has the ML `multiple`. */
export function newTwoOp(base: number, multiple: number): string {
  const { multiples, transpose } = withInterval(
    { base, multiples: [multiple, multiple, multiple, multiple], transpose: 0 },
    "Perfect 5th",
  );
  const values = [base, ...multiples, transpose];
  return `@1 2op ${values.map((value) => String(value).padStart(3)).join(" ")}`;
}

/** The line below the last definition or meta line, where a new one goes. */
export function lineForNew(text: string): number {
  const above = documentSymbols(text).filter(
    ({ kind }) => kind === "instrument" || kind === "meta",
  );
  const last = (ranges: EditRange[]) =>
    Math.max(-1, ...ranges.map(({ end }) => end.line));
  const instruments = above.filter(({ kind }) => kind === "instrument");
  const from = instruments.length > 0 ? instruments : above;
  return last(from.map(({ range }) => range)) + 1;
}
