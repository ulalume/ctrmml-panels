import { expect, it } from "vitest";
import { computeMuteMasks } from "./mute-masks";

it.each([
  ["nothing", "", 0b1111111, 0b1111],
  ["everything", "ABCDEFGHIJKLMNOP", 0, 0],
  ["one channel of each chip", "AG", 0b1111110, 0b1110],
  ["PCM on the channel of FM6", "K", 0b0011111, 0b1111],
  ["a part of FM3's special mode", "N", 0b1111011, 0b1111],
  ["tracks without a channel", "QZ", 0b1111111, 0b1111],
])("mutes what %s leaves silent", (_name, visible, ym2612, sn76496) => {
  const tracks = new Set(
    [...visible].map((letter) => letter.charCodeAt(0) - 65),
  );
  expect([...computeMuteMasks(tracks)]).toEqual([
    [2, ym2612],
    [0, sn76496],
  ]);
});
