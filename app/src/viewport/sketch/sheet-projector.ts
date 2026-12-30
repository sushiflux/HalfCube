// The projection of a sketch that lies on a drawing sheet. There is no camera: where the paper lies on the drawing table (pixels
// per mm of paper and its upper left corner) and where the sketch lies on the paper is all there is to it. The sheet is looked at
// straight on, so u of the sketch points to the right and v up. Pure functions (no DOM), tested in Node.
import { fitPlacement, MAX_ZOOM, MIN_ZOOM, type SheetPlacement, type Size } from "../../screens/main/drawing/sheet-view.ts";
import type { Frame3, SketchProjector } from "./frame.ts";
import type { UV } from "./scene.ts";

/** Where the origin of a sketch lies on the paper (mm from its upper left corner, y down), and how many mm of paper one mm of the sketch is. */
export interface OnPaper {
  readonly x: number;
  readonly y: number;
  readonly factor: number;
}

/** A sketch on the paper itself: its origin is the lower left corner of the sheet, and its mm are the paper's. */
export const onPaper = (paper: Size): OnPaper => ({ x: 0, y: paper.height, factor: 1 });

/** The plane a sketch on a sheet is solved on: a sheet of arithmetic only, u is x and v is y. */
export const SHEET_FRAME: Frame3 = { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, 1] };

/** Maps between CSS pixels of the drawing table and sketch coordinates. */
export function makeSheetProjector(place: SheetPlacement, at: OnPaper): SketchProjector {
  const pxPerMm = place.k * at.factor;
  const x0 = place.x + at.x * place.k, y0 = place.y + at.y * place.k;
  return {
    frame: SHEET_FRAME,
    toScreen: (u, v) => ({ x: x0 + u * pxPerMm, y: y0 - v * pxPerMm }),
    toSketch: (x, y) => ({ u: (x - x0) / pxPerMm, v: (y0 - y) / pxPerMm }),
    pxPerMm,
    mmPerPx: 1 / pxPerMm,
  };
}

/** The shares of the table from which on elements are too large to be seen, and the margin they then get; below which they are tiny, and theirs. */
const TOO_LARGE = 0.85, LARGE_MARGIN = 1.25, TINY = 0.05, TINY_MARGIN = 3;

/**
 * The placement that brings the box (sketch coordinates) into sight: the paper moves so that its middle lies in the middle of the
 * table; the zoom changes only when it must - out when the box would not fit (more than 85 % of the table), in when it would be tiny
 * (under 5 %, so it comes to about a third) - and stays within the zoom range of the sheet.
 */
export function focusedPlacement(place: SheetPlacement, at: OnPaper, box: { min: UV; max: UV }, table: Size, paper: Size): SheetPlacement {
  const width = (box.max[0] - box.min[0]) * at.factor, height = (box.max[1] - box.min[1]) * at.factor;
  // The zoom at which the box just fills the table; a box without any size fills it at no zoom and leaves the zoom alone.
  const exact = Math.min(width > 0 ? table.width / width : Infinity, height > 0 ? table.height / height : Infinity);
  let k = place.k;
  if (Number.isFinite(exact) && exact > 0) {
    const share = place.k / exact;
    if (share > TOO_LARGE) k = exact / LARGE_MARGIN;
    else if (share < TINY) k = exact / TINY_MARGIN;
  }
  if (k !== place.k) {
    const fit = fitPlacement(table, paper).k;
    k = Math.min(fit * MAX_ZOOM, Math.max(fit * MIN_ZOOM, k));
  }
  const x = at.x + ((box.min[0] + box.max[0]) / 2) * at.factor, y = at.y - ((box.min[1] + box.max[1]) / 2) * at.factor;
  return { k, x: table.width / 2 - x * k, y: table.height / 2 - y * k };
}
