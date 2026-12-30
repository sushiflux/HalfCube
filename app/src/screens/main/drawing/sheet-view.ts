// Where the paper lies on the drawing table: how many pixels a millimetre of it takes and where its upper left corner is. Pure, so zooming and panning are
// tested without a page.

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface SheetPlacement {
  /** Pixels per millimetre of paper. */
  readonly k: number;
  /** The upper left corner of the paper, in pixels of the table. */
  readonly x: number;
  readonly y: number;
}

/** Room left free beside the paper when it fits the table: at the sides, above for the messages, below for the navigation bar. */
export const SIDE_ROOM = 14;
export const HEAD_ROOM = 42;
export const FOOT_ROOM = 58;

/** How far the zoom goes, as parts of the zoom that shows the whole sheet. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 12;
/** A zoom this close to the whole sheet is the whole sheet. */
const SNAP = 0.02;
/** At least this much of the paper stays on the table, so it cannot be lost. */
const KEEP_PX = 60;

/** The whole sheet, centred in the room that is left. */
export function fitPlacement(table: Size, paper: Size): SheetPlacement {
  const width = Math.max(1, table.width - 2 * SIDE_ROOM);
  const height = Math.max(1, table.height - HEAD_ROOM - FOOT_ROOM);
  const k = Math.min(width / paper.width, height / paper.height);
  return { k, x: (table.width - paper.width * k) / 2, y: HEAD_ROOM + (height - paper.height * k) / 2 };
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

/** Keeps a part of the paper on the table. */
function kept(place: SheetPlacement, table: Size, paper: Size): SheetPlacement {
  const width = paper.width * place.k;
  const height = paper.height * place.k;
  return {
    k: place.k,
    x: clamp(place.x, Math.min(KEEP_PX, table.width / 2) - width, table.width - Math.min(KEEP_PX, table.width / 2)),
    y: clamp(place.y, Math.min(KEEP_PX, table.height / 2) - height, table.height - Math.min(KEEP_PX, table.height / 2)),
  };
}

/** Zooms by `factor` (above 1 makes it larger) with the point `at` of the table staying over the same place of the paper. null: the whole sheet again. */
export function zoomPlacement(place: SheetPlacement, factor: number, at: { x: number; y: number }, table: Size, paper: Size): SheetPlacement | null {
  const fit = fitPlacement(table, paper);
  const k = clamp(place.k * factor, fit.k * MIN_ZOOM, fit.k * MAX_ZOOM);
  if (Math.abs(k / fit.k - 1) < SNAP && factor !== 1) return null;
  const scale = k / place.k;
  return kept({ k, x: at.x - (at.x - place.x) * scale, y: at.y - (at.y - place.y) * scale }, table, paper);
}

export function panPlacement(place: SheetPlacement, dx: number, dy: number, table: Size, paper: Size): SheetPlacement {
  return kept({ k: place.k, x: place.x + dx, y: place.y + dy }, table, paper);
}
