/**
 * Player keyboard shortcuts (spec §4): ← → step, Space play/pause, Home/End.
 * Shift+← / Shift+→ move 10 steps. Pure, so it is unit-tested.
 */
export type ShortcutAction = "next" | "prev" | "next10" | "prev10" | "toggle" | "first" | "last";

export interface KeyInfo {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export interface TargetInfo {
  /** upper-case tag name, e.g. "INPUT" */
  tag: string;
  /** the element (or an ancestor) is contentEditable */
  editable?: boolean;
  /** focus is inside the Monaco editor */
  inEditor?: boolean;
  role?: string | null;
}

/** Elements that already use these keys themselves: never steal them. */
const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const KEY_ROLES = new Set(["option", "listbox", "combobox", "slider", "menuitem", "menu", "separator", "textbox", "spinbutton"]);

export function shortcutAction(e: KeyInfo, target: TargetInfo): ShortcutAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (TYPING_TAGS.has(target.tag) || target.editable || target.inEditor) return null;
  if (target.role && KEY_ROLES.has(target.role)) return null;
  switch (e.key) {
    case "ArrowRight":
      return e.shiftKey ? "next10" : "next";
    case "ArrowLeft":
      return e.shiftKey ? "prev10" : "prev";
    case " ":
    case "Spacebar":
      // Space on a focused button/link presses it natively: don't double up
      return target.tag === "BUTTON" || target.tag === "A" ? null : "toggle";
    case "Home":
      return "first";
    case "End":
      return "last";
    default:
      return null;
  }
}

export function describeTarget(el: Element | null): TargetInfo {
  if (!el) return { tag: "BODY" };
  const html = el as HTMLElement;
  return {
    tag: el.tagName.toUpperCase(),
    editable: Boolean(html.isContentEditable),
    inEditor: Boolean(el.closest?.(".monaco-editor")),
    role: el.getAttribute("role"),
  };
}

export const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "→ / ←", action: "next / previous step" },
  { keys: "Shift + → / ←", action: "10 steps forward / back" },
  { keys: "Space", action: "play / pause" },
  { keys: "Home / End", action: "first / last step" },
];
