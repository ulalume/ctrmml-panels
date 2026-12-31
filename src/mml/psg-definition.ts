/** The MML of an `@N psg` definition, read and rewritten token by token. */

import { psgTokens, type PsgToken } from "../wasm/lang-core";
import {
  fitsDriver,
  MAX_LENGTH,
  segment,
  type PsgEnvelope,
  type PsgSegment,
} from "./psg-envelope";

/** A token with its place in the definition. */
type PlacedToken = PsgToken & { text: string; start: number; end: number };

/** What a definition is made of besides `l:N`. */
type Part = PsgSegment | "/" | "|";

function tokensOf(definition: string): PlacedToken[] {
  const lineStarts = [0];
  for (const { index } of definition.matchAll(/\n/g))
    lineStarts.push(index + 1);
  return (psgTokens(definition) ?? []).map((token) => {
    const [start, end] = [token.range.start, token.range.end].map(
      ({ line, character }) => lineStarts[line] + character,
    );
    return { ...token, text: definition.slice(start, end), start, end };
  });
}

/** The tokens of a definition on one line, without its comments. */
export const definitionLine = (definition: string): string =>
  tokensOf(definition)
    .map(({ text }) => text)
    .join(" ");

/** The envelope of a definition, or why the graph cannot show it. */
export function readEnvelope(definition: string): PsgEnvelope | string {
  const segments: PsgSegment[] = [];
  let hold: number | null = null;
  let loop: number | null = null;
  for (const token of tokensOf(definition)) {
    if (token.kind === "unknown") return `Cannot read ${token.text}`;
    if (token.kind === "volume") {
      const { value, target, length } = token;
      if (length > MAX_LENGTH) return `The longest length is ${MAX_LENGTH}`;
      segments.push(segment(value, target, length));
    } else if (token.kind === "loop") {
      if (loop !== null) return "Only one | can be used";
      loop = segments.length;
    } else if (token.kind === "sustain") {
      if (hold !== null) return "Only one / can be used";
      if (loop === segments.length) return "Nothing between | and /";
      // Without a volume before it, `/` holds the full one.
      if (!segments.length) segments.push(segment(15));
      hold = segments.length;
    }
  }
  if (!segments.length) return "No volume yet";
  if (loop === segments.length) return "Nothing to repeat after |";
  // Without a release, the note ends at key off.
  if (hold === segments.length) segments.push(segment(0));
  const envelope = { segments, hold, loop };
  return fitsDriver(envelope) ? envelope : "Too long for the driver";
}

function partsOf({ segments, hold, loop }: PsgEnvelope): Part[] {
  return segments.flatMap((s, i): Part[] => [
    ...(i === hold ? (["/"] as const) : []),
    ...(i === loop ? (["|"] as const) : []),
    s,
  ]);
}

function isPart(token: PlacedToken, part: Part): boolean {
  if (part === "/") return token.kind === "sustain";
  if (part === "|") return token.kind === "loop";
  if (token.kind !== "volume") return false;
  const { value, target, length } = segment(
    token.value,
    token.target,
    token.length,
  );
  return (
    value === part.value && target === part.target && length === part.length
  );
}

function partText(part: Part, hasDefaultLength: boolean): string {
  if (typeof part === "string") return part;
  const { value, target, length } = part;
  if (value === target) {
    return length === 1 && !hasDefaultLength
      ? `${value}`
      : `${value}:${length}`;
  }
  const isPlain = length === Math.abs(target - value) + 1;
  return `${value}>${target}${isPlain ? "" : `:${length}`}`;
}

/** Takes a token out with the separators to the one before it on its line, or
 * the line when nothing else is on it. */
