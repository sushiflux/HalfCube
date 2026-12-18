// Which form the context badge (ContextBar.tsx) takes in a view of a given width, as a pure function (tested in Node): the full badge, the compact
// row beside the axis navigator, or the compact row under it.

/** The wrapped badge needs at least this much width (the width its limit leaves) to keep its words whole; narrower, the compact form takes over. */
export const COMPACT_BELOW = 128;
/** The compact row needs at least this much (icon, a few letters of the name), and this much more with the "Zur Baugruppe" button. */
export const COMPACT_MIN = 80;
const COMPACT_MIN_BUTTON = 24;

export type BadgeForm = "full" | "compact" | "under";

/**
 * Which form the badge takes in a view body of `width` px: the full badge while its wrapped limit still leaves `COMPACT_BELOW`, the compact row beside
 * the navigator while that leaves room for it, else the compact row under the navigator. The three numbers are what the window sets as
 * --badge-reserve, --badge-reserve-wrapped and --badge-compact (the compact one counts like the others: what 100% less it leaves for the badge).
 */
export function badgeForm(width: number, reserve: { oneRow: number; wrapped: number; compact: number }, withButton: boolean): BadgeForm {
  if (width - Math.max(reserve.oneRow, reserve.wrapped) >= COMPACT_BELOW) return "full";
  return width - reserve.compact >= COMPACT_MIN + (withButton ? COMPACT_MIN_BUTTON : 0) ? "compact" : "under";
}
