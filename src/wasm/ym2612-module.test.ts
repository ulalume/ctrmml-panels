import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { DIST, moduleFactory } from "./built-module.test-util";

it("loads the wasm file that locateFile() names", async () => {
  const locateFile = vi.fn((file: string) => join(DIST, file));
  await moduleFactory("createYm2612Module", join(DIST, "ym2612_format"))({ locateFile });
  expect(locateFile).toHaveBeenCalledWith("ym2612_format.wasm", expect.any(String));
});
