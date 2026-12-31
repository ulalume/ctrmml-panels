import { el } from "./dom";

/** An icon by its class names; the app has the codicon font and its styles. */
export function createCodicon(name: string, className = ""): HTMLSpanElement {
  const icon = el("span", `codicon codicon-${name} ${className}`.trimEnd());
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

export function createIconButton(
  icon: string,
  title: string,
  onClick: (button: HTMLButtonElement) => void,
): HTMLButtonElement {
  const button = el("button", "row pane-icon-btn", createCodicon(icon));
  button.title = title;
  button.addEventListener("click", () => onClick(button));
  return button;
}
