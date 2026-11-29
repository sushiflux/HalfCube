// The digit keys as saved camera views: Ctrl + digit saves the current view on that key, the digit alone jumps there.
// Decided here, once, for the window's key handler: which key event is a view key, and when it must be left alone.
import { isViewKey, type ViewKey } from "../../document/views.ts";

export interface ViewKeyEvent {
  /** The physical key (KeyboardEvent.code): the same on every keyboard layout, so a French keyboard's unshifted digit row works too. */
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
}

export interface ViewKeyContext {
  /** The key belongs to a text field, a select or a dialog (ui/typing-target.ts): typing a value has priority. */
  keysBelongToTarget: boolean;
  /** A modal dialog covers the window (the page behind is inert). */
  inert: boolean;
  /** A sketch tool is under way: its digits are typed values, so the digit alone must not jump to a view. */
  sketchToolRunning: boolean;
}

export interface ViewKeyAction {
  kind: "save" | "recall";
  key: ViewKey;
}

const DIGIT = /^(?:Digit|Numpad)([0-9])$/;

/** The digit a key event stands for (the digit row or the number pad), or null. */
export function digitOf(code: string): ViewKey | null {
  const m = DIGIT.exec(code);
  const digit = m?.[1];
  return digit !== undefined && isViewKey(digit) ? digit : null;
}

/**
 * What a key event means for the saved views, or null when it is none of ours. Alt, Meta and Shift make it another shortcut (AltGr
 * counts as Alt, so a layout's own characters on the digit row are left alone); Ctrl + digit saves, a digit alone recalls. A key
 * that an element or an earlier handler already took (a typed value, a dialog) is never ours, and neither is a key held down.
 */
export function viewKeyAction(event: ViewKeyEvent, context: ViewKeyContext): ViewKeyAction | null {
  const key = digitOf(event.code);
  if (key === null) return null;
  if (event.altKey || event.metaKey || event.shiftKey) return null;
  if (event.defaultPrevented || event.repeat || context.inert || context.keysBelongToTarget) return null;
  if (event.ctrlKey) return { kind: "save", key };
  // Without Ctrl the sketch tool owns the digits while it runs; Ctrl + digit is free there (the sketch lets Ctrl keys through).
  return context.sketchToolRunning ? null : { kind: "recall", key };
}
