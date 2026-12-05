// For a button that starts a command (the tools of the toolbar): a press with the mouse leaves the focus on the page instead of moving it to
// the button. A button that keeps the focus after a click takes the Space bar for itself and presses itself again, which is not what Space
// means after a command (the repeat key, screens/main/repeat-last-model.ts). The keyboard is not touched: Tab reaches the button, its focus
// ring shows, and Enter and Space on it press it as always.

/** The `onMouseDown` of such a button: the press goes on as a click, but the button does not take the focus, and what had it lets go. */
export function releaseFocusOnPress(event: { preventDefault(): void }): void {
  // The default of a mouse press is to focus the element under it; without it the focus stays where it was.
  event.preventDefault();
  const active = document.activeElement;
  // What had the focus (a tree row, a field) lets go, as it would when the button took the focus; the page body has it then.
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}
