// Where a floating menu goes (pure, tested in Node): under the button it belongs to, above it when there is no room below, or at a point
// (a right-click); always inside the window.
const GAP = 2;
const MARGIN = 8;

/** Where a menu of this size goes: under the button (above it when there is no room), or at the point; always inside the window. */
export function placeFloatingMenu(anchor: { left: number; top: number; bottom: number } | { x: number; y: number }, size: { width: number; height: number }, win: { width: number; height: number }): { left: number; top: number } {
  const x = "x" in anchor ? anchor.x : anchor.left;
  const below = "x" in anchor ? anchor.y : anchor.bottom + GAP;
  const above = "x" in anchor ? anchor.y - size.height : anchor.top - GAP - size.height;
  const left = Math.max(MARGIN, Math.min(win.width - size.width - MARGIN, x));
  const fitsBelow = below + size.height <= win.height - MARGIN;
  const top = fitsBelow ? below : above >= MARGIN ? above : Math.max(MARGIN, win.height - size.height - MARGIN);
  return { left, top };
}

