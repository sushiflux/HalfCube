// Where a tooltip that is drawn with `position: fixed` goes. Pure geometry, so it can be tested without a browser.
//
// A fixed tooltip is not clipped by a scrolling ancestor (the browser tree, the timeline track) and is kept inside the window:
// the box is anchored at the control (its left edge, its right edge or its centre), and its largest width is what remains between
// that anchor and the window edge, so a long text wraps into more lines instead of leaving the window. Nothing is ever cut.

export type TipAlign = "start" | "center" | "end";
/** left: beside the control, for a row whose neighbours above and below have to stay readable. It only works with a `fixed` tooltip and ignores the alignment. */
export type TipSide = "top" | "bottom" | "left";

export interface TipRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface TipPlacement {
  left: number;
  top: number;
  /** translateX of the box: 0 (its left edge at `left`), -50% or -100%. */
  shiftX: "0" | "-50%" | "-100%";
  /** translateY of the box: 0 (its top edge at `top`), -50% (its middle) or -100% (its bottom edge). */
  shiftY: "0" | "-50%" | "-100%";
  /** The largest width of the box in px; longer texts wrap. */
  maxWidth: number;
  side: TipSide;
}

/** Gap between the control and the tooltip, and the least distance to the window edge. */
export const TIP_GAP = 6;
export const TIP_MARGIN = 8;
/** The widest tooltip when there is room (the same value as the CSS default). */
export const TIP_MAX_WIDTH = 260;
/** Room it needs beside the control; with less it goes below. */
const TIP_ROOM_BESIDE = 140;
/** Room the tooltip is expected to need below the control before it flips above (a text of about four lines). */
const TIP_ROOM_VERTICAL = 96;

export function placeTip(rect: TipRect, view: { width: number; height: number }, align: TipAlign, side: TipSide): TipPlacement {
  const beside = rect.left - TIP_GAP - TIP_MARGIN;
  if (side === "left") {
    if (beside < TIP_ROOM_BESIDE) return placeTip(rect, view, align, "bottom");
    return { left: rect.left - TIP_GAP, top: (rect.top + rect.bottom) / 2, shiftX: "-100%", shiftY: "-50%", maxWidth: Math.min(TIP_MAX_WIDTH, beside), side };
  }
  let left: number;
  let shiftX: TipPlacement["shiftX"];
  let room: number;
  if (align === "start") {
    left = rect.left;
    shiftX = "0";
    room = view.width - rect.left - TIP_MARGIN;
  } else if (align === "end") {
    left = rect.right;
    shiftX = "-100%";
    room = rect.right - TIP_MARGIN;
  } else {
    left = (rect.left + rect.right) / 2;
    shiftX = "-50%";
    room = 2 * Math.min(left - TIP_MARGIN, view.width - left - TIP_MARGIN);
  }
  const maxWidth = Math.max(80, Math.min(TIP_MAX_WIDTH, room));
  // The narrowest box still would not fit (the control sits at the very edge): the anchor moves inside the window.
  if (shiftX === "-50%") left = Math.min(view.width - TIP_MARGIN - maxWidth / 2, Math.max(TIP_MARGIN + maxWidth / 2, left));
  if (shiftX === "0" && left + maxWidth > view.width - TIP_MARGIN) left = Math.max(TIP_MARGIN, view.width - TIP_MARGIN - maxWidth);
  if (shiftX === "-100%" && left - maxWidth < TIP_MARGIN) left = Math.min(view.width - TIP_MARGIN, TIP_MARGIN + maxWidth);

  let placedSide = side;
  const below = view.height - rect.bottom - TIP_GAP - TIP_MARGIN;
  const above = rect.top - TIP_GAP - TIP_MARGIN;
  if (side === "bottom" && below < TIP_ROOM_VERTICAL && above > below) placedSide = "top";
  else if (side === "top" && above < TIP_ROOM_VERTICAL && below > above) placedSide = "bottom";
  return placedSide === "bottom"
    ? { left, top: rect.bottom + TIP_GAP, shiftX, shiftY: "0", maxWidth, side: placedSide }
    : { left, top: rect.top - TIP_GAP, shiftX, shiftY: "-100%", maxWidth, side: placedSide };
}
