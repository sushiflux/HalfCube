// The "Datei" menu as data, the keyboard shortcuts of its commands and the arrow-key movement inside it. Pure, so the
// menu component only draws. Import and export entries are not here: they appear with the features (E87).
import type { MessageKey } from "../i18n/types.ts";

export type FileCommandKey = "new" | "open" | "save" | "saveAs";

/** The command of the registry each entry runs. */
export const FILE_COMMAND: Record<FileCommandKey, "document.new" | "document.open" | "document.save" | "document.saveAs"> = {
  new: "document.new",
  open: "document.open",
  save: "document.save",
  saveAs: "document.saveAs",
};

export interface MenuEntry {
  key: FileCommandKey;
  label: MessageKey;
  shortcut: MessageKey;
  /** A separator line is drawn above this entry. */
  separatorAbove: boolean;
}

export const FILE_MENU: readonly MenuEntry[] = [
  { key: "new", label: "files.menu.new", shortcut: "files.menu.shortcutNew", separatorAbove: false },
  { key: "open", label: "files.menu.open", shortcut: "files.menu.shortcutOpen", separatorAbove: false },
  { key: "save", label: "files.menu.save", shortcut: "files.menu.shortcutSave", separatorAbove: true },
  { key: "saveAs", label: "files.menu.saveAs", shortcut: "files.menu.shortcutSaveAs", separatorAbove: false },
];

export interface MenuAvailability {
  /** The file service exists (the desktop program with a running engine session). */
  available: boolean;
  /** "Speichern" has something to do (unsaved changes, or no file yet). */
  canSave: boolean;
}

/** Whether an entry can be used now. */
export function entryEnabled(key: FileCommandKey, availability: MenuAvailability): boolean {
  if (!availability.available) return false;
  return key === "save" ? availability.canSave : true;
}

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * The file command a key press stands for: Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S (Cmd on a Mac). Alt means AltGr on many
 * keyboards and never counts.
 */
export function fileShortcut(event: KeyLike): FileCommandKey | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  switch (event.key.toLowerCase()) {
    case "n":
      return event.shiftKey ? null : "new";
    case "o":
      return event.shiftKey ? null : "open";
    case "s":
      return event.shiftKey ? "saveAs" : "save";
    default:
      return null;
  }
}

/** Which keys of the shortcut leave a text field alone: only Save (also Save as) works while one has the focus. */
export const worksInTextFields = (key: FileCommandKey): boolean => key === "save" || key === "saveAs";

/** The entry that gets the focus after an arrow key, Home or End; disabled entries are skipped. `current` is -1 for none. */
export function moveActive(enabled: readonly boolean[], current: number, key: "ArrowDown" | "ArrowUp" | "Home" | "End"): number {
  const n = enabled.length;
  if (!enabled.some(Boolean)) return -1;
  if (key === "Home") return enabled.findIndex(Boolean);
  if (key === "End") return enabled.lastIndexOf(true);
  if (current < 0) return key === "ArrowDown" ? enabled.findIndex(Boolean) : enabled.lastIndexOf(true);
  const step = key === "ArrowDown" ? 1 : -1;
  let index = current;
  for (let i = 0; i < n; i++) {
    index = (index + step + n) % n;
    if (enabled[index]) return index;
  }
  return current;
}
