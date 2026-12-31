import { beforeAll, describe, expect, it } from "vitest";
import { loadLangCore } from "../wasm/built-module.test-util";
import {
  isLicenseLine,
  licenseEdits,
  readLicense,
  type LicenseInfo,
} from "./license-meta";

beforeAll(loadLangCore);

const NAMES = [
  "CC0",
  "CC BY",
  "CC BY-SA",
  "CC BY-NC",
  "CC BY-NC-SA",
  "CC BY-ND",
  "CC BY-NC-ND",
  "All Rights Reserved",
  "MIT",
  "CC BY 3.0",
  "https://creativecommons.org/licenses/by/4.0/",
];

const INFO: LicenseInfo = {
  workType: "original",
  title: "",
  creator: "",
  composer: "",
  license: "MIT",
};

/** `text` with the edits for `info` made. */
function write(info: Partial<LicenseInfo>, text = ""): string {
  const lines = text.split("\n");
  const offset = (line: number, column: number) => {
    const before = lines.slice(0, line).map((it) => `${it}\n`);
    return before.join("").length + column;
  };
  return licenseEdits(text, { ...INFO, ...info })
    .map(({ range: { start, end }, new_text: text }) => ({
      start: offset(start.line, start.character),
      end: offset(end.line, end.character),
      text,
    }))
    .sort((a, b) => b.start - a.start)
    .reduce(
      (result, { start, end, text }) =>
        result.slice(0, start) + text + result.slice(end),
      text,
    );
}

describe("the license line", () => {
  it.each(NAMES)("comes back as it was written: %s", (license) => {
    for (const workType of ["original", "earCopy"] as const) {
      const text = write({ workType, license });
      const programOnly =
        workType === "earCopy" && license !== "All Rights Reserved";
      expect(text).toBe(
        `#license ${license}${programOnly ? " (program only)" : ""}\n`,
      );
      expect(readLicense(text)).toEqual({
        workType: programOnly ? "earCopy" : "original",
        license,
      });
    }
  });

  it.each([
    [" cc by-nc-sa ", "CC BY-NC-SA", "original"],
    ["ALL RIGHTS RESERVED", "All Rights Reserved", "original"],
    ["CC0 (Program Only)", "CC0", "earCopy"],
    ["(program only) mit", "mit", "earCopy"],
    ["(program only)", "All Rights Reserved", "earCopy"],
    ["", "All Rights Reserved", "original"],
  ])("is read from %j", (raw, license, workType) => {
    expect(readLicense(`#license ${raw}`)).toEqual({ license, workType });
  });
});

it("adds lines after a last line that has no line break", () => {
  const info = { title: "T", creator: "A" };
  const written = "#title T\n#composer A\n#license MIT";
  expect(write(info, "#title x")).toBe(written);
  expect(write(info, "#title x\n#programmer B")).toBe(written);
});

it.each([
  ["", "original", undefined, undefined],
  ["#composer A", "original", "A", "A"],
  ["#programmer B", "original", "B", undefined],
  ["#programmer B\n#composer A", "earCopy", "B", "A"],
  ["#composer\n#programmer B", "earCopy", "B", ""],
  ["#composer A\n#license MIT (program only)", "earCopy", undefined, "A"],
])("tells who made what in %j", (text, workType, creator, composer) => {
  expect(readLicense(text)).toMatchObject({ workType });
  expect(readLicense(text).creator).toBe(creator);
  expect(readLicense(text).composer).toBe(composer);
});

it("reads the last line of each key, which is the one that counts", () => {
  const text =
    "#titlefoo\n#title One\r\n#title Two\n#license\tMIT\n; #composer x\n#composer";
  expect(readLicense(text)).toEqual({
    workType: "original",
    title: "Two",
    creator: "",
    composer: "",
    license: "MIT",
  });
  expect(text.split(/\r?\n/).map(isLicenseLine)).toEqual([
    false,
    true,
    true,
    true,
    false,
    true,
  ]);
});

const NAMED = { title: "T", creator: "A", composer: "B" };

it.each<[text: string, original: string, earCopy: string]>([
  [
    "A c\n",
    "#title T\n#composer A\n#license MIT\nA c\n",
    "#title T\n#composer B\n#programmer A\n#license MIT (program only)\nA c\n",
  ],
  [
    "; x\n#license CC0\nA c\n#title Old one\n#title 2\nB c\n",
    "; x\n#license MIT\nA c\n#title Old one\n#title T\n#composer A\nB c\n",
    "; x\n#license MIT (program only)\nA c\n#title Old one\n#title T\n#composer B\n#programmer A\nB c\n",
  ],
  [
    "#programmer X\n#composer Y\nA c",
    "#composer A\n#title T\n#license MIT\nA c",
    "#programmer A\n#composer B\n#title T\n#license MIT (program only)\nA c",
  ],
  [
    "#license CC0\n#composer Y\n#title Z\n#programmer X",
    "#license MIT\n#composer A\n#title T\n",
    "#license MIT (program only)\n#composer B\n#title T\n#programmer A",
  ],
  [
    "A c\n#programmer X\n",
    "A c\n#title T\n#composer A\n#license MIT\n",
    "A c\n#programmer A\n#title T\n#composer B\n#license MIT (program only)\n",
  ],
])("writes who made what into %j", (text, original, earCopy) => {
  expect(write(NAMED, text)).toBe(original);
  expect(write({ ...NAMED, workType: "earCopy" }, text)).toBe(earCopy);
});

it.each<[text: string, info: Partial<LicenseInfo>, written: string]>([
  ["#title T\nA c\n", {}, "#license MIT\nA c\n"],
  ["#title T", {}, "#license MIT"],
  ["#title T\n#composer B\n#license CC0\nA c", {}, "#license MIT\nA c"],
  ["A c\n#composer B\n#title T", {}, "A c\n#license MIT"],
  ["A c\n#title T\n#license CC0", {}, "A c\n#license MIT"],
  [
    "#programmer A\n#composer B\nA c",
    { workType: "earCopy", creator: "A" },
    "#programmer A\n#license MIT (program only)\nA c",
  ],
])("removes the lines of empty fields from %j", (text, info, written) => {
  expect(write(info, text)).toBe(written);
});
