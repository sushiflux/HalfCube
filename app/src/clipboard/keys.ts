// Ctrl+C and Ctrl+V: which key events are ours (decided here, once, for the window's key handler in use-clipboard.ts; pure, no React and no DOM). The same rule
// as the Space bar (repeat-last-model.ts) and the digit keys (view-keys.ts): only with the focus on the page, in the 3D view or on a row of the browser tree (there only for parts), never in a text
// field, a select, a menu or a dialog, which keep Ctrl+C and Ctrl+V for themselves (text). Shift and Alt (also AltGr) make it another shortcut; a key held
// down pastes once, an earlier handler's key and an input method's are never ours.
import { chordOf } from "../keys/chord.ts";
import { FIXED_CHORD } from "../keys/keymap-schema.ts";
import type { FocusZone } from "../screens/main/repeat-last-model.ts";

export interface ClipboardKeyEvent {
  /** The character the key types and its place (keys/chord.ts decides which counts: the letter on the key cap). */
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
}

export interface ClipboardKeyFacts {
  zone: FocusZone;
  /** The key belongs to a text field, a select or a dialog (ui/typing-target.ts). */
  keysBelongToTarget: boolean;
  /** A modal dialog covers the window (the page behind is inert). */
  inert: boolean;
  /** A menu or a list of choices is open. */
  menuOpen: boolean;
  /** The focus is on a row of the browser tree, where a part can be copied and put in again. */
  inTree?: boolean;
}

export type ClipboardKeyAction = "copy" | "paste";

/** The fixed keys Ctrl+C and Ctrl+V (keys/keymap-schema.ts); Command on a Mac counts like Ctrl, Shift and Alt make it another chord. */
export function clipboardKeyAction(event: ClipboardKeyEvent, facts: ClipboardKeyFacts): ClipboardKeyAction | null {
  const chord = chordOf(event);
  const action = chord === FIXED_CHORD.copy ? "copy" : chord === FIXED_CHORD.paste ? "paste" : null;
  if (action === null) return null;
  if (event.defaultPrevented || event.repeat || event.isComposing) return null;
  if ((facts.zone === "other" && facts.inTree !== true) || facts.keysBelongToTarget || facts.inert || facts.menuOpen) return null;
  return action;
}
