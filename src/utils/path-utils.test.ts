import { describe, expect, it } from "vitest";
import { isPathUnder, nextAvailableStem, relativePath, remapPath } from "./path-utils";

describe("remapPath", () => {
  it("rewrites an exact match", () => {
    expect(remapPath("/foo.mml", "/foo.mml", "/bar.mml")).toBe("/bar.mml");
  });
  it("rewrites descendants of a folder", () => {
    expect(remapPath("/docs/a.mml", "/docs", "/notes")).toBe("/notes/a.mml");
  });
  it("preserves deeper path segments", () => {
    expect(remapPath("/a/b/c/d.mml", "/a/b", "/x")).toBe("/x/c/d.mml");
  });
});

describe("isPathUnder (regression sanity for remapPath precondition)", () => {
  it("matches exact and descendant paths", () => {
    expect(isPathUnder("/docs", "/docs")).toBe(true);
    expect(isPathUnder("/docs/a.mml", "/docs")).toBe(true);
    expect(isPathUnder("/docs2/a.mml", "/docs")).toBe(false);
  });
});

describe("nextAvailableStem", () => {
  it.each([
    ["new", false, [], "new"],
    ["new", false, ["new", "new_2"], "new_3"],
    ["new_2", false, ["new_2"], "new_3"],
    ["new_1", false, [], "new"],
    ["new", true, [], "new_2"],
    ["new", true, ["new_2"], "new_3"],
    ["new_2", true, [], "new_3"],
    ["a_b_09", true, [], "a_b_10"],
    ["_2", true, [], "_2_2"],
  ])("of %s (duplicate: %s) beside %s is %s", async (base, duplicate, taken, stem) => {
    const isTaken = async (name: string) => (taken as string[]).includes(name);
    expect(await nextAvailableStem(base, isTaken, { duplicate })).toBe(stem);
  });

  it("gives up when every name is taken", async () => {
    await expect(nextAvailableStem("a", async () => true)).rejects.toThrow(
      "Could not find an available file name",
    );
  });
});

describe("relativePath", () => {
  it.each([
    ["/", "/a.wav", "a.wav"],
    ["/a/b", "/a/b/c.wav", "c.wav"],
    ["/a/b", "/a/c/d.wav", "../c/d.wav"],
    ["/a/b", "/c.wav", "../../c.wav"],
    ["/a/b", "/a", ".."],
  ])("from %s to %s is %s", (from, to, path) => {
    expect(relativePath(from, to)).toBe(path);
  });
});
