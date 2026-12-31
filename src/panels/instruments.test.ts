import { beforeAll, expect, it } from "vitest";
import { loadLangCore } from "../wasm/built-module.test-util";
import { instrumentToShow, listInstruments } from "./instruments";

beforeAll(loadLangCore);

const TEXT = [
  "@1 fm ; organ",
  "@2 psg 15 / 0",
  "@3 pcm a.wav",
  "@4 2op 1 2 2 3 3 0 ; 5th",
];

/** What is shown after an edit, when the instrument at `index` was chosen. */
function shownAfter(index: number, lines: string[], cursor = -1) {
  const chosen = listInstruments(TEXT.join("\n"))[index];
  const next = listInstruments(lines.join("\n"));
  return instrumentToShow(next, chosen, cursor)?.number ?? null;
}

it("lists the instruments", () => {
  expect(
    listInstruments(TEXT.join("\n")).map(({ type, number, name, start }) => [
      type,
      number,
      name,
      start,
    ]),
  ).toEqual([
    ["fm", 1, "organ", 0],
    ["psg", 2, "", 1],
    ["pcm", 3, "a.wav", 2],
    ["2op", 4, "5th", 3],
  ]);
});

it.each([
  ["stays where lines were added", 3, ["", ...TEXT], 4],
  ["follows its number", 0, ["@9 fm", ...TEXT.slice(1)], 9],
  ["goes to the one before when the last is gone", 3, TEXT.slice(0, 3), 3],
  ["goes to the next when the first is gone", 0, TEXT.slice(1), 2],
  ["is empty without any", 0, ["A c"], null],
])("%s", (_name, index, lines, number) => {
  expect(shownAfter(index, lines)).toBe(number);
});

it("goes to the one at the cursor when the chosen one is gone", () => {
  expect(shownAfter(3, TEXT.slice(0, 3), 0)).toBe(1);
});
