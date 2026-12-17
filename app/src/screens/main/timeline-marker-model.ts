// Where the rollback marker is drawn (no React, no DOM): the marker takes no room of its own in the row of steps. It is a thin bar laid over the space that
// stands between two steps anyway (the row's gap), so no step ever moves, whichever place the marker has and however it is dragged. This file works out the
// x of that place from the rectangles of the items, and when the track has to scroll to keep the marker in view.

/** One thing in the row that has an edge of a gap: a step, a folded group, or the strip of an unfolded group, with its rectangle inside the track's content. */
export interface MarkerItem {
  /** The gap in front of this item, as a position (the number of steps before it); absent for the first step of an unfolded group, whose strip owns that gap. */
  gapBefore?: number | undefined;
  /** The positions an item spans: from its first step to the place after its last one (a folded group spans several; a step spans one). Absent for strips. */
  first?: number | undefined;
  last?: number | undefined;
  /** The item stands inside the strip of an unfolded group, where steps touch without a gap. */
  inGroup: boolean;
  left: number;
  right: number;
}

/**
 * The centre of the place a marker at `position` (steps in front of it) has, in the track's content coordinates, or null for an empty row. `gap` is the space
 * between two items of the row. Between two items it is the middle of the space; inside an unfolded group, where the steps touch, the line between them; before
 * the first item and after the last one half a gap off the edge; inside a folded group (the marker is "in" it) after its strip.
 */
export function markerCentre(items: readonly MarkerItem[], position: number, gap: number): number | null {
  if (items.length === 0) return null;
  const before = items.find((i) => i.gapBefore === position);
  if (before) return before.inGroup ? before.left : before.left - gap / 2;
  const inside = items.find((i) => i.first !== undefined && i.last !== undefined && i.first < position && position < i.last);
  if (inside) return inside.right + gap / 2;
  return Math.max(...items.map((i) => i.right)) + gap / 2;
}

/** The width of the bar that is drawn (its grab area is wider, see Timeline.tsx). */
export const MARKER_WIDTH = 3;

/** The margin from the edge of the track at which the marker counts as having reached the edge. */
export const MARKER_EDGE = 24;

/**
 * Where the track has to scroll so the marker at `x` is in view, or null when it is in view already. Paged, not followed: a marker that reaches an edge brings
 * the track on by (nearly) a whole page, so the marker stands at the other edge and the track stays quiet for as many steps as fit.
 */
export function scrollForMarker(x: number, scrollLeft: number, viewWidth: number, contentWidth: number): number | null {
  const margin = Math.min(MARKER_EDGE, viewWidth / 4);
  let target: number | null = null;
  if (x > scrollLeft + viewWidth - margin) target = x - margin;
  else if (x < scrollLeft + margin) target = x - viewWidth + margin;
  if (target === null) return null;
  return Math.max(0, Math.min(Math.max(0, contentWidth - viewWidth), Math.round(target)));
}
