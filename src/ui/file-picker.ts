import { el, setVisible } from "./dom";
import { foldForSearch } from "../utils/search-text";
import { showPopupDialog } from "./popup";
import { isComposing } from "./typing-context";

interface PickerItem<T> {
  label: string;
  /** Where it is from, in the right column. */
  from: string;
  file: string;
  value: T;
}

interface FilePickerOptions<T> {
  placeholder: string;
  list(): Promise<PickerItem<T>[]>;
  /** What stands in place of an empty list, with a button if `fill` can fill it. */
  empty: { text: string; label: string; fill?(): Promise<void> };
  /** An item was selected. */
  onTry(value: T): void;
}

/**
 * Lists files of the project with a search field and calls `onTry` for each
 * one that is selected. Resolves to false if Escape dismissed the list.
 */
export async function showFilePicker<T>(
  anchor: HTMLElement,
  { placeholder, list, empty, onTry }: FilePickerOptions<T>,
): Promise<boolean> {
  let isEscaped = false;
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !isComposing(event)) isEscaped = true;
  };
  window.addEventListener("keydown", onKey, true);
  await showPopupDialog<void>({
    className: "file-picker",
    anchor,
    cancelResult: undefined,
    setup(dialog, close) {
      const field = el("input", "field file-picker-field");
      field.type = "search";
      field.placeholder = placeholder;
      field.autocomplete = "off";
      field.spellcheck = false;
      const listEl = el("div", "file-picker-list");
      const fill = el("button", "instrument-btn", empty.label);
      const message = el("div", "col muted file-picker-message", empty.text);
      if (empty.fill) message.append(fill);
      dialog.append(field, listEl, message);
      setVisible(message, false);

      interface Entry {
        row: HTMLElement;
        words: string;
        value: T;
      }
      let entries: Entry[] = [];
      let active: Entry | undefined;

      const select = (next: Entry | undefined) => {
        if (!next || next === active) return;
        active?.row.classList.remove("active");
        active = next;
        active.row.classList.add("active");
        active.row.scrollIntoView({ block: "nearest" });
        onTry(active.value);
      };
      const filter = () => {
        const terms = foldForSearch(field.value).split(/\s+/);
        for (const { row, words } of entries) {
          setVisible(row, terms.every((term) => words.includes(term)));
        }
      };
      const createEntry = ({ label, from, file, value }: PickerItem<T>) => {
        const row = el(
          "div",
          "row item file-picker-item",
          el("span", "ellipsis file-picker-name", label),
          el("span", "muted ellipsis file-picker-from", from),
        );
        row.title = file;
        const entry = { row, words: foldForSearch(`${label} ${file}`), value };
        row.addEventListener("click", () => select(entry));
        row.addEventListener("dblclick", () => close());
        return entry;
      };
      const load = async () => {
        entries = (await list()).map(createEntry);
        listEl.replaceChildren(...entries.map(({ row }) => row));
        setVisible(field, entries.length > 0);
        setVisible(message, entries.length === 0);
        filter();
        if (entries.length > 0) field.focus();
      };

      fill.addEventListener("click", async () => {
        fill.disabled = true;
        await empty.fill?.();
        fill.disabled = false;
        await load();
      });
      field.addEventListener("input", filter);
      dialog.addEventListener("keydown", (event) => {
        if (isComposing(event) || event.target === fill) return;
        if (event.key === "Enter") {
          event.preventDefault();
          close();
          return;
        }
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const shown = entries.filter(({ row }) => row.style.display !== "none");
        const at = active ? shown.indexOf(active) : -1;
        select(shown[Math.max(0, Math.min(at + step, shown.length - 1))]);
      });
      void load();
    },
  });
  window.removeEventListener("keydown", onKey, true);
  return !isEscaped;
}
