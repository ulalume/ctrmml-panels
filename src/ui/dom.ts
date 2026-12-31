/** Create an element with its class and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

export function setVisible(element: HTMLElement, visible: boolean): void {
  element.style.display = visible ? "" : "none";
}

export function createOption(value: string, label: string): HTMLOptionElement {
  const option = el("option", "", label);
  option.value = value;
  return option;
}

/** A titled group of a select over `[value, label]` pairs. */
export function createOptionGroup(
  title: string,
  options: readonly (readonly [string, string])[],
): HTMLOptGroupElement {
  const group = el("optgroup", "", ...options.map((each) => createOption(...each)));
  group.label = title;
  return group;
}

/** A select over `[value, label]` pairs. */
export function createSelect<T extends string>(
  className: string,
  options: readonly (readonly [T, string])[],
  onChange: (value: T) => void,
): HTMLSelectElement {
  const select = el(
    "select",
    className,
    ...options.map((each) => createOption(...each)),
  );
  select.addEventListener("change", () => onChange(select.value as T));
  return select;
}

/** A checkbox in the label that holds it. */
export function createCheckbox(
  className: string,
  ...children: (Node | string)[]
): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = el("input");
  input.type = "checkbox";
  return { label: el("label", className, input, ...children), input };
}

/** A radio button in the label that holds it. */
export function createRadio(
  className: string,
  name: string,
  value: string,
  ...children: (Node | string)[]
): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = el("input");
  input.type = "radio";
  input.name = name;
  input.value = value;
  return { label: el("label", className, input, ...children), input };
}

/** Radio buttons over `[value, label]` pairs as one segmented control. */
export function createSegments<T extends string>(
  name: string,
  title: string,
  options: readonly (readonly [T, string])[],
  onChange: (value: T) => void,
) {
  const radios = options.map(([value, text]) => {
    const radio = createRadio("", name, value, text);
    radio.label.title = text;
    radio.input.addEventListener("change", () => onChange(value));
    return radio;
  });
  const element = el("div", "row segmented", ...radios.map(({ label }) => label));
  element.setAttribute("role", "radiogroup");
  element.setAttribute("aria-label", title);
  return {
    element,
    set(value: T | null): void {
      for (const { input } of radios) input.checked = input.value === value;
    },
    setDisabled(disabled: boolean): void {
      for (const { input } of radios) input.disabled = disabled;
    },
  };
}
