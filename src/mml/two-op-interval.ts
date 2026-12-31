/** The interval between the two notes of a 2op instrument. */

import type { TwoOpDefinition } from "../wasm/lang-core";

export const MIN_TRANSPOSE = -24;
export const MAX_TRANSPOSE = 24;

/** The ML of the lower and of the upper note. */
export const INTERVALS: Record<string, [low: number, high: number]> = {
  "Major 2nd": [8, 9],
  "Minor 3rd": [5, 6],
  "Major 3rd": [4, 5],
  "Perfect 4th": [3, 4],
  Tritone: [5, 7],
  "Perfect 5th": [2, 3],
  "Minor 6th": [5, 8],
  "Major 6th": [3, 5],
  "Minor 7th": [5, 9],
  "Major 7th": [8, 15],
  Octave: [1, 2],
};

const ratioOf = (multiple: number): number => multiple || 0.5;

/** The name of the interval between the carriers, OP2 and OP4. */
export function intervalOf({ multiples }: TwoOpDefinition): string | null {
  const [one, other] = [ratioOf(multiples[1]), ratioOf(multiples[3])];
  const ratio = Math.max(one, other) / Math.min(one, other);
  const found = Object.entries(INTERVALS).find(
    ([, [low, high]]) => Math.abs(high / low - ratio) < 1e-6,
  );
  return found?.[0] ?? null;
}

/** What the ML of an interval can be multiplied by, for a TRS near 0. */
const SCALES = [0.5, 1, 2, 4];
const isMultiple = (ratio: number): boolean =>
  ratio === 0.5 || (Number.isInteger(ratio) && ratio <= 15);

/** The chord with another interval. The lower note stays where it is. */
export function withInterval(
  chord: TwoOpDefinition,
  name: string,
): TwoOpDefinition {
  if (name === intervalOf(chord)) return chord;
  const [first, last] = [1, 3].map((op) => ratioOf(chord.multiples[op]));
  const pitch = chord.transpose + 12 * Math.log2(Math.min(first, last));
  const [nearest] = SCALES.map((scale) =>
    INTERVALS[name].map((multiple) => multiple * scale),
  )
    .filter((ratios) => ratios.every(isMultiple))
    .map(([low, high]) => ({
      ratios: last > first ? [low, high] : [high, low],
      transpose: Math.round(pitch - 12 * Math.log2(low)),
    }))
    .sort((a, b) => Math.abs(a.transpose) - Math.abs(b.transpose));
  let { transpose } = nearest;
  // The octave of the note gives way to the limits.
  while (transpose < MIN_TRANSPOSE) transpose += 12;
  while (transpose > MAX_TRANSPOSE) transpose -= 12;
  const [one, other] = nearest.ratios.map((ratio) => Math.floor(ratio));
  return { ...chord, multiples: [one, one, other, other], transpose };
}
