/** Input types that don't accept typed text; every other `<input>` type does. */
const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "range",
  "button",
  "submit",
  "reset",
  "color",
  "file",
]);

/**
 * Whether an input method takes the key. Safari ends the composition before it
 * reports the key that did so, and marks that key only with the code 229.
 */
export function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/** Whether text is typed into `el`: a text field or Monaco. */
export function isTypingContext(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT")
    return !NON_TEXT_INPUT_TYPES.has((el as HTMLInputElement).type);
  if (tag === "TEXTAREA") return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return el.closest(".monaco-editor") !== null;
}
