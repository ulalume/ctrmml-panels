import { expect, it } from "vitest";
import { cssColorToHex, withAlpha } from "./color-utils";

it.each([
  ["#1a2b3c", "#1a2b3c", "rgba(26, 43, 60, 0.5)"],
  ["rgb(1, 2, 255)", "#0102ff", "rgba(1, 2, 255, 0.5)"],
  ["hsla(0, 100%, 50%, 1)", "#ff0000", "rgba(255, 0, 0, 0.5)"],
  ["hsl(120, 100%, 25%)", "#008000", "rgba(0, 127.5, 0, 0.5)"],
  ["hsla(208, 80%, 60%, 1)", "#479eeb", null],
  ["hsla(0, 0%, 65%, 1)", "#a6a6a6", null],
  ["red", "#888888", "red"],
])("reads %s", (color, hex, faded) => {
  expect(cssColorToHex(color)).toBe(hex);
  if (faded) expect(withAlpha(color, 0.5)).toBe(faded);
});
