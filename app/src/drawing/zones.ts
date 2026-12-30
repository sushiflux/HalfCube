// The fields along the frame by which a place on a sheet is named: numbers from left to right, letters from the top down, each 50 mm long and counted out from the
// middle of the paper, so that the corner fields take what is left. They stand in a strip just outside the frame. Pure functions.
import type { DrawingSheet } from "../document/types.ts";
import { FRAME_OWNER, lineCurve, stroke, text } from "./marks.ts";
import { TEXT_HEIGHT, frameOf, paperSize } from "./paper.ts";
import type { SceneMark } from "./types.ts";

export const ZONE_LENGTH = 50;
export const ZONE_STRIP = 5;
export const ZONE_LINE = 0.35;
/** A field at a corner is not shorter than this; else it is one with its neighbour. */
const LEAST_FIELD = 10;
/** A paper whose long side is not longer than this (A4, A5, Letter) has its fields at the top and on the right only. */
const SMALL_PAPER = 297;
/** New sheets get fields from this long side on (A3). */
const ZONED_FROM = 420;

/** The letters that name things in turn: without I and O, which read as figures. */
export const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

/** The name of the place `index` (from 0): A to Z without I and O, then AA, AB and so on. */
export function letterName(index: number): string {
  let out = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / LETTERS.length)) out = LETTERS[(n - 1) % LETTERS.length] + out;
  return out;
}

export interface ZoneGrid {
  /** The x of every border between two columns and of the frame at both ends, from the left. */
  readonly columns: readonly number[];
  /** The same for the rows, from the top. */
  readonly rows: readonly number[];
  /** Only the strips at the top and on the right. */
  readonly reduced: boolean;
}

/** The borders along one side: of a paper `side` long, between the ends `from` and `to` of the frame. */
function borders(side: number, from: number, to: number): number[] {
  const perHalf = Math.max(1, Math.round(side / 2 / ZONE_LENGTH));
  const inner: number[] = [];
  for (let k = 1 - perHalf; k < perHalf; k++) {
    const at = side / 2 + k * ZONE_LENGTH;
    if (at - from >= LEAST_FIELD - 1e-6 && to - at >= LEAST_FIELD - 1e-6) inner.push(at);
  }
  return [from, ...inner, to];
}

export function zoneGrid(paper: DrawingSheet["paper"], landscape: boolean, size?: DrawingSheet["size"]): ZoneGrid {
  const { width, height } = paperSize(paper, landscape, size);
  const frame = frameOf(paper, landscape, size);
  return {
    columns: borders(width, frame.x, frame.x + frame.width),
    rows: borders(height, frame.y, frame.y + frame.height),
    reduced: Math.max(width, height) <= SMALL_PAPER + 1e-6,
  };
}

/** Whether a new sheet of this paper starts with fields. */
export function zonesByDefault(paper: DrawingSheet["paper"], landscape: boolean, size?: DrawingSheet["size"]): boolean {
  const { width, height } = paperSize(paper, landscape, size);
  return Math.max(width, height) >= ZONED_FROM - 1e-6;
}

export function zoneMarks(paper: DrawingSheet["paper"], landscape: boolean, size?: DrawingSheet["size"]): SceneMark[] {
  const { columns, rows, reduced } = zoneGrid(paper, landscape, size);
  const left = columns[0]!, right = columns.at(-1)!, top = rows[0]!, bottom = rows.at(-1)!;
  const outer = { left: left - ZONE_STRIP, right: right + ZONE_STRIP, top: top - ZONE_STRIP, bottom: bottom + ZONE_STRIP };
  const lines = [lineCurve(left, outer.top, outer.right, outer.top), lineCurve(outer.right, outer.top, outer.right, bottom)];
  if (reduced) lines.push(lineCurve(left, outer.top, left, top), lineCurve(right, bottom, outer.right, bottom));
  else lines.push(lineCurve(outer.right, bottom, outer.right, outer.bottom), lineCurve(outer.right, outer.bottom, outer.left, outer.bottom), lineCurve(outer.left, outer.bottom, outer.left, outer.top), lineCurve(outer.left, outer.top, left, outer.top));

  for (const x of columns.slice(1, -1)) {
    lines.push(lineCurve(x, outer.top, x, top));
    if (!reduced) lines.push(lineCurve(x, bottom, x, outer.bottom));
  }
  for (const y of rows.slice(1, -1)) {
    lines.push(lineCurve(right, y, outer.right, y));
    if (!reduced) lines.push(lineCurve(outer.left, y, left, y));
  }

  const marks: SceneMark[] = [stroke(FRAME_OWNER, lines, ZONE_LINE)];
  const word = (value: string, x: number, y: number) => marks.push(text(FRAME_OWNER, value, x, y + TEXT_HEIGHT / 2, { anchor: "middle" }));
  columns.slice(1).forEach((end, i) => {
    const x = (columns[i]! + end) / 2;
    word(String(i + 1), x, top - ZONE_STRIP / 2);
    if (!reduced) word(String(i + 1), x, bottom + ZONE_STRIP / 2);
  });
  rows.slice(1).forEach((end, i) => {
    const y = (rows[i]! + end) / 2;
    word(letterName(i), right + ZONE_STRIP / 2, y);
    if (!reduced) word(letterName(i), left - ZONE_STRIP / 2, y);
  });
  return marks;
}