function withoutToken(
  definition: string,
  { start, end }: PlacedToken,
  previous: PlacedToken | undefined,
): string {
  const lineStart = definition.lastIndexOf("\n", start - 1) + 1;
  if (previous && previous.start >= lineStart) {
    return definition.slice(0, previous.end) + definition.slice(end);
  }
  const before = definition.slice(0, start);
  const after = definition.slice(end).replace(/^[ \t,]+/, "");
  const isAlone = lineStart > 0 && /^\r?(\n|$)/.test(after);
  if (!isAlone) return before + after;
  return definition.slice(0, lineStart).replace(/\r?\n$/, "") + after;
}

/** Pairs of a slot and a text that are the same, in order, for as much of the
 * definition as possible: a mark moves, not the volumes it passes. */
function findSame(
  slots: PlacedToken[],
  texts: string[],
  isSame: (token: PlacedToken, index: number) => boolean,
): [slot: number, text: number][] {
  // The characters in the pairs from a slot and a text on.
  const kept = Array.from({ length: slots.length + 1 }, () =>
    new Array<number>(texts.length + 1).fill(0),
  );
  for (let i = slots.length - 1; i >= 0; i--) {
    for (let j = texts.length - 1; j >= 0; j--) {
      const both = isSame(slots[i], j)
        ? kept[i + 1][j + 1] + slots[i].text.length
        : 0;
      kept[i][j] = Math.max(both, kept[i + 1][j], kept[i][j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let [i, j] = [0, 0];
  while (kept[i][j]) {
    if (kept[i][j] === kept[i + 1][j]) i++;
    else if (kept[i][j] === kept[i][j + 1]) j++;
    else pairs.push([i++, j++]);
  }
  return pairs;
}

/**
 * Rewrites the tokens in `slots` to `texts`. Those that `isSame` finds
 * unchanged stay as they are, like all that is between the tokens.
 */
function rewrite(
  definition: string,
  tokens: PlacedToken[],
  slots: PlacedToken[],
  texts: string[],
  isSame: (token: PlacedToken, index: number) => boolean,
): string {
  if (!slots.length) {
    return definition.replace(/^[^;\n]*?\bpsg\b/i, (head) =>
      [head, ...texts].join(" "),
    );
  }
  const changed = new Map<PlacedToken, string | null>();
  let [slot, text] = [0, 0];
  const pairs = findSame(slots, texts, isSame);
  for (const [nextSlot, nextText] of [...pairs, [slots.length, texts.length]]) {
    const next = texts.slice(text, nextText);
    for (const token of slots.slice(slot, nextSlot)) {
      changed.set(token, next.shift() ?? null);
    }
    if (next.length && nextSlot > 0) {
      const last = slots[nextSlot - 1];
      changed.set(last, [changed.get(last) ?? last.text, ...next].join(" "));
    } else if (next.length) {
      changed.set(slots[0], [...next, slots[0].text].join(" "));
    }
    [slot, text] = [nextSlot + 1, nextText + 1];
  }

  // From the end, where the places of the tokens before stay right.
  return tokens.reduceRight((text, token, i) => {
    const replacement = changed.get(token);
    if (replacement === undefined) return text;
    if (replacement === null) return withoutToken(text, token, tokens[i - 1]);
    return text.slice(0, token.start) + replacement + text.slice(token.end);
  }, definition);
}

/** The definition with this envelope; what already describes it stays. */
export function withEnvelope(
  definition: string,
  envelope: PsgEnvelope,
): string {
  const tokens = tokensOf(definition);
  const slots = tokens.filter(({ kind }) => kind !== "default_length");
  const hasDefaultLength = slots.length < tokens.length;
  const parts = partsOf(envelope);
  const texts = parts.map((part) => partText(part, hasDefaultLength));
  return rewrite(definition, tokens, slots, texts, (token, i) =>
    isPart(token, parts[i]),
  );
}

/** The definition with the tokens of `line`, which `definitionLine` gives. */
export function withDefinitionLine(definition: string, line: string): string {
  const tokens = tokensOf(definition);
  const texts = tokensOf(`@1 psg ${line}`).map(({ text }) => text);
  return rewrite(
    definition,
    tokens,
    tokens,
    texts,
    (token, i) => token.text === texts[i],
  );
}
