// Decides whether a key event belongs to the element that has the focus (typing, a dialog) or to the program's own shortcuts
// (Ctrl+Z, Ctrl+Y, the sketch tool letters, Esc, Delete). One rule for every global key handler.

const FIELD_SELECTOR = "input,textarea,select,[contenteditable='true']";
// A dialog and an open menu own their keys: Esc closes the menu first (it holds the focus), the arrows move inside it.
const DIALOG_SELECTOR = "[role='dialog'],[role='alertdialog'],[role='menu']";

/** A checkbox or radio takes no text: the shortcuts keep working while one has the focus (it stays focused after a click). */
const isToggle = (el: Element): boolean => el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");

/**
 * True when the key event is meant for its target: a text field, a select, an editable element, or anything inside a dialog or an
 * open menu (a checkbox in a dialog included: the dialog owns its keys). False for the work area, buttons and for a checkbox or radio
 * outside dialogs, so the program's shortcuts still work after one was ticked.
 */
export function keysBelongToTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(DIALOG_SELECTOR)) return true;
  const field = target.closest(FIELD_SELECTOR);
  return field !== null && !isToggle(field);
}

// A field that applies its text with Enter, or on leaving it, may keep the focus afterwards. It says which of two it is: something typed in it is still to be
// applied, or it shows what is applied. In the second case the user sees it as done, and undo, redo and Esc are not the field's although it has the focus.
export const UNAPPLIED = "data-unapplied";
const APPLIED = "data-nothing-typed";

/** Spread onto such a field. A button that stands among such fields, in a window that keeps its keys, takes `applyingField(false)`. */
export const applyingField = (unapplied: boolean): Readonly<Record<string, true>> => ({ [unapplied ? UNAPPLIED : APPLIED]: true });

export const isApplied = (target: EventTarget | null): boolean => target instanceof Element && target.hasAttribute(APPLIED);

/** Whether undo and redo typed there are the target's own; otherwise they are the document's. */
export const undoBelongsToTarget = (target: EventTarget | null): boolean => !isApplied(target) && keysBelongToTarget(target);

/** An open menu or list in the page: the keys of the window leave it alone. */
export function menuIsOpen(root: ParentNode): boolean {
  return root.querySelector("[role='menu'],[role='listbox']") !== null;
}
