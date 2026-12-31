import { beforeAll, describe, expect, it } from "vitest";
import { loadLangCore } from "../wasm/built-module.test-util";
import {
  definitionLine,
  readEnvelope,
  withDefinitionLine,
  withEnvelope,
} from "./psg-definition";
import {
  endingOf,
  fitsDriver,
  loopFrom,
  movePoint,
  pointsOf,
  removePoint,
  splitSegment,
  withEnding,
  type PsgEnding,
  type PsgEnvelope,
} from "./psg-envelope";

beforeAll(loadLangCore);

const ENDINGS: PsgEnding[] = ["stop", "hold", "lfo", "repeat"];
const DEFINITIONS = [
  "15 11 8 6 4 3 2 1 0",
  "13>0:35",
  "13>11:3 10>6:6 5>0:20",
  "l:3 15 10:2 l:1 5 9>9:4",
  "15 /",
  "/ 12>0:10",
  "0>15:20 15>11:12 / 11>0:20",
  "15>12:6 | 12>8:9 8>12:3",
  "| 0>15:3 15>4:14",
  "13>15 15>13 / | 15 11 7 4 2 4 7 11",
  "15>12:6 | 12>8:6 8>12:6 / 12>0:12",
];

function read(line: string): PsgEnvelope {
  const envelope = readEnvelope(`@1 psg ${line}`);
  if (typeof envelope === "string") throw new Error(`${line}: ${envelope}`);
  return envelope;
}
/** What an edit makes of a definition, or null. */
function edited(
  line: string,
  edit: (envelope: PsgEnvelope) => PsgEnvelope | null,
): string | null {
  const envelope = edit(read(line));
  return envelope && definitionLine(withEnvelope(`@1 psg ${line}`, envelope));
}

it.each([
  ["", "No volume yet"],
  ["15 x 0", "Cannot read x"],
  ["15/ 0", "Cannot read 15/"],
  ["15 / 5 / 0", "Only one / can be used"],
  ["15 | 5 | 0", "Only one | can be used"],
  ["15 | / 0", "Nothing between | and /"],
  ["15 |", "Nothing to repeat after |"],
  ["15:256", "The longest length is 255"],
  ["15 0 ".repeat(128), "Too long for the driver"],
])("tells why the graph cannot show %j", (line, message) => {
  expect(readEnvelope(`@1 psg ${line}`)).toBe(message);
});

describe("a point", () => {
  it.each([
    // The next segment starts where this one ends now, but not after a step.
    ["15>12:4 11>0:14", 0, false, 2, -3, "15>9:6 8>0:14"],
    ["15>12:4 8>0:14", 0, false, 0, -3, "15>9:4 8>0:14"],
    ["15>12:4 8>0:14", 1, true, 5, -2, "15>12:4 6>0:14"],
    ["15 11 8", 1, false, 3, 1, "15 15>12 8"],
    ["15>0", 0, false, -99, 99, "15"],
    ["15>0:8", 0, true, 6, 0, "0>15:6 15>0:8"],
    ["15>0:8", 0, true, 1, 0, "0>15:2 15>0:8"],
    ["| 15>0:8", 0, true, 6, 0, "| 0>15:6 15>0:8"],
    ["15>12:6 / 12>0", 0, false, 0, -4, "15>8:6 / 8>0:13"],
    // A swing moves with the level it leaves, and comes back to it.
    ["15>12:6 | 12>8:6 8>12:6", 0, false, 0, -2, "15>10 | 10>6:6 6>10:6"],
    ["15>12:6 | 12>8:6 8>12:6", 2, false, 3, -2, "15>10 | 10>8:6 8>10:9"],
  ])(
    "of %j moves: %i %j %i %i",
    (line, segment, isStart, frames, volumes, expected) => {
      expect(
        edited(line, (e) =>
          movePoint(e, { segment, isStart }, frames, volumes),
        ),
      ).toBe(expected);
    },
  );

  it.each([
    ["15>12:4 12>0:14", 0, false, "15>0:18"],
    ["15>12:4 8>0:14", 1, true, "15>12:4 12>0:14"],
    ["15>12:4 12>0:14", 0, true, "12>0:14"],
    ["15>12:4 12>0:14", 1, false, "15>12:4"],
    ["15>12:6 | 12>8:6 8>12:6", 0, false, "| 15>8:12 8>12:6"],
    ["15>12:6 | 12>8:6 8>12:6", 2, false, "15>12:6 | 12>8:6"],
    ["15>12:6 | 12>8:6", 1, false, "15>12:6"],
    ["15>12:6 / 12>0", 1, false, "15>12:6 / 0"],
    ["15>12:6 / 0", 1, false, "15>12:6"],
    ["15>12:6 12>8:6 / 8>0", 1, false, "15>12:6 / 12>0:9"],
    ["15>12:6", 0, false, "15"],
    ["15 / 0", 0, false, null],
    ["15", 0, true, null],
  ])("of %j goes: %i %j", (line, segment, isStart, expected) => {
    expect(edited(line, (e) => removePoint(e, { segment, isStart }))).toBe(
      expected,
    );
  });

  it.each([
    ["15>0:4 | 0>4:8", 1, 4, "15>0:4 | 0>2:4 2>4:4"],
    ["15>0:4 | 0>4:8", 0, 2, "15>10:2 10>0:2 | 0>4:8"],
    ["15:3", 0, 2, "15:2 15"],
  ])("is put into %j: %i %i", (line, segment, frames, expected) => {
    expect(edited(line, (e) => splitSegment(e, segment, frames))).toBe(
      expected,
    );
  });
});

