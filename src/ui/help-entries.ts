import { docs, type DocEntry } from "../wasm/lang-core";

export type HelpEntry = Omit<DocEntry, "insert">;

const FM_REGISTER_WRITE_FAMILIES = [
  { cmd: "tl", detail: "TL", doc: "Set total level. Supports +/- for relative." },
  { cmd: "dtml", detail: "DT/MUL", doc: "Override detune and multiplier. Value = (DT << 4) | MUL." },
  { cmd: "ksar", detail: "KS/AR", doc: "Override key scale and attack rate. Value = (KS << 6) | AR." },
  { cmd: "amdr", detail: "AM/DR", doc: "Override AM enable and decay rate. Value = (AM << 7) | DR." },
  { cmd: "sr", detail: "Sustain rate", doc: "Override sustain rate (0..31)." },
  { cmd: "slrr", detail: "SL/RR", doc: "Override sustain level and release rate. Value = (SL << 4) | RR." },
  { cmd: "ssg", detail: "SSG-EG", doc: "Override SSG-EG mode (0..15)." },
];

const FAMILY_ENTRIES = new Map(
  FM_REGISTER_WRITE_FAMILIES.map(({ cmd, detail, doc }): [string, HelpEntry] => [
    `${cmd}*`,
    {
      key: `${cmd}*`,
      label: `${cmd}<1..4> <value>`,
      detail: `${detail} operator 1-4.`,
      doc: `${doc} Use OP1..OP4 by replacing the number. Temporary until next instrument change.`,
    },
  ]),
);

/** `tl*`, `dtml*` and the like. */
export const REGISTER_FAMILY_KEYS = [...FAMILY_ENTRIES.keys()];

/** The key of the item for a command: `[` for `]`, `tl*` for `tl1`. */
export function helpKey(key: string): string {
  if (key === "]") return "[";
  if (key === "}") return "{";
  const family = key.replace(/[1-4]$/, "*");
  return FAMILY_ENTRIES.has(family) ? family : key;
}

/**
 * The commands that only work in quotes, labelled with them; one entry per FM
 * register family.
 */
export function platformHelpEntries(): HelpEntry[] {
  const { commands, platform_commands } = docs();
  const unquoted = new Set(commands.map(({ key }) => key));
  const entries = platform_commands
    .filter(({ key }) => !unquoted.has(key))
    .map((entry) => FAMILY_ENTRIES.get(helpKey(entry.key)) ?? entry);
  return [...new Set(entries)].map((entry) => ({
    ...entry,
    label: `'${entry.label}'`,
  }));
}
