// The pointer over the sketch while a drawing tool is active: a small empty square with a fine cross through its centre (the
// strokes reach a little beyond the square) and, at its lower right, a small symbol of the active tool. The centre sits exactly
// on the point the tool will place. Pure functions and numbers in screen pixels (CSS px inside the view), no DOM, no React; the
// element that draws it is screens/sketch/SketchCursor.tsx. It is an own element and not a pointer image because its centre
// belongs on the snapped point, which can be a few pixels away from the real pointer.

/**
 * Distance from the centre to the middle of each side of the square, px: the square is 12 px between its stroke centres (13 px
 * with the 1 px stroke). With the centre on a half pixel (free pointer) every stroke covers one whole pixel row or column, so
 * it is crisp.
 */
export const CURSOR_HALF_PX = 6;
/**
 * Reach of the cross arms from the centre, px: 3 px beyond the stroke centre of the square's sides. The hint glyphs of the
 * preview sit 14 px right and up of the point (glyph box from 9 to 19 px, on the diagonal), so the arm tips stay clear of them.
 */
export const CURSOR_ARM_PX = 9;
/** The stroke of the square and the cross, px. */
export const CURSOR_STROKE_PX = 1;
/**
 * The rim in the colour of the view that lets the stroke read over lines and the grid: 1.5 px wide, so it reaches only a quarter of a pixel
 * beyond the stroke on each side and leaves the hint symbols next to the pointer readable.
 */
export const CURSOR_RIM_PX = 1.5;
/** Edge of the box of the tool symbol, px (the toolbar icon, drawn from its 24 px grid). */
export const CURSOR_SYMBOL_PX = 13;
/** Where the symbol box starts, px right of and below the centre: a 1 px diagonal gap to the arm tips. */
export const CURSOR_SYMBOL_OFFSET_PX = 10;

export interface Point {
  x: number;
  y: number;
}

/**
 * Where the centre is drawn. A snapped centre sits exactly on its point; a free one is rounded to a half pixel so that the 1 px
 * strokes are crisp (they cover whole pixels).
 */
export function cursorCentre(at: Point, snapped: boolean): Point {
  return snapped ? { x: at.x, y: at.y } : { x: Math.floor(at.x) + 0.5, y: Math.floor(at.y) + 0.5 };
}
