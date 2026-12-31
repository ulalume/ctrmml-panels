/** The compiled data of FM and PSG instruments, in the format of the driver. */

import {
  extractInstrumentBlock,
  instruments,
  psgTokens,
  readTwoOp,
} from "../wasm/lang-core";
import type { FmPatch } from "../wasm/ym2612-module";
import { MAX_VOLUME, segment, volumesOf } from "./psg-envelope";

export interface InstrumentData {
  /** `"fm"` for a 2op instrument too. */
  instrument_type: "fm" | "psg" | "pcm" | "unknown";
  data?: number[];
}

/** The values of an operator in a definition; AM adds 100 to `ssg`. */
interface FmOperator {
  ar: number;
  dr: number;
  sr: number;
  rr: number;
  sl: number;
  tl: number;
  ks: number;
  ml: number;
  dt: number;
  ssg: number;
}

/** The operators from OP1 as the registers have them: OP1, OP3, OP2, OP4. */
const REGISTER_ORDER = [0, 2, 1, 3];
const AM = 100;
const OPERATOR_VALUES = 10;
const FM_VALUES = 2 + 4 * OPERATOR_VALUES;

/** Places in the 30 bytes of an FM instrument. */
const TL_OP2 = 26;
const TL_OP4 = 27;
const TRANSPOSE = 29;

const PSG_END = 0;
const PSG_SUSTAIN = 1;
const PSG_JUMP = 2;
/** A frame of a volume; the high digit counts up to 15 of them. */
const PSG_FRAME = 0x10;

const transposeByte = (semitones: number): number =>
  ((semitones + 24) * 2) & 0xff;

/** The semitones that the data of an FM instrument adds to its notes. */
export const transposeOf = (data: number[]): number =>
  (data[TRANSPOSE] >> 1) - 24;

/** `operators` are in the order of the registers. */
function fmBytes(
  algorithm: number,
  feedback: number,
  operators: FmOperator[],
  transpose: number,
): number[] {
  const bytes = [
    ...operators.map(({ dt, ml }) => (dt << 4) | (ml & 15)),
    ...operators.map(({ ks, ar }) => (ks << 6) | (ar & 31)),
    ...operators.map(({ ssg, dr }) => (ssg >= AM ? 0x80 : 0) | (dr & 31)),
    ...operators.map(({ sr }) => sr & 31),
    ...operators.map(({ sl, rr }) => (sl << 4) | (rr & 15)),
    ...operators.map(({ ssg }) => (ssg % AM) & 15),
    ...operators.map(({ tl }) => tl),
    (feedback << 3) | algorithm,
    transposeByte(transpose),
  ];
  return bytes.map((byte) => byte & 0xff);
}

/** The data of a patch, which has no transpose. */
export function patchData({ instrument }: FmPatch): number[] {
  const operators = instrument.operators.map((op) => ({
    ar: op.attack_rate,
    dr: op.decay_rate,
    sr: op.sustain_rate,
    rr: op.release_rate,
    sl: op.sustain_level,
    tl: op.total_level,
    ks: op.key_scale,
    ml: op.multiple,
    dt: op.detune,
    ssg:
      (op.ssg_enable ? 8 | op.ssg_type_envelope_control : 0) +
      (op.amplitude_modulation_enable ? AM : 0),
  }));
  return fmBytes(instrument.algorithm, instrument.feedback, operators, 0);
}

/** The numbers after `@N fm`; what is not a number counts as 0. */
const fmValues = (definition: string): number[] =>
  definition
    .replace(/;.*/g, "")
    .split(/[\s,]+/)
    .filter((word) => word !== "")
    .slice(2)
    .map((word) => parseInt(word, 10) || 0);

function fmData(definition: string): number[] | null {
  const values = fmValues(definition);
  if (values.length < FM_VALUES) return null;
  const operators = REGISTER_ORDER.map((op) => {
    const own = values.slice(2 + op * OPERATOR_VALUES);
    const [ar, dr, sr, rr, sl, tl, ks, ml, dt, ssg] = own;
    return { ar, dr, sr, rr, sl, tl, ks, ml, dt, ssg: ssg & 0xff };
  });
  return fmBytes(values[0], values[1], operators, values[FM_VALUES] ?? 0);
}

function psgData(definition: string): number[] | null {
  const tokens = psgTokens(definition) ?? [];
  if (tokens.length === 0) return null;
  const bytes: number[] = [];
  let loop: number | null = null;
  /** Where the frames after the last `/` or `|` start. */
  let start = 0;
  const addFrame = (volume: number) => {
    const attenuation = MAX_VOLUME - volume;
    const last = bytes.length - 1;
    const isFull = bytes[last] >= 0x10 * 15;
    if (last >= start && (bytes[last] & 15) === attenuation && !isFull) {
      bytes[last] += PSG_FRAME;
    } else {
      bytes.push(PSG_FRAME | attenuation);
    }
  };
  for (const token of tokens) {
    if (token.kind === "unknown") return null;
    if (token.kind === "volume") {
      // The length is counted in 8 bits.
      const length = token.length & 0xff || 1;
      volumesOf(segment(token.value, token.target, length)).forEach(addFrame);
    } else if (token.kind === "sustain") {
      // The driver needs a volume to hold.
      if (bytes.length === start) addFrame(MAX_VOLUME);
      start = bytes.push(PSG_SUSTAIN);
    } else if (token.kind === "loop") {
      start = loop = bytes.length;
    }
  }
  const end = loop === null ? [PSG_END] : [PSG_JUMP, loop & 0xff];
  return [...bytes, ...end];
}

/**
 * The data of the FM, 2op or PSG instrument `@number` of a song, null if it
 * cannot be read. The first definition of a number counts, and a 2op one needs
 * its FM instrument above it.
 */
export function instrumentData(
  text: string,
  number: number,
): InstrumentData | null {
  return dataOf(text, instruments(text), number);
}

function dataOf(
  text: string,
  defined: ReturnType<typeof instruments>,
  number: number,
): InstrumentData | null {
  const at = defined.findIndex((each) => each.instrument_number === number);
  if (at < 0) return null;
  const { instrument_type: type, start_line: line } = defined[at];
  const definition = extractInstrumentBlock(text, line, type)?.mml_text ?? "";
  if (type === "pcm") return null;
  if (type === "psg") {
    const data = psgData(definition);
    return data && { instrument_type: "psg", data };
  }
  if (type === "fm") {
    const data = fmData(definition);
    return data && { instrument_type: "fm", data };
  }

  const twoOp = readTwoOp(definition);
  const base = twoOp && dataOf(text, defined.slice(0, at), twoOp.base);
  if (base?.instrument_type !== "fm") return null;
  const data = [...base.data!];
  REGISTER_ORDER.forEach((op, i) => {
    data[i] = (data[i] & 0xf0) | (twoOp!.multiples[op] & 15);
  });
  // OP2 and OP4 are the carriers of the two notes.
  data[TL_OP4] = data[TL_OP2];
  data[TRANSPOSE] = transposeByte(twoOp!.transpose);
  return { instrument_type: "fm", data };
}
