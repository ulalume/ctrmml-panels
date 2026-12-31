import { describe, expect, it } from "vitest";
import { formatError } from "./format-error";

describe("formatError", () => {
  it.each([
    [new Error("renderer failed"), "renderer failed"],
    [{ message: "structured failure" }, "structured failure"],
    ["plain failure", "plain failure"],
    [42, "42"],
    [{ reason: "bad channel" }, '{"reason":"bad channel"}'],
  ])("formats %o as useful text", (value, expected) => {
    const formatted = formatError(value);
    expect(formatted).toBe(expected);
    expect(formatted).not.toBe("[object Object]");
  });
});
