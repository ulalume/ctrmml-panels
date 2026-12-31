import { expect, it } from "vitest";
import { fmPitchForMidi, mmlNoteName } from "./fm-pitch";

/** The pitch the chip makes of an F-number, in Hz. */
const hertz = ({ fnum, block }: { fnum: number; block: number }) =>
  ((7_670_454 / 144) * fnum * 2 ** block) / 2 ** 21;

it("plays each semitone in tune, one block an octave", () => {
  for (let midi = 0; midi < 96; midi++) {
    const pitch = fmPitchForMidi(midi);
    expect(pitch.block).toBe(Math.floor(midi / 12));
    // MIDI 57, o5a, is 440 Hz.
    const cents = 1200 * Math.log2(hertz(pitch) / (440 * 2 ** ((midi - 57) / 12)));
    expect(Math.abs(cents)).toBeLessThan(2);
  }
});

it.each([
  ["below the lowest note", -1, 0, 0],
  ["transposed below it", 0, -24, 0],
  ["above the highest note", 96, 0, 95],
  ["transposed above it", 90, 12, 95],
  ["an octave down", 60, -12, 48],
  ["two semitones up", 60, 2, 62],
])("plays %s", (_case, midi, transpose, sounding) => {
  expect(fmPitchForMidi(midi, transpose)).toEqual(fmPitchForMidi(sounding));
});

it.each([[60, "o6c"], [12, "o2c"], [61, "o6c+"], [95, "o8b"]])("names MIDI %i %s", (midi, name) => {
  expect(mmlNoteName(midi)).toBe(name);
});
