import "../styles/help-panel.css";
import { docs } from "../wasm/lang-core";
import { el } from "./dom";
import {
  helpKey,
  platformHelpEntries,
  REGISTER_FAMILY_KEYS,
  type HelpEntry,
} from "./help-entries";
import { tutorialPath, tutorialsFor, type TutorialRef } from "./help-tutorials";

export interface HelpPanelElements {
  container: HTMLElement;
  /**
   * Shows a command by its docs key (e.g. "v", "o") and scrolls to it; a key
   * without an item clears the detail.
   */
  selectCommand(key: string | null): void;
}

type OnTutorial = (ref: TutorialRef, anchor: HTMLElement) => void;

export interface HelpPanelOptions {
  /** Stands in the detail while no command is selected. */
  intro: HTMLElement[];
  /** Opens a tutorial; without it, the commands do not link theirs. */
  onTutorial?: OnTutorial;
  /** The link below the list; none without it. */
  manualUrl?: string;
}

export const HELP_TRACKS_KEY = "__tracks__";

/** The panel width in px from which the detail is beside the list. */
const ROW_LAYOUT_WIDTH = 480;

// Section titles with the keys of their items.
const COMMAND_SECTIONS = {
  "Notes & Duration": "notes r o l Q q s C R ^ & > <",
  "Volume & Pan": "v V p ( )",
  "Transpose & Pitch": "k K _ __ _{ + - =",
  "Instruments & Envelopes": "M G D",
  Tempo: "t T",
  "Control Flow": "L \\= \\ [ / {",
};
const PLATFORM_SECTIONS = {
  "Platform: FM / PSG": "fm3 lfo lforate mode",
  "Platform: PCM": "pcmmode pcmrate",
  "Platform: Macro Tracks": "carry",
  "Platform: FM Register Write": `write fbal ${REGISTER_FAMILY_KEYS.join(" ")}`,
};

type Section = [title: string, entries: HelpEntry[]];

const pick = (entries: HelpEntry[], keys: string) =>
  entries.filter(({ key }) => keys.split(" ").includes(key));

/** The sections with their entries; what is in none comes last, under `rest`. */
function group(
  entries: HelpEntry[],
  sections: Record<string, string>,
  rest: string,
): Section[] {
  const grouped = Object.entries(sections).map(([title, keys]): Section => [
    title,
    pick(entries, keys),
  ]);
  const listed = grouped.flatMap(([, picked]) => picked);
  return [
    ...grouped,
    [rest, entries.filter((entry) => !listed.includes(entry))],
  ];
}

/** Everything the panel lists. The items of a section are in docs order. */
function helpSections(): Section[] {
  const tables = docs();
  const metaCommands = "#title #composer #programmer #platform #option #group";
  const atMeta = tables.at_meta.filter(({ label }) =>
    tables.at_meta_completion_labels.includes(label),
  );
  const tracks = {
    key: HELP_TRACKS_KEY,
    label: tables.track_help_label,
    detail: "Track selector",
    doc: tables.track_doc_numeric,
  };
  // Without the closing brackets, which the opening ones explain.
  const commands = [...tables.commands, ...tables.help_only_commands].filter(
    ({ key }) => helpKey(key) === key,
  );
  const sections: Section[] = [
    ["Meta Commands", pick(tables.meta_keywords, metaCommands)],
    ["Editor", pick(tables.meta_keywords, "#license #timesig")],
    [
      "@ Definitions",
      [...atMeta, ...tables.instrument_types, ...tables.rate_offset],
    ],
    ["Tracks", [tracks]],
    ...group(commands, COMMAND_SECTIONS, "Other"),
    ...group(platformHelpEntries(), PLATFORM_SECTIONS, "Platform: Other"),
  ];
  return sections.filter(([, entries]) => entries.length > 0);
}

interface Item {
  element: HTMLElement;
  entry: HelpEntry;
}

/** A link that opens a tutorial instead of leaving the page. */
export function createTutorialLink(
  className: string,
  text: string,
  ref: TutorialRef,
  onTutorial: OnTutorial,
): HTMLElement {
  const link = el("a", className, text);
  link.href = "#";
  link.title = tutorialPath(ref);
  link.addEventListener("click", (event) => {
    event.preventDefault();
    onTutorial(ref, link);
  });
  return link;
}

export function createManualLink(
  className: string,
  text: string,
  url: string,
): HTMLElement {
  const link = el("a", className, text);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

export function createHelpPanel({
  intro,
  onTutorial,
  manualUrl,
}: HelpPanelOptions): HelpPanelElements {
  const list = el("div", "help-panel-list");
  const detail = el("div", "help-panel-detail");
  const container = el("div", "help-panel", list, detail);
  new ResizeObserver(() => {
    const isWide = container.clientWidth >= ROW_LAYOUT_WIDTH;
    container.classList.toggle("layout-row", isWide);
  }).observe(container);

  const items = new Map<string, Item>();
  let active: Item | undefined;

  for (const [title, entries] of helpSections()) {
    list.append(el("div", "muted help-panel-section", title));
    for (const entry of entries) {
      const element = el("div", "item ellipsis code-text help-panel-item", entry.label);
      element.title = entry.detail;
      list.append(element);
      const item = { element, entry };
      element.addEventListener("click", () => select(item));
      if (!items.has(entry.key)) items.set(entry.key, item);
    }
  }

  if (manualUrl) {
    const className = "note-link help-panel-manual";
    list.append(createManualLink(className, "App Manual", manualUrl));
  }

  const select = (item: Item | undefined) => {
    active?.element.classList.remove("active");
    active = item;
    if (!item) {
      detail.replaceChildren(...intro);
      detail.classList.add("is-empty");
      return;
    }
    const { element, entry } = item;
    element.classList.add("active");
    detail.classList.remove("is-empty");
    detail.replaceChildren(
      el("div", "help-panel-detail-label", entry.label),
      el("div", "help-panel-detail-doc", entry.doc || entry.detail),
    );
    if (!onTutorial) return;
    const links = tutorialsFor(entry.key).map((ref) =>
      createTutorialLink(
        "note-link",
        tutorialPath(ref).slice(1),
        ref,
        onTutorial,
      ),
    );
    if (links.length === 0) return;
    const label = el("div", "", "Tutorials");
    const card = el("div", "note-card code-text", label, ...links);
    detail.append(el("div", "help-panel-detail-tutorials", card));
  };
  select(undefined);

  return {
    container,
    selectCommand(key) {
      const item = items.get(helpKey(key ?? ""));
      select(item);
      item?.element.scrollIntoView({ block: "nearest" });
    },
  };
}
