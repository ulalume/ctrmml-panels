import { expect, it } from "vitest";
import type { TwoOpDefinition } from "../wasm/lang-core";
import { INTERVALS, intervalOf, withInterval } from "./two-op-interval";

type Values = [...TwoOpDefinition["multiples"], transpose: number];
const chordOf = (...values: Values): TwoOpDefinition => {
  const [one, two, three, four, transpose] = values;
  return { base: 2, multiples: [one, two, three, four], transpose };
};
/** As it is written. */
const valuesOf = ({ multiples, transpose }: TwoOpDefinition) =>
  [...multiples, transpose].join(" ");
const names = Object.keys(INTERVALS);
const ratioOf = (multiple: number) => multiple || 0.5;
/** Of the lower note, in semitones. */
const pitchOf = ({ multiples: [, one, , other], transpose }: TwoOpDefinition) =>
  transpose + 12 * Math.log2(Math.min(ratioOf(one), ratioOf(other)));

// The table of the MML reference of ctrmml.
it.each<[string, Values]>([
  ["Major 3rd", [5, 5, 4, 4, 0]],
  ["Perfect 4th", [4, 4, 3, 3, 5]],
  ["Tritone", [7, 7, 5, 5, -4]],
  ["Perfect 5th", [6, 6, 4, 4, 0]],
  ["Minor 6th", [8, 8, 5, 5, -4]],
])("writes the chords of the reference, from any of them: %s", (name, values) => {
  const chord = chordOf(...values);
  expect(intervalOf(chord)).toBe(name);
  for (const other of names)
    expect(valuesOf(withInterval(withInterval(chord, other), name))).toBe(
      values.join(" "),
    );
});

it.each<[string, Values, Values]>([
  ["Major 3rd", [2, 2, 3, 3, 0], [4, 4, 5, 5, -12]],
  ["Octave", [2, 2, 3, 3, -24], [0, 0, 1, 1, 0]],
  ["Octave", [15, 15, 15, 15, 0], [8, 8, 4, 4, 23]],
  // An octave above, and one below.
  ["Major 2nd", [3, 3, 2, 2, -12], [9, 9, 8, 8, -24]],
  ["Perfect 5th", [15, 15, 14, 14, 24], [12, 12, 8, 8, 22]],
])("makes %s of %j", (name, from, to) => {
  expect(valuesOf(withInterval(chordOf(...from), name))).toBe(to.join(" "));
});

it.each(names)("keeps the lower note and the limits: %s", (name) => {
  for (let low = 0; low < 15; low++) {
    for (const [first, last] of [[low, low + 1], [low + 1, low]]) {
      const chord = chordOf(first, first, last, last, 0);
      const next = withInterval(chord, name);
      expect(intervalOf(next)).toBe(name);
      expect(next.multiples[3] > next.multiples[1]).toBe(last > first);
      expect(Math.max(...next.multiples)).toBeLessThanOrEqual(15);
      expect(Math.abs(next.transpose)).toBeLessThanOrEqual(24);
      const moved = Math.abs(pitchOf(next) - pitchOf(chord));
      expect(Math.abs(moved - Math.round(moved / 12) * 12)).toBeLessThan(0.51);
      if (low > 1) expect(moved).toBeLessThan(0.51);
    }
  }
});

it("leaves a chord that has the interval as it is written", () => {
  const chord = chordOf(6, 12, 4, 8, 0);
  expect(withInterval(chord, "Perfect 5th")).toBe(chord);
});

it("knows no name for other ratios", () => {
  expect(intervalOf(chordOf(1, 1, 1, 1, 0))).toBeNull();
  expect(intervalOf(chordOf(1, 0, 1, 1, 0))).toBe("Octave");
});
