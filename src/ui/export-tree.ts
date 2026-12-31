import { basename, dirname } from "../utils/path-utils";
import { createCodicon, createIconButton } from "./codicon";
import { createCheckbox, el, setVisible } from "./dom";

/** A song or a folder. */
interface Entry {
  path: string;
  /** Null for a song. */
  children: Entry[] | null;
  /** The row, and the entries of a folder below it. */
  element: HTMLElement;
  row: HTMLElement;
  input: HTMLInputElement;
  info: HTMLElement;
}

/** What is wrong with a song: it cannot be exported, or not as it plays. */
interface Problem {
  kind: "failed" | "warned";
  title: string;
}

const songsIn = (entry: Entry): Entry[] =>
  entry.children?.flatMap(songsIn) ?? [entry];

/**
 * The songs at `paths` in their folders, with a checkbox for each. Those in
 * `chosen` are checked at first.
 */
export function createExportTree(
  paths: readonly string[],
  chosen: readonly string[],
  onChange: () => void,
) {
  const entries = new Map<string, Entry>();

  const root = add("/", null, true);
  for (const path of paths) {
    const song = add(path, folderAt(dirname(path)), false);
    song.input.checked = chosen.includes(path);
  }
  sort(root);
  const element = el("div", "export-songs", root.element);
  setVisible(root.row, root.children!.length > 1);
  element.style.setProperty("--rows", String(entries.size));
  refresh();

  function folderAt(path: string): Entry {
    return entries.get(path) ?? add(path, folderAt(dirname(path)), true);
  }

  function add(path: string, parent: Entry | null, isFolder: boolean): Entry {
    const info = el("span", "muted ellipsis export-info");
    const { label, input } = createCheckbox(
      "row export-label",
      el("span", "ellipsis export-name", basename(path) || "All Files"),
      info,
    );
    const row = el("div", "row export-row", label);
    const element = el("div", isFolder ? "export-folder" : "export-song", row);
    const entry = { path, children: isFolder ? [] : null, element, row, input, info };
    entries.set(path, entry);
    parent?.children!.push(entry);
    row.style.setProperty("--depth", String(path.split("/").length - 2));
    input.addEventListener("change", () => {
      for (const song of songsIn(entry)) song.input.checked = input.checked;
      refresh();
      onChange();
    });
    if (parent && isFolder) row.prepend(createFoldButton(element));
    return entry;
  }

  function createFoldButton(folder: HTMLElement): HTMLElement {
    const button = createIconButton("chevron-down", "Fold", () => {
      const isFolded = folder.classList.toggle("folded");
      button.setAttribute("aria-expanded", String(!isFolded));
    });
    button.setAttribute("aria-expanded", "true");
    return button;
  }

  /** As the file tree has them: folders first. */
  function sort({ element, children }: Entry): void {
    if (!children) return;
    children.sort(
      (a, b) =>
        Number(!!b.children) - Number(!!a.children) || a.path.localeCompare(b.path),
    );
    children.forEach(sort);
    element.append(...children.map((child) => child.element));
  }

  /** Shows in the folders what is checked in them. */
  function refresh(): void {
    for (const { children, input, info } of entries.values()) {
      if (!children) continue;
      const songs = children.flatMap(songsIn);
      const count = songs.filter((song) => song.input.checked).length;
      input.checked = count === songs.length;
      input.indeterminate = count > 0 && count < songs.length;
      info.textContent = `${count} / ${songs.length}`;
    }
  }

  return {
    element,

    /** The checked songs, in the order of the rows. */
    chosen: () =>
      songsIn(root)
        .filter(({ input }) => input.checked)
        .map(({ path }) => path),

    uncheck(songs: readonly string[]): void {
      for (const path of songs) entries.get(path)!.input.checked = false;
      refresh();
      onChange();
    },

    /** Shows a text about a song in its row. */
    describe(path: string, text: string, problem?: Problem): void {
      const { element, info } = entries.get(path)!;
      const isWarned = problem?.kind === "warned";
      info.replaceChildren(...(isWarned ? [createCodicon("warning")] : []), text);
      info.title = problem?.title ?? "";
      element.classList.toggle("failed", problem?.kind === "failed");
      element.classList.toggle("warned", isWarned);
    },

    /** Scrolls to a song or a folder. */
    reveal(path: string): void {
      const row = entries.get(path)?.row;
      if (row) element.scrollTop = row.offsetTop - element.clientHeight / 3;
    },
  };
}
