// Gives the focus back to an element once the page was drawn again (a name field closed, a row moved to another place).

const TEXT_FIELD = "input:not([type='checkbox']):not([type='radio']),textarea,[contenteditable='true']";

/**
 * Focuses what `find` gives after `frames` drawn frames. When the user has begun to type in another field by then (F2 pressed right after Esc on a busy
 * computer), that field keeps the focus: taking it away would close the field that has just opened.
 */
export function focusLater(find: () => HTMLElement | null | undefined, frames = 1): void {
  const before = document.activeElement;
  const wait = (left: number): void => {
    requestAnimationFrame(() => {
      if (left > 1) return wait(left - 1);
      const now = document.activeElement;
      if (now !== null && now !== before && now.matches(TEXT_FIELD)) return;
      find()?.focus();
    });
  };
  wait(frames);
}
