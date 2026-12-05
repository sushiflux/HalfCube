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

/** One entry as the arrow keys see it: where its middle lies (any common unit) and whether it can be taken. */
export interface MenuKeyEntry {
  y: number;
  disabled: boolean;
}

/**
 * Left and Right in a menu of several columns: the entry in the next column (round and round) whose middle is nearest to the middle of the
 * entry the focus is on, so the row stays as near as it can; entries that cannot be taken are skipped, and a column with none of them is
 * passed over. `direction` is 1 for Right and -1 for Left. Null when there is only one column or no other column has an entry to take.
 */
export function menuColumnStep(columns: readonly (readonly MenuKeyEntry[])[], column: number, y: number, direction: 1 | -1): { column: number; index: number } | null {
  const count = columns.length;
  if (count < 2) return null;
  for (let step = 1; step < count; step++) {
    const target = (((column + direction * step) % count) + count) % count;
    let best = -1;
    columns[target]!.forEach((entry, index) => {
      if (!entry.disabled && (best < 0 || Math.abs(entry.y - y) < Math.abs(columns[target]![best]!.y - y))) best = index;
    });
    if (best >= 0) return { column: target, index: best };
  }
  return null;
}
