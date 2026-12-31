// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import type { LicenseInfo } from "../mml/license-meta";
import {
  createLicenseEditorPanel,
  type LicenseEditorPanelElements,
} from "./license-editor-panel";

let panel: LicenseEditorPanelElements;
let written: LicenseInfo;

beforeEach(() => {
  panel = createLicenseEditorPanel();
  panel.onWrite = (info) => (written = info);
  document.body.replaceChildren(panel.container);
});

const write = () => {
  panel.container.querySelector("button")!.click();
  return written;
};
const license = (loaded?: string) => {
  panel.load({ license: loaded });
  return write().license;
};
const choose = (text: string) =>
  [...panel.container.querySelectorAll("label")]
    .find((label) => label.textContent === text)!
    .click();
const preview = () => {
  const [text, link] = panel.container.querySelector(".license-editor-preview")!
    .children as HTMLCollectionOf<HTMLElement>;
  return [text.textContent, link.style.display === "none" ? "" : link.textContent];
};

it("does not carry the license of one file over to the next", () => {
  const initial = license();
  for (const other of ["MIT", "All Rights Reserved", "CC BY-NC-SA"]) {
    expect(license(other)).toBe(other);
    expect(license()).toBe(initial);
    choose("Other");
    expect(write().license).toBe("Other");
  }
});

it.each(["MIT", "All Rights Reserved"])(
  "offers the initial terms again after a file under %s",
  (other) => {
    const initial = license();
    license("CC BY-NC-ND");
    license(other);
    choose("Creative Commons");
    expect(write().license).toBe(initial);
  },
);

it.each([
  ["CC0", "publicdomain/zero/1.0"],
  ["CC BY", "licenses/by/4.0"],
  ["CC BY-SA", "licenses/by-sa/4.0"],
  ["CC BY-NC", "licenses/by-nc/4.0"],
  ["CC BY-NC-SA", "licenses/by-nc-sa/4.0"],
  ["CC BY-ND", "licenses/by-nd/4.0"],
  ["CC BY-NC-ND", "licenses/by-nc-nd/4.0"],
])("shows and writes %s", (name, path) => {
  expect(license(name)).toBe(name);
  expect(preview()).toEqual([`#license ${name}`, `https://creativecommons.org/${path}/`]);
});

it("follows the choices", () => {
  const seen = [
    "Allow commercial use",
    "Require same license (SA)",
    "Transcription / Arrangement",
    "Allow derivatives",
    "Allow derivatives",
    "Require attribution (BY)",
    "All Rights Reserved",
    "Other",
  ].map((text) => {
    choose(text);
    return preview()[0]!.replace("#license ", "");
  });
  expect(seen).toEqual([
    "CC BY-NC",
    "CC BY-NC-SA",
    "CC BY-NC-SA (program only)",
    "CC BY-NC-ND (program only)",
    "CC BY-NC (program only)",
    "CC0 (program only)",
    "All Rights Reserved",
    "Other (program only)",
  ]);
});

it("writes the trimmed fields", () => {
  panel.load({ workType: "earCopy", title: " T ", creator: "A ", composer: " B", license: "MIT " });
  expect(write()).toEqual({
    workType: "earCopy",
    title: "T",
    creator: "A",
    composer: "B",
    license: "MIT",
  });
});
