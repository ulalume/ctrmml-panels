// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import type { Failure, LinkInfo, SongInfo } from "../panels/export-source";
import { createExportView } from "./export-view";

afterEach(() => localStorage.clear());

const song = (size: number): SongInfo => ({
  size,
  pcmSize: 0,
  introSamples: 0,
  loopSamples: 44_100 * 65,
  passSamples: 44_100 * 65,
  linesUp: true,
});

function setup(sizes: Record<string, number | string>, chosen = Object.keys(sizes)) {
  const source = {
    song: vi.fn(async (path: string): Promise<SongInfo | Failure> => {
      const size = sizes[path];
      return typeof size === "number" ? song(size) : { error: `${path}:${size}` };
    }),
    link: vi.fn(async (): Promise<LinkInfo | Failure | null> => null),
  };
  const onChange = vi.fn();
  const view = createExportView({ songs: Object.keys(sizes), chosen, source, onChange });
  const size = () => view.element.querySelector(".export-total strong")!.textContent;
  const infos = () =>
    [...view.element.querySelectorAll(".export-song .export-info")].map((info) => info.textContent);
  return { source, onChange, view, size, infos };
}

it("tells the choice and measures its songs", async () => {
  const { source, onChange, size, infos } = setup({ "/a.mml": 100, "/b.mml": 200 }, ["/b.mml"]);
  await vi.waitFor(() => expect(size()).toBe("200 B"));
  expect(infos()).toEqual(["", "loop 1:05"]);
  expect(source.song.mock.calls).toEqual([["/b.mml"]]);
  expect(onChange).toHaveBeenLastCalledWith({ format: "vgm", paths: ["/b.mml"] }, true);
});

it("measures changed songs again and keeps the size until then", async () => {
  const sizes: Record<string, number | string> = { "/a.mml": 100, "/b.mml": 200 };
  const { source, onChange, view, size, infos } = setup(sizes);
  await vi.waitFor(() => expect(size()).toBe("300 B"));

  source.song.mockClear();
  sizes["/b.mml"] = "2:8: bad note";
  view.refresh(["/b.mml"]);
  expect(size()).toBe("300 B");
  await vi.waitFor(() => expect(infos()).toEqual(["loop 1:05", "Line 2: bad note"]));
  expect(source.song.mock.calls).toEqual([["/b.mml"]]);
  expect(onChange).toHaveBeenLastCalledWith(expect.anything(), false);

  sizes["/b.mml"] = 50;
  view.refresh();
  await vi.waitFor(() => expect(size()).toBe("150 B"));
  expect(onChange).toHaveBeenLastCalledWith(expect.anything(), true);
});

it("asks for nothing more once it is closed", async () => {
  const { source, view } = setup({ "/a.mml": 100, "/b.mml": 200 });
  view.close();
  await new Promise((resolve) => setTimeout(resolve));
  expect(source.song).toHaveBeenCalledTimes(1);
});
