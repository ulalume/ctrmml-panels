import { expect, it } from "vitest";
import { driverRate, driverStep } from "./driver-rate";

it.each([
  [100, 1, 2188],
  [8000, 4, 8750],
  [13000, 6, 13125],
  [17500, 8, 17500],
  [44100, 8, 17500],
])("plays %i Hz at step %i of mdsdrv", (rate, step, played) => {
  expect(driverStep(rate)).toBe(step);
  expect(driverRate(step)).toBe(played);
});