it.each([
  [
    "15>10:4 10>0:30",
    "15>10:4 10>0:30",
    "15>10:4 / 10>0:30",
    "15>10:4 | 10>6:6 6>10:6",
    "| 15>10:4 10>0:30",
  ],
  [
    "15>12:6 | 12>8:6 8>12:6",
    "15>12:6",
    "15>12:6 / 12>0:12",
    "15>12:6 | 12>8:6 8>12:6",
    "| 15>12:6",
  ],
  [
    "| 0>15:3",
    "0>15:3",
    "0>15:3 / 15>0:12",
    "0>15:3 | 15>11:6 11>15:6",
    "| 0>15:3",
  ],
  ["15 / 0", "15", "15 / 0", "15 | 15>11:6 11>15:6", "| 15"],
])("changes the ending of %j", (line, ...expected) => {
  const results = ENDINGS.map((ending) => {
    if (endingOf(read(line)) === ending) return line;
    return edited(line, (e) => withEnding(e, ending));
  });
  expect(results).toEqual(expected);
});

describe("the text", () => {
  const TEXT =
    "@1 psg l:2 15 ; attack\n\t12>8:6, 8:2 ; body\r\n\t/\n\t8>0 ; end";
  const change = (edit: (envelope: PsgEnvelope) => void): string => {
    const envelope = readEnvelope(TEXT) as PsgEnvelope;
    edit(envelope);
    return withEnvelope(TEXT, envelope);
  };

  it("stays where the envelope is the same", () => {
    expect(change(() => {})).toBe(TEXT);
    expect(withDefinitionLine(TEXT, definitionLine(TEXT))).toBe(TEXT);
  });

  it("changes in the tokens that differ", () => {
    expect(change((e) => (e.segments[1].length = 9))).toBe(
      TEXT.replace("12>8:6", "12>8:9"),
    );
    expect(
      change((e) => {
        e.segments.splice(1, 0, { value: 14, target: 14, length: 1 });
        e.hold!++;
      }),
    ).toBe(TEXT.replace("15", "15 14:1"));
    expect(withDefinitionLine(TEXT, "l:2 15 12>8:6 7:2 7 / 8>0")).toBe(
      TEXT.replace("8:2", "7:2 7"),
    );
  });

  it("loses tokens with their separators, and lines without another", () => {
    expect(
      change((e) => {
        e.segments.splice(2, 1);
        e.hold!--;
      }),
    ).toBe(TEXT.replace(", 8:2", ""));
    expect(withDefinitionLine(TEXT, "l:2 15")).toBe(
      "@1 psg l:2 15 ; attack\n\t; body\n\t; end",
    );
    expect(withDefinitionLine("@1 psg 15 10\n 5\n", "10 5")).toBe(
      "@1 psg 10\n 5\n",
    );
  });

  it("keeps the tokens a mark moves over", () => {
    const text = "@1 psg 15>12:6 ; a\n | 12>8:6 8>12:6 ; b\n";
    const moved = (loop: number): string =>
      withEnvelope(text, loopFrom(readEnvelope(text) as PsgEnvelope, loop));
    expect(moved(0)).toBe("@1 psg | 15>12:6 ; a\n 12>8:6 8>12:6 ; b\n");
    expect(moved(2)).toBe("@1 psg 15>12:6 ; a\n 12>8:6 | 8>12:6 ; b\n");
  });

  it("starts after the keyword", () => {
    expect(withDefinitionLine("@1 psg ; psg", "15 0")).toBe(
      "@1 psg 15 0 ; psg",
    );
    expect(withDefinitionLine("@1 psg 5 ; a", "15 5")).toBe("@1 psg 15 5 ; a");
  });
});

it("reads every edit back as it was made", () => {
  let seed = 11;
  const random = (count: number): number =>
    (seed = (seed * 48271) % 2147483647) % count;
  for (const line of DEFINITIONS) {
    let text = `@1 psg ${line.replaceAll(" ", " ; note\n ")}`;
    let envelope = read(line);
    for (let step = 0; step < 300; step++) {
      const points = pointsOf(envelope);
      const point = points[random(points.length)];
      const segment = random(envelope.segments.length);
      const { length } = envelope.segments[segment];
      const next = [
        () => movePoint(envelope, point, random(31) - 15, random(13) - 6),
        () => removePoint(envelope, point),
        () =>
          length > 1 && envelope.segments.length < 14
            ? splitSegment(envelope, segment, 1 + random(length - 1))
            : null,
        () => (envelope.loop === null ? null : loopFrom(envelope, segment)),
        () => withEnding(envelope, ENDINGS[random(4)]),
      ][Math.min(random(9), 4)]();
      if (!next || !fitsDriver(next)) continue;
      text = withEnvelope(text, next);
      expect(readEnvelope(text)).toEqual(next);
      envelope = next;
    }
  }
});
