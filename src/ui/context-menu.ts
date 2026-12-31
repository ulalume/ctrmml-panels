import "../styles/popup.css";
import { createCodicon } from "./codicon";
import { el } from "./dom";
import { closePopup, float, type Anchor } from "./popup";

export interface ContextMenuItem {
  label?: string;
  icon?: string;
  action?: () => void;
  children?: ContextMenuItem[];
  danger?: boolean;
  disabled?: boolean;
  /** A line, with the label of what follows it. */
  separator?: boolean;
}

/** Shows a menu, or closes the popup that is open for the same element. */
export function showContextMenu(items: ContextMenuItem[], anchor: Anchor): void {
  if (closePopup(anchor)) return;
  const menu = el("div", "context-menu");
  const close = () => {
    unfloat();
    menu.remove();
  };
  addItems(menu, items, close);
  document.body.append(menu);
  const unfloat = float(menu, anchor ?? { x: 0, y: 0 }, 4, close);
}

function addItems(
  menu: HTMLElement,
  items: ContextMenuItem[],
  closeAll: () => void,
): void {
  let open: { owner: HTMLElement; submenu: HTMLElement } | null = null;

  const closeSubmenu = () => {
    open?.submenu.remove();
    open = null;
  };

  const openSubmenu = (owner: HTMLElement, children: ContextMenuItem[]) => {
    if (open?.owner === owner) return;
    closeSubmenu();
    const submenu = el("div", "context-menu context-submenu");
    addItems(submenu, children, closeAll);
    menu.append(submenu);
    open = { owner, submenu };

    const { left, right, top, bottom } = owner.getBoundingClientRect();
    const { width, height } = submenu.getBoundingClientRect();
    const endX = window.innerWidth - width;
    const endY = window.innerHeight - height;
    // Without room on either side, it goes over the rows below its own.
    const isBeside = right <= endX || left >= width;
    const x = right <= endX ? right : isBeside ? left - width : endX - 4;
    const y = isBeside ? top : bottom;
    submenu.style.left = `${Math.max(4, x)}px`;
    submenu.style.top = `${y <= endY ? y : Math.max(4, endY - 4)}px`;
  };

  for (const item of items) {
    if (item.separator) {
      menu.append(el("div", "context-menu-separator"));
      if (item.label)
        menu.append(el("div", "muted context-menu-label", item.label));
      continue;
    }
    const { label = "", icon, action, children, disabled } = item;
    const row = el("div", "row item context-menu-item");
    row.classList.toggle("danger", !!item.danger);
    row.classList.toggle("disabled", !!disabled);
    if (icon) row.append(createCodicon(icon, "item-icon"), " ");
    row.append(label);
    if (children) row.append(createCodicon("chevron-right", "submenu-arrow"));
    menu.append(row);

    if (children && !disabled) {
      row.addEventListener("mouseenter", () => openSubmenu(row, children));
      // Touch has no hover: there a tap toggles the submenu.
      row.addEventListener("click", () =>
        open?.owner === row ? closeSubmenu() : openSubmenu(row, children),
      );
      continue;
    }
    row.addEventListener("mouseenter", closeSubmenu);
    if (action && !disabled)
      row.addEventListener("click", () => {
        closeAll();
        action();
      });
  }
}
