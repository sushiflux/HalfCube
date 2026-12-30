// Signs at changed places of a sheet: a small triangle with the letter of a row of the table of changes. A sign keeps only the row (by its id) and its place; the letter
// is always read from the table. A sign on a view is counted from the upper left corner of its outline and moves with it, one without a view from that of the paper.
// Pure functions.
import type { Drawing, DrawingRevisionMark, DrawingSheet } from "../document/types.ts";
import type { FlatPoint } from "./curves.ts";
import { lineCurve, stroke, text } from "./marks.ts";
import { TEXT_HEIGHT } from "./paper.ts";
import { fitText } from "./text.ts";
import { LINE_WIDTHS, type MeasureText, type SceneBox, type SceneMark, type SceneOwner } from "./types.ts";

/** The side of the triangle; it only grows for a longer text. In mm of paper, like all below. */
const SIDE = 9.24;
/** The text stands this far above the base. */
const ABOVE_BASE = 1.12;
/** The widest text of a sign; a longer one is made smaller and at last cut, as in the table. */
const MOST_TEXT = 24;

type Views = ReadonlyMap<string, SceneBox>;

/** Where the middle of a sign lies on the paper. Undefined: its view is not on the sheet. */
export function revisionMarkPoint(mark: Pick<DrawingRevisionMark, "view" | "at">, views: Views): FlatPoint | undefined {
  if (mark.view === undefined) return mark.at;
  const box = views.get(mark.view);
  return box && { x: box.x + mark.at.x, y: box.y + mark.at.y };
}

/** What a sign keeps for a place on the paper: on a view that lies there (of several the one drawn last), else on the paper itself. */
export function revisionMarkPlace(point: FlatPoint, views: Views): Pick<DrawingRevisionMark, "view" | "at"> {
  let view: string | undefined, corner: FlatPoint = { x: 0, y: 0 };
  for (const [id, box] of views) {
    if (point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height) [view, corner] = [id, box];
  }
  const round = (n: number): number => Math.round(n * 1000) / 1000;
  return { ...(view === undefined ? {} : { view }), at: { x: round(point.x - corner.x), y: round(point.y - corner.y) } };
}

/** The signs of a sheet and where each lies. One whose view is not on the sheet or whose row is gone is not drawn. */
export function revisionMarkScene(
  signs: readonly DrawingRevisionMark[],
  revisions: Drawing["revisions"],
  views: Views,
  measure: MeasureText,
): { marks: SceneMark[]; boxes: Map<string, { readonly box: SceneBox }> } {
  const marks: SceneMark[] = [], boxes = new Map<string, { readonly box: SceneBox }>();
  const letters = new Map((revisions ?? []).flatMap((r) => (r.id === undefined ? [] : [[r.id, r.mark] as const])));
  for (const sign of signs) {
    const at = revisionMarkPoint(sign, views), letter = letters.get(sign.revision);
    if (!at || letter === undefined) continue;
    const fitted = fitText(measure, letter, TEXT_HEIGHT, false, MOST_TEXT);
    const side = Math.max(SIDE, measure(fitted.text, fitted.height, false) + (2 * (ABOVE_BASE + TEXT_HEIGHT)) / Math.sqrt(3) + 0.6);
    const high = (side * Math.sqrt(3)) / 2;
    // The middle of the triangle is that of its corners: a third of the height above the base.
    const top = at.y - (2 * high) / 3, base = at.y + high / 3, left = at.x - side / 2, right = at.x + side / 2;
    const owner: SceneOwner = { kind: "revisionMark", id: sign.id };
    marks.push(stroke(owner, [lineCurve(at.x, top, right, base), lineCurve(right, base, left, base), lineCurve(left, base, at.x, top)], LINE_WIDTHS.thin));
    marks.push(text(owner, fitted.text, at.x, base - ABOVE_BASE, { height: fitted.height, anchor: "middle" }));
    boxes.set(sign.id, { box: { x: left, y: top, width: side, height: high } });
  }
  return { marks, boxes };
}

/**
 * The id of the row a new sign belongs to, the last row unless another one is named by its place in the table. A row that has no id yet gets one, in the same change.
 * Undefined: there is no such row.
 */
export function revisionRowId(drawing: Drawing, newId: () => string, row: number = (drawing.revisions?.length ?? 0) - 1): { drawing: Drawing; id: string } | undefined {
  const found = drawing.revisions?.[row];
  if (!found) return undefined;
  if (found.id !== undefined) return { drawing, id: found.id };
  const id = newId();
  return { drawing: { ...drawing, revisions: drawing.revisions!.map((r, i) => (i === row ? { ...r, id } : r)) }, id };
}

/** A sheet without the signs that are `gone`; an empty list is not stored. The same sheet when none is. */
export function withoutRevisionMarks(sheet: DrawingSheet, gone: (mark: DrawingRevisionMark) => boolean): DrawingSheet {
  if (!sheet.revisionMarks?.some(gone)) return sheet;
  const { revisionMarks, ...rest } = sheet;
  const left = revisionMarks.filter((m) => !gone(m));
  return left.length ? { ...sheet, revisionMarks: left } : rest;
}

/** A drawing without the signs of a row that is deleted, on all sheets. */
export const withoutRowMarks = (drawing: Drawing, row: string | undefined): Drawing =>
  row === undefined ? drawing : { ...drawing, sheets: drawing.sheets.map((s) => withoutRevisionMarks(s, (m) => m.revision === row)) };
