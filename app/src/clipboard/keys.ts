// Ctrl+C and Ctrl+V: which key events are ours (decided here, once, for the window's key handler in use-clipboard.ts; pure, no React and no DOM). The same rule
// as the Space bar (repeat-last-model.ts, E115) and the digit keys (view-keys.ts, E89): only with the focus on the page or in the 3D view, never in a text
// field, a select, a menu or a dialog, which keep Ctrl+C and Ctrl+V for themselves (text). Shift and Alt (also AltGr) make it another shortcut; a key held
// down pastes once, an earlier handler's key and an input method's are never ours.
import type { FocusZone } from "../screens/main/repeat-last-model.ts";

export interface ClipboardKeyEvent {
  /** The physical key (KeyboardEvent.code): the same on every keyboard layout. */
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
}

export type ClipboardKeyAction = "copy" | "paste";

export function clipboardKeyAction(event: ClipboardKeyEvent, facts: ClipboardKeyFacts): ClipboardKeyAction | null {
  const action = event.code === "KeyC" ? "copy" : event.code === "KeyV" ? "paste" : null;
  if (action === null) return null;
  // Command on a Mac counts like Ctrl; exactly one of them, nothing else held.
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  if (event.defaultPrevented || event.repeat || event.isComposing) return null;
  if (facts.zone === "other" || facts.keysBelongToTarget || facts.inert || facts.menuOpen) return null;
  return action;
}
