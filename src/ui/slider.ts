import { el } from "./dom";

export const ROW_CLASSES = {
  row: "row fm-editor-param-row",
  input: "",
  value: "code-text fm-editor-value",
};

/** A labelled range input with its value written beside it. */
export function createSlider(
  classes: typeof ROW_CLASSES,
  label: string,
  [min, max]: [number, number],
  onInput: (value: number) => void,
  format: (value: number) => string = String,
) {
  const input = el("input", classes.input);
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  const valueEl = el("span", classes.value);
  const setValue = (value: number): void => {
    input.value = String(value);
    valueEl.textContent = format(value);
  };
  setValue(min);
  input.addEventListener("input", () => {
    valueEl.textContent = format(input.valueAsNumber);
    onInput(input.valueAsNumber);
  });
  const row = el("div", classes.row, el("label", "muted", label), input, valueEl);
  return { row, input, setValue };
}
