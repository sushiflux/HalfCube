// The keyboard of a function dialog: which key press confirms, who takes the keyboard when the dialog opens, and Esc. Pure rules first,
// then the two hooks that wire them to the window.
import { useEffect, type RefObject } from "react";

/**
 * Whether the number field of a dialog may take the keyboard now: not while a text field outside the dialog (a rename in the tree, a
 * field of the settings) has it. A checkbox, a button or the 3D view holding the focus is free to give it up.
 */
export const mayTakeKeyboard = (focus: { inTextField: boolean; insideDialog: boolean }): boolean => !focus.inTextField || focus.insideDialog;

/**
 * Whether a key press confirms the dialog. Enter does, from the field and from anywhere in the window except a plain button (it keeps its
 * own Enter); a choice of a segmented bar is a radio button and has nothing to do with Enter, so Enter confirms there too. Not while an
 * input method is composing.
 */
export function confirmsOnKey(press: { key: string; composing: boolean; button: { role: string | null } | null }): boolean {
  if (press.key !== "Enter" || press.composing) return false;
  return press.button === null || press.button.role === "radio";
}

const TEXT_FIELD = "input:not([type='checkbox']):not([type='radio']),textarea,select,[contenteditable='true']";

/**
 * Gives the keyboard to `field` with its text selected, once when the dialog opens and again whenever `key` changes (another area or face
 * was chosen: the click in the view took the keyboard away). Never takes it from another text field outside the dialog.
 */
export function useTakeKeyboard(field: RefObject<HTMLInputElement | null>, key: string): void {
  useEffect(() => {
    const input = field.current;
    if (!input) return;
    const active = document.activeElement;
    const inTextField = active instanceof HTMLElement && active.matches(TEXT_FIELD);
    const insideDialog = active !== null && input.closest("[role='dialog']")?.contains(active) === true;
    if (!mayTakeKeyboard({ inTextField, insideDialog })) return;
    input.focus();
    input.select();
  }, [field, key]);
}

/** Esc cancels the dialog from anywhere in the window (a dialog on top, such as the settings, keeps its own Esc). */
export function useEscapeToCancel(active: boolean, cancel: () => void): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.getElementById("root")?.hasAttribute("inert")) return;
      event.preventDefault();
      cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, cancel]);
}
