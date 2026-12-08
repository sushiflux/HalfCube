// Where a floating menu goes (pure, tested in Node): under the button it belongs to, above it when there is no room below, or at a point
// (a right-click); always inside the window. A menu that fits neither side of its button is limited to the roomier side (it then scrolls
// inside itself), so it never covers the button it hangs under and never reaches out of the window.
const GAP = 2;
/** Least distance of a menu that fits to the window edge. */
const MARGIN = 8;
/** Distance of a menu that has to scroll to the window edge it is cut off at: wider, so the cut reads as a deliberate limit. */
const SCROLL_MARGIN = 16;

export interface MenuPlace {
  left: number;
  top: number;
  /** Set when the menu is taller than the room it has: its height is limited to this and it scrolls inside. */
  maxHeight?: number;
}

/** Where a menu of this size goes: under the button (above it when there is no room), or at the point; always inside the window. */
export function placeFloatingMenu(anchor: { left: number; top: number; bottom: number } | { x: number; y: number }, size: { width: number; height: number }, win: { width: number; height: number }): MenuPlace {
  const x = "x" in anchor ? anchor.x : anchor.left;
  const below = "x" in anchor ? anchor.y : anchor.bottom + GAP;
  const above = "x" in anchor ? anchor.y - size.height : anchor.top - GAP - size.height;
  const left = Math.max(MARGIN, Math.min(win.width - size.width - MARGIN, x));
  if (below + size.height <= win.height - MARGIN) return { left, top: below };
  if (above >= MARGIN) return { left, top: above };
  // A menu at a point that is taller than the window: from the top margin down, as tall as the window allows.
  if ("x" in anchor) {
    if (size.height <= win.height - 2 * MARGIN) return { left, top: Math.max(MARGIN, win.height - size.height - MARGIN) };
    return { left, top: SCROLL_MARGIN, maxHeight: win.height - 2 * SCROLL_MARGIN };
  }
  // A menu under a button that fits on neither side: it takes the roomier side and scrolls there, the button stays free.
  const roomBelow = win.height - SCROLL_MARGIN - below;
  const roomAbove = anchor.top - GAP - SCROLL_MARGIN;
  return roomBelow >= roomAbove ? { left, top: below, maxHeight: Math.max(0, roomBelow) } : { left, top: SCROLL_MARGIN, maxHeight: Math.max(0, roomAbove) };
}
