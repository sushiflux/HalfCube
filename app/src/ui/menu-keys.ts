// The keys of our own menus, as pure functions (tested in Node): where the arrow keys move the focus, and which keys open a menu from its
// button. Shared by the menus of the navigation bar and the floating menus of the views.

/**
 * The index the arrow keys move the focus to inside a menu of `count` items, wrapping at both ends; from nowhere (-1) the first
 * item for Down and the last for Up. Home and End jump to the ends. Null for any other key.
 */
export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
  if (key === "ArrowUp") return current < 0 ? count - 1 : (current + count - 1) % count;
  return null;
}

/** Keys that open a menu from its button (Enter and Space click it by themselves): the menu lies above the bar, so Up, and Down too. */
export const openMenuKeys: readonly string[] = ["ArrowUp", "ArrowDown"];
