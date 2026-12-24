// The "Datei" menu as data, the keyboard shortcuts of its commands and the arrow-key movement inside it. Pure, so the
// menu component only draws. One "Exportieren…" entry opens the export dialog, which holds the format choice; there is never one entry per format.
import type { MessageKey } from "../i18n/types.ts";
import { chordOf } from "../keys/chord.ts";
import { FIXED_CHORD } from "../keys/keymap-schema.ts";
import { lockedReason } from "../platform-limits.ts";

export type FileCommandKey = "new" | "open" | "save" | "saveAs" | "import" | "export" | "print";

/** The command of the registry each entry runs. */
export const FILE_COMMAND: Record<FileCommandKey, "document.new" | "document.open" | "document.save" | "document.saveAs" | "import.open" | "export.open" | "print.open"> = {
  new: "document.new",
  open: "document.open",
  save: "document.save",
  saveAs: "document.saveAs",
  import: "import.open",
  export: "export.open",
  print: "print.open",
};

export interface MenuEntry {
  key: FileCommandKey;
  label: MessageKey;
  /** The text of the shortcut at the right edge; null for an entry that has none. */
  shortcut: MessageKey | null;
  /** A separator line is drawn above this entry. */
  separatorAbove: boolean;
}

export const FILE_MENU: readonly MenuEntry[] = [
  { key: "new", label: "files.menu.new", shortcut: "files.menu.shortcutNew", separatorAbove: false },
  { key: "open", label: "files.menu.open", shortcut: "files.menu.shortcutOpen", separatorAbove: false },
  { key: "save", label: "files.menu.save", shortcut: "files.menu.shortcutSave", separatorAbove: true },
  { key: "saveAs", label: "files.menu.saveAs", shortcut: "files.menu.shortcutSaveAs", separatorAbove: false },
  { key: "import", label: "steps.import.menu", shortcut: null, separatorAbove: true },
  { key: "export", label: "steps.export.menu", shortcut: null, separatorAbove: false },
  { key: "print", label: "steps.print.fileMenu", shortcut: null, separatorAbove: false },
];

export interface MenuAvailability {
  /** The file service exists (the desktop program with a running engine session). */
  available: boolean;
  /** "Speichern" has something to do (unsaved changes, or no file yet). */
  canSave: boolean;
  /** Why an entry cannot be used in the workspace of the window, or undefined: it can. */
  locked?: ((key: FileCommandKey) => string | undefined) | undefined;
}

/** Whether an entry can be used now. */
export function entryEnabled(key: FileCommandKey, availability: MenuAvailability): boolean {
  if (!availability.available || lockedReason("file", key) !== undefined || availability.locked?.(key) !== undefined) return false;
  return key === "save" ? availability.canSave : true;
}

export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

const FILE_CHORDS: Readonly<Record<string, FileCommandKey>> = { [FIXED_CHORD.new]: "new", [FIXED_CHORD.open]: "open", [FIXED_CHORD.save]: "save", [FIXED_CHORD.saveAs]: "saveAs" };

/**
 * The file command a key press stands for: the fixed keys Ctrl+N, Ctrl+O, Ctrl+S, Ctrl+Shift+S (Cmd on a Mac; keys/keymap-schema.ts, read as a chord
 * like every key of the program, keys/chord.ts). Alt means AltGr on many keyboards and never counts.
 */
export function fileShortcut(event: KeyLike): FileCommandKey | null {
  const chord = chordOf(event);
  return chord === null ? null : (FILE_CHORDS[chord] ?? null);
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
